/**
 * Unified HTTP API router for agy-orch Antigravity Sidecar Panel (Phase 1 + Phase 2 + Hot-Update).
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { getStateDir } from "../../skills/agy-orch/scripts/runtime/paths.ts";

const execFileAsync = promisify(execFile);
const MAX_BODY_BYTES = 2 * 1024 * 1024;

function constantTimeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(Object.assign(new Error("Request body exceeds 2 MiB limit"), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (chunks.length === 0) return resolve({});
      const raw = Buffer.concat(chunks).toString("utf8").trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error("Invalid JSON request body"), { statusCode: 400 }));
      }
    });
    req.on("error", reject);
  });
}

async function execAgentApi(args, { projectId } = {}) {
  const env = { ...process.env };
  if (projectId) env.ANTIGRAVITY_PROJECT_ID = projectId;
  const exe = process.env.ANTIGRAVITY_AGENTAPI_EXE;
  const file = exe || "agentapi";
  const execArgs = exe ? ["agentapi", ...args] : args;
  const { stdout } = await execFileAsync(file, execArgs, {
    encoding: "utf8",
    env,
    timeout: 15_000,
    maxBuffer: 2 * 1024 * 1024,
  });
  return stdout.trim() ? JSON.parse(stdout) : {};
}

async function inspectGitUpdateStatus(pluginRoot, { fetchRemote = false } = {}) {
  let realRoot = pluginRoot;
  try {
    realRoot = fs.realpathSync(pluginRoot);
  } catch {
    // keep pluginRoot
  }
  const hasGit = fs.existsSync(path.join(realRoot, ".git"));
  if (!hasGit) {
    return {
      isGitRepo: false,
      pluginRoot: realRoot,
      branch: null,
      localHead: null,
      remoteHead: null,
      behindCount: 0,
      aheadCount: 0,
      dirty: false,
      hasRemoteUpdate: false,
      checkedAt: new Date().toISOString(),
    };
  }

  const runGit = async (args, timeout = 8000) => {
    const { stdout } = await execFileAsync("git", args, {
      cwd: realRoot,
      timeout,
      maxBuffer: 1024 * 1024,
    });
    return String(stdout || "").trim();
  };

  const branch = await runGit(["rev-parse", "--abbrev-ref", "HEAD"]).catch(() => null);
  const localHead = await runGit(["rev-parse", "--short", "HEAD"]).catch(() => null);
  const statusOut = await runGit(["status", "--porcelain"]).catch(() => "");
  const dirty = statusOut.length > 0;

  // Dynamically resolve tracking upstream (e.g. origin/main or upstream/dev)
  const upstreamRef = await runGit(["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]).catch(() => "");
  let remoteName = "";
  let remoteBranch = "";
  if (upstreamRef && upstreamRef.includes("/")) {
    const slashIdx = upstreamRef.indexOf("/");
    remoteName = upstreamRef.slice(0, slashIdx);
    remoteBranch = upstreamRef.slice(slashIdx + 1);
  } else {
    const remotes = (await runGit(["remote"]).catch(() => "")).split("\n").map((s) => s.trim()).filter(Boolean);
    if (remotes.length > 0 && branch && branch !== "HEAD") {
      remoteName = remotes[0];
      remoteBranch = branch;
    }
  }

  let fetchError = null;
  if (fetchRemote && remoteName) {
    try {
      await runGit(["fetch", "--quiet", remoteName], 15_000);
    } catch (err) {
      fetchError = err?.message || "git fetch failed";
    }
  }

  const targetRemoteRef = upstreamRef || (remoteName && remoteBranch ? `${remoteName}/${remoteBranch}` : "");
  let remoteHead = null;
  let behindCount = 0;
  let aheadCount = 0;
  if (targetRemoteRef) {
    remoteHead = await runGit(["rev-parse", "--short", targetRemoteRef]).catch(() => null);
    if (remoteHead) {
      const counts = await runGit(["rev-list", "--left-right", "--count", `HEAD...${targetRemoteRef}`]).catch(() => "");
      const [aheadStr, behindStr] = counts.split(/\s+/);
      aheadCount = Number(aheadStr) || 0;
      behindCount = Number(behindStr) || 0;
    }
  }

  return {
    isGitRepo: true,
    pluginRoot: realRoot,
    branch,
    remoteName: remoteName || null,
    remoteBranch: remoteBranch || null,
    upstreamRef: targetRemoteRef || null,
    localHead,
    remoteHead,
    behindCount,
    aheadCount,
    dirty,
    hasRemoteUpdate: behindCount > 0,
    ...(fetchError ? { fetchError } : {}),
    checkedAt: new Date().toISOString(),
  };
}

export function createApiHandler({
  runStore,
  codexSupervisor,
  token = "",
  sidecarVersion = "0.1.0",
  defaultConversationId = "",
  isStandalone = false,
  bootId = "",
  startedAt = new Date().toISOString(),
  pluginRoot = "",
  getAssetVersion = () => "",
  requestHotReload = null,
}) {
  function validateToken(req, url) {
    if (!token) return true;
    const headerToken = req.headers["x-sidecar-token"];
    if (typeof headerToken === "string") {
      return constantTimeEqual(headerToken, token);
    }
    const qTok = url.searchParams.get("token");
    if (typeof qTok === "string") {
      return constantTimeEqual(qTok, token);
    }
    // Match official SidecarApp (sidecar_sdk/index.mjs): non-GET strictly requires token;
    // loopback GET requests from plugin:// / SafeContentFrame may omit custom headers.
    if (req.method === "GET" && !url.pathname.startsWith("/_sidecar/")) {
      return true;
    }
    return false;
  }

  return async function handleApiRequest(req, res, url) {
    if (!validateToken(req, url)) {
      sendJson(res, 401, { error: "unauthorized", code: "UNAUTHORIZED" });
      return true;
    }

    const method = req.method || "GET";
    const pathname = url.pathname;

    try {
      // --- Official Sidecar SDK Agent API bridges (async, non-blocking) ---
      if (pathname === "/_sidecar/send-message" && method === "POST") {
        const data = await readJsonBody(req);
        if (isStandalone) {
          sendJson(res, 200, { ok: true, standalone: true, delivered: false });
          return true;
        }
        const args = ["send-message"];
        if (data.title) args.push("--title", String(data.title));
        args.push(String(data.conversationId || defaultConversationId || ""), String(data.message || ""));
        const out = await execAgentApi(args, { projectId: data.projectId });
        sendJson(res, 200, out);
        return true;
      }
      if (pathname === "/_sidecar/new-conversation" && method === "POST") {
        const data = await readJsonBody(req);
        if (isStandalone) {
          sendJson(res, 200, { ok: true, standalone: true });
          return true;
        }
        const out = await execAgentApi(
          ["new-conversation", "--model", String(data.model || "flash"), String(data.message || "")],
          { projectId: data.projectId }
        );
        sendJson(res, 200, out);
        return true;
      }
      if (pathname === "/_sidecar/get-conversation-metadata" && method === "POST") {
        const data = await readJsonBody(req);
        if (isStandalone) {
          sendJson(res, 200, { response: { conversationMetadata: { metadata: { projectId: "" } } } });
          return true;
        }
        const out = await execAgentApi(["get-conversation-metadata", String(data.conversationId || "")]);
        sendJson(res, 200, out);
        return true;
      }

      // --- System, Capabilities & Hot-Update ---
      if (pathname === "/api/health" && method === "GET") {
        sendJson(res, 200, {
          ok: true,
          sidecarVersion,
          bootId,
          startedAt,
          pid: process.pid,
          assetVersion: getAssetVersion(),
          standalone: isStandalone,
          nodeVersion: process.version,
          pluginRoot,
          stateDir: getStateDir(),
          hasActiveWork: codexSupervisor.hasActiveWork,
          codexAppServer: codexSupervisor.getCapabilities(),
        });
        return true;
      }

      if (pathname === "/api/system/update-status" && method === "GET") {
        const fetchRemote = url.searchParams.get("fetch") === "1" || url.searchParams.get("fetch") === "true";
        const git = await inspectGitUpdateStatus(pluginRoot, { fetchRemote });
        sendJson(res, 200, {
          sidecarVersion,
          bootId,
          startedAt,
          pid: process.pid,
          assetVersion: getAssetVersion(),
          stateDir: getStateDir(),
          hasActiveWork: codexSupervisor.hasActiveWork,
          canHotReload: typeof requestHotReload === "function" && !isStandalone,
          git,
        });
        return true;
      }

      if (pathname === "/api/system/hot-reload" && method === "POST") {
        const body = await readJsonBody(req);
        const force = Boolean(body?.force);
        if (codexSupervisor.hasActiveWork && !force) {
          sendJson(res, 409, {
            error: "当前有活跃的 Codex 对话或待审批操作，请结束后再热重载，或勾选强制热重载。",
            code: "ACTIVE_WORK_IN_PROGRESS",
          });
          return true;
        }
        if (typeof requestHotReload !== "function" || isStandalone) {
          sendJson(res, 200, {
            ok: true,
            restarting: false,
            mode: "frontend-refresh-only",
            assetVersion: getAssetVersion(),
          });
          return true;
        }
        sendJson(res, 200, {
          ok: true,
          restarting: true,
          previousBootId: bootId,
          message: "正在原地热重启 Sidecar 后端，无需重启 Antigravity 客户端…",
        });
        setTimeout(() => {
          requestHotReload({ force });
        }, 120);
        return true;
      }

      if (pathname === "/api/system/hot-update" && method === "POST") {
        const body = await readJsonBody(req);
        const force = Boolean(body?.force);
        if (codexSupervisor.hasActiveWork && !force) {
          sendJson(res, 409, {
            error: "当前有活跃的 Codex 对话或待审批操作，请先结束再执行热更新。",
            code: "ACTIVE_WORK_IN_PROGRESS",
          });
          return true;
        }
        const statusBefore = await inspectGitUpdateStatus(pluginRoot, { fetchRemote: true });
        if (!statusBefore.isGitRepo) {
          sendJson(res, 400, {
            error: "当前插件目录不是 Git 仓库，无法自动拉取上游更新；如需应用本地改动请点击「热重载」。",
            code: "NOT_GIT_REPO",
          });
          return true;
        }
        if (statusBefore.fetchError) {
          sendJson(res, 502, {
            error: `拉取远端更新失败：${statusBefore.fetchError}`,
            code: "FETCH_FAILED",
          });
          return true;
        }
        let pulled = false;
        let pullOutput = "";
        if (statusBefore.hasRemoteUpdate) {
          if (statusBefore.dirty) {
            sendJson(res, 409, {
              error: "检测到本地工作区有未提交改动，已中止自动 pull 以避免覆盖你的修改。可先提交/暂存后再热更新，或仅点击「热重载」。",
              code: "DIRTY_WORKTREE",
              git: statusBefore,
            });
            return true;
          }
          try {
            const pullRemote = statusBefore.remoteName;
            const pullBranch = statusBefore.remoteBranch || statusBefore.branch;
            if (!pullRemote || !pullBranch) {
              throw new Error("未配置可拉取的上游跟踪分支");
            }
            const { stdout } = await execFileAsync("git", ["pull", "--ff-only", pullRemote, pullBranch], {
              cwd: statusBefore.pluginRoot,
              timeout: 20_000,
              maxBuffer: 1024 * 1024,
            });
            pulled = true;
            pullOutput = String(stdout || "").trim();
          } catch (err) {
            sendJson(res, 500, {
              error: `git pull --ff-only 失败：${err?.message || String(err)}`,
              code: "PULL_FAILED",
            });
            return true;
          }
        }

        const statusAfter = await inspectGitUpdateStatus(pluginRoot, { fetchRemote: false });
        const willRestart = typeof requestHotReload === "function" && !isStandalone;
        sendJson(res, 200, {
          ok: true,
          pulled,
          pullOutput,
          restarting: willRestart,
          previousBootId: bootId,
          git: statusAfter,
          message: pulled
            ? "已拉取最新版本，正在零重启热重载 Sidecar…"
            : "已是最新版本，正在热重载当前代码…",
        });
        if (willRestart) {
          setTimeout(() => {
            requestHotReload({ force: true });
          }, 150);
        }
        return true;
      }

      if (pathname === "/api/capabilities" && method === "GET") {
        const refreshModels = url.searchParams.get("refreshModels") === "1" || url.searchParams.get("refreshModels") === "true";
        if (codexSupervisor.getCapabilities().available && (!codexSupervisor.modelsLoaded || refreshModels)) {
          // Wait briefly for live model/list so the very first UI render has real Codex models
          await Promise.race([
            codexSupervisor.ensureModelsLoaded({ forceRefresh: refreshModels }),
            new Promise((r) => setTimeout(r, 3500)),
          ]);
        }
        const defaults = codexSupervisor.getDefaults();
        sendJson(res, 200, {
          sidecarVersion,
          bootId,
          assetVersion: getAssetVersion(),
          codexAppServer: codexSupervisor.getCapabilities(),
          models: codexSupervisor.getModels(),
          modelsLoaded: codexSupervisor.modelsLoaded,
          defaults,
          options: codexSupervisor.getOptionsCatalog(),
          backends: runStore.listBackends(),
          computerUse: {
            enabled: false,
            configuredInCodex: Boolean(defaults.computerUseConfigured),
            permissions: {
              screenRecording: "unknown",
              accessibility: "unknown",
            },
          },
        });
        return true;
      }

      if (pathname === "/api/codex/models" && method === "GET") {
        const forceRefresh = url.searchParams.get("refresh") === "1" || url.searchParams.get("refresh") === "true";
        const models = await codexSupervisor.ensureModelsLoaded({ forceRefresh });
        sendJson(res, 200, {
          models,
          modelsLoaded: codexSupervisor.modelsLoaded,
          defaults: codexSupervisor.getDefaults(),
          options: codexSupervisor.getOptionsCatalog(),
          codexAppServer: codexSupervisor.getCapabilities(),
        });
        return true;
      }

      if (pathname === "/api/codex/retry" && method === "POST") {
        await codexSupervisor.ensureStarted({ retry: true });
        sendJson(res, 200, {
          ok: true,
          codexAppServer: codexSupervisor.getCapabilities(),
          models: codexSupervisor.getModels(),
        });
        return true;
      }

      if (pathname === "/api/summary" && method === "GET") {
        const conversationId = url.searchParams.get("conversationId") || defaultConversationId || "";
        const workspaceUris = url.searchParams.get("workspaceUris") || "";
        const sinceCursor = url.searchParams.get("sinceCursor") || "";
        const waitMs = Math.min(12_000, Math.max(0, Number(url.searchParams.get("waitMs")) || 0));

        const buildSummary = () => {
          const runSummary = runStore.getSummaryCounts({
            conversationId,
            workspaceUris,
            linkedThreadsByRunId: codexSupervisor.linkedThreadsByRunId,
          });
          const codexSummary = codexSupervisor.getSummaryCounts();
          return {
            pendingApprovalsCount: codexSummary.pendingApprovalsCount,
            runningSkillRunsCount: runSummary.runningSkillRunsCount,
            runningCodexTurnsCount: codexSummary.runningCodexTurnsCount,
            unresolvedBlockingFindingsCount: runSummary.unresolvedBlockingFindingsCount,
            staleReviewsCount: runSummary.staleReviewsCount,
            cursor: `${runSummary.runsCursor}:${codexSupervisor.cursor}`,
            bootId,
            assetVersion: getAssetVersion(),
          };
        };

        let summary = buildSummary();
        if (waitMs > 0 && sinceCursor && summary.cursor === sinceCursor) {
          const prevCodexCursor = codexSupervisor.cursor;
          await codexSupervisor.waitForChange(prevCodexCursor, Math.min(waitMs, 4000));
          summary = buildSummary();
        }
        sendJson(res, 200, summary);
        return true;
      }

      // --- Phase 3 Reserved Frame Route ---
      if (pathname === "/api/frame" && method === "GET") {
        sendJson(res, 404, {
          error: "Computer Use frame serving is disabled in Phase 1-2",
          code: "COMPUTER_USE_DISABLED",
        });
        return true;
      }

      // --- Phase 1: Skill Runs ---
      if (pathname === "/api/runs" && method === "GET") {
        const scope = url.searchParams.get("scope") || "workspace";
        const conversationId = url.searchParams.get("conversationId") || defaultConversationId || "";
        const workspaceUris = url.searchParams.get("workspaceUris") || "";
        const command = url.searchParams.get("command") || "";
        const status = url.searchParams.get("status") || "";
        const limit = Number(url.searchParams.get("limit")) || 50;
        const result = runStore.listRuns({
          scope,
          conversationId,
          workspaceUris,
          command,
          status,
          limit,
          linkedThreadsByRunId: codexSupervisor.linkedThreadsByRunId,
        });
        sendJson(res, 200, result);
        return true;
      }

      const runMatch = /^\/api\/runs\/([^/]+)(?:\/(diff|dispose|check-freshness|cancel|share-preview))?$/.exec(pathname);
      if (runMatch) {
        const runId = decodeURIComponent(runMatch[1]);
        const sub = runMatch[2] || "";
        const conversationId = url.searchParams.get("conversationId") || defaultConversationId || "";
        const workspaceUris = url.searchParams.get("workspaceUris") || "";
        const ctx = {
          conversationId,
          workspaceUris,
          linkedThreadsByRunId: codexSupervisor.linkedThreadsByRunId,
        };

        if (!sub && method === "GET") {
          const afterEventSeq = Number(url.searchParams.get("afterEventSeq")) || 0;
          const eventsLimit = Number(url.searchParams.get("eventsLimit")) || 200;
          const includeStderr = url.searchParams.get("includeStderr") !== "0";
          const detail = await runStore.getRunDetail(runId, {
            ...ctx,
            afterEventSeq,
            eventsLimit,
            includeStderr,
          });
          if (!detail) {
            sendJson(res, 404, { error: `Run '${runId}' not found`, code: "RUN_NOT_FOUND" });
            return true;
          }
          sendJson(res, 200, detail);
          return true;
        }

        if (sub === "diff" && method === "GET") {
          const file = url.searchParams.get("file") || "";
          const out = await runStore.getRunFileDiff(runId, file);
          if (!out.ok) {
            sendJson(res, out.status || 400, { error: out.error });
            return true;
          }
          sendJson(res, 200, {
            file: out.file,
            unifiedDiff: out.unifiedDiff,
            truncated: out.truncated,
          });
          return true;
        }

        if (sub === "share-preview" && method === "GET") {
          const markdown = runStore.buildShareMarkdown(runId);
          if (!markdown) {
            sendJson(res, 404, { error: `Run '${runId}' not found` });
            return true;
          }
          sendJson(res, 200, { markdown });
          return true;
        }

        if (sub === "dispose" && method === "POST") {
          const body = await readJsonBody(req);
          const out = await runStore.disposeRunById(runId, body.decisions, ctx);
          if (!out.ok) {
            sendJson(res, out.status || 400, { error: out.error });
            return true;
          }
          sendJson(res, 200, { run: out.run, unresolvedBlockingIds: out.unresolvedBlockingIds });
          return true;
        }

        if (sub === "check-freshness" && method === "POST") {
          const out = await runStore.checkFreshnessById(runId, ctx);
          if (!out.ok) {
            sendJson(res, out.status || 400, { error: out.error });
            return true;
          }
          sendJson(res, 200, { run: out.run });
          return true;
        }

        if (sub === "cancel" && method === "POST") {
          const out = await runStore.cancelRunById(runId, ctx);
          if (!out.ok) {
            sendJson(res, out.status || 400, { error: out.error });
            return true;
          }
          sendJson(res, 200, { run: out.run, killResult: out.killResult });
          return true;
        }
      }

      // --- Phase 2: Interactive Codex Threads ---
      if (pathname === "/api/codex/threads" && method === "GET") {
        const workspaceUris = url.searchParams.get("workspaceUris") || "";
        const limit = Number(url.searchParams.get("limit")) || 30;
        const syncServer = url.searchParams.get("sync") === "1" || url.searchParams.get("sync") === "true";
        const result = await codexSupervisor.listThreads({ workspaceUris, limit, syncServer });
        sendJson(res, 200, result);
        return true;
      }

      if (pathname === "/api/codex/threads" && method === "POST") {
        const body = await readJsonBody(req);
        const thread = await codexSupervisor.createThread(body);
        sendJson(res, 201, { thread });
        return true;
      }

      if (pathname === "/api/codex/threads/resume-from-run" && method === "POST") {
        const body = await readJsonBody(req);
        const thread = await codexSupervisor.resumeFromRun(body);
        sendJson(res, 200, { thread });
        return true;
      }

      const approvalMatch = /^\/api\/codex\/threads\/([^/]+)\/approvals\/([^/]+)$/.exec(pathname);
      if (approvalMatch && method === "POST") {
        const threadId = decodeURIComponent(approvalMatch[1]);
        const approvalId = decodeURIComponent(approvalMatch[2]);
        const body = await readJsonBody(req);
        const out = await codexSupervisor.respondApproval(threadId, approvalId, body);
        sendJson(res, 200, out);
        return true;
      }

      const threadMatch = /^\/api\/codex\/threads\/([^/]+)(?:\/(turns|steer|interrupt|export-summary))?$/.exec(pathname);
      if (threadMatch) {
        const threadId = decodeURIComponent(threadMatch[1]);
        const sub = threadMatch[2] || "";

        if (!sub && method === "GET") {
          const afterCursor = Number(url.searchParams.get("afterCursor")) || 0;
          const waitMs = Math.min(12_000, Math.max(0, Number(url.searchParams.get("waitMs")) || 0));
          if (waitMs > 0 && afterCursor > 0) {
            await codexSupervisor.waitForChange(afterCursor, waitMs);
          }
          const thread = await codexSupervisor.getThreadDetail(threadId);
          if (!thread) {
            sendJson(res, 404, { error: `Thread '${threadId}' not found`, code: "THREAD_NOT_FOUND" });
            return true;
          }
          sendJson(res, 200, { thread });
          return true;
        }

        if (sub === "turns" && method === "POST") {
          const body = await readJsonBody(req);
          const out = await codexSupervisor.startTurn(threadId, body);
          sendJson(res, 200, out);
          return true;
        }

        if (sub === "steer" && method === "POST") {
          const body = await readJsonBody(req);
          const out = await codexSupervisor.steerTurn(threadId, body);
          sendJson(res, 200, out);
          return true;
        }

        if (sub === "interrupt" && method === "POST") {
          const out = await codexSupervisor.interruptTurn(threadId);
          sendJson(res, 200, out);
          return true;
        }

        if (sub === "export-summary" && method === "POST") {
          const body = await readJsonBody(req);
          const out = codexSupervisor.exportSummary(threadId, body);
          sendJson(res, 200, out);
          return true;
        }
      }

      return false;
    } catch (err) {
      const status = Number(err?.statusCode) || 500;
      sendJson(res, status, {
        error: err?.message || "Internal server error",
        code: err?.code || "INTERNAL_ERROR",
        ...(err?.holder ? { holder: err.holder } : {}),
      });
      return true;
    }
  };
}
