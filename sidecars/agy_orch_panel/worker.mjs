/**
 * Hot-swappable Worker runtime for the agy-orch Sidecar (Orch 控制台).
 *
 * Loaded inside a fresh child process by `main.mjs` so every hot-update / hot-reload
 * starts with a completely clean Node ESM module graph while `main.mjs` keeps the
 * public Antigravity TCP port bound with zero downtime.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { stopAllCatalogProbes } from "./acp-catalog.mjs";
import { AcpSupervisor } from "./acp-supervisor.mjs";
import { createApiHandler } from "./api-router.mjs";
import { ArchiveStore } from "./archive-store.mjs";
import { CodexSupervisor } from "./codex-supervisor.mjs";
import { RunStore } from "./run-store.mjs";
import { startSettingsBridge } from "./settings-bridge.mjs";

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
  "/logo.png": { file: "logo.png", type: "image/png", binary: true },
};

const VERSIONED_HTML_ASSETS = [
  "/styles.css",
  "/i18n.js",
  "/model-picker.js",
  "/role-form.js",
  "/app.js",
  "/logo.png",
  "/preload.js",
];

function readWebAsset(filename, binary = false) {
  return binary
    ? fs.readFileSync(path.join(WEB_DIR, filename))
    : fs.readFileSync(path.join(WEB_DIR, filename), "utf8");
}

export function getWebAssetVersion() {
  const parts = ["index.html", "styles.css", "i18n.js", "app.js", "model-picker.js", "role-form.js", "logo.png"].map((name) => {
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
  const safeWorkspace = JSON.stringify(defaultWorkspace ? [`file://${defaultWorkspace}`] : []);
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

if (isWorkerDirectEntry) {
  const isStandalone = process.env.AGY_ORCH_STANDALONE === "1";
  const token = process.env.AGY_ORCH_UI_TOKEN || crypto.randomBytes(16).toString("hex");
  const settingsToken = process.env.AGY_ORCH_SETTINGS_TOKEN || crypto.randomBytes(18).toString("base64url");
  const defaultWorkspace = process.env.AGY_ORCH_DEFAULT_WORKSPACE || "";

  let shuttingDown = false;
  let stopSettingsBridge = null;

  const panel = createPanelServer({
    port: 0,
    token,
    settingsToken,
    isStandalone,
    defaultConversationId: process.env.ANTIGRAVITY_CONVERSATION_ID || "",
    defaultWorkspace,
    onHotReload: () => {
      if (typeof process.send === "function") {
        process.send({ type: "request-reload", reason: "hot-reload" });
      } else {
        void gracefulShutdown("hot-reload");
      }
    },
  });

  const gracefulShutdown = async (reason = "shutdown") => {
    if (shuttingDown) return;
    shuttingDown = true;
    try {
      stopSettingsBridge?.();
      stopSettingsBridge = null;
      await panel.close();
    } catch {
      // ignore
    }
    process.exit(0);
  };

  process.on("message", (msg) => {
    if (!msg || typeof msg !== "object") return;
    if (msg.type === "activate" && !isStandalone && !shuttingDown && !stopSettingsBridge) {
      const publicPort = Number(msg.publicPort || process.env.AGY_ORCH_PUBLIC_PORT || "0");
      if (publicPort > 0) {
        try {
          stopSettingsBridge = startSettingsBridge({
            port: publicPort,
            token: settingsToken,
            bootId: panel.bootId,
          });
        } catch {
          // Panel remains usable without host settings bridge.
        }
      }
    } else if (msg.type === "shutdown") {
      void gracefulShutdown("supervisor-shutdown");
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
