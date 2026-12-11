/**
 * Phase 2: Lazy-spawned supervisor for `codex app-server`.
 * Manages interactive Codex threads, streaming turns, interactive approvals,
 * Skill Run -> Codex Thread takeover (`thread/resume`), and writer-lock coordination.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { createIsolatedWorktree } from "../../skills/agy-orch/scripts/runtime/fingerprint.ts";
import { acquireWriterLock, releaseWriterLock } from "../../skills/agy-orch/scripts/runtime/lock.ts";
import { canonicalizeCwd, ensureDir, getStateDir } from "../../skills/agy-orch/scripts/runtime/paths.ts";
import { loadRun } from "../../skills/agy-orch/scripts/runtime/store.ts";
import { ArchiveStore } from "./archive-store.mjs";
import { CodexRpcClient, probeCodexVersion, resolveCodexBinary } from "./codex-rpc.mjs";
import { normalizeWorkspaceUris } from "./run-store.mjs";

const APPROVAL_TTL_MS = 120_000;
const FALLBACK_MODELS = [];

const SANDBOX_OPTIONS = [
  { id: "read-only", label: "read-only (只读)" },
  { id: "workspace-write", label: "workspace-write (可写)" },
  { id: "danger-full-access", label: "danger-full-access (完全访问)" },
];

const APPROVAL_POLICY_OPTIONS = [
  { id: "on-request", label: "on-request (按需审批)" },
  { id: "untrusted", label: "untrusted (严格审批)" },
  { id: "never", label: "never (免审批)" },
];

function normalizeSandboxOut(val) {
  if (!val) return "read-only";
  if (typeof val === "string") {
    if (val === "readOnly" || val === "read-only") return "read-only";
    if (val === "workspaceWrite" || val === "workspace-write") return "workspace-write";
    if (val === "dangerFullAccess" || val === "danger-full-access") return "danger-full-access";
    return val;
  }
  if (typeof val === "object" && typeof val.type === "string") {
    return normalizeSandboxOut(val.type);
  }
  return "read-only";
}

function normalizeSandboxIn(val) {
  if (val === "workspace-write" || val === "workspaceWrite") return "workspace-write";
  if (val === "danger-full-access" || val === "dangerFullAccess") return "danger-full-access";
  return "read-only";
}

function normalizeApprovalPolicy(val) {
  if (val === "never" || val === "on-request" || val === "untrusted") return val;
  return "on-request";
}

function isWithinDir(rootDir, targetDir) {
  if (!rootDir || !targetDir) return false;
  const rel = path.relative(rootDir, targetDir);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

function detectCommandRisk(cmd) {
  const s = String(cmd || "");
  if (/\b(rm\s+-rf|sudo\b|mkfs\b|dd\s+if=|git\s+push\s+--force|git\s+reset\s+--hard)\b/i.test(s)) {
    return "high";
  }
  if (/\b(rm\b|git\s+push\b|curl\b|wget\b|chmod\b|chown\b|kill\b|npm\s+publish\b)\b/i.test(s)) {
    return "elevated";
  }
  return "normal";
}

function getPanelStatePath() {
  const baseDir = process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR?.trim() || getStateDir();
  return path.join(baseDir, "agy-orch-panel-state.json");
}

function extractTextFromUserItem(item) {
  if (!item) return "";
  if (typeof item.text === "string") return item.text;
  if (Array.isArray(item.content)) {
    return item.content
      .map((part) => (typeof part === "string" ? part : typeof part?.text === "string" ? part.text : ""))
      .filter(Boolean)
      .join("\n");
  }
  return "";
}

function buildCodexUserInput(text, attachments) {
  const trimmed = typeof text === "string" ? text.trim() : "";
  const safeAttachments = Array.isArray(attachments)
    ? attachments
        .filter((a) => a && typeof a.path === "string" && a.path.trim())
        .map((a) => ({
          id: typeof a.id === "string" ? a.id : "",
          name: typeof a.name === "string" && a.name.trim() ? a.name.trim() : path.basename(a.path),
          path: a.path.trim(),
          kind: a.kind === "image" ? "image" : "file",
          mimeType: typeof a.mimeType === "string" ? a.mimeType : "",
          size: typeof a.size === "number" ? a.size : 0,
          ...(typeof a.url === "string" && a.url ? { url: a.url } : {}),
        }))
    : [];
  const input = [];
  const fileNotes = [];
  for (const att of safeAttachments) {
    if (att.kind === "image") {
      input.push({ type: "localImage", path: att.path });
    } else {
      input.push({ type: "mention", name: att.name, path: att.path });
      fileNotes.push(`- ${att.name}: ${att.path}`);
    }
  }
  const baseText = trimmed || (safeAttachments.length > 0 ? "请查看附件内容" : "");
  const effectiveText = fileNotes.length > 0
    ? `${baseText}${baseText ? "\n\n" : ""}Attached files:\n${fileNotes.join("\n")}`
    : baseText;
  if (effectiveText) {
    input.unshift({ type: "text", text: effectiveText, text_elements: [] });
  }
  return { trimmed, safeAttachments, input };
}

function mapProtocolItemToBlock(item) {
  if (!item || typeof item !== "object") return null;
  const id = String(item.id || crypto.randomBytes(4).toString("hex"));
  const type = item.type;

  if (type === "reasoning") {
    const summaryArr = Array.isArray(item.summary) ? item.summary : [];
    const contentArr = Array.isArray(item.content) ? item.content : [];
    const summaryText = summaryArr.map((x) => (typeof x === "string" ? x : x?.text || "")).filter(Boolean).join(" ").trim();
    const bodyText =
      typeof item.text === "string"
        ? item.text.trim()
        : contentArr.map((x) => (typeof x === "string" ? x : x?.text || "")).filter(Boolean).join("\n").trim();
    const fullText = bodyText || (summaryText.includes("\n") || summaryText.length > 140 ? summaryText : "");
    return {
      id,
      kind: "reasoning",
      status: item.completedAtMs ? "done" : "streaming",
      durationMs:
        typeof item.startedAtMs === "number" && typeof item.completedAtMs === "number"
          ? Math.max(0, item.completedAtMs - item.startedAtMs)
          : undefined,
      summary: summaryText.slice(0, 140) || bodyText.slice(0, 140) || "思考中…",
      fullText: fullText.slice(0, 24_000),
    };
  }

  if (type === "commandExecution") {
    const exitCode = typeof item.exitCode === "number" ? item.exitCode : null;
    const status =
      item.status === "inProgress"
        ? "running"
        : item.status === "failed" || (exitCode !== null && exitCode !== 0)
          ? "failed"
          : "done";
    return {
      id,
      kind: "command",
      status,
      command: String(item.command || ""),
      cwd: String(item.cwd || ""),
      exitCode,
      durationMs: typeof item.durationMs === "number" ? item.durationMs : undefined,
      output: String(item.aggregatedOutput || item.output || "").slice(-24_000),
    };
  }

  if (type === "fileChange") {
    const changes = Array.isArray(item.changes) ? item.changes : [];
    const first = changes[0] || {};
    const unifiedDiff = changes
      .map((c) => {
        if (typeof c.diff === "string" && c.diff.trim()) return c.diff;
        return `--- ${c.path || "file"}\n+++ ${c.path || "file"} (${c.kind || "modified"})`;
      })
      .join("\n\n");
    const addCount = (unifiedDiff.match(/^\+(?!\+\+)/gm) || []).length;
    const delCount = (unifiedDiff.match(/^-(?!--)/gm) || []).length;
    const kindRaw = String(first.kind || "modified").toLowerCase();
    const changeKind = kindRaw.startsWith("add") ? "A" : kindRaw.startsWith("del") ? "D" : "M";
    return {
      id,
      kind: "file_diff",
      path: String(first.path || (changes.length > 1 ? `${changes.length} files` : "file")),
      changeKind,
      additions: addCount,
      deletions: delCount,
      unifiedDiff: unifiedDiff.slice(0, 48_000),
      files: changes.map((c) => ({
        path: String(c.path || "file"),
        kind: String(c.kind || "M").toLowerCase().startsWith("add")
          ? "A"
          : String(c.kind || "M").toLowerCase().startsWith("del")
            ? "D"
            : "M",
      })),
    };
  }

  if (type === "mcpToolCall" || type === "dynamicToolCall") {
    const status = item.status === "inProgress" ? "running" : item.status === "failed" ? "failed" : "done";
    return {
      id,
      kind: "mcp_tool",
      server: String(item.server || "tool"),
      tool: String(item.tool || item.name || "call"),
      status,
      summary: item.error
        ? String(item.error.message || item.error)
        : item.result
          ? JSON.stringify(item.result).slice(0, 300)
          : status === "running"
            ? "调用中…"
            : "完成",
    };
  }

  if (type === "webSearch") {
    return {
      id,
      kind: "mcp_tool",
      server: "web_search",
      tool: "search",
      status: "done",
      summary: String(item.query || "Web search"),
    };
  }

  if (type === "agentMessage") {
    return {
      id,
      kind: "markdown",
      text: String(item.text || ""),
    };
  }

  return null;
}

export class CodexSupervisor {
  #rpc = null;
  #startPromise = null;
  #generation = 0;
  #status = "idle"; // idle | starting | ready | unavailable | error
  #lastError = null;
  #binaryPath = null;
  #binaryVersion = null;
  #clientVersion = "0.1.0";
  #models = [...FALLBACK_MODELS];
  #modelsLoaded = false;
  #modelsPromise = null;
  #codexDefaults = {
    model: "",
    effort: "",
    sandbox: "read-only",
    approvalPolicy: "on-request",
    serviceTier: "default",
    computerUseConfigured: false,
  };
  #cursor = 1;
  #waiters = new Set();

  // In-memory state
  #threads = new Map(); // threadId -> ThreadState
  #approvals = new Map(); // approvalId -> ApprovalState
  #rpcReqToApprovalId = new Map(); // `${gen}:${rpcId}` -> approvalId
  #originRunToThread = new Map(); // runId -> threadId
  #turnLocks = new Map(); // `${threadId}:${turnId}` -> { cwd, ownerId }
  #persistedMeta = { links: {}, threads: {} };
  #archiveStore;

  constructor({ binaryPath, clientVersion, archiveStore } = {}) {
    this.#archiveStore = archiveStore || new ArchiveStore();
    this.#binaryPath = binaryPath || resolveCodexBinary();
    this.#clientVersion = clientVersion || "0.1.0";
    this.#binaryVersion = this.#binaryPath ? probeCodexVersion(this.#binaryPath) : null;
    if (!this.#binaryPath) {
      this.#status = "unavailable";
      this.#lastError = "未在本机 PATH 或常见安装路径找到 `codex` CLI 可执行文件";
    }
    this.#loadPersistedMeta();
  }

  get cursor() {
    return this.#cursor;
  }

  get hasActiveWork() {
    if (this.#approvals.size > 0) {
      for (const a of this.#approvals.values()) {
        if (a.status === "pending") return true;
      }
    }
    for (const th of this.#threads.values()) {
      if (th.status === "running" || th.status === "waiting_approval") return true;
    }
    return false;
  }

  get linkedThreadsByRunId() {
    return this.#originRunToThread;
  }

  #bumpCursor() {
    this.#cursor += 1;
    for (const waiter of [...this.#waiters]) {
      waiter();
    }
  }

  waitForChange(sinceCursor, waitMs = 0) {
    const cap = Math.max(0, Math.min(15_000, Number(waitMs) || 0));
    if (cap <= 0 || this.#cursor > sinceCursor) {
      return Promise.resolve(this.#cursor);
    }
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

  #loadPersistedMeta() {
    try {
      const p = getPanelStatePath();
      if (!fs.existsSync(p)) return;
      const parsed = JSON.parse(fs.readFileSync(p, "utf8"));
      if (parsed && typeof parsed === "object") {
        this.#persistedMeta = {
          links: parsed.links && typeof parsed.links === "object" ? parsed.links : {},
          threads: parsed.threads && typeof parsed.threads === "object" ? parsed.threads : {},
        };
        for (const [runId, threadId] of Object.entries(this.#persistedMeta.links)) {
          if (typeof threadId === "string") this.#originRunToThread.set(runId, threadId);
        }
      }
    } catch {
      // ignore corrupt panel state
    }
  }

  #savePersistedMeta() {
    try {
      const p = getPanelStatePath();
      ensureDir(path.dirname(p));
      const tmp = `${p}.tmp.${process.pid}.${Date.now()}`;
      fs.writeFileSync(tmp, `${JSON.stringify(this.#persistedMeta, null, 2)}\n`, "utf8");
      fs.renameSync(tmp, p);
    } catch {
      // ignore persistence failure
    }
  }

  getCapabilities() {
    return {
      available: Boolean(this.#binaryPath),
      status: this.#status === "idle" ? (this.#binaryPath ? "ready" : "unavailable") : this.#status,
      binaryPath: this.#binaryPath,
      version: this.#binaryVersion,
      ...(this.#lastError ? { errorMessage: this.#lastError } : {}),
    };
  }

  getModels() {
    return this.#models;
  }

  getDefaults() {
    const defModel =
      this.#models.find((m) => m.id === this.#codexDefaults.model) ||
      this.#models.find((m) => m.isDefault) ||
      this.#models[0];
    const model = this.#codexDefaults.model || defModel?.id || "";
    const effort = this.#codexDefaults.effort || defModel?.defaultEffort || "high";
    return {
      model,
      effort,
      sandbox: this.#codexDefaults.sandbox,
      approvalPolicy: this.#codexDefaults.approvalPolicy,
      serviceTier: this.#codexDefaults.serviceTier || "default",
      computerUseConfigured: this.#codexDefaults.computerUseConfigured,
    };
  }

  getOptionsCatalog() {
    return {
      sandboxes: SANDBOX_OPTIONS,
      approvalPolicies: APPROVAL_POLICY_OPTIONS,
    };
  }

  get modelsLoaded() {
    return this.#modelsLoaded;
  }

  async ensureModelsLoaded({ forceRefresh = false } = {}) {
    if (!this.#binaryPath) return this.#models;
    if (this.#modelsLoaded && !forceRefresh && this.#models.length > 0) {
      return this.#models;
    }
    if (this.#modelsPromise && !forceRefresh) {
      return this.#modelsPromise;
    }
    this.#modelsPromise = (async () => {
      try {
        await this.ensureStarted();
        await this.#refreshModels();
      } catch {
        // leave current models list intact on transient failure
      } finally {
        this.#modelsPromise = null;
      }
      return this.#models;
    })();
    return this.#modelsPromise;
  }

  getSummaryCounts() {
    let pendingApprovalsCount = 0;
    let runningCodexTurnsCount = 0;
    for (const a of this.#approvals.values()) {
      if (a.status === "pending" && !this.#archiveStore.isThreadArchived(a.threadId)) {
        pendingApprovalsCount += 1;
      }
    }
    for (const th of this.#threads.values()) {
      if (this.#archiveStore.isThreadArchived(th.threadId)) continue;
      if (th.status === "running" || th.status === "waiting_approval") {
        runningCodexTurnsCount += 1;
      }
    }
    return { pendingApprovalsCount, runningCodexTurnsCount };
  }

  setThreadArchived(threadId, archived) {
    if (!threadId || typeof threadId !== "string" || threadId.length > 160) {
      throw Object.assign(new Error("Invalid threadId"), { statusCode: 400 });
    }
    const res = this.#archiveStore.setThreadArchived(threadId, Boolean(archived));
    this.#bumpCursor();
    return { ok: true, threadId, ...res };
  }

  async ensureStarted({ retry = false } = {}) {
    if (this.#rpc?.initialized) return this.#rpc;
    if (this.#startPromise && !retry) return this.#startPromise;

    if (!this.#binaryPath) {
      this.#binaryPath = resolveCodexBinary();
      this.#binaryVersion = this.#binaryPath ? probeCodexVersion(this.#binaryPath) : null;
    }
    if (!this.#binaryPath) {
      this.#status = "unavailable";
      this.#lastError = "未在本机 PATH 或常见安装路径找到 `codex` CLI 可执行文件";
      throw Object.assign(new Error(this.#lastError), { statusCode: 503, code: "CODEX_UNAVAILABLE" });
    }

    this.#status = "starting";
    this.#lastError = null;
    this.#bumpCursor();

    this.#startPromise = (async () => {
      this.#generation += 1;
      const client = new CodexRpcClient({
        binaryPath: this.#binaryPath,
        generation: this.#generation,
        clientVersion: this.#clientVersion,
      });

      client.on("notification", (evt) => this.#handleNotification(evt));
      client.on("serverRequest", (req) => this.#handleServerRequest(req));
      client.on("exit", (evt) => this.#handleRpcExit(client, evt));

      try {
        await client.start();
        this.#rpc = client;
        this.#status = "ready";
        this.#lastError = null;
        await this.#refreshModels().catch(() => {});
        this.#bumpCursor();
        return client;
      } catch (err) {
        this.#status = "error";
        this.#lastError = err?.message || String(err);
        await client.stop().catch(() => {});
        this.#bumpCursor();
        throw Object.assign(new Error(`codex app-server 启动失败: ${this.#lastError}`), {
          statusCode: 503,
          code: "APP_SERVER_START_FAILED",
        });
      } finally {
        this.#startPromise = null;
      }
    })();

    return this.#startPromise;
  }

  async #refreshModels() {
    if (!this.#rpc?.initialized) return;
    const [modelsRes, configRes] = await Promise.all([
      this.#rpc.request("model/list", { includeHidden: false }, 10_000).catch(() => null),
      this.#rpc.request("config/read", { includeLayers: false }, 10_000).catch(() => null),
    ]);

    const cfg = configRes?.config && typeof configRes.config === "object" ? configRes.config : null;
    if (cfg) {
      if (typeof cfg.model === "string" && cfg.model.trim()) {
        this.#codexDefaults.model = cfg.model.trim();
      }
      if (typeof cfg.model_reasoning_effort === "string" && cfg.model_reasoning_effort.trim()) {
        this.#codexDefaults.effort = cfg.model_reasoning_effort.trim();
      }
      if (typeof cfg.sandbox_mode === "string" && cfg.sandbox_mode.trim()) {
        this.#codexDefaults.sandbox = normalizeSandboxOut(cfg.sandbox_mode);
      }
      if (typeof cfg.approval_policy === "string" && cfg.approval_policy.trim()) {
        this.#codexDefaults.approvalPolicy = normalizeApprovalPolicy(cfg.approval_policy);
      }
      if (typeof cfg.service_tier === "string" && cfg.service_tier.trim()) {
        this.#codexDefaults.serviceTier = cfg.service_tier.trim();
      }
      this.#codexDefaults.computerUseConfigured = Boolean(cfg.features?.computer_use || cfg.computer_use);
    }

    const items = Array.isArray(modelsRes?.data)
      ? modelsRes.data
      : Array.isArray(modelsRes?.models)
        ? modelsRes.models
        : [];
    if (items.length === 0) return;
    const normalized = [];
    for (const m of items) {
      if (m.hidden === true) continue;
      const id = String(m.id || m.model || "").trim();
      if (!id) continue;
      const effortsRaw = Array.isArray(m.supportedReasoningEfforts)
        ? m.supportedReasoningEfforts
            .map((e) => (typeof e === "string" ? e : e?.reasoningEffort))
            .filter(Boolean)
        : [];
      const efforts = effortsRaw.length ? effortsRaw : ["low", "medium", "high", "xhigh"];
      const defaultEffort =
        typeof m.defaultReasoningEffort === "string" && m.defaultReasoningEffort
          ? m.defaultReasoningEffort
          : efforts.includes("high")
            ? "high"
            : efforts[0];
      const serviceTiers = Array.isArray(m.serviceTiers)
        ? [
            { id: "default", label: "Default" },
            ...m.serviceTiers
              .map((t) => ({
                id: String(t.id || "").trim(),
                label: String(t.name || t.id || "").trim(),
              }))
              .filter((t) => t.id),
          ]
        : [];
      normalized.push({
        id,
        label: String(m.displayName || m.label || id),
        efforts,
        defaultEffort,
        serviceTiers,
        isDefault: Boolean(m.isDefault),
      });
    }
    if (normalized.length > 0) {
      if (!normalized.some((m) => m.isDefault)) normalized[0].isDefault = true;
      this.#models = normalized;
      this.#modelsLoaded = true;
    }
  }

  #handleRpcExit(client, { reason, generation }) {
    if (this.#rpc === client) {
      this.#rpc = null;
      if (this.#status !== "unavailable") {
        this.#status = "error";
        this.#lastError = `codex app-server exited (${reason})`;
      }
    }
    // Fail any pending approvals from this generation
    for (const [id, appr] of this.#approvals.entries()) {
      if (appr.generation === generation && appr.status === "pending") {
        clearTimeout(appr.timer);
        appr.status = "resolved";
        appr.resolvedDecision = "expired";
        this.#rpcReqToApprovalId.delete(`${generation}:${appr.rpcId}`);
        this.#recordApprovalHistory(appr.threadId, appr, "deny");
      }
    }
    // Mark streaming turns as interrupted/error and release locks
    for (const th of this.#threads.values()) {
      if (th.status === "running" || th.status === "waiting_approval") {
        th.status = "error";
        th.activeTurnId = null;
        for (const t of th.turns) {
          if (t.status === "streaming") t.status = "failed";
        }
      }
    }
    for (const [key, lock] of this.#turnLocks.entries()) {
      releaseWriterLock(lock.cwd, lock.ownerId);
      this.#turnLocks.delete(key);
    }
    this.#bumpCursor();
  }

  #ensureThreadState(threadId, defaults = {}) {
    let th = this.#threads.get(threadId);
    if (!th) {
      const persisted = this.#persistedMeta.threads[threadId] || {};
      th = {
        threadId,
        title: defaults.title || persisted.title || "Codex 会话",
        cwd: defaults.cwd || persisted.cwd || process.cwd(),
        worktreePath: defaults.worktreePath ?? persisted.worktreePath ?? null,
        model: defaults.model || persisted.model || this.getDefaults().model,
        effort: defaults.effort || persisted.effort || this.getDefaults().effort,
        sandbox: normalizeSandboxOut(defaults.sandbox || persisted.sandbox || this.#codexDefaults.sandbox),
        approvalPolicy: normalizeApprovalPolicy(defaults.approvalPolicy || persisted.approvalPolicy || this.#codexDefaults.approvalPolicy),
        serviceTier: defaults.serviceTier || persisted.serviceTier || this.#codexDefaults.serviceTier || "default",
        computerUse: defaults.computerUse !== undefined ? Boolean(defaults.computerUse) : Boolean(persisted.computerUse),
        status: "idle",
        activeTurnId: null,
        originRun: defaults.originRun ?? persisted.originRun ?? null,
        turns: [],
        approvalHistory: Array.isArray(persisted.approvalHistory) ? persisted.approvalHistory : [],
        touchedFiles: new Map(),
        updatedAt: defaults.updatedAt || new Date().toISOString(),
        loadedFromServer: false,
      };
      this.#threads.set(threadId, th);
    } else {
      if (defaults.cwd) th.cwd = defaults.cwd;
      if (defaults.model) th.model = defaults.model;
      if (defaults.effort) th.effort = defaults.effort;
      if (defaults.sandbox) th.sandbox = normalizeSandboxOut(defaults.sandbox);
      if (defaults.approvalPolicy) th.approvalPolicy = normalizeApprovalPolicy(defaults.approvalPolicy);
      if (defaults.serviceTier) th.serviceTier = defaults.serviceTier;
      if (defaults.computerUse !== undefined) th.computerUse = Boolean(defaults.computerUse);
      if (defaults.originRun) th.originRun = defaults.originRun;
      if (defaults.title && th.title === "Codex 会话") th.title = defaults.title;
    }
    return th;
  }

  #persistThreadMeta(th) {
    this.#persistedMeta.threads[th.threadId] = {
      title: th.title,
      cwd: th.cwd,
      worktreePath: th.worktreePath,
      model: th.model,
      effort: th.effort,
      sandbox: th.sandbox,
      approvalPolicy: th.approvalPolicy,
      serviceTier: th.serviceTier || "default",
      computerUse: Boolean(th.computerUse),
      originRun: th.originRun,
      approvalHistory: th.approvalHistory.slice(-40),
    };
    if (th.originRun?.runId) {
      this.#persistedMeta.links[th.originRun.runId] = th.threadId;
      this.#originRunToThread.set(th.originRun.runId, th.threadId);
    }
    this.#savePersistedMeta();
  }

  #findOrCreateAssistantTurn(th, turnId) {
    let turn = th.turns.find((t) => t.turnId === turnId && t.role === "assistant");
    if (!turn) {
      turn = {
        turnId,
        role: "assistant",
        status: "streaming",
        createdAt: new Date().toISOString(),
        startedAtMs: Date.now(),
        durationMs: null,
        blocks: [],
      };
      th.turns.push(turn);
    }
    return turn;
  }

  #upsertBlock(turn, block) {
    if (!block) return;
    const idx = turn.blocks.findIndex((b) => b.id === block.id);
    if (idx >= 0) {
      const prev = turn.blocks[idx];
      const merged = { ...prev, ...block };
      if (merged.kind === "reasoning") {
        if (!block.fullText && prev.fullText) merged.fullText = prev.fullText;
        if ((!block.summary || block.summary === "思考中…") && prev.summary && prev.summary !== "思考中…") {
          merged.summary = prev.summary;
        }
      }
      turn.blocks[idx] = merged;
    } else {
      turn.blocks.push(block);
    }
  }

  #recordTouchedFiles(th, block) {
    if (!block || block.kind !== "file_diff") return;
    const files = Array.isArray(block.files) && block.files.length > 0
      ? block.files
      : [{ path: block.path, kind: block.changeKind }];
    for (const f of files) {
      th.touchedFiles.set(f.path, {
        path: f.path,
        status: f.kind || "M",
        additions: block.additions || 0,
        deletions: block.deletions || 0,
      });
    }
  }

  #handleNotification({ method, params }) {
    const threadId = params?.threadId || params?.thread?.id;
    if (!threadId) return;

    if (method === "thread/status/changed") {
      const th = this.#threads.get(threadId);
      if (!th) return;
      const st = params.status;
      if (st?.type === "active") {
        const waiting = Array.isArray(st.activeFlags) && st.activeFlags.includes("waitingOnApproval");
        th.status = waiting ? "waiting_approval" : "running";
      } else if (st?.type === "idle") {
        th.status = "idle";
      } else if (st?.type === "systemError") {
        th.status = "error";
      }
      th.updatedAt = new Date().toISOString();
      this.#bumpCursor();
      return;
    }

    if (method === "turn/started") {
      const th = this.#ensureThreadState(threadId);
      const turnId = params?.turn?.id;
      if (turnId) {
        th.activeTurnId = turnId;
        th.status = "running";
        this.#findOrCreateAssistantTurn(th, turnId);
        th.updatedAt = new Date().toISOString();
        this.#bumpCursor();
      }
      return;
    }

    if (method === "turn/completed") {
      const th = this.#threads.get(threadId);
      if (!th) return;
      const turnObj = params?.turn || {};
      const turnId = turnObj.id || th.activeTurnId;
      if (turnId) {
        const turn = this.#findOrCreateAssistantTurn(th, turnId);
        const st = turnObj.status;
        turn.status = st === "interrupted" ? "interrupted" : st === "failed" ? "failed" : "completed";
        turn.durationMs =
          typeof turnObj.durationMs === "number"
            ? turnObj.durationMs
            : turn.startedAtMs
              ? Math.max(0, Date.now() - turn.startedAtMs)
              : null;
        for (const b of turn.blocks) {
          if (b.kind === "reasoning" && b.status === "streaming") b.status = "done";
          if (b.kind === "command" && b.status === "running") b.status = "done";
          if (b.kind === "mcp_tool" && b.status === "running") b.status = "done";
        }
        if (turnObj.error?.message) {
          this.#upsertBlock(turn, {
            id: `err-${turnId}`,
            kind: "markdown",
            text: `**错误**: ${turnObj.error.message}`,
          });
        }
        const lockKey = `${threadId}:${turnId}`;
        const lock = this.#turnLocks.get(lockKey);
        if (lock) {
          releaseWriterLock(lock.cwd, lock.ownerId);
          this.#turnLocks.delete(lockKey);
        }
      }
      if (th.activeTurnId === turnId) th.activeTurnId = null;
      th.status = turnObj.status === "failed" ? "error" : "idle";
      th.updatedAt = new Date().toISOString();
      this.#bumpCursor();
      return;
    }

    if (method === "item/started" || method === "item/completed") {
      const th = this.#ensureThreadState(threadId);
      const turnId = params?.turnId || th.activeTurnId;
      const item = params?.item;
      if (!turnId || !item) return;

      if (item.type === "userMessage") {
        // Deduplicate against optimistic user message
        const text = extractTextFromUserItem(item);
        const exists = th.turns.some(
          (t) => t.role === "user" && (t.itemId === item.id || (t.userText === text && Date.now() - Date.parse(t.createdAt) < 15_000))
        );
        if (!exists && text) {
          th.turns.push({
            turnId: `user-${item.id || Date.now()}`,
            itemId: item.id,
            role: "user",
            status: "completed",
            createdAt: new Date().toISOString(),
            userText: text,
            blocks: [],
          });
        }
      } else {
        const turn = this.#findOrCreateAssistantTurn(th, turnId);
        const block = mapProtocolItemToBlock(item);
        if (block) {
          if (method === "item/started") {
            if (block.kind === "reasoning") block.status = "streaming";
            if (block.kind === "command" || block.kind === "mcp_tool") block.status = "running";
          } else if (method === "item/completed") {
            if (block.kind === "reasoning") block.status = "done";
            if (block.kind === "command" && block.status === "running") block.status = "done";
            if (block.kind === "mcp_tool" && block.status === "running") block.status = "done";
          }
          this.#upsertBlock(turn, block);
          this.#recordTouchedFiles(th, block);
        }
      }
      th.updatedAt = new Date().toISOString();
      this.#bumpCursor();
      return;
    }

    if (method === "item/agentMessage/delta") {
      const th = this.#threads.get(threadId);
      const turnId = params?.turnId || th?.activeTurnId;
      const itemId = params?.itemId;
      const delta = typeof params?.delta === "string" ? params.delta : "";
      if (!th || !turnId || !itemId || !delta) return;
      const turn = this.#findOrCreateAssistantTurn(th, turnId);
      const existing = turn.blocks.find((b) => b.id === itemId);
      if (existing && existing.kind === "markdown") {
        existing.text += delta;
      } else {
        turn.blocks.push({ id: itemId, kind: "markdown", text: delta });
      }
      th.updatedAt = new Date().toISOString();
      this.#bumpCursor();
      return;
    }

    if (method === "item/reasoning/textDelta" || method === "item/reasoning/summaryTextDelta") {
      const th = this.#threads.get(threadId);
      const turnId = params?.turnId || th?.activeTurnId;
      const itemId = params?.itemId;
      const delta = typeof params?.delta === "string" ? params.delta : "";
      if (!th || !turnId || !itemId || !delta) return;
      const turn = this.#findOrCreateAssistantTurn(th, turnId);
      let existing = turn.blocks.find((b) => b.id === itemId);
      if (!existing) {
        existing = {
          id: itemId,
          kind: "reasoning",
          status: "streaming",
          summary: "",
          fullText: "",
        };
        turn.blocks.push(existing);
      }
      if (method === "item/reasoning/summaryTextDelta") {
        existing._rawSummary = `${existing._rawSummary || ""}${delta}`.slice(0, 24_000);
        existing.summary = existing._rawSummary.slice(0, 140);
        if (!existing._hasBodyDelta && (existing._rawSummary.includes("\n") || existing._rawSummary.length > 140)) {
          existing.fullText = existing._rawSummary;
        }
      } else {
        existing._hasBodyDelta = true;
        existing.fullText = `${existing.fullText || ""}${delta}`.slice(0, 24_000);
        if (!existing.summary || existing.summary === "思考中…") {
          existing.summary = existing.fullText.slice(0, 120);
        }
      }
      th.updatedAt = new Date().toISOString();
      this.#bumpCursor();
      return;
    }

    if (method === "item/commandExecution/outputDelta") {
      const th = this.#threads.get(threadId);
      const turnId = params?.turnId || th?.activeTurnId;
      const itemId = params?.itemId;
      const delta = typeof params?.delta === "string" ? params.delta : "";
      if (!th || !turnId || !itemId || !delta) return;
      const turn = this.#findOrCreateAssistantTurn(th, turnId);
      let existing = turn.blocks.find((b) => b.id === itemId);
      if (!existing) {
        existing = {
          id: itemId,
          kind: "command",
          status: "running",
          command: "",
          cwd: th.cwd,
          exitCode: null,
          output: "",
        };
        turn.blocks.push(existing);
      }
      existing.output = `${existing.output}${delta}`.slice(-24_000);
      th.updatedAt = new Date().toISOString();
      this.#bumpCursor();
      return;
    }

    if (method === "serverRequest/resolved") {
      const reqId = params?.requestId;
      const gen = this.#rpc?.generation ?? this.#generation;
      const approvalId = this.#rpcReqToApprovalId.get(`${gen}:${reqId}`);
      if (approvalId) {
        const appr = this.#approvals.get(approvalId);
        if (appr) {
          clearTimeout(appr.timer);
          appr.status = "resolved";
          this.#rpcReqToApprovalId.delete(`${gen}:${reqId}`);
          const th = this.#threads.get(appr.threadId);
          if (th && th.status === "waiting_approval") {
            const hasMore = this.#getPendingApprovalsForThread(th.threadId).length > 0;
            if (!hasMore) th.status = th.activeTurnId ? "running" : "idle";
          }
          this.#bumpCursor();
        }
      }
    }
  }

  #handleServerRequest({ id: rpcId, method, params, generation }) {
    const threadId = params?.threadId;
    const turnId = params?.turnId || "";
    const approvalId = `appr-${crypto.randomBytes(6).toString("hex")}`;

    let kind = null;
    let title = "需要审批";
    let reason = params?.reason || undefined;
    let riskLevel = "normal";
    let extra = {};

    if (method === "item/commandExecution/requestApproval" || method === "execCommandApproval") {
      kind = "commandExecution";
      const cmd = String(params?.command || (Array.isArray(params?.argv) ? params.argv.join(" ") : ""));
      title = cmd ? `执行命令: ${cmd.slice(0, 80)}` : "请求执行终端命令";
      riskLevel = detectCommandRisk(cmd);
      extra = {
        commandPayload: {
          command: cmd,
          cwd: String(params?.cwd || ""),
          sandbox: this.#threads.get(threadId)?.sandbox || "read-only",
        },
        availableDecisions: Array.isArray(params?.availableDecisions) ? params.availableDecisions : null,
      };
    } else if (method === "item/fileChange/requestApproval" || method === "applyPatchApproval") {
      kind = "fileChange";
      title = "请求修改工作区文件";
      riskLevel = "elevated";
      // Try to enrich from existing file_diff block in the active turn
      const th = threadId ? this.#threads.get(threadId) : null;
      const turn = th?.turns.find((t) => t.turnId === turnId && t.role === "assistant");
      const diffBlock = turn?.blocks.find((b) => b.id === params?.itemId && b.kind === "file_diff");
      extra = {
        fileChangePayload: {
          files: diffBlock
            ? [
                {
                  path: diffBlock.path,
                  kind: diffBlock.changeKind,
                  additions: diffBlock.additions,
                  deletions: diffBlock.deletions,
                  unifiedDiff: diffBlock.unifiedDiff,
                },
              ]
            : [{ path: params?.grantRoot || "(pending file change)", kind: "M", additions: 0, deletions: 0, unifiedDiff: "" }],
        },
      };
    } else if (method === "item/permissions/requestApproval") {
      kind = "permissions";
      title = "请求扩展运行时权限";
      riskLevel = "high";
      const scopes = [];
      const perm = params?.permissions || {};
      if (perm.fileSystem?.write?.length) {
        scopes.push({
          key: "fs_write",
          label: "文件系统写入",
          detail: perm.fileSystem.write.join(", "),
        });
      }
      if (perm.fileSystem?.read?.length) {
        scopes.push({
          key: "fs_read",
          label: "文件系统读取",
          detail: perm.fileSystem.read.join(", "),
        });
      }
      if (perm.network) {
        scopes.push({
          key: "network",
          label: "网络访问",
          detail: JSON.stringify(perm.network),
        });
      }
      if (scopes.length === 0) {
        scopes.push({ key: "custom", label: "附加权限", detail: JSON.stringify(perm).slice(0, 240) });
      }
      extra = {
        permissionsPayload: { scopes },
        rawPermissions: perm,
      };
    } else if (method === "item/tool/requestUserInput") {
      kind = "requestUserInput";
      const questions = Array.isArray(params?.questions) ? params.questions : [];
      const firstQ = questions[0] || {};
      title = firstQ.header || "Codex 需要你的输入";
      extra = {
        userInputPayload: {
          question: firstQ.question || "请确认或补充输入",
          questionId: firstQ.id || "answer",
          isSecret: Boolean(firstQ.isSecret),
          options: Array.isArray(firstQ.options)
            ? firstQ.options.map((o, idx) => ({
                id: String(o.label || idx),
                label: String(o.label || `选项 ${idx + 1}`),
                description: o.description ? String(o.description) : undefined,
              }))
            : undefined,
          allowFreeText: firstQ.isOther !== false,
        },
        rawQuestions: questions,
      };
    } else {
      // Unsupported ServerRequest: safely decline/error so app-server doesn't hang
      try {
        this.#rpc?.respondServerError(rpcId, -32601, `Unsupported server request in agy-orch panel: ${method}`);
      } catch {
        // ignore
      }
      return;
    }

    const appr = {
      approvalId,
      rpcId,
      generation,
      method,
      threadId: threadId || "",
      turnId,
      itemId: params?.itemId || "",
      kind,
      status: "pending",
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + APPROVAL_TTL_MS).toISOString(),
      title,
      reason,
      riskLevel,
      ...extra,
      timer: null,
    };

    appr.timer = setTimeout(() => {
      this.#expireApproval(approvalId);
    }, APPROVAL_TTL_MS);
    if (typeof appr.timer.unref === "function") appr.timer.unref();

    this.#approvals.set(approvalId, appr);
    this.#rpcReqToApprovalId.set(`${generation}:${rpcId}`, approvalId);

    if (threadId) {
      const th = this.#ensureThreadState(threadId);
      th.status = "waiting_approval";
      th.updatedAt = new Date().toISOString();
    }
    this.#bumpCursor();
  }

  #expireApproval(approvalId) {
    const appr = this.#approvals.get(approvalId);
    if (!appr || appr.status !== "pending") return;
    appr.status = "resolved";
    this.#rpcReqToApprovalId.delete(`${appr.generation}:${appr.rpcId}`);
    try {
      if (this.#rpc?.initialized && this.#rpc.generation === appr.generation) {
        if (appr.kind === "commandExecution" || appr.kind === "fileChange") {
          this.#rpc.respondServerRequest(appr.rpcId, { decision: "cancel" });
        } else if (appr.kind === "permissions") {
          this.#rpc.respondServerRequest(appr.rpcId, { permissions: {}, scope: "turn" });
        } else if (appr.kind === "requestUserInput" && appr.threadId && appr.turnId) {
          this.#rpc.request("turn/interrupt", { threadId: appr.threadId, turnId: appr.turnId }, 5000).catch(() => {});
        }
      }
    } catch {
      // ignore
    }
    this.#recordApprovalHistory(appr.threadId, appr, "deny");
    const th = this.#threads.get(appr.threadId);
    if (th && th.status === "waiting_approval") {
      th.status = th.activeTurnId ? "running" : "idle";
    }
    this.#bumpCursor();
  }

  #recordApprovalHistory(threadId, appr, decision) {
    const th = this.#threads.get(threadId);
    if (!th) return null;
    const item = {
      approvalId: appr.approvalId,
      kind: appr.kind,
      title: appr.title,
      decision,
      decidedAt: new Date().toISOString(),
    };
    th.approvalHistory.push(item);
    if (th.approvalHistory.length > 50) th.approvalHistory = th.approvalHistory.slice(-50);
    this.#persistThreadMeta(th);
    return item;
  }

  #getPendingApprovalsForThread(threadId) {
    const list = [];
    for (const appr of this.#approvals.values()) {
      if (appr.status !== "pending") continue;
      if (threadId && appr.threadId !== threadId) continue;
      list.push({
        approvalId: appr.approvalId,
        threadId: appr.threadId,
        turnId: appr.turnId,
        kind: appr.kind,
        status: appr.status,
        createdAt: appr.createdAt,
        title: appr.title,
        reason: appr.reason,
        riskLevel: appr.riskLevel,
        ...(appr.commandPayload ? { commandPayload: appr.commandPayload } : {}),
        ...(appr.fileChangePayload ? { fileChangePayload: appr.fileChangePayload } : {}),
        ...(appr.permissionsPayload ? { permissionsPayload: appr.permissionsPayload } : {}),
        ...(appr.userInputPayload ? { userInputPayload: appr.userInputPayload } : {}),
      });
    }
    return list;
  }

  #toThreadSummary(th) {
    const pending = this.#getPendingApprovalsForThread(th.threadId);
    const archivedAt = this.#archiveStore.getThreadArchivedAt(th.threadId);
    return {
      threadId: th.threadId,
      backend: "codex",
      archived: Boolean(archivedAt),
      archivedAt,
      title: th.title,
      cwd: th.cwd,
      worktreePath: th.worktreePath,
      model: th.model,
      effort: th.effort,
      sandbox: th.sandbox,
      approvalPolicy: th.approvalPolicy,
      serviceTier: th.serviceTier || "default",
      computerUse: Boolean(th.computerUse),
      protocol: "app-server",
      status: pending.length > 0 ? "waiting_approval" : th.status,
      pendingApprovalsCount: pending.length,
      originRun: th.originRun,
      updatedAt: th.updatedAt,
    };
  }

  #toThreadDetail(th) {
    return {
      ...this.#toThreadSummary(th),
      cursor: this.#cursor,
      turns: th.turns.map((t) => ({
        turnId: t.turnId,
        role: t.role,
        ...(t.isSteer ? { isSteer: true } : {}),
        status: t.status,
        createdAt: t.createdAt,
        durationMs: t.durationMs ?? null,
        ...(t.userText !== undefined ? { userText: t.userText } : {}),
        ...(t.attachments?.length ? { attachments: t.attachments } : {}),
        blocks: t.blocks || [],
      })),
      pendingApprovals: this.#getPendingApprovalsForThread(th.threadId),
      approvalHistory: th.approvalHistory,
      touchedFiles: [...th.touchedFiles.values()],
    };
  }

  #hydrateTurnsFromServer(th, serverTurns) {
    if (!Array.isArray(serverTurns) || serverTurns.length === 0) return;
    const hydrated = [];
    for (const st of serverTurns) {
      const items = Array.isArray(st.items) ? st.items : [];
      const assistantBlocks = [];
      for (const item of items) {
        if (item.type === "userMessage") {
          const text = extractTextFromUserItem(item);
          if (text) {
            hydrated.push({
              turnId: `user-${item.id || st.id}`,
              itemId: item.id,
              role: "user",
              status: "completed",
              createdAt: st.startedAt ? new Date(st.startedAt * 1000).toISOString() : th.updatedAt,
              userText: text,
              blocks: [],
            });
          }
        } else {
          const block = mapProtocolItemToBlock(item);
          if (block) {
            if (block.kind === "reasoning") block.status = "done";
            assistantBlocks.push(block);
            this.#recordTouchedFiles(th, block);
          }
        }
      }
      if (assistantBlocks.length > 0 || st.status) {
        hydrated.push({
          turnId: st.id || `turn-${hydrated.length}`,
          role: "assistant",
          status:
            st.status === "inProgress"
              ? "streaming"
              : st.status === "interrupted"
                ? "interrupted"
                : st.status === "failed"
                  ? "failed"
                  : "completed",
          createdAt: st.startedAt ? new Date(st.startedAt * 1000).toISOString() : th.updatedAt,
          durationMs: typeof st.durationMs === "number" ? st.durationMs : null,
          blocks: assistantBlocks,
        });
      }
    }
    if (hydrated.length > 0) {
      th.turns = hydrated;
    }
    th.loadedFromServer = true;
  }

  async listThreads({ workspaceUris = [], limit = 30, syncServer = false, archived = "active" } = {}) {
    const roots = normalizeWorkspaceUris(workspaceUris);
    if (syncServer && this.#binaryPath && !this.#rpc?.initialized) {
      await this.ensureStarted().catch(() => {});
    }
    // Sync recent threads from app-server when running
    if (this.#rpc?.initialized) {
      try {
        const res = await this.#rpc.request("thread/list", { limit: Math.min(50, Number(limit) || 30) }, 10_000);
        const list = Array.isArray(res?.data) ? res.data : [];
        for (const item of list) {
          if (!item?.id) continue;
          const th = this.#ensureThreadState(item.id, {
            title: item.name || item.preview?.slice(0, 60) || undefined,
            cwd: item.cwd || undefined,
            updatedAt: item.updatedAt ? new Date(item.updatedAt * 1000).toISOString() : undefined,
          });
          if (item.cwd) th.cwd = item.cwd;
          if (item.name && th.title === "Codex 会话") th.title = item.name;
        }
      } catch {
        // return in-memory threads on list failure
      }
    }

    let items = [...this.#threads.values()];
    if (roots.length > 0) {
      const inWs = items.filter((th) => {
        const canon = canonicalizeCwd(th.cwd);
        return roots.some((r) => isWithinDir(r, canon));
      });
      // Keep active/taken-over threads visible even if worktree is in state dir
      const seen = new Set(inWs.map((t) => t.threadId));
      for (const th of items) {
        if (!seen.has(th.threadId) && (th.originRun || th.status === "running" || th.status === "waiting_approval")) {
          inWs.push(th);
        }
      }
      items = inWs;
    }

    items.sort((a, b) => {
      const prio = (s) => (s === "waiting_approval" ? 3 : s === "running" ? 2 : 1);
      const dp = prio(b.status) - prio(a.status);
      if (dp !== 0) return dp;
      return b.updatedAt.localeCompare(a.updatedAt);
    });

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
      cursor: String(this.#cursor),
    };
  }

  async createThread({
    cwd,
    useWorktree = false,
    model,
    effort,
    sandbox,
    approvalPolicy,
    serviceTier,
    computerUse = false,
    title,
  } = {}) {
    if (!cwd || typeof cwd !== "string" || !cwd.trim()) {
      throw Object.assign(new Error("cwd is required"), { statusCode: 400 });
    }
    const baseCwd = canonicalizeCwd(cwd.trim());
    if (!fs.existsSync(baseCwd) || !fs.statSync(baseCwd).isDirectory()) {
      throw Object.assign(new Error(`工作目录不存在: ${baseCwd}`), { statusCode: 400 });
    }

    let effectiveCwd = baseCwd;
    let worktreePath = null;
    if (useWorktree) {
      const wtId = `panel-${Date.now()}-${crypto.randomBytes(2).toString("hex")}`;
      const wt = createIsolatedWorktree(baseCwd, wtId);
      if (!wt.ok) {
        throw Object.assign(new Error(`创建隔离 Worktree 失败: ${wt.error}`), { statusCode: 400 });
      }
      worktreePath = wt.worktreePath;
      effectiveCwd = wt.worktreePath;
    }

    const rpc = await this.ensureStarted();
    const defs = this.getDefaults();
    const normSandbox = normalizeSandboxIn(sandbox || defs.sandbox);
    const normPolicy = normalizeApprovalPolicy(approvalPolicy || defs.approvalPolicy);
    const effModel = model || defs.model;
    const explicitEffort = typeof effort === "string" ? effort.trim() : "";
    const effTier = serviceTier && serviceTier !== "default" ? serviceTier : undefined;
    const threadConfig = {};
    if (explicitEffort) threadConfig.model_reasoning_effort = explicitEffort;
    if (computerUse) threadConfig.features = { computer_use: true };
    const params = {
      cwd: effectiveCwd,
      sandbox: normSandbox,
      approvalPolicy: normPolicy,
      ...(effModel ? { model: effModel } : {}),
      ...(effTier ? { serviceTier: effTier } : {}),
      ...(Object.keys(threadConfig).length > 0 ? { config: threadConfig } : {}),
    };

    const res = await rpc.request("thread/start", params, 25_000);
    const threadId = res?.thread?.id;
    if (!threadId) {
      throw Object.assign(new Error("codex app-server 未返回 thread.id"), { statusCode: 502 });
    }

    const th = this.#ensureThreadState(threadId, {
      title: title?.trim() || `${path.basename(baseCwd)} · 新会话`,
      cwd: effectiveCwd,
      worktreePath,
      model: effModel || res.model || defs.model,
      effort: explicitEffort || res.reasoningEffort || defs.effort,
      sandbox: normalizeSandboxOut(res.sandbox || normSandbox),
      approvalPolicy: normalizeApprovalPolicy(res.approvalPolicy || normPolicy),
      serviceTier: serviceTier || res.serviceTier || defs.serviceTier || "default",
      computerUse: Boolean(computerUse),
    });
    th.loadedFromServer = true;
    this.#persistThreadMeta(th);
    this.#bumpCursor();
    return this.#toThreadDetail(th);
  }

  async readRunHistory(run) {
    const rpc = await this.ensureStarted();
    const { thread } = await rpc.request("thread/read", {
      threadId: run.backend_session_id, includeTurns: true,
    }, 20_000);
    if (thread?.id !== run.backend_session_id || !Array.isArray(thread.turns)) {
      throw new Error("Codex thread history is unavailable");
    }
    const entries = [];
    for (const turn of thread.turns) {
      for (const item of turn.items || []) {
        if (item.type === "userMessage") entries.push({ role: "user", text: extractTextFromUserItem(item) });
        if (item.type === "agentMessage") entries.push({ role: "assistant", text: item.text });
      }
    }
    return { threadId: thread.id, entries };
  }

  async resumeFromRun({ runId, sandbox, approvalPolicy } = {}) {
    if (!runId || typeof runId !== "string") {
      throw Object.assign(new Error("runId is required"), { statusCode: 400 });
    }
    const run = loadRun(runId);
    if (!run) {
      throw Object.assign(new Error(`Run '${runId}' 不存在`), { statusCode: 404 });
    }
    if (run.backend !== "codex") {
      throw Object.assign(new Error(`当前仅支持接管 codex 后端任务（该任务后端为 ${run.backend}）`), {
        statusCode: 400,
      });
    }
    if (run.execution_status === "running") {
      throw Object.assign(new Error("该任务仍在运行中，请先等待完成或中止后再接管续聊"), { statusCode: 409 });
    }
    if (!run.backend_session_id) {
      throw Object.assign(new Error("该任务未记录 backend_session_id，无法接管续聊"), { statusCode: 409 });
    }
    const effectiveCwd = canonicalizeCwd(run.effective_cwd);
    if (!fs.statSync(effectiveCwd, { throwIfNoEntry: false })?.isDirectory()) {
      throw Object.assign(new Error(`原任务工作目录/Worktree 已不存在: ${effectiveCwd}`), { statusCode: 409 });
    }

    const rpc = await this.ensureStarted();
    const normSandbox = normalizeSandboxIn(sandbox || run.sandbox || "read-only");
    const normPolicy = normalizeApprovalPolicy(approvalPolicy || "on-request");

    let res;
    try {
      res = await rpc.request(
        "thread/resume",
        {
          threadId: run.backend_session_id,
          cwd: effectiveCwd,
          sandbox: normSandbox,
          approvalPolicy: normPolicy,
        },
        25_000
      );
    } catch (err) {
      const msg = err?.message || String(err);
      if (/no rollout found|not found/i.test(msg)) {
        throw Object.assign(
          new Error(`会话记录不可接续（Codex rollout 不存在或属于不同 CODEX_HOME）: ${msg}`),
          { statusCode: 409, code: "ROLLOUT_UNAVAILABLE" }
        );
      }
      throw Object.assign(new Error(`thread/resume 失败: ${msg}`), { statusCode: 502 });
    }

    const threadId = res?.thread?.id || run.backend_session_id;
    const originRun = {
      runId: run.run_id,
      taskId: run.task_id,
      command: run.command,
      verdict:
        run.parsed_output && "verdict" in run.parsed_output
          ? run.parsed_output.verdict
          : run.execution_status,
      summary:
        run.parsed_output && "summary" in run.parsed_output
          ? String(run.parsed_output.summary).slice(0, 220)
          : run.parsed_output && "text" in run.parsed_output
            ? String(run.parsed_output.text).slice(0, 220)
            : "",
    };

    const th = this.#ensureThreadState(threadId, {
      title: `接管 · ${run.command} (${run.task_id})`,
      cwd: effectiveCwd,
      worktreePath: run.worktree_path,
      model: res.model || run.model || this.#models.find((m) => m.isDefault)?.id || this.#models[0]?.id || "",
      effort: res.reasoningEffort || run.effort || "high",
      sandbox: normalizeSandboxOut(res.sandbox || normSandbox),
      approvalPolicy: normalizeApprovalPolicy(res.approvalPolicy || normPolicy),
      originRun,
    });

    // Hydrate history turns from resumed thread
    if (Array.isArray(res?.thread?.turns) && res.thread.turns.length > 0) {
      this.#hydrateTurnsFromServer(th, res.thread.turns);
    } else {
      try {
        const readRes = await rpc.request("thread/read", { threadId, includeTurns: true }, 12_000);
        if (Array.isArray(readRes?.thread?.turns)) {
          this.#hydrateTurnsFromServer(th, readRes.thread.turns);
        }
      } catch {
        // ignore if turns not yet materialized
      }
    }

    this.#persistThreadMeta(th);
    this.#bumpCursor();
    return this.#toThreadDetail(th);
  }

  async getThreadDetail(threadId) {
    if (!threadId || typeof threadId !== "string") return null;
    let th = this.#threads.get(threadId);
    if (!th && this.#rpc?.initialized) {
      try {
        const res = await this.#rpc.request("thread/read", { threadId, includeTurns: true }, 12_000);
        if (res?.thread?.id) {
          th = this.#ensureThreadState(res.thread.id, {
            title: res.thread.name || undefined,
            cwd: res.thread.cwd || undefined,
          });
          this.#hydrateTurnsFromServer(th, res.thread.turns || []);
        }
      } catch {
        return null;
      }
    }
    if (!th) return null;
    if (!th.loadedFromServer && this.#rpc?.initialized) {
      try {
        const res = await this.#rpc.request("thread/read", { threadId, includeTurns: true }, 12_000);
        if (Array.isArray(res?.thread?.turns)) {
          this.#hydrateTurnsFromServer(th, res.thread.turns);
        }
      } catch {
        th.loadedFromServer = true;
      }
    }
    return this.#toThreadDetail(th);
  }

  async startTurn(threadId, { text, attachments = [], model, effort, sandbox, approvalPolicy, serviceTier, computerUse } = {}) {
    const { trimmed, safeAttachments, input } = buildCodexUserInput(text, attachments);
    if (!trimmed && safeAttachments.length === 0) {
      throw Object.assign(new Error("消息内容或附件不能为空"), { statusCode: 400 });
    }
    const th = this.#threads.get(threadId);
    if (!th) {
      throw Object.assign(new Error(`会话 '${threadId}' 不存在`), { statusCode: 404 });
    }
    if (th.status === "running" || th.status === "waiting_approval") {
      throw Object.assign(new Error("当前会话有正在进行的 Turn，请使用 Steer 插话或先急停"), {
        statusCode: 409,
        code: "TURN_IN_PROGRESS",
      });
    }

    const rpc = await this.ensureStarted();
    const nextSandbox = sandbox ? normalizeSandboxIn(sandbox) : th.sandbox;
    const nextPolicy = approvalPolicy ? normalizeApprovalPolicy(approvalPolicy) : th.approvalPolicy;
    const nextModel = model || th.model;
    const nextEffort = effort || th.effort;
    const nextServiceTier = serviceTier || th.serviceTier || "default";
    const nextComputerUse = computerUse !== undefined ? Boolean(computerUse) : Boolean(th.computerUse);

    // Acquire agy-orch writer lock if writing to workspace
    let lockOwnerId = null;
    if (nextSandbox !== "read-only") {
      lockOwnerId = `panel-turn-${crypto.randomBytes(4).toString("hex")}`;
      const lockRes = acquireWriterLock(th.cwd, lockOwnerId, th.threadId, process.pid, null);
      if (!lockRes.acquired) {
        throw Object.assign(
          new Error(
            `工作区写锁被占用（持有者: ${lockRes.existing.run_id}），请等待该任务结束或勾选「独立 Worktree」新建会话`
          ),
          { statusCode: 409, code: "WRITER_LOCK_HELD", holder: lockRes.existing }
        );
      }
    }

    // Update thread title from first user message if still default
    if (th.turns.length === 0 && (th.title === "Codex 会话" || th.title.endsWith("· 新会话"))) {
      th.title = (trimmed || safeAttachments[0]?.name || th.title).split("\n")[0].slice(0, 48);
    }

    const optimisticUserTurn = {
      turnId: `user-${Date.now()}-${crypto.randomBytes(2).toString("hex")}`,
      role: "user",
      status: "completed",
      createdAt: new Date().toISOString(),
      userText: trimmed,
      ...(safeAttachments.length > 0 ? { attachments: safeAttachments } : {}),
      blocks: [],
    };
    th.turns.push(optimisticUserTurn);
    th.model = nextModel;
    th.effort = nextEffort;
    th.approvalPolicy = nextPolicy;
    th.serviceTier = nextServiceTier;
    th.computerUse = nextComputerUse;
    th.status = "running";
    th.updatedAt = new Date().toISOString();
    this.#persistThreadMeta(th);
    this.#bumpCursor();

    try {
      const params = {
        threadId,
        input,
        ...(nextSandbox !== th.sandbox ? { sandboxPolicy: {
          type: { "read-only": "readOnly", "workspace-write": "workspaceWrite", "danger-full-access": "dangerFullAccess" }[nextSandbox],
        } } : {}),
        ...(nextModel ? { model: nextModel } : {}),
        ...(nextEffort ? { effort: nextEffort } : {}),
        ...(nextServiceTier && nextServiceTier !== "default" ? { serviceTier: nextServiceTier } : {}),
        approvalPolicy: nextPolicy,
      };
      const res = await rpc.request("turn/start", params, 30_000);
      th.sandbox = nextSandbox;
      this.#persistThreadMeta(th);
      const turnId = res?.turn?.id;
      if (turnId && this.#findOrCreateAssistantTurn(th, turnId).status === "streaming") {
        th.activeTurnId = turnId;
        if (lockOwnerId) {
          this.#turnLocks.set(`${threadId}:${turnId}`, { cwd: th.cwd, ownerId: lockOwnerId });
        }
      } else if (lockOwnerId) {
        releaseWriterLock(th.cwd, lockOwnerId);
      }
      this.#bumpCursor();
      return { turnId: turnId || "", thread: this.#toThreadDetail(th) };
    } catch (err) {
      if (lockOwnerId) releaseWriterLock(th.cwd, lockOwnerId);
      th.status = "error";
      th.activeTurnId = null;
      this.#bumpCursor();
      throw Object.assign(new Error(`turn/start 失败: ${err?.message || String(err)}`), { statusCode: 502 });
    }
  }

  async steerTurn(threadId, { text, attachments = [] } = {}) {
    const { trimmed, safeAttachments, input } = buildCodexUserInput(text, attachments);
    if (!trimmed && safeAttachments.length === 0) {
      throw Object.assign(new Error("插话内容或附件不能为空"), { statusCode: 400 });
    }
    const th = this.#threads.get(threadId);
    if (!th || !th.activeTurnId) {
      throw Object.assign(new Error("当前没有运行中的 Turn，无法插话"), { statusCode: 409 });
    }
    const rpc = await this.ensureStarted();
    const expectedTurnId = th.activeTurnId;
    const res = await rpc.request(
      "turn/steer",
      {
        threadId,
        expectedTurnId,
        input,
      },
      15_000
    );

    th.turns.push({
      turnId: `steer-${Date.now()}-${crypto.randomBytes(2).toString("hex")}`,
      role: "user",
      isSteer: true,
      status: "completed",
      createdAt: new Date().toISOString(),
      userText: trimmed,
      ...(safeAttachments.length > 0 ? { attachments: safeAttachments } : {}),
      blocks: [],
    });
    th.updatedAt = new Date().toISOString();
    this.#bumpCursor();
    return { ok: true, turnId: res?.turnId || expectedTurnId };
  }

  async interruptTurn(threadId) {
    const th = this.#threads.get(threadId);
    if (!th) {
      throw Object.assign(new Error(`会话 '${threadId}' 不存在`), { statusCode: 404 });
    }
    if (!th.activeTurnId) {
      return { ok: true };
    }
    const rpc = await this.ensureStarted();
    const turnId = th.activeTurnId;
    try {
      await rpc.request("turn/interrupt", { threadId, turnId }, 10_000);
    } catch (err) {
      if (!/no active turn/i.test(String(err?.message || ""))) {
        throw Object.assign(new Error(`turn/interrupt 失败: ${err?.message || String(err)}`), { statusCode: 502 });
      }
    }
    this.#bumpCursor();
    return { ok: true };
  }

  async respondApproval(threadId, approvalId, { decision, reason, answerText, selectedOptionId } = {}) {
    const appr = this.#approvals.get(approvalId);
    if (!appr || appr.threadId !== threadId) {
      throw Object.assign(new Error("审批项不存在"), { statusCode: 404, code: "APPROVAL_NOT_FOUND" });
    }
    if (appr.status !== "pending") {
      throw Object.assign(new Error("该审批项已处理或已过期"), { statusCode: 409, code: "APPROVAL_EXPIRED" });
    }
    if (!this.#rpc?.initialized || this.#rpc.generation !== appr.generation) {
      appr.status = "resolved";
      clearTimeout(appr.timer);
      throw Object.assign(new Error("Codex 连接已重启，该审批项已失效"), { statusCode: 409, code: "APPROVAL_EXPIRED" });
    }

    clearTimeout(appr.timer);
    appr.status = "resolved";
    this.#rpcReqToApprovalId.delete(`${appr.generation}:${appr.rpcId}`);

    let historyDecision = "deny";

    if (appr.kind === "commandExecution" || appr.kind === "fileChange") {
      const allowed = Array.isArray(appr.availableDecisions) ? appr.availableDecisions : null;
      let wireDecision = "cancel";
      if (decision === "allow") {
        wireDecision = "accept";
        historyDecision = "allow";
      } else if (decision === "allow_session") {
        wireDecision =
          !allowed || allowed.includes("acceptForSession") ? "acceptForSession" : "accept";
        historyDecision = "allow_session";
      } else {
        wireDecision = !allowed || allowed.includes("decline") ? "decline" : "cancel";
        historyDecision = "deny";
      }
      this.#rpc.respondServerRequest(appr.rpcId, { decision: wireDecision });
    } else if (appr.kind === "permissions") {
      const granted = decision === "allow" || decision === "allow_session";
      historyDecision = granted ? "allow" : "deny";
      this.#rpc.respondServerRequest(appr.rpcId, {
        permissions: granted ? (appr.rawPermissions || {}) : {},
        scope: "turn",
      });
    } else if (appr.kind === "requestUserInput") {
      if (decision === "deny") {
        historyDecision = "deny";
        if (appr.threadId && appr.turnId) {
          this.#rpc.request("turn/interrupt", { threadId: appr.threadId, turnId: appr.turnId }, 5000).catch(() => {});
        }
      } else {
        historyDecision = "answered";
        const qId = appr.userInputPayload?.questionId || "answer";
        const val = String(answerText ?? selectedOptionId ?? "").trim();
        this.#rpc.respondServerRequest(appr.rpcId, {
          answers: { [qId]: { answers: val ? [val] : [] } },
        });
      }
    }

    const historyItem = this.#recordApprovalHistory(threadId, appr, historyDecision);
    const th = this.#threads.get(threadId);
    if (th) {
      const remaining = this.#getPendingApprovalsForThread(threadId).length;
      th.status = remaining > 0 ? "waiting_approval" : th.activeTurnId ? "running" : "idle";
      // If user supplied a denial reason, optionally steer Codex if still active
      if (decision === "deny" && typeof reason === "string" && reason.trim() && th.activeTurnId) {
        this.steerTurn(threadId, { text: `拒绝了上述操作，原因：${reason.trim()}` }).catch(() => {});
      }
      th.updatedAt = new Date().toISOString();
    }
    this.#bumpCursor();
    return { ok: true, approvalHistoryItem: historyItem };
  }

  exportSummary(threadId, { turnId, includeDiffStats = true } = {}) {
    const th = this.#threads.get(threadId);
    if (!th) {
      throw Object.assign(new Error(`会话 '${threadId}' 不存在`), { statusCode: 404 });
    }
    const targetTurn = turnId
      ? th.turns.find((t) => t.turnId === turnId && t.role === "assistant")
      : [...th.turns].reverse().find((t) => t.role === "assistant");

    const mdBlocks = (targetTurn?.blocks || []).filter((b) => b.kind === "markdown").map((b) => b.text).join("\n\n").trim();
    const cmdBlocks = (targetTurn?.blocks || []).filter((b) => b.kind === "command");
    const sections = [{key: "shareIntro", markdown: `[Codex / agy-orch 回传] **${th.title}**`}];
    const lines = [
      `- **目录**: \`${th.cwd}\`${th.worktreePath ? " (Worktree)" : ""}`,
      `- **配置**: \`${th.model}\` · effort \`${th.effort}\` · sandbox \`${th.sandbox}\``,
    ];
    if (th.originRun) {
      lines.push(`- **来源任务**: \`${th.originRun.runId}\` (${th.originRun.command})`);
    }
    sections.push({key:"shareContext", markdown:lines.join("\n")});
    if (mdBlocks) {
      sections.push({key:"shareConclusion", markdown:`### 核心结论\n${mdBlocks.slice(0,6000)}`});
    }
    if (includeDiffStats && th.touchedFiles.size > 0) {
      const files = ["### 改动文件"];
      for (const f of th.touchedFiles.values()) {
        files.push(`- \`${f.status}\` \`${f.path}\` (+${f.additions} / -${f.deletions})`);
      }
      sections.push({key:"shareFiles", markdown:files.join("\n")});
    }
    if (cmdBlocks.length > 0) {
      const commands = ["### 命令验证"];
      for (const c of cmdBlocks.slice(-5)) {
        commands.push(`- \`${c.command}\` → exit \`${c.exitCode ?? "?"}\``);
      }
      sections.push({key:"shareCommands",markdown:commands.join("\n")});
    }
    return {sections, markdown:sections.map(s=>s.markdown).join("\n\n")};
  }

  async shutdown() {
    for (const appr of this.#approvals.values()) {
      clearTimeout(appr.timer);
    }
    this.#approvals.clear();
    for (const [key, lock] of this.#turnLocks.entries()) {
      releaseWriterLock(lock.cwd, lock.ownerId);
      this.#turnLocks.delete(key);
    }
    if (this.#rpc) {
      await this.#rpc.stop().catch(() => {});
      this.#rpc = null;
    }
  }
}
