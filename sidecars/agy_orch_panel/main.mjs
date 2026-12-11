/**
 * Antigravity Native UI Plugin (Sidecar) entrypoint for agy-orch (Orch 控制台).
 *
 * Runs as a lightweight, self-supervised Blue-Green reverse-proxy process that owns the
 * public loopback port (`127.0.0.1:${ANTIGRAVITY_SIDECAR_WEB_PORT}` or standalone port)
 * permanently while spawning `worker.mjs` in a fresh child process on every hot-update,
 * hot-reload, or backend file change. This guarantees real zero-restart backend + frontend
 * updates without relying on the host app to respawn an exited sidecar process.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

import { getPanelInstanceDir, writeJsonAtomic } from "../../scripts/install.mjs";

export { createPanelServer, getWebAssetVersion, injectAssetVersion } from "./worker.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = path.resolve(__dirname, "../..");
const WORKER_PATH = path.join(__dirname, "worker.mjs");
const BIND_HOST = "127.0.0.1";

const SKIP_WATCH_REL = new Set([
  path.join("web", "app.js"),
  path.join("web", "styles.css"),
  path.join("web", "index.html"),
  path.join("web", "logo.png"),
  path.join("web", "logo-mono.svg"),
]);

function collectWatchedFiles() {
  const files = [];
  const walk = (dir, baseRel = "", filterSkip = false) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
      const full = path.join(dir, entry.name);
      const rel = baseRel ? path.join(baseRel, entry.name) : entry.name;
      if (entry.isDirectory()) {
        walk(full, rel, filterSkip);
      } else if (entry.isFile() && /\.(mjs|js|ts|json)$/.test(entry.name)) {
        if (filterSkip && SKIP_WATCH_REL.has(rel)) continue;
        files.push(full);
      }
    }
  };
  walk(__dirname, "", true);
  walk(path.join(PLUGIN_ROOT, "skills", "agy-orch", "scripts", "runtime"));
  files.push(path.join(PLUGIN_ROOT, "scripts", "install.mjs"));
  files.push(path.join(PLUGIN_ROOT, "plugin.json"));
  files.sort();
  return files;
}

function readWatchedSignature() {
  const files = collectWatchedFiles();
  let newestMtime = 0;
  const sig = files
    .map((p) => {
      try {
        const st = fs.statSync(p);
        if (st.mtimeMs > newestMtime) newestMtime = st.mtimeMs;
        return `${p}:${Math.floor(st.mtimeMs)}:${st.size}`;
      } catch {
        return `${p}:missing`;
      }
    })
    .join("|");
  return { sig, newestMtime };
}

function spawnWorkerProcess({ publicPort, token, settingsToken, isStandalone, defaultWorkspace }) {
  const workerExecArgv = process.execArgv.filter((arg) => !/^--(inspect|debug)/.test(arg));
  const child = spawn(process.execPath, [...workerExecArgv, WORKER_PATH], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      AGY_ORCH_SIDECAR_WORKER: "1",
      AGY_ORCH_SUPERVISOR_PROTOCOL: "2",
      AGY_ORCH_PUBLIC_PORT: String(publicPort),
      AGY_ORCH_UI_TOKEN: token,
      AGY_ORCH_SETTINGS_TOKEN: settingsToken,
      AGY_ORCH_STANDALONE: isStandalone ? "1" : "0",
      AGY_ORCH_DEFAULT_WORKSPACE: defaultWorkspace,
    },
    stdio: ["ignore", "inherit", "inherit", "ipc"],
  });

  const readyPromise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error("Timed out waiting for sidecar worker to boot"));
    }, 15_000);
    const onMessage = (msg) => {
      if (msg && msg.type === "ready" && Number.isInteger(msg.port) && msg.port > 0) {
        cleanup();
        resolve({ port: msg.port, bootId: String(msg.bootId || ""), pid: msg.pid || child.pid });
      }
    };
    const onError = (err) => {
      cleanup();
      reject(err);
    };
    const onExit = (code, signal) => {
      cleanup();
      reject(new Error(`Sidecar worker exited before ready (code=${code}, signal=${signal})`));
    };
    const cleanup = () => {
      clearTimeout(timer);
      child.off("message", onMessage);
      child.off("error", onError);
      child.off("exit", onExit);
    };
    child.on("message", onMessage);
    child.once("error", onError);
    child.once("exit", onExit);
  });

  return { child, readyPromise };
}

async function stopWorkerGracefully(worker) {
  if (!worker?.child) return;
  const { child } = worker;
  if (child.exitCode !== null || child.signalCode !== null) return;
  await new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(termTimer);
      clearTimeout(killTimer);
      child.off("exit", finish);
      resolve();
    };
    child.once("exit", finish);
    try {
      if (child.connected) child.send({ type: "shutdown" });
      else child.kill("SIGTERM");
    } catch {
      try { child.kill("SIGTERM"); } catch { finish(); }
    }
    const termTimer = setTimeout(() => {
      try { child.kill("SIGTERM"); } catch { /* ignore */ }
    }, 1200);
    const killTimer = setTimeout(() => {
      try { child.kill("SIGKILL"); } catch { /* ignore */ }
      finish();
    }, 4000);
    termTimer.unref?.();
    killTimer.unref?.();
  });
}

async function fetchWorkerHealth(worker) {
  if (!worker?.port) return null;
  try {
    const res = await fetch(`http://${BIND_HOST}:${worker.port}/api/health`, {
      signal: AbortSignal.timeout(2000),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function checkWorkerIdle(worker) {
  const data = await fetchWorkerHealth(worker);
  return Boolean(data?.ok && !data?.hasActiveWork);
}

async function checkWorkerHasRunningWork(worker) {
  const data = await fetchWorkerHealth(worker);
  if (!data?.ok) return false;
  return Boolean(data.hasRunningWork ?? data.hasActiveWork);
}

const isDirectEntry =
  process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectEntry && process.env.AGY_ORCH_PANEL_NO_LISTEN !== "1") {
  const isStandalone = process.argv.includes("--standalone") || !process.env.ANTIGRAVITY_SIDECAR_WEB_PORT;
  const portArgIdx = process.argv.indexOf("--port");
  const requestedPort = isStandalone
    ? portArgIdx >= 0
      ? Number(process.argv[portArgIdx + 1]) || 0
      : 0
    : Number.parseInt(process.env.ANTIGRAVITY_SIDECAR_WEB_PORT || "0", 10);

  const token = (!isStandalone && process.env.ANTIGRAVITY_SIDECAR_UI_TOKEN) || crypto.randomBytes(16).toString("hex");
  const settingsToken = crypto.randomBytes(18).toString("base64url");
  const defaultWorkspace = isStandalone ? process.cwd() : "";

  let shuttingDown = false;
  let actualPort = requestedPort;
  let activeWorker = null; // { child, port, bootId, pid, retiring }
  let stagedSwap = null; // { requestId, worker, prev, reason, force, commitTimer }
  let swapPromise = null;
  let instanceFile = "";
  let crashTimestamps = [];
  let lastWatchedSig = readWatchedSignature().sig;

  const persistInstanceFile = (bootId) => {
    try {
      instanceFile = path.join(getPanelInstanceDir(), `${process.pid}.json`);
      writeJsonAtomic(instanceFile, {
        port: actualPort,
        bootId,
        pluginRoot: PLUGIN_ROOT,
        token: settingsToken,
      });
    } catch {
      instanceFile = "";
    }
  };

  const sendWorkerMessage = (worker, payload) => {
    try {
      if (worker?.child?.connected) worker.child.send(payload);
    } catch {
      // ignore if worker exited
    }
  };

  const abortStagedSwap = async (requestId = null) => {
    if (!stagedSwap) return;
    if (requestId && stagedSwap.requestId !== requestId) return;
    const swap = stagedSwap;
    stagedSwap = null;
    if (swap.commitTimer) clearTimeout(swap.commitTimer);
    swap.worker.retiring = true;
    await stopWorkerGracefully(swap.worker);
    lastWatchedSig = readWatchedSignature().sig;
  };

  const commitStagedSwap = (requestId) => {
    if (shuttingDown || !stagedSwap || stagedSwap.requestId !== requestId) {
      return Promise.resolve(false);
    }
    const swap = stagedSwap;
    stagedSwap = null;
    if (swap.commitTimer) clearTimeout(swap.commitTimer);
    const runCommit = (async () => {
      if (shuttingDown || swap.worker.child.exitCode !== null || swap.worker.child.signalCode !== null) {
        return false;
      }
      if (!swap.force && swap.prev && swap.prev === activeWorker && (await checkWorkerHasRunningWork(swap.prev))) {
        console.warn(`[sidecar] aborted staged swap (${swap.reason}): active work detected on current worker`);
        swap.worker.retiring = true;
        await stopWorkerGracefully(swap.worker);
        return false;
      }
      const prev = activeWorker;
      attachWorkerHandlers(swap.worker);
      activeWorker = swap.worker;
      persistInstanceFile(swap.worker.bootId);
      lastWatchedSig = readWatchedSignature().sig;
      if (prev) {
        prev.retiring = true;
        console.log(`[sidecar] hot-swapped worker (${swap.reason}): ${prev.bootId} -> ${swap.worker.bootId} (port ${actualPort})`);
        await stopWorkerGracefully(prev);
      }
      sendWorkerMessage(swap.worker, { type: "activate", publicPort: actualPort });
      return true;
    })().finally(() => {
      if (swapPromise === runCommit) swapPromise = null;
    });
    swapPromise = runCommit;
    return runCommit;
  };

  const prepareStagedSwap = (requestingWorker, { requestId, reason = "hot-reload", force = false } = {}) => {
    if (!requestId) return Promise.resolve(false);
    if (shuttingDown || swapPromise || stagedSwap || requestingWorker !== activeWorker) {
      sendWorkerMessage(requestingWorker, {
        type: "prepare-reload-result",
        requestId,
        ok: false,
        error: "Another sidecar worker reload is already in progress.",
      });
      return Promise.resolve(false);
    }
    const runPrepare = (async () => {
      const { child, readyPromise } = spawnWorkerProcess({
        publicPort: actualPort,
        token,
        settingsToken,
        isStandalone,
        defaultWorkspace,
      });
      let info;
      try {
        info = await readyPromise;
      } catch (err) {
        const message = err?.message || String(err);
        console.error(`[sidecar] failed to boot staged replacement worker (${reason}):`, message);
        try { child.kill("SIGKILL"); } catch { /* ignore */ }
        lastWatchedSig = readWatchedSignature().sig;
        sendWorkerMessage(requestingWorker, {
          type: "prepare-reload-result",
          requestId,
          ok: false,
          error: message,
        });
        return false;
      }
      if (shuttingDown || requestingWorker !== activeWorker) {
        await stopWorkerGracefully({ child });
        return false;
      }
      const next = { child, port: info.port, bootId: info.bootId, pid: info.pid, retiring: false };
      child.once("exit", () => {
        if (stagedSwap?.worker === next) {
          if (stagedSwap.commitTimer) clearTimeout(stagedSwap.commitTimer);
          stagedSwap = null;
        }
      });
      const commitTimer = setTimeout(() => {
        if (stagedSwap?.requestId === requestId) {
          void commitStagedSwap(requestId);
        }
      }, 5000);
      commitTimer.unref?.();
      stagedSwap = {
        requestId,
        worker: next,
        prev: requestingWorker,
        reason,
        force: Boolean(force),
        commitTimer,
      };
      sendWorkerMessage(requestingWorker, {
        type: "prepare-reload-result",
        requestId,
        ok: true,
        bootId: next.bootId,
        pid: next.pid,
      });
      return true;
    })().finally(() => {
      if (swapPromise === runPrepare) swapPromise = null;
    });
    swapPromise = runPrepare;
    return runPrepare;
  };

  const attachWorkerHandlers = (worker) => {
    worker.child.on("message", (msg) => {
      if (!msg || typeof msg !== "object" || worker !== activeWorker || shuttingDown) return;
      if (msg.type === "prepare-reload") {
        void prepareStagedSwap(worker, msg);
      } else if (msg.type === "commit-reload") {
        void commitStagedSwap(msg.requestId);
      } else if (msg.type === "abort-reload") {
        void abortStagedSwap(msg.requestId);
      } else if (msg.type === "sync-watched-sig") {
        lastWatchedSig = readWatchedSignature().sig;
      } else if (msg.type === "request-reload") {
        void swapWorker(msg.reason || "hot-reload", { force: Boolean(msg.force) }).then((ok) => {
          if (!ok && worker === activeWorker) {
            sendWorkerMessage(worker, {
              type: "reload-result",
              requestId: msg.requestId || null,
              ok: false,
              error: "Replacement worker failed to boot or active work prevented reload.",
            });
          }
        });
      }
    });
    worker.child.once("exit", (code, signal) => {
      if (shuttingDown || worker.retiring || worker !== activeWorker) return;
      activeWorker = null;
      console.error(`[sidecar] worker exited unexpectedly (code=${code}, signal=${signal})`);
      const now = Date.now();
      crashTimestamps = crashTimestamps.filter((ts) => now - ts < 30_000);
      crashTimestamps.push(now);
      if (crashTimestamps.length <= 5) {
        setTimeout(() => {
          if (!shuttingDown && !activeWorker) void swapWorker("crash-recovery");
        }, Math.min(250 * crashTimestamps.length, 1500)).unref?.();
      }
    });
  };

  const swapWorker = (reason = "boot", { force = false } = {}) => {
    if (shuttingDown || stagedSwap) return Promise.resolve(false);
    if (swapPromise) return swapPromise;
    swapPromise = (async () => {
      const prev = activeWorker;
      const { child, readyPromise } = spawnWorkerProcess({
        publicPort: actualPort,
        token,
        settingsToken,
        isStandalone,
        defaultWorkspace,
      });
      let info;
      try {
        info = await readyPromise;
      } catch (err) {
        console.error(`[sidecar] failed to boot replacement worker (${reason}):`, err?.message || err);
        try { child.kill("SIGKILL"); } catch { /* ignore */ }
        return false;
      }
      if (shuttingDown) {
        await stopWorkerGracefully({ child });
        return false;
      }
      if (prev && !force && reason !== "boot" && reason !== "initial-boot" && reason !== "crash-recovery") {
        if (await checkWorkerHasRunningWork(prev)) {
          console.warn(`[sidecar] deferred worker swap (${reason}): active work detected on current worker`);
          await stopWorkerGracefully({ child });
          return false;
        }
      }
      const next = { child, port: info.port, bootId: info.bootId, pid: info.pid, retiring: false };
      attachWorkerHandlers(next);
      activeWorker = next;
      persistInstanceFile(next.bootId);
      lastWatchedSig = readWatchedSignature().sig;
      if (prev) {
        prev.retiring = true;
        console.log(`[sidecar] hot-swapped worker (${reason}): ${prev.bootId} -> ${next.bootId} (port ${actualPort})`);
        await stopWorkerGracefully(prev);
      }
      sendWorkerMessage(next, { type: "activate", publicPort: actualPort });
      return true;
    })().finally(() => {
      swapPromise = null;
    });
    return swapPromise;
  };

  const waitForActiveWorker = async (timeoutMs = 8000) => {
    if (activeWorker?.port) return activeWorker;
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline && !shuttingDown) {
      if (activeWorker?.port) return activeWorker;
      if (swapPromise) {
        await Promise.race([swapPromise, new Promise((r) => setTimeout(r, 250))]);
      } else {
        await new Promise((r) => setTimeout(r, 100));
      }
    }
    return activeWorker;
  };

  const proxyServer = http.createServer(async (req, res) => {
    const target = activeWorker?.port ? activeWorker : await waitForActiveWorker();
    if (!target?.port) {
      if (!res.headersSent) {
        res.writeHead(503, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
        res.end(JSON.stringify({ ok: false, error: "Sidecar worker is restarting, please retry." }));
      }
      return;
    }

    const headers = { ...req.headers };
    delete headers.connection;
    const proxyReq = http.request(
      {
        host: BIND_HOST,
        port: target.port,
        method: req.method,
        path: req.url,
        headers,
      },
      (proxyRes) => {
        if (!res.headersSent) {
          res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
        }
        proxyRes.pipe(res);
      },
    );

    proxyReq.on("error", () => {
      if (!res.headersSent) {
        res.writeHead(502, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
        res.end(JSON.stringify({ ok: false, error: "Sidecar worker temporarily unavailable." }));
      } else {
        res.destroy();
      }
    });

    req.on("aborted", () => proxyReq.destroy());
    res.on("close", () => {
      if (!res.writableEnded) proxyReq.destroy();
    });

    req.pipe(proxyReq);
  });

  await new Promise((resolve, reject) => {
    proxyServer.once("error", reject);
    proxyServer.listen(requestedPort, BIND_HOST, () => {
      proxyServer.removeListener("error", reject);
      resolve();
    });
  });
  const addr = proxyServer.address();
  actualPort = typeof addr === "object" && addr ? addr.port : requestedPort;

  const booted = await swapWorker("initial-boot");
  if (!booted) {
    process.exit(1);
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
    // Dynamic zero-downtime hot-swap when backend files change on disk
    const watchTimer = setInterval(async () => {
      if (shuttingDown || swapPromise || stagedSwap || !activeWorker) return;
      const { sig, newestMtime } = readWatchedSignature();
      if (sig === lastWatchedSig || sig.includes(":missing")) return;
      if (Date.now() - newestMtime < 350) return;
      if (await checkWorkerIdle(activeWorker)) {
        await swapWorker("file-change");
      }
    }, 3000);
    watchTimer.unref?.();
  }

  const gracefulExit = async (reason = "shutdown") => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[sidecar] shutting down (${reason})`);
    try {
      if (instanceFile) fs.rmSync(instanceFile, { force: true });
    } catch {
      // ignore
    }
    try {
      proxyServer.closeIdleConnections?.();
      await Promise.race([
        new Promise((resolve) => proxyServer.close(() => resolve())),
        new Promise((resolve) => setTimeout(resolve, 1500)),
      ]);
    } catch {
      // ignore
    }
    if (stagedSwap) {
      await abortStagedSwap();
    }
    if (activeWorker) {
      activeWorker.retiring = true;
      await stopWorkerGracefully(activeWorker);
    }
    process.exit(0);
  };

  process.on("SIGINT", () => void gracefulExit("SIGINT"));
  process.on("SIGTERM", () => void gracefulExit("SIGTERM"));
}
