/**
 * Multi-agent interactive ACP v1 session supervisor.
 * Manages live interactive sessions over standard ACP stdio for any ACP-capable backend
 * (`agy`, `qodercli`, `opencode`, `codex-acp`, `claude-agent-acp`, `pi-acp`, custom ACP agents).
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { getBackend } from "../../skills/agy-orch/scripts/runtime/config.ts";
import { createIsolatedWorktree } from "../../skills/agy-orch/scripts/runtime/fingerprint.ts";
import { acquireWriterLock, releaseWriterLock } from "../../skills/agy-orch/scripts/runtime/lock.ts";
import { canonicalizeCwd, ensureDir, getStateDir } from "../../skills/agy-orch/scripts/runtime/paths.ts";
import { AcpRpcClient, resolveAcpLaunch } from "./acp-client.mjs";
import { parseAcpSessionCatalog } from "./acp-catalog.mjs";
import { ArchiveStore } from "./archive-store.mjs";
import { normalizeWorkspaceUris } from "./run-store.mjs";

const APPROVAL_TTL_MS = 120_000;
const MAX_INLINE_IMAGE_BYTES = 10 * 1024 * 1024;

function isWithinDir(rootDir, targetDir) {
  if (!rootDir || !targetDir) return false;
  const rel = path.relative(rootDir, targetDir);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

function getAcpStatePath() {
  const baseDir = process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR?.trim() || getStateDir();
  return path.join(baseDir, "agy-orch-acp-threads.json");
}

function checkDshAccess(backend, sandbox) {
  if (backend === "dsh" && sandbox === "read-only") {
    throw Object.assign(new Error("DSH ACP cannot enforce read-only access. Use dispatch instead."), { statusCode: 400 });
  }
}

function pickAcpMode(availableModes, sandbox, approvalPolicy) {
  if (!Array.isArray(availableModes) || availableModes.length === 0) return null;
  const ids = availableModes.map((m) => String(m.id || ""));
  const findAny = (candidates) => {
    for (const c of candidates) {
      const hit = ids.find((id) => id.toLowerCase() === c.toLowerCase());
      if (hit) return hit;
    }
    return null;
  };
  if (sandbox === "read-only") {
    return findAny(["plan", "read-only", "readOnly", "dontAsk", "default"]);
  }
  if (sandbox === "danger-full-access" || approvalPolicy === "never") {
    return findAny(["full-access", "yolo", "bypassPermissions", "auto", "build", "accept-edits", "acceptEdits"]);
  }
  return findAny(["accept-edits", "acceptEdits", "auto", "build", "default"]);
}

function extractChunkText(content) {
  if (!content) return "";
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content.map(extractChunkText).filter(Boolean).join("\n");
  }
  if (typeof content === "object") {
    if (typeof content.text === "string") return content.text;
    if (content.content) return extractChunkText(content.content);
  }
  return "";
}

export class AcpSupervisor {
  #clients = new Map(); // backendName -> { client, initInfo, generation }
  #starting = new Map(); // backendName -> Promise
  #threads = new Map(); // threadId -> AcpThreadState
  #sessionToThread = new Map(); // `${backend}:${sessionId}` -> threadId
  #approvals = new Map(); // approvalId -> ApprovalState
  #turnLocks = new Map(); // threadId -> { cwd, ownerId }
  #persistedThreads = {};
  #archiveStore;
  #cursor = 1;
  #waiters = new Set();
  #clientVersion = "0.1.0";

  constructor({ clientVersion = "0.1.0", archiveStore } = {}) {
    this.#clientVersion = clientVersion;
    this.#archiveStore = archiveStore || new ArchiveStore();
    this.#loadPersisted();
  }

  get cursor() {
    return this.#cursor;
  }

  get hasActiveWork() {
    for (const a of this.#approvals.values()) {
      if (a.status === "pending") return true;
    }
    for (const th of this.#threads.values()) {
      if (th.status === "running" || th.status === "waiting_approval") return true;
    }
    return false;
  }

  hasThread(threadId) {
    return this.#threads.has(threadId);
  }

  #bumpCursor() {
    this.#cursor += 1;
    for (const waiter of [...this.#waiters]) waiter();
  }

  waitForChange(sinceCursor, waitMs = 0) {
    const cap = Math.max(0, Math.min(15_000, Number(waitMs) || 0));
    if (cap <= 0 || this.#cursor > sinceCursor) return Promise.resolve(this.#cursor);
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.#waiters.delete(done);
        resolve(this.#cursor);
      };
      const timer = setTimeout(done, cap);
      if (typeof timer.unref === "function") timer.unref();
      this.#waiters.add(done);
    });
  }

  #loadPersisted() {
    try {
      const p = getAcpStatePath();
      if (!fs.existsSync(p)) return;
      const parsed = JSON.parse(fs.readFileSync(p, "utf8"));
      if (parsed && typeof parsed === "object" && parsed.threads && typeof parsed.threads === "object") {
        this.#persistedThreads = parsed.threads;
        for (const [id, meta] of Object.entries(this.#persistedThreads)) {
          if (!meta || typeof meta !== "object" || !meta.backend) continue;
          const th = {
            threadId: id,
            backend: String(meta.backend),
            protocol: "acp",
            acpSessionId: meta.acpSessionId || null,
            needsResume: meta.backend === "dsh" && Boolean(meta.acpSessionId),
            acpConfigIds: meta.acpConfigIds || { model: "model", effort: "thought_level", mode: "mode" },
            acpModes: Array.isArray(meta.acpModes) ? meta.acpModes : [],
            title: meta.title || `${meta.backend} 会话`,
            cwd: meta.cwd || process.cwd(),
            worktreePath: meta.worktreePath || null,
            model: meta.model || "",
            effort: meta.effort || "",
            sandbox: meta.sandbox || "workspace-write",
            approvalPolicy: meta.approvalPolicy || "on-request",
            serviceTier: "default",
            computerUse: Boolean(meta.computerUse),
            status: "idle",
            activeTurnId: null,
            originRun: null,
            turns: Array.isArray(meta.turns) ? meta.turns : [],
            approvalHistory: Array.isArray(meta.approvalHistory) ? meta.approvalHistory : [],
            touchedFiles: new Map(),
            updatedAt: meta.updatedAt || new Date().toISOString(),
          };
          this.#threads.set(id, th);
          if (th.acpSessionId) {
            this.#sessionToThread.set(`${th.backend}:${th.acpSessionId}`, id);
          }
        }
      }
    } catch {
      // ignore corrupt persisted ACP state
    }
  }

  #savePersisted() {
    try {
      const p = getAcpStatePath();
      ensureDir(path.dirname(p));
      const payload = { threads: {} };
      for (const [id, th] of this.#threads.entries()) {
        payload.threads[id] = {
          backend: th.backend,
          acpSessionId: th.acpSessionId,
          acpConfigIds: th.acpConfigIds,
          acpModes: th.acpModes,
          title: th.title,
          cwd: th.cwd,
          worktreePath: th.worktreePath,
          model: th.model,
          effort: th.effort,
          sandbox: th.sandbox,
          approvalPolicy: th.approvalPolicy,
          computerUse: th.computerUse,
          turns: th.turns.slice(-40),
          approvalHistory: th.approvalHistory.slice(-40),
          updatedAt: th.updatedAt,
        };
      }
      const tmp = `${p}.tmp.${process.pid}.${Date.now()}`;
      fs.writeFileSync(tmp, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
      fs.renameSync(tmp, p);
    } catch {
      // ignore persistence failure
    }
  }

  async #ensureClient(backendName, { computerUse = false } = {}) {
    const key = backendName === "codex" && computerUse ? "codex:cu" : backendName;
    const existing = this.#clients.get(key);
    if (existing?.client?.initialized) return existing;
    if (this.#starting.has(key)) return this.#starting.get(key);

    const backend = getBackend(backendName);
    if (!backend) {
      throw Object.assign(new Error(`未知的 Agent 后端: ${backendName}`), { statusCode: 400 });
    }
    const extraArgs = backendName === "codex" && computerUse ? ["-c", "features.computer_use=true"] : [];
    const launch = resolveAcpLaunch(backend, { extraArgs });
    if (!launch) {
      throw Object.assign(
        new Error(`Agent '${backend.display_name || backendName}' 未检测到可用的 ACP 可执行文件`),
        { statusCode: 503, code: "ACP_UNAVAILABLE" },
      );
    }

    const startPromise = (async () => {
      const generation = (existing?.generation || 0) + 1;
      const client = new AcpRpcClient({
        binaryPath: launch.binaryPath,
        args: launch.args,
        env: launch.env,
        generation,
        clientVersion: this.#clientVersion,
      });

      client.on("notification", (evt) => this.#handleNotification(backendName, evt));
      client.on("serverRequest", (req) => this.#handleServerRequest(backendName, key, client, req));
      client.on("exit", (evt) => this.#handleExit(key, client, evt));

      const initInfo = await client.start({ timeoutMs: 15_000 });
      const entry = { client, initInfo, generation, backendName };
      this.#clients.set(key, entry);
      return entry;
    })();

    this.#starting.set(key, startPromise);
    try {
      return await startPromise;
    } finally {
      if (this.#starting.get(key) === startPromise) this.#starting.delete(key);
    }
  }

  #handleExit(key, client, { reason }) {
    const cur = this.#clients.get(key);
    if (cur?.client === client) this.#clients.delete(key);
    for (const th of this.#threads.values()) {
      const thKey = th.backend === "codex" && th.computerUse ? "codex:cu" : th.backend;
      if (thKey !== key) continue;
      if (th.backend === "dsh" && th.acpSessionId) th.needsResume = true;
      else th.acpSessionId = null;
      if (th.status === "running" || th.status === "waiting_approval") {
        th.status = "error";
        th.activeTurnId = null;
        for (const t of th.turns) {
          if (t.status === "streaming") t.status = "failed";
        }
        const lock = this.#turnLocks.get(th.threadId);
        if (lock) {
          releaseWriterLock(lock.cwd, lock.ownerId);
          this.#turnLocks.delete(th.threadId);
        }
      }
    }
    this.#bumpCursor();
    void reason;
  }

  #findOrCreateActiveTurn(th) {
    if (th.activeTurnId) {
      const existing = th.turns.find((t) => t.turnId === th.activeTurnId && t.role === "assistant");
      if (existing) return existing;
    }
    const turnId = `acp-turn-${Date.now()}-${crypto.randomBytes(2).toString("hex")}`;
    th.activeTurnId = turnId;
    const turn = {
      turnId,
      role: "assistant",
      status: "streaming",
      createdAt: new Date().toISOString(),
      startedAtMs: Date.now(),
      durationMs: null,
      blocks: [],
    };
    th.turns.push(turn);
    return turn;
  }

  #handleNotification(backendName, { method, params }) {
    if (method !== "session/update") return;
    const sessionId = params?.sessionId;
    const update = params?.update;
    if (!sessionId || !update || typeof update !== "object") return;
    const threadId = this.#sessionToThread.get(`${backendName}:${sessionId}`);
    const th = threadId ? this.#threads.get(threadId) : null;
    if (!th) return;

    const kind = update.sessionUpdate;
    const turn = this.#findOrCreateActiveTurn(th);

    if (kind === "agent_thought_chunk") {
      const delta = extractChunkText(update.content);
      if (!delta) return;
      let block = [...turn.blocks].reverse().find((b) => b.kind === "reasoning" && b.status === "streaming");
      if (!block) {
        block = {
          id: `thought-${turn.blocks.length}-${Date.now()}`,
          kind: "reasoning",
          status: "streaming",
          summary: "",
          fullText: "",
        };
        turn.blocks.push(block);
      }
      block.fullText = `${block.fullText}${delta}`.slice(0, 24_000);
      if (!block.summary) {
        block.summary = block.fullText.split("\n")[0].slice(0, 140);
      }
      th.updatedAt = new Date().toISOString();
      this.#bumpCursor();
      return;
    }

    if (kind === "agent_message_chunk") {
      const delta = extractChunkText(update.content);
      if (!delta) return;
      // Finalize any streaming thought block when answer text begins
      for (const b of turn.blocks) {
        if (b.kind === "reasoning" && b.status === "streaming") b.status = "done";
      }
      let block = [...turn.blocks].reverse().find((b) => b.kind === "markdown");
      if (!block || turn.blocks[turn.blocks.length - 1] !== block) {
        block = {
          id: `md-${turn.blocks.length}-${Date.now()}`,
          kind: "markdown",
          text: "",
        };
        turn.blocks.push(block);
      }
      block.text += delta;
      th.updatedAt = new Date().toISOString();
      this.#bumpCursor();
      return;
    }

    if (kind === "tool_call" || kind === "tool_call_update") {
      const callId = String(update.toolCallId || update.id || `tool-${turn.blocks.length}`);
      const statusRaw = String(update.status || "in_progress").toLowerCase();
      const status =
        statusRaw === "completed" || statusRaw === "done"
          ? "done"
          : statusRaw === "failed" || statusRaw === "error"
            ? "failed"
            : "running";
      const toolKind = String(update.kind || "").toLowerCase();
      const title = String(update.title || update.name || "tool");
      const rawOut = extractChunkText(update.content) || (typeof update.rawOutput === "string" ? update.rawOutput : update.rawOutput ? JSON.stringify(update.rawOutput) : "");

      const existingIdx = turn.blocks.findIndex((b) => b.id === callId);
      if (toolKind === "execute" || toolKind === "bash" || toolKind === "command") {
        const nextBlock = {
          id: callId,
          kind: "command",
          status,
          command: title,
          cwd: th.cwd,
          exitCode: status === "done" ? 0 : status === "failed" ? 1 : null,
          output: rawOut.slice(-24_000),
        };
        if (existingIdx >= 0) {
          turn.blocks[existingIdx] = {
            ...turn.blocks[existingIdx],
            ...nextBlock,
            output: rawOut ? rawOut.slice(-24_000) : turn.blocks[existingIdx].output || "",
          };
        } else {
          turn.blocks.push(nextBlock);
        }
      } else {
        const nextBlock = {
          id: callId,
          kind: "mcp_tool",
          server: th.backend,
          tool: title,
          status,
          summary: (rawOut || (status === "running" ? "执行中…" : "完成")).slice(0, 600),
        };
        if (existingIdx >= 0) {
          turn.blocks[existingIdx] = { ...turn.blocks[existingIdx], ...nextBlock };
        } else {
          turn.blocks.push(nextBlock);
        }
      }

      if (Array.isArray(update.locations)) {
        for (const loc of update.locations) {
          if (loc?.path) {
            th.touchedFiles.set(loc.path, {
              path: loc.path,
              status: toolKind === "edit" || toolKind === "write" ? "M" : "R",
              additions: 0,
              deletions: 0,
            });
          }
        }
      }

      th.updatedAt = new Date().toISOString();
      this.#bumpCursor();
    }
  }

  #handleServerRequest(backendName, clientKey, client, { id: rpcId, method, params, generation }) {
    if (method !== "session/request_permission") {
      try {
        client.respondServerError(rpcId, -32601, `Unsupported ACP client method: ${method}`);
      } catch {
        // ignore
      }
      return;
    }

    const sessionId = params?.sessionId || "";
    const threadId = this.#sessionToThread.get(`${backendName}:${sessionId}`) || "";
    const options = Array.isArray(params?.options) ? params.options : [];
    const toolCall = params?.toolCall || {};
    const title = String(toolCall.title || toolCall.kind || "请求执行权限");
    const approvalId = `acp-appr-${crypto.randomBytes(6).toString("hex")}`;

    const appr = {
      approvalId,
      rpcId,
      clientKey,
      generation,
      threadId,
      turnId: this.#threads.get(threadId)?.activeTurnId || "",
      kind: toolCall.kind === "edit" ? "fileChange" : "commandExecution",
      status: "pending",
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + APPROVAL_TTL_MS).toISOString(),
      title,
      reason: typeof toolCall.rawInput === "string" ? toolCall.rawInput : toolCall.rawInput ? JSON.stringify(toolCall.rawInput).slice(0, 240) : undefined,
      riskLevel: "normal",
      commandPayload: {
        command: title,
        cwd: this.#threads.get(threadId)?.cwd || "",
        sandbox: this.#threads.get(threadId)?.sandbox || "workspace-write",
      },
      acpOptions: options,
      timer: null,
    };

    appr.timer = setTimeout(() => {
      this.#expireApproval(approvalId);
    }, APPROVAL_TTL_MS);
    if (typeof appr.timer.unref === "function") appr.timer.unref();

    this.#approvals.set(approvalId, appr);
    const th = this.#threads.get(threadId);
    if (th) {
      th.status = "waiting_approval";
      th.updatedAt = new Date().toISOString();
    }
    this.#bumpCursor();
  }

  #expireApproval(approvalId) {
    const appr = this.#approvals.get(approvalId);
    if (!appr || appr.status !== "pending") return;
    appr.status = "resolved";
    const entry = this.#clients.get(appr.clientKey);
    try {
      if (entry?.client?.initialized && entry.generation === appr.generation) {
        entry.client.respondServerRequest(appr.rpcId, { outcome: { outcome: "cancelled" } });
      }
    } catch {
      // ignore
    }
    const th = this.#threads.get(appr.threadId);
    if (th) {
      th.approvalHistory.push({
        approvalId,
        kind: appr.kind,
        title: appr.title,
        decision: "deny",
        decidedAt: new Date().toISOString(),
      });
      if (th.status === "waiting_approval") th.status = th.activeTurnId ? "running" : "idle";
      this.#savePersisted();
    }
    this.#bumpCursor();
  }

  async respondApproval(threadId, approvalId, { decision } = {}) {
    const appr = this.#approvals.get(approvalId);
    if (!appr || appr.threadId !== threadId) {
      throw Object.assign(new Error("审批项不存在"), { statusCode: 404 });
    }
    if (appr.status !== "pending") {
      throw Object.assign(new Error("该审批已处理或已过期"), { statusCode: 409 });
    }
    clearTimeout(appr.timer);
    appr.status = "resolved";

    const opts = Array.isArray(appr.acpOptions) ? appr.acpOptions : [];
    const pickOpt = (kinds) => {
      for (const k of kinds) {
        const hit = opts.find((o) => String(o.kind || "").toLowerCase() === k);
        if (hit?.optionId) return hit.optionId;
      }
      return opts[0]?.optionId || null;
    };

    let outcome;
    if (decision === "deny") {
      const rejectId = pickOpt(["reject_once", "reject_always"]);
      outcome = rejectId ? { outcome: "selected", optionId: rejectId } : { outcome: "cancelled" };
    } else if (decision === "allow_session") {
      const allowId = pickOpt(["allow_always", "allow_once"]);
      outcome = allowId ? { outcome: "selected", optionId: allowId } : { outcome: "cancelled" };
    } else {
      const allowId = pickOpt(["allow_once", "allow_always"]);
      outcome = allowId ? { outcome: "selected", optionId: allowId } : { outcome: "cancelled" };
    }

    const entry = this.#clients.get(appr.clientKey);
    if (entry?.client?.initialized && entry.generation === appr.generation) {
      entry.client.respondServerRequest(appr.rpcId, { outcome });
    }

    const th = this.#threads.get(threadId);
    if (th) {
      th.approvalHistory.push({
        approvalId,
        kind: appr.kind,
        title: appr.title,
        decision: decision || "allow",
        decidedAt: new Date().toISOString(),
      });
      const stillPending = this.#getPendingApprovals(threadId).length > 0;
      if (!stillPending && th.status === "waiting_approval") {
        th.status = th.activeTurnId ? "running" : "idle";
      }
      this.#savePersisted();
    }
    this.#bumpCursor();
    return { ok: true, approvalId, decision };
  }

  #getPendingApprovals(threadId) {
    const out = [];
    for (const a of this.#approvals.values()) {
      if (a.status !== "pending") continue;
      if (threadId && a.threadId !== threadId) continue;
      out.push({
        approvalId: a.approvalId,
        threadId: a.threadId,
        turnId: a.turnId,
        kind: a.kind,
        status: a.status,
        createdAt: a.createdAt,
        title: a.title,
        reason: a.reason,
        riskLevel: a.riskLevel,
        ...(a.commandPayload ? { commandPayload: a.commandPayload } : {}),
      });
    }
    return out;
  }

  async #applySessionConfig(client, sessionId, configIds, modes, { model, effort, sandbox, approvalPolicy }) {
    if (model && configIds.model) {
      await client
        .request("session/set_config_option", { sessionId, configId: configIds.model, value: model }, 10_000)
        .catch(() =>
          client.request("session/set_model", { sessionId, modelId: model }, 10_000).catch(() => {}),
        );
    }
    if (effort && configIds.effort) {
      await client
        .request("session/set_config_option", { sessionId, configId: configIds.effort, value: effort }, 10_000)
        .catch(() => {});
    }
    const targetMode = pickAcpMode(modes, sandbox, approvalPolicy);
    if (targetMode) {
      if (configIds.mode) {
        await client
          .request("session/set_config_option", { sessionId, configId: configIds.mode, value: targetMode }, 10_000)
          .catch(() =>
            client.request("session/set_mode", { sessionId, modeId: targetMode }, 10_000).catch(() => {}),
          );
      } else {
        await client.request("session/set_mode", { sessionId, modeId: targetMode }, 10_000).catch(() => {});
      }
    }
  }

  async createThread({
    backend = "agy",
    cwd,
    useWorktree = false,
    model = "",
    effort = "",
    sandbox = "workspace-write",
    approvalPolicy = "on-request",
    computerUse = false,
    title = "",
  } = {}) {
    if (!cwd || typeof cwd !== "string" || !cwd.trim()) {
      throw Object.assign(new Error("cwd is required"), { statusCode: 400 });
    }
    checkDshAccess(backend, sandbox);
    if (backend === "dsh") {
      // DSH ACP exposes no sandbox selector. Always take the writer lock.
      sandbox = "DSH profile";
      approvalPolicy = "on-request";
    }
    const baseCwd = canonicalizeCwd(cwd.trim());
    if (!fs.existsSync(baseCwd) || !fs.statSync(baseCwd).isDirectory()) {
      throw Object.assign(new Error(`工作目录不存在: ${baseCwd}`), { statusCode: 400 });
    }

    let effectiveCwd = baseCwd;
    let worktreePath = null;
    if (useWorktree) {
      const wtId = `panel-acp-${Date.now()}-${crypto.randomBytes(2).toString("hex")}`;
      const wt = createIsolatedWorktree(baseCwd, wtId);
      if (!wt.ok) {
        throw Object.assign(new Error(`创建隔离 Worktree 失败: ${wt.error}`), { statusCode: 400 });
      }
      worktreePath = wt.worktreePath;
      effectiveCwd = wt.worktreePath;
    }

    const { client, initInfo } = await this.#ensureClient(backend, { computerUse: Boolean(computerUse) });
    const sessionRes = await client.request(
      "session/new",
      { cwd: effectiveCwd, mcpServers: [] },
      25_000,
    );
    const acpSessionId = sessionRes?.sessionId;
    if (!acpSessionId) {
      throw Object.assign(new Error(`ACP Agent '${backend}' 未返回 sessionId`), { statusCode: 502 });
    }

    const parsed = parseAcpSessionCatalog(sessionRes, initInfo);
    const chosenModel = model || parsed.defaults.model || "";
    const chosenEffort = effort || parsed.defaults.effort || "";

    await this.#applySessionConfig(client, acpSessionId, parsed.configOptionIds, parsed.modes, {
      model: chosenModel,
      effort: chosenEffort,
      sandbox,
      approvalPolicy,
    });

    const threadId = `acp-${backend}-${crypto.randomBytes(6).toString("hex")}`;
    const th = {
      threadId,
      backend,
      protocol: "acp",
      acpSessionId,
      acpConfigIds: parsed.configOptionIds,
      acpModes: parsed.modes,
      title: title?.trim() || `${path.basename(baseCwd)} · ${backend}`,
      cwd: effectiveCwd,
      worktreePath,
      model: chosenModel,
      effort: chosenEffort,
      sandbox: sandbox || "workspace-write",
      approvalPolicy: approvalPolicy || "on-request",
      serviceTier: "default",
      computerUse: Boolean(computerUse && backend === "codex"),
      status: "idle",
      activeTurnId: null,
      originRun: null,
      turns: [],
      approvalHistory: [],
      touchedFiles: new Map(),
      updatedAt: new Date().toISOString(),
    };

    this.#threads.set(threadId, th);
    this.#sessionToThread.set(`${backend}:${acpSessionId}`, threadId);
    this.#savePersisted();
    this.#bumpCursor();
    return this.#toThreadDetail(th);
  }

  async startTurn(
    threadId,
    { text, attachments = [], model, effort, sandbox, approvalPolicy, computerUse } = {},
  ) {
    const trimmed = typeof text === "string" ? text.trim() : "";
    const safeAttachments = Array.isArray(attachments) ? attachments.filter((a) => a && typeof a.path === "string") : [];
    if (!trimmed && safeAttachments.length === 0) {
      throw Object.assign(new Error("消息内容或附件不能为空"), { statusCode: 400 });
    }
    const th = this.#threads.get(threadId);
    if (!th) {
      throw Object.assign(new Error(`ACP 会话 '${threadId}' 不存在`), { statusCode: 404 });
    }
    if (th.status === "running" || th.status === "waiting_approval") {
      throw Object.assign(new Error("当前会话正在处理中，请等待完成或先急停"), {
        statusCode: 409,
        code: "TURN_IN_PROGRESS",
      });
    }

    checkDshAccess(th.backend, sandbox);
    const nextModel = model || th.model;
    const nextEffort = effort !== undefined ? effort : th.effort;
    const nextSandbox = th.backend === "dsh" ? th.sandbox : sandbox || th.sandbox;
    const nextPolicy = th.backend === "dsh" ? th.approvalPolicy : approvalPolicy || th.approvalPolicy;
    const nextCu = computerUse !== undefined ? Boolean(computerUse && th.backend === "codex") : th.computerUse;
    if (nextCu !== th.computerUse && th.backend === "codex") {
      th.acpSessionId = null;
    }

    const { client, initInfo } = await this.#ensureClient(th.backend, { computerUse: nextCu });

    // Re-open ACP session if sidecar restarted or process exited
    if (th.needsResume || !th.acpSessionId) {
      const sessionRes = await client.request(
        th.needsResume ? "session/resume" : "session/new",
        { cwd: th.cwd, mcpServers: [], ...(th.needsResume ? { sessionId: th.acpSessionId } : {}) },
        25_000,
      );
      if (!th.needsResume) th.acpSessionId = sessionRes?.sessionId;
      th.needsResume = false;
      const parsed = parseAcpSessionCatalog(sessionRes, initInfo);
      th.acpConfigIds = parsed.configOptionIds;
      th.acpModes = parsed.modes;
      this.#sessionToThread.set(`${th.backend}:${th.acpSessionId}`, th.threadId);
    }

    let lockOwnerId = null;
    if (nextSandbox !== "read-only") {
      lockOwnerId = `panel-acp-${crypto.randomBytes(4).toString("hex")}`;
      const lockRes = acquireWriterLock(th.cwd, lockOwnerId, th.threadId, process.pid, null);
      if (!lockRes.acquired) {
        throw Object.assign(
          new Error(`工作区写锁被占用（持有者: ${lockRes.existing.run_id}）`),
          { statusCode: 409, code: "WRITER_LOCK_HELD", holder: lockRes.existing },
        );
      }
      this.#turnLocks.set(threadId, { cwd: th.cwd, ownerId: lockOwnerId });
    }

    await this.#applySessionConfig(client, th.acpSessionId, th.acpConfigIds, th.acpModes, {
      model: nextModel,
      effort: nextEffort,
      sandbox: nextSandbox,
      approvalPolicy: nextPolicy,
    });

    if (th.turns.length === 0 && th.title.endsWith(`· ${th.backend}`)) {
      th.title = (trimmed || safeAttachments[0]?.name || th.title).split("\n")[0].slice(0, 48);
    }

    th.turns.push({
      turnId: `user-${Date.now()}-${crypto.randomBytes(2).toString("hex")}`,
      role: "user",
      status: "completed",
      createdAt: new Date().toISOString(),
      userText: trimmed,
      ...(safeAttachments.length > 0 ? { attachments: safeAttachments } : {}),
      blocks: [],
    });

    th.model = nextModel;
    th.effort = nextEffort;
    th.sandbox = nextSandbox;
    th.approvalPolicy = nextPolicy;
    th.computerUse = nextCu;
    th.status = "running";
    const assistantTurn = this.#findOrCreateActiveTurn(th);
    th.updatedAt = new Date().toISOString();
    this.#savePersisted();
    this.#bumpCursor();

    // Build ACP ContentBlock[] prompt
    const promptCapabilities = initInfo?.agentCapabilities?.promptCapabilities || {};
    const promptBlocks = [];
    const fileNotes = [];
    for (const att of safeAttachments) {
      if (att.kind === "image" && promptCapabilities.image && fs.existsSync(att.path)) {
        try {
          const stat = fs.statSync(att.path);
          if (stat.size <= MAX_INLINE_IMAGE_BYTES) {
            const b64 = fs.readFileSync(att.path).toString("base64");
            promptBlocks.push({
              type: "image",
              mimeType: att.mimeType || "image/png",
              data: b64,
            });
            continue;
          }
        } catch {
          // fall back to file reference below
        }
      }
      fileNotes.push(`- ${att.name || path.basename(att.path)}: ${att.path}`);
      try {
        promptBlocks.push({
          type: "resource_link",
          uri: pathToFileURL(att.path).href,
          name: att.name || path.basename(att.path),
          ...(att.mimeType ? { mimeType: att.mimeType } : {}),
        });
      } catch {
        // ignore invalid URI
      }
    }

    const fullText = fileNotes.length > 0
      ? `${trimmed}${trimmed ? "\n\n" : ""}Attached files:\n${fileNotes.join("\n")}`
      : trimmed;
    if (fullText) {
      promptBlocks.unshift({ type: "text", text: fullText });
    }

    // Run `session/prompt` asynchronously so HTTP returns immediately while updates stream
    void client
      .request(
        "session/prompt",
        {
          sessionId: th.acpSessionId,
          prompt: promptBlocks,
        },
        30 * 60_000,
      )
      .then((res) => {
        const stopReason = String(res?.stopReason || "end_turn");
        assistantTurn.status = stopReason === "cancelled" ? "interrupted" : "completed";
        assistantTurn.durationMs = assistantTurn.startedAtMs
          ? Math.max(0, Date.now() - assistantTurn.startedAtMs)
          : null;
        for (const b of assistantTurn.blocks) {
          if (b.kind === "reasoning" && b.status === "streaming") b.status = "done";
          if ((b.kind === "command" || b.kind === "mcp_tool") && b.status === "running") b.status = "done";
        }
        th.activeTurnId = null;
        th.status = "idle";
      })
      .catch((err) => {
        assistantTurn.status = "failed";
        assistantTurn.durationMs = assistantTurn.startedAtMs
          ? Math.max(0, Date.now() - assistantTurn.startedAtMs)
          : null;
        assistantTurn.blocks.push({
          id: `err-${Date.now()}`,
          kind: "markdown",
          text: `**错误**: ${err?.message || String(err)}`,
        });
        th.activeTurnId = null;
        th.status = "error";
      })
      .finally(() => {
        const lock = this.#turnLocks.get(threadId);
        if (lock) {
          releaseWriterLock(lock.cwd, lock.ownerId);
          this.#turnLocks.delete(threadId);
        }
        th.updatedAt = new Date().toISOString();
        this.#savePersisted();
        this.#bumpCursor();
      });

    return { turnId: assistantTurn.turnId, thread: this.#toThreadDetail(th) };
  }

  async interruptTurn(threadId) {
    const th = this.#threads.get(threadId);
    if (!th) throw Object.assign(new Error(`会话 '${threadId}' 不存在`), { statusCode: 404 });
    const key = th.backend === "codex" && th.computerUse ? "codex:cu" : th.backend;
    const entry = this.#clients.get(key);
    if (entry?.client?.initialized && th.acpSessionId) {
      try {
        entry.client.notify("session/cancel", { sessionId: th.acpSessionId });
      } catch {
        // ignore
      }
    }
    th.status = "idle";
    th.activeTurnId = null;
    th.updatedAt = new Date().toISOString();
    this.#savePersisted();
    this.#bumpCursor();
    return { ok: true };
  }

  setThreadArchived(threadId, archived) {
    const res = this.#archiveStore.setThreadArchived(threadId, Boolean(archived));
    this.#bumpCursor();
    return { ok: true, threadId, ...res };
  }

  getSummaryCounts() {
    let pendingApprovalsCount = 0;
    let runningTurnsCount = 0;
    for (const a of this.#approvals.values()) {
      if (a.status === "pending" && !this.#archiveStore.isThreadArchived(a.threadId)) pendingApprovalsCount += 1;
    }
    for (const th of this.#threads.values()) {
      if (this.#archiveStore.isThreadArchived(th.threadId)) continue;
      if (th.status === "running" || th.status === "waiting_approval") runningTurnsCount += 1;
    }
    return { pendingApprovalsCount, runningTurnsCount };
  }

  #toThreadSummary(th) {
    const pending = this.#getPendingApprovals(th.threadId);
    const archivedAt = this.#archiveStore.getThreadArchivedAt(th.threadId);
    return {
      threadId: th.threadId,
      backend: th.backend,
      protocol: "acp",
      archived: Boolean(archivedAt),
      archivedAt,
      title: th.title,
      cwd: th.cwd,
      worktreePath: th.worktreePath,
      model: th.model,
      effort: th.effort,
      sandbox: th.sandbox,
      approvalPolicy: th.approvalPolicy,
      serviceTier: "default",
      computerUse: Boolean(th.computerUse),
      status: pending.length > 0 ? "waiting_approval" : th.status,
      pendingApprovalsCount: pending.length,
      originRun: null,
      updatedAt: th.updatedAt,
    };
  }

  #toThreadDetail(th) {
    return {
      ...this.#toThreadSummary(th),
      cursor: this.#cursor,
      turns: th.turns,
      pendingApprovals: this.#getPendingApprovals(th.threadId),
      approvalHistory: th.approvalHistory,
      touchedFiles: [...th.touchedFiles.values()],
    };
  }

  listThreads({ workspaceUris = [], limit = 30, archived = "active" } = {}) {
    const roots = normalizeWorkspaceUris(workspaceUris);
    let items = [...this.#threads.values()];
    if (roots.length > 0) {
      const inWs = items.filter((th) => {
        const canon = canonicalizeCwd(th.cwd);
        return roots.some((r) => isWithinDir(r, canon));
      });
      const seen = new Set(inWs.map((t) => t.threadId));
      for (const th of items) {
        if (!seen.has(th.threadId) && (th.status === "running" || th.status === "waiting_approval")) {
          inWs.push(th);
        }
      }
      items = inWs;
    }

    const archiveMode = archived === "archived" || archived === "all" ? archived : "active";
    let archivedCount = 0;
    const filtered = [];
    for (const t of items) {
      const isArch = this.#archiveStore.isThreadArchived(t.threadId);
      if (isArch) archivedCount += 1;
      if (archiveMode === "active" && isArch) continue;
      if (archiveMode === "archived" && !isArch) continue;
      filtered.push(t);
    }

    return {
      threads: filtered.slice(0, Math.max(1, Math.min(100, Number(limit) || 30))).map((t) => this.#toThreadSummary(t)),
      archivedCount,
    };
  }

  getThreadDetail(threadId) {
    const th = this.#threads.get(threadId);
    return th ? this.#toThreadDetail(th) : null;
  }

  exportSummary(threadId, { turnId } = {}) {
    const th = this.#threads.get(threadId);
    if (!th) throw Object.assign(new Error(`会话 '${threadId}' 不存在`), { statusCode: 404 });
    const targetTurn = turnId
      ? th.turns.find((t) => t.turnId === turnId)
      : [...th.turns].reverse().find((t) => t.role === "assistant");
    const mdText = (targetTurn?.blocks || [])
      .filter((b) => b.kind === "markdown")
      .map((b) => b.text)
      .join("\n\n")
      .trim();
    const intro = `**[Orch Console · ${th.backend} ACP]** ${th.title}\n- Model: \`${th.model || "default"}\`${th.effort ? ` · Effort: \`${th.effort}\`` : ""}\n- Directory: \`${th.cwd}\``;
    const sections = [
      { key: "shareIntro", markdown: intro },
      ...(mdText ? [{ key: "shareConclusion", markdown: mdText.slice(0, 6000) }] : []),
    ];
    return {
      markdown: sections.map((s) => s.markdown).join("\n\n"),
      sections,
    };
  }

  async shutdown() {
    for (const a of this.#approvals.values()) clearTimeout(a.timer);
    this.#approvals.clear();
    for (const lock of this.#turnLocks.values()) releaseWriterLock(lock.cwd, lock.ownerId);
    this.#turnLocks.clear();
    await Promise.all([...this.#clients.values()].map((e) => e.client.stop().catch(() => {})));
    this.#clients.clear();
  }
}
