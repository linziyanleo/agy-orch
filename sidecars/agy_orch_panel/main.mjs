/**
 * Antigravity Native UI Plugin (Sidecar) entrypoint for agy-orch (Orch 控制台).
 *
 * - In Antigravity host runtime: binds 127.0.0.1:${ANTIGRAVITY_SIDECAR_WEB_PORT},
 *   serves official sidecar_sdk preload.js + /_sidecar/* bridges + Phase 1/2 REST APIs
 *   + zero-restart hot-update & hot-reload.
 * - In local standalone mode (`--standalone [--port N] [--open]`): serves the exact same
 *   UI & APIs on 127.0.0.1 with a local shim preload.js for quick browser verification.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

import { getPanelInstanceDir, writeJsonAtomic } from "../../scripts/install.mjs";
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

const STATIC_ASSETS = {
  "/styles.css": { file: "styles.css", type: "text/css; charset=utf-8" },
  "/i18n.js": { file: "i18n.js", type: "application/javascript; charset=utf-8" },
  "/app.js": { file: "app.js", type: "application/javascript; charset=utf-8" },
  "/model-picker.js": { file: "model-picker.js", type: "application/javascript; charset=utf-8" },
  "/role-form.js": { file: "role-form.js", type: "application/javascript; charset=utf-8" },
  "/logo.png": { file: "logo.png", type: "image/png", binary: true },
};

function readWebAsset(filename, binary = false) {
  return binary
    ? fs.readFileSync(path.join(WEB_DIR, filename))
    : fs.readFileSync(path.join(WEB_DIR, filename), "utf8");
}

function getWebAssetVersion() {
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

function buildStandalonePreloadJs(token, defaultWorkspace) {
  const safeToken = JSON.stringify(token);
  const safeWorkspace = JSON.stringify(defaultWorkspace ? [`file://${defaultWorkspace}`] : []);
  return `(function() {
  const token = ${safeToken};
  const workspaces = ${safeWorkspace};
  const params = new URLSearchParams(window.location.search || "");
  const conversationId = params.get("conversationId") || "";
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
  codexBinaryPath,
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
  const preloadJs = hostPreload || buildStandalonePreloadJs(token, defaultWorkspace);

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
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
        });
        res.end(readWebAsset("index.html"));
        return;
      }
      if (pathname === "/preload.js") {
        if (!hostPreload && req.headers["sec-fetch-site"] === "cross-site") {
          res.writeHead(403).end();
          return;
        }
        res.writeHead(200, {
          "Content-Type": "application/javascript; charset=utf-8",
          "Cache-Control": "no-store",
          ...(!hostPreload ? { "Cross-Origin-Resource-Policy": "same-origin" } : {}),
        });
        res.end(preloadJs);
        return;
      }
      if (STATIC_ASSETS[pathname]) {
        const meta = STATIC_ASSETS[pathname];
        res.writeHead(200, {
          "Content-Type": meta.type,
          "Cache-Control": "no-store",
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

const isDirectEntry =
  process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectEntry && process.env.AGY_ORCH_PANEL_NO_LISTEN !== "1") {
  const isStandalone = process.argv.includes("--standalone") || !process.env.ANTIGRAVITY_SIDECAR_WEB_PORT;
  const portArgIdx = process.argv.indexOf("--port");
  const port = isStandalone
    ? portArgIdx >= 0
      ? Number(process.argv[portArgIdx + 1]) || 0
      : 0
    : Number.parseInt(process.env.ANTIGRAVITY_SIDECAR_WEB_PORT || "0", 10);

  const token = (!isStandalone && process.env.ANTIGRAVITY_SIDECAR_UI_TOKEN) || crypto.randomBytes(16).toString("hex");
  const settingsToken = crypto.randomBytes(18).toString("base64url");

  let shuttingDown = false;
  let panel = null;
  let stopSettingsBridge;
  let instanceFile;
  const gracefulExit = async (reason = "shutdown") => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[sidecar] retiring (${reason})`);
    stopSettingsBridge?.();
    try {
      await panel?.close();
      if (instanceFile) fs.rmSync(instanceFile, { force: true });
    } catch {
      // ignore
    }
    process.exit(0);
  };

  const defaultWorkspace = isStandalone ? process.cwd() : "";
  panel = createPanelServer({
    port,
    token,
    settingsToken,
    isStandalone,
    defaultConversationId: process.env.ANTIGRAVITY_CONVERSATION_ID || "",
    defaultWorkspace,
    onHotReload: () => {
      void gracefulExit("hot-reload");
    },
  });

  const actualPort = await panel.listen();
  try {
    instanceFile = path.join(getPanelInstanceDir(), `${process.pid}.json`);
    writeJsonAtomic(instanceFile, { port: actualPort, bootId: panel.bootId, pluginRoot: PLUGIN_ROOT, token: settingsToken });
  } catch {
    instanceFile = undefined;
  }
  if (isStandalone) {
    const url = `http://${BIND_HOST}:${actualPort}/global`;
    console.log(`[agy-orch panel standalone] listening on ${url}`);
    if (process.argv.includes("--open")) {
      const opener =
        process.platform === "darwin" ? "open" : process.platform === "win32" ? "cmd.exe" : "xdg-open";
      const args = process.platform === "win32" ? ["/d", "/s", "/c", "start", "", url] : [url];
      try {
        const child = spawn(opener, args, { stdio: "ignore", detached: true });
        if (typeof child.unref === "function") child.unref();
      } catch {
        // ignore
      }
    }
  } else {
    console.log(`[sidecar] listening on ${BIND_HOST}:${actualPort}`);
    try {
      stopSettingsBridge = startSettingsBridge({ port: actualPort, token: settingsToken, bootId: panel.bootId });
    } catch {
      // The panel remains usable without a host settings bridge.
    }

    // Zero-restart hot-retire when backend files change on disk (matches chuanban-token-analytics)
    const watchedFiles = ["main.mjs", "api-router.mjs", "acp-client.mjs", "acp-catalog.mjs", "acp-supervisor.mjs", "agy-models.mjs", "archive-store.mjs", "backend-settings.mjs", "run-store.mjs", "codex-rpc.mjs", "codex-supervisor.mjs",
      "settings-bridge.mjs", "settings-inject.js", "role-settings.mjs", "web/i18n.js", "web/model-picker.js", "web/role-form.js", "../../scripts/install.mjs"].map(
      (f) => path.join(__dirname, f)
    );
    const readSig = () =>
      watchedFiles
        .map((p) => {
          try {
            const st = fs.statSync(p);
            return `${Math.floor(st.mtimeMs)}:${st.size}`;
          } catch {
            return "missing";
          }
        })
        .join("|");
    const bootSig = readSig();
    const timer = setInterval(() => {
      const curSig = readSig();
      if (curSig !== bootSig && !curSig.includes("missing") && !panel.codexSupervisor.hasActiveWork && !panel.acpSupervisor.hasActiveWork) {
        const settled = watchedFiles.every((p) => {
          try {
            return Date.now() - fs.statSync(p).mtimeMs >= 300;
          } catch {
            return false;
          }
        });
        if (settled) {
          clearInterval(timer);
          void gracefulExit("file-change");
        }
      }
    }, 3000);
    if (typeof timer.unref === "function") timer.unref();
  }

  process.on("SIGINT", () => void gracefulExit("SIGINT"));
  process.on("SIGTERM", () => void gracefulExit("SIGTERM"));
}
