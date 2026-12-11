/**
 * Hot-swappable Worker runtime for the agy-orch Sidecar (Orch 控制台).
 *
 * Loaded inside a fresh child process by `main.mjs` so every hot-update / hot-reload
 * starts with a completely clean Node ESM module graph while `main.mjs` keeps the
 * public Antigravity TCP port bound with zero downtime.
 */
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { stopAllCatalogProbes } from "./acp-catalog.mjs";
import { AcpSupervisor } from "./acp-supervisor.mjs";
import { createApiHandler } from "./api-router.mjs";
import { ArchiveStore } from "./archive-store.mjs";
import { CodexSupervisor } from "./codex-supervisor.mjs";
import { RunStore } from "./run-store.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = path.resolve(__dirname, "../..");
const WEB_DIR = path.join(__dirname, "web");
const BIND_HOST = "127.0.0.1";

const NO_CACHE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
};

const STATIC_ASSETS = {
  "/styles.css": { file: "styles.css", type: "text/css; charset=utf-8" },
  "/i18n.js": { file: "i18n.js", type: "application/javascript; charset=utf-8" },
  "/app.js": { file: "app.js", type: "application/javascript; charset=utf-8" },
  "/model-picker.js": { file: "model-picker.js", type: "application/javascript; charset=utf-8" },
  "/role-form.js": { file: "role-form.js", type: "application/javascript; charset=utf-8" },
  "/logo.png": { file: "logo.png", type: "image/png", binary: true, cors: true },
  "/favicon.ico": { file: "logo.png", type: "image/png", binary: true, cors: true },
  "/logo-mono.svg": { file: "logo-mono.svg", type: "image/svg+xml; charset=utf-8", cors: true },
};

const VERSIONED_HTML_ASSETS = [
  "/styles.css",
  "/i18n.js",
  "/model-picker.js",
  "/role-form.js",
  "/app.js",
  "/logo.png",
  "/logo-mono.svg",
  "/preload.js",
];

function readWebAsset(filename, binary = false) {
  return binary
    ? fs.readFileSync(path.join(WEB_DIR, filename))
    : fs.readFileSync(path.join(WEB_DIR, filename), "utf8");
}

export function getWebAssetVersion() {
  const parts = ["index.html", "styles.css", "i18n.js", "app.js", "model-picker.js", "role-form.js", "logo.png", "logo-mono.svg"].map((name) => {
    try {
      const st = fs.statSync(path.join(WEB_DIR, name));
      return `${name}:${Math.floor(st.mtimeMs)}:${st.size}`;
    } catch {
      return `${name}:missing`;
    }
  });
  return crypto.createHash("sha1").update(parts.join("|")).digest("hex").slice(0, 12);
}

export function injectAssetVersion(html, version) {
  if (!version) return html;
  let out = html;
  for (const asset of VERSIONED_HTML_ASSETS) {
    const escaped = asset.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`((?:src|href)=["'])${escaped}(?:\\?v=[^"']*)?(["'])`, "g");
    out = out.replace(re, `$1${asset}?v=${version}$2`);
  }
  return out;
}

function readPackageVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(PLUGIN_ROOT, "plugin.json"), "utf8"));
    return pkg.version || "0.1.0";
  } catch {
    return "0.1.0";
  }
}

function resolveHostPreloadJs() {
  try {
    const sdkIndexUrl = import.meta.resolve("sidecar_sdk");
    const sdkDir = path.dirname(fileURLToPath(sdkIndexUrl));
    const preloadPath = path.join(sdkDir, "preload.js");
    if (fs.existsSync(preloadPath)) {
      return fs.readFileSync(preloadPath, "utf8");
    }
  } catch {
    // not running with sidecar_sdk loader
  }
  return null;
}

function buildStandalonePreloadJs(token, defaultWorkspace, defaultConversationId = "") {
  const safeToken = JSON.stringify(token);
  const safeWorkspace = JSON.stringify(defaultWorkspace ? [pathToFileURL(path.resolve(defaultWorkspace)).href] : []);
  const safeDefaultConversationId = JSON.stringify(defaultConversationId || "");
  return `(function() {
  const token = ${safeToken};
  const workspaces = ${safeWorkspace};
  const params = new URLSearchParams(window.location.search || "");
  const conversationId = (params.get("conversationId") || "").trim() || ${safeDefaultConversationId};
  function secureFetch(url, options = {}) {
    const headers = new Headers(options.headers || {});
    if (options.body && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    if (token) headers.set("X-Sidecar-Token", token);
    return fetch(url, { ...options, headers });
  }
  window.sidecar = {
    conversationId,
    isStandalone: true,
    fetch: secureFetch,
    async getWorkspaceUris() { return [...workspaces]; },
    onWorkspaceChange(cb) {
      if (typeof cb === "function") queueMicrotask(() => cb([...workspaces]));
      return () => {};
    },
    agent: {
      async sendMessage(message) {
        await navigator.clipboard.writeText(message);
        return { ok: true, standalone: true, copied: true };
      },
      async startConversation() { return { ok: true, standalone: true }; },
      async getConversationMetadata() { return { ok: true, standalone: true }; }
    },
    ui: {
      toggleAuxPane() {},
      toggleConversation() {},
      closeConversation() {},
      addArtifactComment() {},
      replaceArtifactComment() {},
      removeArtifactComment() {},
      onArtifactCommentRemoved() { return () => {}; },
      setTabTitle(title) { document.title = title || "Orch 控制台"; }
    },
    auth: {
      requestCredentialRefresh() {}
    }
  };
})();\n`;
}

export function createPanelServer({
  port = 0,
  token = crypto.randomBytes(16).toString("hex"),
  settingsToken = "",
  isStandalone = false,
  defaultConversationId = "",
  defaultWorkspace = "",
  codexBinaryPath = "",
  agyBinaryPath = "",
  onHotReload = null,
  reloadCoordinator = null,
  verifyWorkerBoot = null,
} = {}) {
  const archiveStore = new ArchiveStore();
  const runStore = new RunStore({ archiveStore });
  const sidecarVersion = readPackageVersion();
  const codexSupervisor = new CodexSupervisor({ binaryPath: codexBinaryPath, clientVersion: sidecarVersion, archiveStore });
  const acpSupervisor = new AcpSupervisor({ clientVersion: sidecarVersion, archiveStore });
  const bootId = crypto.randomBytes(6).toString("hex");
  const startedAt = new Date().toISOString();

  const hostPreload = !isStandalone ? resolveHostPreloadJs() : null;
  const preloadJs = hostPreload || buildStandalonePreloadJs(token, defaultWorkspace, defaultConversationId);

  const handleApi = createApiHandler({
    runStore,
    codexSupervisor,
    acpSupervisor,
    token,
    settingsToken,
    sidecarVersion,
    defaultConversationId,
    isStandalone,
    bootId,
    startedAt,
    pluginRoot: PLUGIN_ROOT,
    agyBinaryPath,
    getAssetVersion: getWebAssetVersion,
    requestHotReload: onHotReload,
    reloadCoordinator,
    verifyWorkerBoot,
  });

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", `http://${BIND_HOST}`);
    const pathname = url.pathname;

    if (req.method === "GET") {
      if (pathname === "/" || pathname === "/pane" || pathname === "/global" || pathname === "/index.html") {
        const version = getWebAssetVersion();
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          ...NO_CACHE_HEADERS,
        });
        res.end(injectAssetVersion(readWebAsset("index.html"), version));
        return;
      }
      if (pathname === "/preload.js") {
        if (!hostPreload && req.headers["sec-fetch-site"] === "cross-site") {
          res.writeHead(403).end();
          return;
        }
        res.writeHead(200, {
          "Content-Type": "application/javascript; charset=utf-8",
          ...NO_CACHE_HEADERS,
          ...(!hostPreload ? { "Cross-Origin-Resource-Policy": "same-origin" } : {}),
        });
        res.end(preloadJs);
        return;
      }
      if (STATIC_ASSETS[pathname]) {
        const meta = STATIC_ASSETS[pathname];
        res.writeHead(200, {
          "Content-Type": meta.type,
          ...NO_CACHE_HEADERS,
          ...(meta.cors
            ? {
                "Access-Control-Allow-Origin": "*",
                "Cross-Origin-Resource-Policy": "cross-origin",
              }
            : {}),
        });
        res.end(readWebAsset(meta.file, Boolean(meta.binary)));
        return;
      }
    }

    if (pathname.startsWith("/api/") || pathname.startsWith("/_sidecar/")) {
      const handled = await handleApi(req, res, url);
      if (handled) return;
    }

    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
  });

  return {
    server,
    runStore,
    codexSupervisor,
    acpSupervisor,
    token,
    bootId,
    resetRetiring() {
      handleApi.resetRetiring?.();
    },
    async listen() {
      await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, BIND_HOST, () => {
          server.removeListener("error", reject);
          resolve();
        });
      });
      const addr = server.address();
      return typeof addr === "object" && addr ? addr.port : port;
    },
    async close() {
      await Promise.all([
        codexSupervisor.shutdown(),
        acpSupervisor.shutdown(),
        stopAllCatalogProbes(),
      ]);
      server.closeIdleConnections?.();
      await new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

const isWorkerDirectEntry =
  process.env.AGY_ORCH_SIDECAR_WORKER === "1" &&
  process.argv[1] &&
  fs.existsSync(process.argv[1]) &&
  fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);

function probeWorkerBoot({ isStandalone, token, settingsToken, defaultWorkspace }) {
  return new Promise((resolve) => {
    const workerExecArgv = process.execArgv.filter((arg) => !/^--(inspect|debug)/.test(arg));
    const workerScript = path.join(PLUGIN_ROOT, "sidecars", "agy_orch_panel", "worker.mjs");
    const child = spawn(process.execPath, [...workerExecArgv, workerScript], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        AGY_ORCH_SIDECAR_WORKER: "1",
        AGY_ORCH_PUBLIC_PORT: "0",
        AGY_ORCH_UI_TOKEN: token,
        AGY_ORCH_SETTINGS_TOKEN: settingsToken,
        AGY_ORCH_STANDALONE: isStandalone ? "1" : "0",
        AGY_ORCH_DEFAULT_WORKSPACE: defaultWorkspace,
      },
      stdio: ["ignore", "ignore", "pipe", "ipc"],
    });
    let stderr = "";
    child.stderr?.on("data", (chunk) => {
      if (stderr.length < 2048) stderr += String(chunk);
    });
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        if (child.exitCode === null && child.signalCode === null) {
          if (child.connected) child.send({ type: "shutdown" });
          else child.kill("SIGTERM");
        }
      } catch {
        try { child.kill("SIGKILL"); } catch { /* ignore */ }
      }
      const killTimer = setTimeout(() => {
        try {
          if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
        } catch { /* ignore */ }
      }, 2000);
      killTimer.unref?.();
      resolve(result);
    };
    const timer = setTimeout(() => {
      finish({ ok: false, error: "Timed out waiting for replacement sidecar worker probe" });
    }, 12_000);
    child.on("message", (msg) => {
      if (msg && msg.type === "ready" && Number.isInteger(msg.port) && msg.port > 0) {
        const probePort = msg.port;
        const probeBootId = String(msg.bootId || "");
        void (async () => {
          try {
            if (child.connected) child.send({ type: "activate", publicPort: 0 });
            const checkHealth = async () => {
              const res = await fetch(`http://${BIND_HOST}:${probePort}/api/health`, {
                signal: AbortSignal.timeout(2000),
              });
              if (!res.ok) return false;
              const data = await res.json();
              return Boolean(data?.ok && data?.bootId === probeBootId);
            };
            if (!(await checkHealth()) || child.exitCode !== null || child.signalCode !== null) {
              finish({ ok: false, error: "Replacement worker probe failed initial /api/health check" });
              return;
            }
            await new Promise((r) => setTimeout(r, 80));
            if (child.exitCode !== null || child.signalCode !== null || !(await checkHealth())) {
              finish({ ok: false, error: "Replacement worker probe exited right after ready" });
              return;
            }
            finish({ ok: true, bootId: probeBootId, pid: msg.pid || child.pid });
          } catch (err) {
            finish({ ok: false, error: err?.message || "Replacement worker probe health check failed" });
          }
        })();
      }
    });
    child.once("error", (err) => {
      finish({ ok: false, error: err?.message || String(err) });
    });
    child.once("exit", (code, signal) => {
      finish({
        ok: false,
        error: stderr.trim() || `Sidecar worker probe exited before ready (code=${code}, signal=${signal})`,
      });
    });
  });
}

if (isWorkerDirectEntry) {
  const isStandalone = process.env.AGY_ORCH_STANDALONE === "1";
  const token = process.env.AGY_ORCH_UI_TOKEN || crypto.randomBytes(16).toString("hex");
  const settingsToken = process.env.AGY_ORCH_SETTINGS_TOKEN || crypto.randomBytes(18).toString("base64url");
  const defaultWorkspace = process.env.AGY_ORCH_DEFAULT_WORKSPACE || "";

  let shuttingDown = false;
  const pendingSwaps = new Map();
  const supportsProtocolV2 =
    typeof process.send === "function" && process.env.AGY_ORCH_SUPERVISOR_PROTOCOL === "2";

  const swapTimeoutMs = (() => {
    const raw = Number(process.env.AGY_ORCH_SWAP_TIMEOUT_MS);
    return Number.isFinite(raw) && raw >= 200 ? Math.floor(raw) : 15_000;
  })();

  const reloadCoordinator = supportsProtocolV2
    ? {
        swap({ reason = "hot-reload", force = false } = {}) {
          const requestId = crypto.randomBytes(8).toString("hex");
          return new Promise((resolve) => {
            const timer = setTimeout(() => {
              pendingSwaps.delete(requestId);
              try {
                process.send({ type: "cancel-swap", requestId });
              } catch {
                // ignore if IPC closed
              }
              resolve({
                ok: false,
                requestId,
                error: "Timed out waiting for replacement sidecar worker swap",
              });
            }, swapTimeoutMs + 5_000);
            pendingSwaps.set(requestId, (msg) => {
              clearTimeout(timer);
              resolve({
                ok: Boolean(msg?.ok),
                swapped: Boolean(msg?.swapped),
                requestId,
                bootId: typeof msg?.bootId === "string" ? msg.bootId : "",
                pid: msg?.pid || null,
                code: typeof msg?.code === "string" ? msg.code : "",
                error: typeof msg?.error === "string" && msg.error ? msg.error : "Replacement sidecar worker failed to boot",
              });
            });
            try {
              process.send({ type: "swap-reload", requestId, reason, force: Boolean(force), timeoutMs: swapTimeoutMs });
            } catch (err) {
              clearTimeout(timer);
              pendingSwaps.delete(requestId);
              resolve({ ok: false, requestId, error: err?.message || String(err) });
            }
          });
        },
        retireDone(requestId) {
          if (typeof process.send === "function" && requestId) {
            try { process.send({ type: "retire-done", requestId }); } catch { /* ignore */ }
          }
        },
        syncWatchedSignature() {
          if (typeof process.send === "function") {
            try { process.send({ type: "sync-watched-sig" }); } catch { /* ignore */ }
          }
        },
      }
    : null;

  const verifyWorkerBoot =
    !supportsProtocolV2 && typeof process.send === "function"
      ? () => probeWorkerBoot({ isStandalone, token, settingsToken, defaultWorkspace })
      : null;

  const panel = createPanelServer({
    port: 0,
    token,
    settingsToken,
    isStandalone,
    defaultConversationId: process.env.ANTIGRAVITY_CONVERSATION_ID || "",
    defaultWorkspace,
    onHotReload: ({ force = false, reason = "hot-reload" } = {}) => {
      if (typeof process.send === "function") {
        process.send({ type: "request-reload", reason, force: Boolean(force) });
      } else {
        void gracefulShutdown(reason);
      }
    },
    reloadCoordinator,
    verifyWorkerBoot,
  });

  const gracefulShutdown = async (reason = "shutdown") => {
    if (shuttingDown) return;
    shuttingDown = true;
    for (const [id, resolver] of pendingSwaps.entries()) {
      pendingSwaps.delete(id);
      if (typeof process.send === "function") {
        try { process.send({ type: "cancel-swap", requestId: id }); } catch { /* ignore */ }
      }
      resolver({ ok: false, error: `Worker shutting down (${reason})` });
    }
    try {
      await panel.close();
    } catch {
      // ignore
    }
    process.exit(0);
  };

  process.on("message", (msg) => {
    if (!msg || typeof msg !== "object") return;
    if (msg.type === "shutdown") {
      void gracefulShutdown("supervisor-shutdown");
    } else if (msg.type === "swap-reload-result" && typeof msg.requestId === "string") {
      const resolver = pendingSwaps.get(msg.requestId);
      if (resolver) {
        pendingSwaps.delete(msg.requestId);
        resolver(msg);
      }
    } else if (msg.type === "reload-result" && msg.ok === false) {
      panel.resetRetiring();
    }
  });

  process.on("disconnect", () => void gracefulShutdown("parent-disconnect"));
  process.on("SIGINT", () => void gracefulShutdown("SIGINT"));
  process.on("SIGTERM", () => void gracefulShutdown("SIGTERM"));

  const internalPort = await panel.listen();
  if (typeof process.send === "function") {
    process.send({
      type: "ready",
      port: internalPort,
      bootId: panel.bootId,
      pid: process.pid,
    });
  }
}
