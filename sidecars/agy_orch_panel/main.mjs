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
const DEFAULT_SWAP_TIMEOUT_MS = (() => {
  const raw = Number(process.env.AGY_ORCH_SWAP_TIMEOUT_MS);
  return Number.isFinite(raw) && raw >= 200 ? Math.floor(raw) : 15_000;
})();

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

function spawnWorkerProcess({
  publicPort,
  token,
  settingsToken,
  isStandalone,
  defaultWorkspace,
  readyTimeoutMs = DEFAULT_SWAP_TIMEOUT_MS,
}) {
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
    }, Math.max(100, readyTimeoutMs));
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

async function fetchWorkerHealth(worker, timeoutMs = 2000) {
  if (!worker?.port) return null;
  try {
    const res = await fetch(`http://${BIND_HOST}:${worker.port}/api/health`, {
      signal: AbortSignal.timeout(Math.max(50, timeoutMs)),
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

async function checkWorkerHasRunningWork(worker, timeoutMs = 2000) {
  const data = await fetchWorkerHealth(worker, timeoutMs);
  if (!data?.ok) return false;
  return Boolean(data.hasRunningWork ?? data.hasActiveWork);
}

async function verifyReplacementWorkerAlive(
  worker,
  publicPort,
  { deadline = Date.now() + DEFAULT_SWAP_TIMEOUT_MS, cancelPromise = null, isCancelled = () => false } = {},
) {
  const { child } = worker;
  let exitedMsg = "";
  const remaining = () => deadline - Date.now();
  const abortedError = () => {
    if (isCancelled()) return "Replacement worker swap was cancelled";
    if (remaining() <= 0) return "Timed out waiting for replacement sidecar worker liveness check";
    return null;
  };
  const exitPromise = new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) {
      resolve(`exited immediately (code=${child.exitCode}, signal=${child.signalCode})`);
      return;
    }
    child.once("exit", (code, signal) => {
      resolve(`exited after ready (code=${code}, signal=${signal})`);
    });
  });

  const raceWithAbort = (workPromise) => {
    const rem = remaining();
    if (rem <= 0) {
      return Promise.resolve({ aborted: true, error: "Timed out waiting for replacement sidecar worker liveness check" });
    }
    let timer;
    const timeoutPromise = new Promise((resolve) => {
      timer = setTimeout(
        () => resolve({ aborted: true, error: "Timed out waiting for replacement sidecar worker liveness check" }),
        rem,
      );
    });
    const racers = [
      workPromise.then((value) => ({ aborted: false, value })),
      timeoutPromise,
    ];
    if (cancelPromise) {
      racers.push(cancelPromise.then((reason) => ({ aborted: true, error: reason || "Replacement worker swap was cancelled" })));
    }
    return Promise.race(racers).finally(() => clearTimeout(timer));
  };

  const probeHealth = async () => {
    const rem = remaining();
    if (rem <= 0) return false;
    const data = await fetchWorkerHealth(worker, Math.min(2000, rem));
    return Boolean(data?.ok && data?.bootId === worker.bootId);
  };

  const earlyAbort = abortedError();
  if (earlyAbort) return { ok: false, error: earlyAbort };

  try {
    if (child.connected) child.send({ type: "activate", publicPort });
    else return { ok: false, error: "Replacement worker IPC disconnected before activation" };
  } catch (err) {
    return { ok: false, error: `Failed to activate replacement worker: ${err?.message || err}` };
  }

  const probe1Res = await raceWithAbort(
    Promise.race([
      probeHealth(),
      exitPromise.then((msg) => {
        exitedMsg = msg;
        return false;
      }),
    ]),
  );
  if (probe1Res.aborted) return { ok: false, error: probe1Res.error };
  if (!probe1Res.value || exitedMsg || child.exitCode !== null || child.signalCode !== null) {
    return { ok: false, error: exitedMsg || "Replacement worker failed initial /api/health probe" };
  }

  const settleMs = Math.min(80, Math.max(0, remaining()));
  let settleTimer;
  const settleRes = await raceWithAbort(
    Promise.race([
      new Promise((resolve) => {
        settleTimer = setTimeout(() => resolve("alive"), settleMs);
      }),
      exitPromise.then((msg) => {
        exitedMsg = msg;
        return "exited";
      }),
    ]).finally(() => clearTimeout(settleTimer)),
  );
  if (settleRes.aborted) return { ok: false, error: settleRes.error };
  if (settleRes.value !== "alive" || exitedMsg || child.exitCode !== null || child.signalCode !== null) {
    return { ok: false, error: exitedMsg || "Replacement worker exited during startup verification" };
  }

  const probe2Res = await raceWithAbort(
    Promise.race([
      probeHealth(),
      exitPromise.then((msg) => {
        exitedMsg = msg;
        return false;
      }),
    ]),
  );
  if (probe2Res.aborted) return { ok: false, error: probe2Res.error };
  if (!probe2Res.value || exitedMsg || child.exitCode !== null || child.signalCode !== null) {
    return { ok: false, error: exitedMsg || "Replacement worker failed post-settle /api/health probe" };
  }

  const finalAbort = abortedError();
  if (finalAbort) return { ok: false, error: finalAbort };
  return { ok: true };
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
  const retiringWorkers = new Map(); // requestId -> { worker, timer }
  let activeSwap = null; // { requestId, cancelled, child, cancel(reason) }
  let swapPromise = null;
  let instanceFile = "";
  let crashTimestamps = [];
  let lastWatchedSig = readWatchedSignature().sig;

  const persistInstanceFile = (bootId) => {
    const targetFile = path.join(getPanelInstanceDir(), `${process.pid}.json`);
    try {
      writeJsonAtomic(targetFile, {
        port: actualPort,
        bootId,
        pluginRoot: PLUGIN_ROOT,
        token: settingsToken,
      });
      instanceFile = targetFile;
      return { ok: true, file: targetFile };
    } catch (err) {
      return { ok: false, error: err?.message || String(err) };
    }
  };

  const sendWorkerMessage = (worker, payload) => {
    try {
      if (worker?.child?.connected) worker.child.send(payload);
    } catch {
      // ignore if worker exited
    }
  };

  const finalizeRetiringWorker = async (requestId) => {
    const entry = retiringWorkers.get(requestId);
    if (!entry) return;
    retiringWorkers.delete(requestId);
    if (entry.timer) clearTimeout(entry.timer);
    await stopWorkerGracefully(entry.worker);
  };

  const performCoordinatedSwap = (
    requestingWorker,
    { requestId, reason = "hot-reload", force = false, timeoutMs = DEFAULT_SWAP_TIMEOUT_MS } = {},
  ) => {
    if (!requestId) return Promise.resolve(false);
    if (shuttingDown || swapPromise || requestingWorker !== activeWorker) {
      sendWorkerMessage(requestingWorker, {
        type: "swap-reload-result",
        requestId,
        ok: false,
        error: "Another sidecar worker reload is already in progress.",
      });
      return Promise.resolve(false);
    }

    const budgetMs =
      Number.isFinite(Number(timeoutMs)) && Number(timeoutMs) >= 200
        ? Math.floor(Number(timeoutMs))
        : DEFAULT_SWAP_TIMEOUT_MS;
    const deadline = Date.now() + budgetMs;

    let resolveCancel;
    const cancelPromise = new Promise((resolve) => {
      resolveCancel = resolve;
    });
    const swapState = {
      requestId,
      cancelled: false,
      cancelReason: "",
      child: null,
      cancel(cancelReason = "Replacement worker swap was cancelled") {
        if (this.cancelled) return;
        this.cancelled = true;
        this.cancelReason = cancelReason;
        if (this.child && this.child.exitCode === null && this.child.signalCode === null) {
          try { this.child.kill("SIGKILL"); } catch { /* ignore */ }
        }
        resolveCancel(cancelReason);
      },
    };
    activeSwap = swapState;

    const deadlineTimer = setTimeout(() => {
      swapState.cancel("Timed out waiting for replacement sidecar worker swap");
    }, budgetMs);
    deadlineTimer.unref?.();

    const isAborted = () =>
      shuttingDown || swapState.cancelled || Date.now() >= deadline || requestingWorker !== activeWorker;
    const abortReason = () =>
      swapState.cancelReason ||
      (Date.now() >= deadline ? "Timed out waiting for replacement sidecar worker swap" : "Sidecar worker swap aborted");

    const runSwap = (async () => {
      const failSwap = (error, code = "") => {
        if (swapState.child && swapState.child.exitCode === null && swapState.child.signalCode === null) {
          try { swapState.child.kill("SIGKILL"); } catch { /* ignore */ }
        }
        lastWatchedSig = readWatchedSignature().sig;
        sendWorkerMessage(requestingWorker, {
          type: "swap-reload-result",
          requestId,
          ok: false,
          ...(code ? { code } : {}),
          error,
        });
        return false;
      };

      const { child, readyPromise } = spawnWorkerProcess({
        publicPort: actualPort,
        token,
        settingsToken,
        isStandalone,
        defaultWorkspace,
        readyTimeoutMs: Math.max(100, deadline - Date.now()),
      });
      swapState.child = child;

      let info;
      try {
        info = await Promise.race([
          readyPromise,
          cancelPromise.then((cancelMsg) => {
            throw new Error(cancelMsg);
          }),
        ]);
      } catch (err) {
        const message = err?.message || String(err);
        console.error(`[sidecar] failed to boot replacement worker (${reason}):`, message);
        return failSwap(message);
      }

      if (isAborted()) {
        await stopWorkerGracefully({ child });
        return failSwap(abortReason());
      }

      const next = { child, port: info.port, bootId: info.bootId, pid: info.pid, retiring: false };
      const verified = await verifyReplacementWorkerAlive(next, actualPort, {
        deadline,
        cancelPromise,
        isCancelled: () => swapState.cancelled || shuttingDown,
      });
      if (!verified.ok) {
        console.error(`[sidecar] replacement worker failed liveness check (${reason}):`, verified.error);
        return failSwap(verified.error);
      }
      if (isAborted()) {
        next.retiring = true;
        await stopWorkerGracefully(next);
        return failSwap(abortReason());
      }

      if (!force) {
        const rem = deadline - Date.now();
        if (rem <= 0) {
          next.retiring = true;
          await stopWorkerGracefully(next);
          return failSwap(abortReason());
        }
        const hasWork = await Promise.race([
          checkWorkerHasRunningWork(requestingWorker, Math.min(2000, rem)),
          cancelPromise.then(() => "cancelled"),
        ]);
        if (hasWork === "cancelled" || isAborted()) {
          next.retiring = true;
          await stopWorkerGracefully(next);
          return failSwap(abortReason());
        }
        if (hasWork) {
          console.warn(`[sidecar] aborted swap (${reason}): active work detected on current worker`);
          next.retiring = true;
          await stopWorkerGracefully(next);
          return failSwap("Active work detected on current worker before cutover.", "ACTIVE_WORK_IN_PROGRESS");
        }
      }

      if (isAborted()) {
        next.retiring = true;
        await stopWorkerGracefully(next);
        return failSwap(abortReason());
      }

      // Persist updated instance metadata BEFORE switching activeWorker so a read-only
      // panel-instances directory never leaves a stale bootId behind on disk.
      const shouldRequireInstanceFile = Boolean(instanceFile) || fs.existsSync(getPanelInstanceDir());
      const persisted = persistInstanceFile(next.bootId);
      if (!persisted.ok && shouldRequireInstanceFile) {
        console.error(`[sidecar] failed to update panel instance metadata (${reason}):`, persisted.error);
        next.retiring = true;
        await stopWorkerGracefully(next);
        return failSwap(`Failed to persist panel instance metadata: ${persisted.error}`);
      }

      if (isAborted()) {
        if (persisted.ok && activeWorker?.bootId) {
          persistInstanceFile(activeWorker.bootId);
        }
        next.retiring = true;
        await stopWorkerGracefully(next);
        return failSwap(abortReason());
      }

      // Cut over traffic BEFORE acknowledging swap-reload-result so the caller only receives
      // HTTP 200 after the replacement worker is already active, healthy, and discoverable.
      const prev = activeWorker;
      attachWorkerHandlers(next);
      activeWorker = next;
      lastWatchedSig = readWatchedSignature().sig;
      if (prev) {
        prev.retiring = true;
        const timer = setTimeout(() => {
          void finalizeRetiringWorker(requestId);
        }, 1500);
        timer.unref?.();
        retiringWorkers.set(requestId, { worker: prev, timer });
        console.log(`[sidecar] hot-swapped worker (${reason}): ${prev.bootId} -> ${next.bootId} (port ${actualPort})`);
      }
      sendWorkerMessage(requestingWorker, {
        type: "swap-reload-result",
        requestId,
        ok: true,
        swapped: true,
        bootId: next.bootId,
        pid: next.pid,
      });
      return true;
    })().finally(() => {
      clearTimeout(deadlineTimer);
      if (activeSwap === swapState) activeSwap = null;
      if (swapPromise === runSwap) swapPromise = null;
    });
    swapPromise = runSwap;
    return runSwap;
  };

  const attachWorkerHandlers = (worker) => {
    worker.child.on("message", (msg) => {
      if (!msg || typeof msg !== "object" || shuttingDown) return;
      if (msg.type === "retire-done" && typeof msg.requestId === "string") {
        void finalizeRetiringWorker(msg.requestId);
        return;
      }
      if (msg.type === "cancel-swap" && typeof msg.requestId === "string") {
        if (activeSwap?.requestId === msg.requestId) {
          activeSwap.cancel("Replacement worker swap cancelled by worker timeout");
        }
        return;
      }
      if (worker !== activeWorker) return;
      if (msg.type === "swap-reload") {
        void performCoordinatedSwap(worker, msg);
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
    if (shuttingDown) return Promise.resolve(false);
    if (swapPromise) return swapPromise;
    swapPromise = (async () => {
      const prev = activeWorker;
      const { child, readyPromise } = spawnWorkerProcess({
        publicPort: actualPort,
        token,
        settingsToken,
        isStandalone,
        defaultWorkspace,
        readyTimeoutMs:
          reason === "initial-boot" || reason === "boot"
            ? Math.max(15_000, DEFAULT_SWAP_TIMEOUT_MS)
            : DEFAULT_SWAP_TIMEOUT_MS,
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
      const next = { child, port: info.port, bootId: info.bootId, pid: info.pid, retiring: false };
      const shouldVerifyLiveness = Boolean(prev) && reason !== "initial-boot" && reason !== "boot" && reason !== "crash-recovery";
      if (shouldVerifyLiveness) {
        const verified = await verifyReplacementWorkerAlive(next, actualPort);
        if (!verified.ok) {
          console.error(`[sidecar] replacement worker failed liveness check (${reason}):`, verified.error);
          try { child.kill("SIGKILL"); } catch { /* ignore */ }
          return false;
        }
      }
      if (prev && !force && reason !== "boot" && reason !== "initial-boot" && reason !== "crash-recovery") {
        if (await checkWorkerHasRunningWork(prev)) {
          console.warn(`[sidecar] deferred worker swap (${reason}): active work detected on current worker`);
          await stopWorkerGracefully(next);
          return false;
        }
      }
      const shouldRequireInstanceFile = Boolean(prev) && (Boolean(instanceFile) || fs.existsSync(getPanelInstanceDir()));
      const persisted = persistInstanceFile(next.bootId);
      if (!persisted.ok && shouldRequireInstanceFile) {
        console.error(`[sidecar] failed to update panel instance metadata (${reason}):`, persisted.error);
        next.retiring = true;
        await stopWorkerGracefully(next);
        return false;
      }
      attachWorkerHandlers(next);
      activeWorker = next;
      lastWatchedSig = readWatchedSignature().sig;
      if (prev) {
        prev.retiring = true;
        console.log(`[sidecar] hot-swapped worker (${reason}): ${prev.bootId} -> ${next.bootId} (port ${actualPort})`);
        await stopWorkerGracefully(prev);
      }
      if (!shouldVerifyLiveness) {
        sendWorkerMessage(next, { type: "activate", publicPort: actualPort });
      }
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
      if (shuttingDown || swapPromise || !activeWorker) return;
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
    if (activeSwap) {
      activeSwap.cancel("Supervisor shutting down");
    }
    await Promise.all([...retiringWorkers.keys()].map((reqId) => finalizeRetiringWorker(reqId)));
    if (activeWorker) {
      activeWorker.retiring = true;
      await stopWorkerGracefully(activeWorker);
    }
    process.exit(0);
  };

  process.on("SIGINT", () => void gracefulExit("SIGINT"));
  process.on("SIGTERM", () => void gracefulExit("SIGTERM"));
}
