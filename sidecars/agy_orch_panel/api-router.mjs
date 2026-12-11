/**
 * Unified HTTP API router for agy-orch Antigravity Sidecar Panel (Phase 1 + Phase 2 + Hot-Update).
 */
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import {
  applyReleaseHotUpdate,
  inspectGitUpdateStatus,
  inspectReleaseUpdateStatus,
  pullUpdate,
  shouldUseReleaseUpdate,
} from "../../scripts/install.mjs";
import { discoverBackends, getBackend } from "../../skills/agy-orch/scripts/runtime/config.ts";
import { ensureDir, getStateDir, getUserConfigPath } from "../../skills/agy-orch/scripts/runtime/paths.ts";
import { runExecutionCommand } from "../../skills/agy-orch/scripts/runtime/runner.ts";
import { loadRun } from "../../skills/agy-orch/scripts/runtime/store.ts";
import { clearAcpCatalogCache, getAllBackendCatalogs, getBackendCatalog, mergeCodexCatalog } from "./acp-catalog.mjs";
import { resolveAcpLaunch } from "./acp-client.mjs";
import { getAgyModelCatalog, getCachedAgyModelCatalog } from "./agy-models.mjs";
import { buildBackendsView, saveBackendSettings } from "./backend-settings.mjs";
import { buildRolesView, saveRoleSettings } from "./role-settings.mjs";

const execFileAsync = promisify(execFile);
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;
const MAX_ATTACHMENT_BODY_BYTES = 28 * 1024 * 1024;
const IMAGE_EXT_MIME = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".bmp": "image/bmp",
  ".svg": "image/svg+xml",
  ".avif": "image/avif",
};
const EXTRA_MIME = {
  ".pdf": "application/pdf",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".log": "text/plain; charset=utf-8",
  ".yaml": "text/yaml; charset=utf-8",
  ".yml": "text/yaml; charset=utf-8",
};

function getAttachmentsDir() {
  const dir = path.join(getStateDir(), "attachments");
  ensureDir(dir);
  return dir;
}

function guessMimeAndKind(filePath, explicitMime = "") {
  const ext = path.extname(String(filePath || "")).toLowerCase();
  const cleanExplicit = typeof explicitMime === "string" ? explicitMime.trim().toLowerCase() : "";
  const isImage = cleanExplicit.startsWith("image/") || Boolean(IMAGE_EXT_MIME[ext]);
  const mimeType = cleanExplicit || IMAGE_EXT_MIME[ext] || EXTRA_MIME[ext] || "application/octet-stream";
  return { kind: isImage ? "image" : "file", mimeType };
}

function sanitizeAttachmentName(name) {
  const base = path.basename(String(name || "attachment")).replace(/[^A-Za-z0-9._\-\u4e00-\u9fff]+/g, "_");
  return base.slice(0, 96) || "attachment";
}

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

function readJsonBody(req, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(Object.assign(new Error(`Request body exceeds ${Math.round(maxBytes / (1024 * 1024))} MiB limit`), { statusCode: 413 }));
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

const SETTINGS_METHODS = new Map([
  ["/api/config/roles", ["GET", "POST"]],
  ["/api/config/backends", ["GET", "POST"]],
  ["/api/system/update-status", ["GET"]],
  ["/api/system/hot-update", ["POST"]],
  ["/api/system/hot-reload", ["POST"]],
]);

function isSettingsOrigin(origin) {
  return typeof origin === "string" && (origin === "null" ||
    /^(?:file|app|vscode-file):\/\/[a-z0-9._-]*$/i.test(origin) ||
    /^http:\/\/127\.0\.0\.1(?::\d{1,5})?$/.test(origin));
}

function normalizeUiLang(raw) {
  if (typeof raw !== "string") return null;
  const s = raw.trim().toLowerCase();
  if (!s) return null;
  return s.startsWith("zh") ? "zh-CN" : "en";
}

function readJsonQuiet(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, "");
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function resolveHostUiLang() {
  const home = os.homedir();
  // 1. Check Chuanban Antigravity theme-patch language setting if installed
  const patchCandidates = [
    path.join(home, ".gemini", "antigravity-insiders", "theme-patch", "user", "config.json"),
    path.join(home, ".gemini", "antigravity", "theme-patch", "user", "config.json"),
  ];
  for (const cfgPath of patchCandidates) {
    const raw = readJsonQuiet(cfgPath);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    if (raw.modules && typeof raw.modules === "object" && raw.modules.i18n === false) {
      return "en";
    }
    const explicit = normalizeUiLang(raw.uiLang);
    if (explicit) return explicit;
    if (raw.modules && typeof raw.modules === "object" && raw.modules.i18n === true) {
      return "zh-CN";
    }
  }
  // 2. Check native Antigravity argv.json locale (macOS / Linux / Windows)
  const argvCandidates = [
    path.join(home, "Library", "Application Support", "Antigravity - Insiders", "User", "argv.json"),
    path.join(home, "Library", "Application Support", "Antigravity", "User", "argv.json"),
    path.join(home, ".config", "Antigravity - Insiders", "User", "argv.json"),
    path.join(home, ".config", "Antigravity", "User", "argv.json"),
  ];
  for (const argvPath of argvCandidates) {
    const raw = readJsonQuiet(argvPath);
    const loc = normalizeUiLang(raw?.locale);
    if (loc) return loc;
  }
  // 3. Fallback to OS locale: Chinese -> zh-CN, everything else -> en
  const envLocale = process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || "";
  return normalizeUiLang(envLocale) || "en";
}

async function getRoleSettings(
  codexSupervisor,
  { agyBinaryPath = "", forceRefresh = false, fast = false, warm = true } = {},
) {
  let backends;
  let catalogs;
  if (agyBinaryPath && !forceRefresh) {
    // Fast unit-test path when explicit agyBinaryPath override is supplied:
    // probe Codex + overridden agy directly without spawning unrelated host CLIs.
    const [, fetchedAgy] = await Promise.all([
      Promise.race([
        codexSupervisor.ensureModelsLoaded({ forceRefresh: false }),
        new Promise((resolve) => setTimeout(resolve, 3500).unref()),
      ]),
      Promise.race([
        getAgyModelCatalog({ binaryPath: agyBinaryPath, forceRefresh: false }).catch(() => null),
        new Promise((resolve) => setTimeout(() => resolve(null), 5000).unref()),
      ]),
    ]);
    backends = discoverBackends();
    const agyData = fetchedAgy || getCachedAgyModelCatalog() || { available: false, models: [], efforts: [], defaults: {}, error: null };
    catalogs = {
      codex: {
        available: codexSupervisor.getCapabilities().available,
        models: codexSupervisor.getModels(),
        defaults: codexSupervisor.getDefaults(),
      },
      agy: {
        available: Boolean(agyData.available),
        models: agyData.models || [],
        efforts: agyData.efforts || [],
        defaults: agyData.defaults || {},
        error: agyData.error || null,
      },
    };
  } else {
    const res = await getAllBackendCatalogs({
      codexSupervisor,
      forceRefresh,
      fast,
      warm,
      agyBinaryPath,
    });
    backends = res.backends;
    catalogs = res.catalogs;
  }

  const { roles, schemaTemplates } = buildRolesView();
  const codexModels = catalogs.codex?.models || codexSupervisor.getModels();
  const codexDefaults = codexSupervisor.getDefaults();
  return {
    uiLang: resolveHostUiLang(),
    roles,
    schemaTemplates,
    backends: backends.map((b) => {
      const acpLaunch = resolveAcpLaunch(b);
      return {
        name: b.name,
        display_name: b.display_name,
        active: b.active,
        available: b.available,
        acp_available: Boolean(acpLaunch),
        capabilities: { ...(b.capabilities || {}), acp: Boolean(b.capabilities?.acp || b.profile?.acp) },
        defaults: b.profile?.defaults ?? {},
      };
    }),
    models: codexModels,
    defaults: codexDefaults,
    catalogs,
    userConfigPath: getUserConfigPath(),
  };
}

export function createApiHandler({
  runStore,
  codexSupervisor,
  acpSupervisor = null,
  token = "",
  settingsToken = "",
  sidecarVersion = "0.1.0",
  defaultConversationId = "",
  isStandalone = false,
  bootId = "",
  startedAt = new Date().toISOString(),
  pluginRoot = "",
  agyBinaryPath = "",
  getAssetVersion = () => "",
  requestHotReload = null,
  reloadCoordinator = null,
  verifyWorkerBoot = null,
}) {
  let updateInProgress = false;
  let retiring = false;
  let retiringResetTimer = null;
  let pendingWorkStarts = 0;
  let cachedReleaseStatus = null;

  const hasAnyActiveWork = () =>
    Boolean(pendingWorkStarts > 0 || codexSupervisor.hasActiveWork || acpSupervisor?.hasActiveWork);
  const isWorkerDraining = () => Boolean(updateInProgress || retiring);
  const hostProject = (conversationId) =>
    !isStandalone && (!conversationId || conversationId === defaultConversationId)
      ? process.env.ANTIGRAVITY_PROJECT_ID || ""
      : "";

  function clearRetiring() {
    retiring = false;
    if (retiringResetTimer) {
      clearTimeout(retiringResetTimer);
      retiringResetTimer = null;
    }
  }

  function armRetiringSafetyReset() {
    if (retiringResetTimer) clearTimeout(retiringResetTimer);
    retiringResetTimer = setTimeout(() => {
      retiring = false;
      retiringResetTimer = null;
    }, 16_000);
    retiringResetTimer.unref?.();
  }

  function scheduleReload(force, reason = "hot-reload") {
    retiring = true;
    armRetiringSafetyReset();
    setTimeout(() => {
      if (force || !hasAnyActiveWork()) requestHotReload({ force, reason });
      else clearRetiring();
    }, 120);
  }

  function rejectIfDraining(res) {
    if (!isWorkerDraining()) return false;
    sendJson(res, 503, {
      error: "Sidecar 正在执行热更新或热重载，请稍后重试。",
      code: "SIDECAR_RELOADING",
    });
    return true;
  }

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
    const privateRunData = /^\/api\/runs\/[^/]+\/(history|source|events)$/.test(url.pathname);
    if (req.method === "GET" && !url.pathname.startsWith("/_sidecar/") && !privateRunData) {
      return true;
    }
    return false;
  }

  const handleApiRequest = async function handleApiRequest(req, res, url) {
    const method = req.method || "GET";
    const pathname = url.pathname;
    const allowedMethods = SETTINGS_METHODS.get(pathname);
    const origin = req.headers.origin;
    const allowedOrigin = isSettingsOrigin(origin);
    if (allowedMethods) {
      res.setHeader("Vary", "Origin");
      if (allowedOrigin) res.setHeader("Access-Control-Allow-Origin", origin);
      if (method === "OPTIONS") {
        const requestedHeaders = (req.headers["access-control-request-headers"] || "").toLowerCase().split(",");
        if (!allowedOrigin || !allowedMethods.includes(req.headers["access-control-request-method"]) ||
            !requestedHeaders.every((header) => ["", "content-type", "x-sidecar-token"].includes(header.trim()))) {
          sendJson(res, 403, { error: "Settings preflight denied", code: "FORBIDDEN" });
          return true;
        }
        res.setHeader("Vary", "Origin, Access-Control-Request-Method, Access-Control-Request-Headers, Access-Control-Request-Private-Network");
        res.setHeader("Access-Control-Allow-Methods", allowedMethods.join(", "));
        res.setHeader("Access-Control-Allow-Headers", "X-Sidecar-Token, Content-Type");
        if (req.headers["access-control-request-private-network"] === "true") {
          res.setHeader("Access-Control-Allow-Private-Network", "true");
        }
        res.writeHead(204).end();
        return true;
      }
    }
    const headerToken = req.headers["x-sidecar-token"];
    const fromSettings = Boolean(settingsToken && constantTimeEqual(headerToken, settingsToken));
    const authorized = fromSettings
      ? (allowedMethods?.includes(method) || (pathname === "/api/health" && method === "GET" && !origin))
        && (!origin || allowedOrigin)
      : allowedMethods
        ? Boolean(token && constantTimeEqual(headerToken, token)) && (!origin || allowedOrigin || origin.startsWith("plugin://"))
        : validateToken(req, url);
    if (!authorized) {
      sendJson(res, 401, { error: "unauthorized", code: "UNAUTHORIZED" });
      return true;
    }

    try {
      if (pathname === "/api/config/roles" && method === "GET") {
        const forceRefresh = url.searchParams.get("refresh") === "1" || url.searchParams.get("refresh") === "true";
        const fast = url.searchParams.get("fast") === "1" || url.searchParams.get("fast") === "true";
        sendJson(res, 200, await getRoleSettings(codexSupervisor, { agyBinaryPath, forceRefresh, fast }));
        return true;
      }
      if (pathname === "/api/config/roles" && method === "POST") {
        saveRoleSettings(await readJsonBody(req), codexSupervisor.getModels(), codexSupervisor.getDefaults());
        sendJson(res, 200, await getRoleSettings(codexSupervisor, { agyBinaryPath, fast: !agyBinaryPath, warm: false }));
        return true;
      }
      if (pathname === "/api/config/backends" && method === "GET") {
        sendJson(res, 200, buildBackendsView());
        return true;
      }
      if (pathname === "/api/config/backends" && method === "POST") {
        saveBackendSettings(await readJsonBody(req));
        clearAcpCatalogCache();
        sendJson(res, 200, buildBackendsView());
        return true;
      }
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
        const runningWork = hasAnyActiveWork();
        const reloading = Boolean(updateInProgress || retiring);
        sendJson(res, 200, {
          ok: true,
          uiLang: resolveHostUiLang(),
          sidecarVersion,
          bootId,
          startedAt,
          pid: process.pid,
          assetVersion: getAssetVersion(),
          standalone: isStandalone,
          nodeVersion: process.version,
          pluginRoot,
          stateDir: getStateDir(),
          hasActiveWork: runningWork || reloading,
          hasRunningWork: runningWork,
          reloading,
          codexAppServer: codexSupervisor.getCapabilities(),
        });
        return true;
      }

      if (pathname === "/api/system/update-status" && method === "GET") {
        const fetchRemote = url.searchParams.get("fetch") === "1" || url.searchParams.get("fetch") === "true";
        let release = await inspectReleaseUpdateStatus(pluginRoot, { fetchRemote });
        if (fetchRemote) {
          if (release.source === "latest-json" || release.source === "github-api") {
            cachedReleaseStatus = release;
          } else {
            cachedReleaseStatus = null;
          }
        } else if (
          cachedReleaseStatus &&
          cachedReleaseStatus.currentVersion === release.currentVersion &&
          (cachedReleaseStatus.source === "latest-json" || cachedReleaseStatus.source === "github-api")
        ) {
          release = cachedReleaseStatus;
        }

        const releaseActive = release.source === "latest-json" || release.source === "github-api";
        const shouldFetchGit =
          fetchRemote &&
          !releaseActive &&
          (release.source === "skipped" || (release.source === "none" && !release.fetchError));
        const gitRaw = await inspectGitUpdateStatus(pluginRoot, { fetchRemote: shouldFetchGit });
        const git = releaseActive
          ? {
              ...gitRaw,
              updateMode: "release",
              hasRemoteUpdate: Boolean(release.hasRemoteUpdate),
              releaseTag: release.tag,
              releaseVersion: release.latestVersion,
            }
          : gitRaw;
        const hasRemoteUpdate = releaseActive ? Boolean(release.hasRemoteUpdate) : Boolean(git.hasRemoteUpdate);

        sendJson(res, 200, {
          uiLang: resolveHostUiLang(),
          sidecarVersion,
          bootId,
          startedAt,
          pid: process.pid,
          assetVersion: getAssetVersion(),
          stateDir: getStateDir(),
          hasActiveWork: hasAnyActiveWork() || updateInProgress,
          canHotReload: typeof requestHotReload === "function",
          hasRemoteUpdate,
          updateMode: releaseActive ? "release" : git.updateMode,
          release,
          git,
        });
        return true;
      }

      if (pathname === "/api/system/hot-reload" && method === "POST") {
        const body = await readJsonBody(req);
        const force = !fromSettings && body?.force === true;
        if (updateInProgress || retiring || (hasAnyActiveWork() && !force)) {
          sendJson(res, 409, {
            error: "当前有活跃的对话或待审批操作，请结束后再热重载，或勾选强制热重载。",
            code: "ACTIVE_WORK_IN_PROGRESS",
          });
          return true;
        }
        if (typeof requestHotReload !== "function") {
          sendJson(res, 200, {
            ok: true,
            restarting: false,
            mode: "frontend-refresh-only",
            assetVersion: getAssetVersion(),
          });
          return true;
        }
        if (reloadCoordinator) {
          retiring = true;
          const prep = await reloadCoordinator.prepare({ reason: "hot-reload", force });
          if (!prep.ok) {
            clearRetiring();
            sendJson(res, 502, {
              error: `热重载失败：新版本 Worker 启动失败（${prep.error}）`,
              code: "HOT_RELOAD_FAILED",
            });
            return true;
          }
          if (!force && hasAnyActiveWork()) {
            reloadCoordinator.abort(prep.requestId);
            clearRetiring();
            sendJson(res, 409, {
              error: "当前有活跃的对话或待审批操作，请结束后再热重载，或勾选强制热重载。",
              code: "ACTIVE_WORK_IN_PROGRESS",
            });
            return true;
          }
          armRetiringSafetyReset();
          let committed = false;
          const commitOnce = () => {
            if (committed) return;
            committed = true;
            clearTimeout(fallbackTimer);
            if (!force && hasAnyActiveWork()) {
              reloadCoordinator.abort(prep.requestId);
              clearRetiring();
              return;
            }
            reloadCoordinator.commit(prep.requestId);
          };
          const fallbackTimer = setTimeout(commitOnce, 160);
          res.once("finish", () => {
            setTimeout(commitOnce, 20).unref?.();
          });
          sendJson(res, 200, {
            ok: true,
            restarting: true,
            previousBootId: bootId,
            nextBootId: prep.bootId || undefined,
            message: "正在原地热重启 Sidecar 后端，无需重启 Antigravity 客户端…",
          });
          return true;
        }
        sendJson(res, 200, {
          ok: true,
          restarting: true,
          previousBootId: bootId,
          message: "正在原地热重启 Sidecar 后端，无需重启 Antigravity 客户端…",
        });
        scheduleReload(force, "hot-reload");
        return true;
      }

      if (pathname === "/api/system/hot-update" && method === "POST") {
        const body = await readJsonBody(req);
        const force = !fromSettings && body?.force === true;
        const mode = typeof body?.mode === "string" ? body.mode.trim().toLowerCase() : "auto";
        if (updateInProgress || retiring || (hasAnyActiveWork() && !force)) {
          sendJson(res, 409, { error: "请等待当前操作结束后再热更新。", code: "ACTIVE_WORK_IN_PROGRESS" });
          return true;
        }
        updateInProgress = true;
        let preparedReload = null;
        try {
          const canPull = () => force || !hasAnyActiveWork();
          const prepareReplacementWorker = async () => {
            const willRestart = Boolean(requestHotReload && (force || !hasAnyActiveWork()));
            if (!willRestart || preparedReload) return;
            if (reloadCoordinator) {
              const prep = await reloadCoordinator.prepare({ reason: "hot-update", force });
              if (!prep.ok) {
                const err = new Error(`新版本 Sidecar Worker 启动失败，已自动回滚：${prep.error}`);
                err.code = "HOT_RELOAD_FAILED";
                throw err;
              }
              preparedReload = prep;
            } else if (typeof verifyWorkerBoot === "function") {
              const probe = await verifyWorkerBoot();
              if (!probe.ok) {
                const err = new Error(`新版本 Sidecar Worker 校验失败，已自动回滚：${probe.error}`);
                err.code = "HOT_RELOAD_FAILED";
                throw err;
              }
            }
          };
          const hasExplicitReleaseEnv = Boolean(
            process.env.AGY_ORCH_UPDATE_MANIFEST_URL?.trim() || process.env.AGY_ORCH_LOOPBACK_UPDATE_ORIGIN?.trim(),
          );
          const preferRelease =
            mode === "release" || (mode !== "git" && (await shouldUseReleaseUpdate(pluginRoot)));
          let result;
          if (preferRelease) {
            try {
              result = await applyReleaseHotUpdate(pluginRoot, {
                canPull,
                force,
                onBeforeCommit: prepareReplacementWorker,
              });
            } catch (err) {
              if (err.code === "NO_RELEASE_FOUND" && mode === "auto" && !hasExplicitReleaseEnv) {
                result = await pullUpdate(pluginRoot, {
                  canPull,
                  force,
                  onBeforeCommit: prepareReplacementWorker,
                });
              } else {
                throw err;
              }
            }
          } else {
            result = await pullUpdate(pluginRoot, {
              canPull,
              force,
              onBeforeCommit: prepareReplacementWorker,
            });
          }
          cachedReleaseStatus = null;
          const restarting = Boolean(preparedReload || (requestHotReload && (force || !hasAnyActiveWork())));
          if (restarting && !preparedReload && reloadCoordinator) {
            await prepareReplacementWorker();
          }
          if (restarting) {
            retiring = true;
            armRetiringSafetyReset();
          }
          const latestPluginJson = readJsonQuiet(path.join(pluginRoot, "plugin.json"));
          const newVersion = result.newVersion || latestPluginJson?.version || sidecarVersion;
          const nextBootId = preparedReload?.bootId || undefined;
          if (restarting) {
            const reqId = preparedReload?.requestId || null;
            preparedReload = null;
            let committed = false;
            const commitOnce = () => {
              if (committed) return;
              committed = true;
              clearTimeout(fallbackTimer);
              if (!force && hasAnyActiveWork()) {
                if (reqId && reloadCoordinator) reloadCoordinator.abort(reqId);
                clearRetiring();
                return;
              }
              if (reqId && reloadCoordinator) {
                reloadCoordinator.commit(reqId);
              } else {
                scheduleReload(force, "hot-update");
              }
            };
            const fallbackTimer = setTimeout(commitOnce, 160);
            res.once("finish", () => {
              setTimeout(commitOnce, 20).unref?.();
            });
          }
          sendJson(res, 200, {
            ok: true,
            mode: result.mode || result.after?.updateMode || "git",
            updated: result.updated ?? result.pulled,
            pulled: result.pulled,
            previousVersion: result.previousVersion || sidecarVersion,
            newVersion,
            tag: result.tag || null,
            releaseUrl: result.releaseUrl || null,
            sha256: result.sha256 || null,
            pullOutput: result.pullOutput,
            restarting,
            reloadDeferred: Boolean(requestHotReload && !restarting),
            previousBootId: bootId,
            ...(nextBootId ? { nextBootId } : {}),
            release: result.release || null,
            git: result.git || result.after,
            syncedSkills: result.syncedSkills || [],
          });
        } catch (err) {
          if (preparedReload && reloadCoordinator) {
            reloadCoordinator.abort(preparedReload.requestId);
            preparedReload = null;
          }
          reloadCoordinator?.syncWatchedSignature?.();
          clearRetiring();
          const status = {
            NOT_GIT_REPO: 400,
            NO_UPSTREAM: 400,
            INVALID_PLUGIN: 400,
            UNTRUSTED_UPDATE_URL: 400,
            NO_RELEASE_FOUND: 404,
            DIRTY_WORKTREE: 409,
            ACTIVE_WORK_IN_PROGRESS: 409,
            CHECKSUM_MISMATCH: 422,
            INCOMPATIBLE_RUNTIME: 422,
            INVALID_RELEASE_MANIFEST: 502,
            INVALID_RELEASE_ARCHIVE: 502,
            RELEASE_FETCH_FAILED: 502,
            HOT_RELOAD_FAILED: 502,
            SKILL_SYNC_FAILED: 500,
            RELEASE_APPLY_FAILED: 500,
            PULL_FAILED: 502,
          }[err.code];
          if (!status) throw err;
          sendJson(res, status, {
            error: err.message,
            code: err.code,
            ...(err.rolledBack ? { rolledBack: true } : {}),
          });
        } finally {
          updateInProgress = false;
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
        const { catalogs } = await getAllBackendCatalogs({
          codexSupervisor,
          forceRefresh: refreshModels,
          fast: !refreshModels,
          agyBinaryPath,
        });
        const defaults = codexSupervisor.getDefaults();
        sendJson(res, 200, {
          uiLang: resolveHostUiLang(),
          sidecarVersion,
          bootId,
          assetVersion: getAssetVersion(),
          codexAppServer: codexSupervisor.getCapabilities(),
          models: catalogs.codex?.models || codexSupervisor.getModels(),
          modelsLoaded: codexSupervisor.modelsLoaded || Boolean(catalogs.codex?.models?.length),
          defaults,
          options: codexSupervisor.getOptionsCatalog(),
          backends: runStore.listBackends(),
          catalogs,
          computerUse: {
            enabled: Boolean(defaults.computerUseConfigured),
            supported: true,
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
        const targetBackend = (url.searchParams.get("backend") || "").trim();
        if (targetBackend === "all") {
          const { catalogs } = await getAllBackendCatalogs({
            codexSupervisor,
            forceRefresh: true,
            fast: false,
            agyBinaryPath,
          });
          sendJson(res, 200, {
            models: catalogs.codex?.models || codexSupervisor.getModels(),
            modelsLoaded: codexSupervisor.modelsLoaded || Boolean(catalogs.codex?.models?.length),
            defaults: codexSupervisor.getDefaults(),
            options: codexSupervisor.getOptionsCatalog(),
            codexAppServer: codexSupervisor.getCapabilities(),
            catalogs,
          });
          return true;
        }
        if (targetBackend && targetBackend !== "codex") {
          const found = getBackend(targetBackend);
          if (!found) {
            sendJson(res, 404, { error: `Unknown backend '${targetBackend}'`, code: "BACKEND_NOT_FOUND" });
            return true;
          }
          const catalog = await getBackendCatalog(found, {
            forceRefresh,
            agyBinaryPath: targetBackend === "agy" ? agyBinaryPath : "",
          });
          sendJson(res, 200, {
            backend: targetBackend,
            catalog,
            catalogs: { [targetBackend]: catalog },
            models: catalog.models || [],
          });
          return true;
        }
        const models = await codexSupervisor.ensureModelsLoaded({ forceRefresh });
        const codexBackend = getBackend("codex");
        const codexAcpCat = codexBackend && resolveAcpLaunch(codexBackend)
          ? await Promise.race([
              getBackendCatalog(codexBackend, { forceRefresh }).catch(() => null),
              new Promise((r) => setTimeout(() => r(null), 5000).unref()),
            ])
          : null;
        const mergedCodex = mergeCodexCatalog(models, codexSupervisor.getDefaults(), codexAcpCat);
        sendJson(res, 200, {
          models: mergedCodex.models,
          modelsLoaded: codexSupervisor.modelsLoaded || mergedCodex.models.length > 0,
          defaults: codexSupervisor.getDefaults(),
          options: codexSupervisor.getOptionsCatalog(),
          codexAppServer: codexSupervisor.getCapabilities(),
          catalogs: { codex: mergedCodex },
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
        const conversationId = (url.searchParams.get("conversationId") || "").trim() || defaultConversationId || "";
        const workspaceUris = url.searchParams.get("workspaceUris") || "";
        const projectId = url.searchParams.get("projectId") || hostProject(conversationId);
        const sinceCursor = url.searchParams.get("sinceCursor") || "";
        const waitMs = Math.min(12_000, Math.max(0, Number(url.searchParams.get("waitMs")) || 0));
        const force = url.searchParams.get("force") === "1" || url.searchParams.get("force") === "true";

        const buildSummary = (forceScan = false) => {
          const runSummary = runStore.getSummaryCounts({
            conversationId,
            projectId,
            workspaceUris,
            linkedThreadsByRunId: codexSupervisor.linkedThreadsByRunId,
            force: forceScan,
          });
          const codexSummary = codexSupervisor.getSummaryCounts();
          const acpSummary = acpSupervisor
            ? acpSupervisor.getSummaryCounts()
            : { pendingApprovalsCount: 0, runningTurnsCount: 0 };
          return {
            pendingApprovalsCount: codexSummary.pendingApprovalsCount + acpSummary.pendingApprovalsCount,
            runningSkillRunsCount: runSummary.runningSkillRunsCount,
            runningCodexTurnsCount: codexSummary.runningCodexTurnsCount + acpSummary.runningTurnsCount,
            unresolvedBlockingFindingsCount: runSummary.unresolvedBlockingFindingsCount,
            staleReviewsCount: runSummary.staleReviewsCount,
            runsStateCursor: runStore.getStateCursor(codexSupervisor.linkedThreadsByRunId, {
              conversationId,
              projectId,
              workspaceUris,
              force: forceScan,
            }),
            cursor: `${runSummary.runsCursor}:${codexSupervisor.cursor}:${acpSupervisor?.cursor || 0}`,
            bootId,
            assetVersion: getAssetVersion(),
            uiLang: resolveHostUiLang(),
          };
        };

        let summary = buildSummary(force);
        if (waitMs > 0 && sinceCursor && summary.cursor === sinceCursor) {
          const prevCodexCursor = codexSupervisor.cursor;
          const prevAcpCursor = acpSupervisor?.cursor || 0;
          const cap = Math.min(waitMs, 4000);
          await Promise.race([
            codexSupervisor.waitForChange(prevCodexCursor, cap),
            ...(acpSupervisor ? [acpSupervisor.waitForChange(prevAcpCursor, cap)] : []),
          ]);
          summary = buildSummary(false);
        }
        sendJson(res, 200, summary);
        return true;
      }

      // --- Attachments Upload & Serving ---
      if (pathname === "/api/attachments/upload" && method === "POST") {
        const body = await readJsonBody(req, MAX_ATTACHMENT_BODY_BYTES);
        // Mode A: Reference an existing local file path
        if (typeof body?.path === "string" && body.path.trim() && !body.dataBase64) {
          const rawPath = body.path.trim();
          const baseCwd = typeof body.cwd === "string" && body.cwd.trim() ? body.cwd.trim() : process.cwd();
          const candidate = path.isAbsolute(rawPath) ? path.resolve(rawPath) : path.resolve(baseCwd, rawPath);
          let st;
          try {
            st = fs.statSync(candidate);
          } catch {
            sendJson(res, 400, { error: `文件不存在或无法访问: ${rawPath}`, code: "ATTACHMENT_NOT_FOUND" });
            return true;
          }
          if (!st.isFile()) {
            sendJson(res, 400, { error: `附件必须是普通文件: ${rawPath}`, code: "ATTACHMENT_NOT_FILE" });
            return true;
          }
          const realPath = fs.realpathSync(candidate);
          const { kind, mimeType } = guessMimeAndKind(realPath, body.mimeType);
          sendJson(res, 201, {
            attachment: {
              id: `local-${crypto.randomBytes(4).toString("hex")}`,
              name: path.basename(realPath),
              path: realPath,
              kind,
              mimeType,
              size: st.size,
            },
          });
          return true;
        }

        // Mode B: Upload base64 payload from browser file picker / drag-and-drop / paste
        const rawB64 = typeof body?.dataBase64 === "string" ? body.dataBase64.trim() : "";
        if (!rawB64) {
          sendJson(res, 400, { error: "请提供文件数据（dataBase64）或本地文件路径（path）", code: "INVALID_ATTACHMENT" });
          return true;
        }
        const stripped = rawB64.includes(",") && rawB64.startsWith("data:") ? rawB64.slice(rawB64.indexOf(",") + 1) : rawB64;
        const buf = Buffer.from(stripped, "base64");
        if (buf.length === 0 || buf.length > MAX_ATTACHMENT_BYTES) {
          sendJson(res, 413, { error: "附件大小需在 1B ~ 20MiB 之间", code: "ATTACHMENT_TOO_LARGE" });
          return true;
        }
        const safeName = sanitizeAttachmentName(body.name || "attachment");
        const { kind, mimeType } = guessMimeAndKind(safeName, body.mimeType);
        const id = `att-${crypto.randomBytes(6).toString("hex")}`;
        const dir = getAttachmentsDir();
        const savedPath = path.join(dir, `${id}__${safeName}`);
        fs.writeFileSync(savedPath, buf);
        sendJson(res, 201, {
          attachment: {
            id,
            name: safeName,
            path: savedPath,
            kind,
            mimeType,
            size: buf.length,
            url: `/api/attachments/${id}`,
          },
        });
        return true;
      }

      const attMatch = /^\/api\/attachments\/(att-[a-f0-9]{12})$/.exec(pathname);
      if (attMatch && method === "GET") {
        const id = attMatch[1];
        const dir = getAttachmentsDir();
        const files = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
        const matchFile = files.find((f) => f.startsWith(`${id}__`));
        if (!matchFile) {
          sendJson(res, 404, { error: "Attachment not found", code: "ATTACHMENT_NOT_FOUND" });
          return true;
        }
        const full = path.join(dir, matchFile);
        const { mimeType } = guessMimeAndKind(matchFile);
        res.writeHead(200, {
          "Content-Type": mimeType,
          "Cache-Control": "private, max-age=3600",
        });
        fs.createReadStream(full).pipe(res);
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
        const conversationId = (url.searchParams.get("conversationId") || "").trim() || defaultConversationId || "";
        const workspaceUris = url.searchParams.get("workspaceUris") || "";
        const command = url.searchParams.get("command") || "";
        const status = url.searchParams.get("status") || "";
        const archived = url.searchParams.get("archived") || "active";
        const limit = Number(url.searchParams.get("limit")) || 50;
        const force = url.searchParams.get("force") === "1" || url.searchParams.get("force") === "true";
        const result = runStore.listRuns({
          scope,
          conversationId,
          projectId: url.searchParams.get("projectId") || hostProject(conversationId),
          workspaceUris,
          command,
          status,
          archived,
          limit,
          linkedThreadsByRunId: codexSupervisor.linkedThreadsByRunId,
          force,
        });
        sendJson(res, 200, result);
        return true;
      }

      if (pathname === "/api/runs/start" && method === "POST") {
        if (rejectIfDraining(res)) return true;
        const body = await readJsonBody(req);
        if (rejectIfDraining(res)) return true;
        const command = ["delegate", "review-plan", "review-changes", "dispatch"].includes(body?.command)
          ? body.command
          : "delegate";
        const cwd = typeof body?.cwd === "string" && body.cwd.trim() ? body.cwd.trim() : process.cwd();
        const promptText = typeof body?.prompt === "string" ? body.prompt.trim() : "";
        const rawAttachments = Array.isArray(body?.attachments)
          ? body.attachments.filter((a) => a && typeof a.path === "string" && a.path.trim())
          : [];
        if (!promptText && rawAttachments.length === 0) {
          sendJson(res, 400, { error: "请填写任务描述或添加附件", code: "INVALID_PARAMETER" });
          return true;
        }
        const backendName = typeof body?.backend === "string" && body.backend.trim() ? body.backend.trim() : undefined;
        const backendInfo = backendName ? getBackend(backendName) : null;
        const supportsImageFlag = Boolean(backendInfo?.capabilities?.image);
        const images = [];
        const relevantFiles = [];
        for (const att of rawAttachments) {
          if (att.kind === "image" && supportsImageFlag) {
            images.push(att.path.trim());
          } else {
            relevantFiles.push(att.path.trim());
          }
        }
        const computerUse = Boolean(body?.computerUse && (!backendName || backendName === "codex"));
        const conversationId = typeof body?.conversationId === "string" && body.conversationId.trim()
          ? body.conversationId.trim()
          : defaultConversationId || undefined;

        let runOpts;
        if (command === "dispatch") {
          const fileSection = relevantFiles.length > 0
            ? `\n\nAttached files:\n${relevantFiles.map((f) => `- ${f}`).join("\n")}`
            : "";
          runOpts = {
            command: "dispatch",
            cwd,
            conversation_id: conversationId,
            prompt_text: `${promptText || "Please inspect the attached files/images."}${fileSection}`,
            write: Boolean(body?.write),
            worktree: Boolean(body?.worktree),
            role: typeof body?.role === "string" && body.role.trim() ? body.role.trim() : undefined,
            backend: backendName,
            model: typeof body?.model === "string" && body.model.trim() ? body.model.trim() : undefined,
            effort: typeof body?.effort === "string" && body.effort.trim() ? body.effort.trim() : undefined,
            computer_use: computerUse,
            images: images.length > 0 ? images : undefined,
            background: true,
          };
        } else {
          const goalLine = (promptText || rawAttachments[0]?.name || "Panel task").split("\n")[0].slice(0, 140);
          const packet = {
            original_request: promptText || "Inspect the attached files/images.",
            goal: goalLine,
            acceptance_criteria: Array.isArray(body?.acceptanceCriteria) && body.acceptanceCriteria.length > 0
              ? body.acceptanceCriteria.map(String)
              : ["Fulfill the task request accurately and verify results."],
            constraints: [],
            non_goals: [],
            relevant_files: relevantFiles,
            ...(images.length > 0 ? { images } : {}),
            ...(computerUse ? { computer_use: true } : {}),
            ...(command === "delegate"
              ? {
                  scope: {
                    allowed_paths: Array.isArray(body?.allowedPaths) && body.allowedPaths.length > 0
                      ? body.allowedPaths.map(String)
                      : ["**"],
                  },
                }
              : {}),
          };
          runOpts = {
            command,
            cwd,
            conversation_id: conversationId,
            packet_inline: packet,
            worktree: Boolean(body?.worktree),
            role: typeof body?.role === "string" && body.role.trim() ? body.role.trim() : undefined,
            backend: backendName,
            model: typeof body?.model === "string" && body.model.trim() ? body.model.trim() : undefined,
            effort: typeof body?.effort === "string" && body.effort.trim() ? body.effort.trim() : undefined,
            computer_use: computerUse,
            background: true,
          };
        }

        pendingWorkStarts += 1;
        let started;
        try {
          started = await runExecutionCommand(runOpts);
        } finally {
          pendingWorkStarts -= 1;
        }
        if (!started.ok || !started.run) {
          sendJson(res, 400, {
            error: started.error?.failure_message || "启动任务失败",
            code: started.error?.failure_kind || "RUN_START_FAILED",
          });
          return true;
        }
        const detail = await runStore.getRunDetail(started.run.run_id, {
          includeEvents: url.searchParams.get("includeEvents") !== "0",
          conversationId: conversationId || "",
          workspaceUris: "",
          linkedThreadsByRunId: codexSupervisor.linkedThreadsByRunId,
        });
        sendJson(res, 201, { ok: true, runId: started.run.run_id, run: detail });
        return true;
      }

      if (pathname === "/api/runs/clean-stale" && method === "POST") {
        const body = await readJsonBody(req);
        const scope = typeof body?.scope === "string" && body.scope ? body.scope : "workspace";
        const conversationId = typeof body?.conversationId === "string" && body.conversationId.trim()
          ? body.conversationId.trim()
          : defaultConversationId || "";
        const workspaceUris = body?.workspaceUris ?? "";
        const out = runStore.cleanStaleReviews({
          scope,
          conversationId,
          projectId: body?.projectId || hostProject(conversationId),
          workspaceUris,
          linkedThreadsByRunId: codexSupervisor.linkedThreadsByRunId,
        });
        sendJson(res, 200, out);
        return true;
      }

      const runMatch = /^\/api\/runs\/([^/]+)(?:\/(events|diff|dispose|check-freshness|cancel|share-preview|archive|history|source|parent-activity))?$/.exec(pathname);
      if (runMatch) {
        const runId = decodeURIComponent(runMatch[1]);
        const sub = runMatch[2] || "";
        const conversationId = (url.searchParams.get("conversationId") || "").trim() || defaultConversationId || "";
        const workspaceUris = url.searchParams.get("workspaceUris") || "";
        const ctx = {
          conversationId,
          projectId: url.searchParams.get("projectId") || hostProject(conversationId),
          workspaceUris,
          linkedThreadsByRunId: codexSupervisor.linkedThreadsByRunId,
          includeEvents: url.searchParams.get("includeEvents") !== "0",
        };

        // The host's authenticated POST transport is also used for private
        // read-only metadata. The parent is derived from the stored run.
        if (sub === "parent-activity" && method === "POST") {
          const body = await readJsonBody(req);
          const activity = runStore.getParentActivity(runId, body?.reportName ?? null);
          sendJson(res, activity ? 200 : 404, activity || { error: "Parent activity not found" });
          return true;
        }

        if (!sub && method === "GET") {
          const ifRevision = url.searchParams.get("ifRevision");
          if (ifRevision && ifRevision === runStore.getDetailRevision(runId, ctx.linkedThreadsByRunId)) {
            sendJson(res, 200, { unchanged: true });
            return true;
          }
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

        if ((sub === "history" || sub === "source") && method === "GET") {
          if (!/^[A-Za-z0-9._-]{3,128}$/.test(runId)) {
            sendJson(res, 400, { error: "Invalid run ID" });
            return true;
          }
          if (sub === "source") {
            const source = await runStore.getCitedSource(runId, url.searchParams.get("target"));
            sendJson(res, source ? 200 : 404, source || { error: "Cited file unavailable at the recorded commit" });
            return true;
          }
          const run = loadRun(runId);
          if (run?.backend !== "codex" || !run.backend_session_id) {
            sendJson(res, 404, { error: "Codex session unavailable" });
            return true;
          }
          sendJson(res, 200, await codexSupervisor.readRunHistory(run));
          return true;
        }

        if (sub === "events" && method === "GET") {
          const page = await runStore.getRunEventPage(runId, {
            before: url.searchParams.get("before"),
            limit: Number(url.searchParams.get("limit") ?? 32),
          });
          if (!page) sendJson(res, 404, { error: "Run not found", code: "RUN_NOT_FOUND" });
          else if (page.error) sendJson(res, page.status, { error: page.error });
          else sendJson(res, 200, page);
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
          const preview = runStore.buildSharePreview(runId);
          if (!preview) {
            sendJson(res, 404, { error: `Run '${runId}' not found` });
            return true;
          }
          sendJson(res, 200, preview);
          return true;
        }

        if (sub === "dispose" && method === "POST") {
          const body = await readJsonBody(req);
          const out = await runStore.disposeRunById(runId, body.decisions, ctx, body.mode === "update");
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

        if (sub === "archive" && method === "POST") {
          const body = await readJsonBody(req);
          const out = runStore.setRunArchived(runId, body?.archived !== false);
          if (!out.ok) {
            sendJson(res, out.status || 400, { error: out.error });
            return true;
          }
          sendJson(res, 200, out);
          return true;
        }
      }

      // --- Phase 2: Interactive Multi-Agent Threads (Codex App-Server + Universal ACP) ---
      if (pathname === "/api/codex/threads" && method === "GET") {
        const workspaceUris = url.searchParams.get("workspaceUris") || "";
        const limit = Number(url.searchParams.get("limit")) || 30;
        const archived = url.searchParams.get("archived") || "active";
        const syncServer = url.searchParams.get("sync") === "1" || url.searchParams.get("sync") === "true";
        const codexRes = await codexSupervisor.listThreads({ workspaceUris, limit, syncServer, archived });
        const acpRes = acpSupervisor
          ? acpSupervisor.listThreads({ workspaceUris, limit, archived })
          : { threads: [], archivedCount: 0 };
        const merged = [...codexRes.threads, ...acpRes.threads].sort((a, b) => {
          const prio = (s) => (s === "waiting_approval" ? 3 : s === "running" ? 2 : 1);
          const dp = prio(b.status) - prio(a.status);
          if (dp !== 0) return dp;
          return String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""));
        });
        sendJson(res, 200, {
          threads: merged.slice(0, Math.max(1, Math.min(100, Number(limit) || 30))),
          archivedCount: (codexRes.archivedCount || 0) + (acpRes.archivedCount || 0),
          cursor: `${codexRes.cursor}:${acpSupervisor?.cursor || 0}`,
        });
        return true;
      }

      if (pathname === "/api/codex/threads" && method === "POST") {
        if (rejectIfDraining(res)) return true;
        const body = await readJsonBody(req);
        if (rejectIfDraining(res)) return true;
        const backendName = typeof body?.backend === "string" && body.backend.trim() ? body.backend.trim() : "codex";
        const useAcp =
          backendName !== "codex" ||
          body?.protocol === "acp" ||
          (!codexSupervisor.getCapabilities().available && Boolean(acpSupervisor));
        pendingWorkStarts += 1;
        try {
          if (useAcp) {
            if (!acpSupervisor) {
              sendJson(res, 503, { error: "ACP Supervisor 未启用", code: "ACP_UNAVAILABLE" });
              return true;
            }
            const thread = await acpSupervisor.createThread({ ...body, backend: backendName });
            sendJson(res, 201, { thread });
            return true;
          }
          const thread = await codexSupervisor.createThread(body);
          sendJson(res, 201, { thread });
          return true;
        } finally {
          pendingWorkStarts -= 1;
        }
      }

      if (pathname === "/api/codex/threads/resume-from-run" && method === "POST") {
        if (rejectIfDraining(res)) return true;
        const body = await readJsonBody(req);
        if (rejectIfDraining(res)) return true;
        pendingWorkStarts += 1;
        try {
          const thread = await codexSupervisor.resumeFromRun(body);
          sendJson(res, 200, { thread });
          return true;
        } finally {
          pendingWorkStarts -= 1;
        }
      }

      const approvalMatch = /^\/api\/codex\/threads\/([^/]+)\/approvals\/([^/]+)$/.exec(pathname);
      if (approvalMatch && method === "POST") {
        if (rejectIfDraining(res)) return true;
        const threadId = decodeURIComponent(approvalMatch[1]);
        const approvalId = decodeURIComponent(approvalMatch[2]);
        const body = await readJsonBody(req);
        if (rejectIfDraining(res)) return true;
        pendingWorkStarts += 1;
        try {
          const out = acpSupervisor?.hasThread(threadId)
            ? await acpSupervisor.respondApproval(threadId, approvalId, body)
            : await codexSupervisor.respondApproval(threadId, approvalId, body);
          sendJson(res, 200, out);
          return true;
        } finally {
          pendingWorkStarts -= 1;
        }
      }

      const threadMatch = /^\/api\/codex\/threads\/([^/]+)(?:\/(turns|steer|interrupt|export-summary|archive))?$/.exec(pathname);
      if (threadMatch) {
        const threadId = decodeURIComponent(threadMatch[1]);
        const sub = threadMatch[2] || "";
        const isAcpThread = Boolean(acpSupervisor?.hasThread(threadId));

        if (!sub && method === "GET") {
          const afterCursor = Number(url.searchParams.get("afterCursor")) || 0;
          const waitMs = Math.min(12_000, Math.max(0, Number(url.searchParams.get("waitMs")) || 0));
          if (waitMs > 0 && afterCursor > 0) {
            if (isAcpThread) {
              await acpSupervisor.waitForChange(afterCursor, waitMs);
            } else {
              await codexSupervisor.waitForChange(afterCursor, waitMs);
            }
          }
          const thread = isAcpThread
            ? acpSupervisor.getThreadDetail(threadId)
            : await codexSupervisor.getThreadDetail(threadId);
          if (!thread) {
            sendJson(res, 404, { error: `Thread '${threadId}' not found`, code: "THREAD_NOT_FOUND" });
            return true;
          }
          sendJson(res, 200, { thread });
          return true;
        }

        if (sub === "turns" && method === "POST") {
          if (rejectIfDraining(res)) return true;
          const body = await readJsonBody(req);
          if (rejectIfDraining(res)) return true;
          pendingWorkStarts += 1;
          try {
            const out = isAcpThread
              ? await acpSupervisor.startTurn(threadId, body)
              : await codexSupervisor.startTurn(threadId, body);
            sendJson(res, 200, out);
            return true;
          } finally {
            pendingWorkStarts -= 1;
          }
        }

        if (sub === "steer" && method === "POST") {
          if (rejectIfDraining(res)) return true;
          const body = await readJsonBody(req);
          if (rejectIfDraining(res)) return true;
          if (isAcpThread) {
            sendJson(res, 409, { error: "当前 ACP 会话不支持运行中插话，请等待本轮结束或先急停", code: "STEER_UNSUPPORTED" });
            return true;
          }
          pendingWorkStarts += 1;
          try {
            const out = await codexSupervisor.steerTurn(threadId, body);
            sendJson(res, 200, out);
            return true;
          } finally {
            pendingWorkStarts -= 1;
          }
        }

        if (sub === "interrupt" && method === "POST") {
          const out = isAcpThread
            ? await acpSupervisor.interruptTurn(threadId)
            : await codexSupervisor.interruptTurn(threadId);
          sendJson(res, 200, out);
          return true;
        }

        if (sub === "archive" && method === "POST") {
          const body = await readJsonBody(req);
          const out = isAcpThread
            ? acpSupervisor.setThreadArchived(threadId, body?.archived !== false)
            : codexSupervisor.setThreadArchived(threadId, body?.archived !== false);
          sendJson(res, 200, out);
          return true;
        }

        if (sub === "export-summary" && method === "POST") {
          const body = await readJsonBody(req);
          const out = isAcpThread
            ? acpSupervisor.exportSummary(threadId, body)
            : codexSupervisor.exportSummary(threadId, body);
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
  handleApiRequest.resetRetiring = clearRetiring;
  return handleApiRequest;
}
