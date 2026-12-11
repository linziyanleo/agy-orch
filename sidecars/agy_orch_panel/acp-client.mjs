/**
 * Standard Agent Client Protocol (ACP v1) JSON-RPC 2.0 over NDJSON stdio transport.
 * Works with any ACP-compliant CLI agent (`agy acp`, `qodercli --acp`, `opencode acp`,
 * `codex-acp`, `claude-agent-acp`, `pi-acp`, and user-configured custom ACP agents).
 */
import { EventEmitter } from "node:events";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { StringDecoder } from "node:string_decoder";

const SENSITIVE_HOST_ENV_KEYS = [
  "ANTIGRAVITY_LS_ADDRESS",
  "ANTIGRAVITY_CSRF_TOKEN",
  "ANTIGRAVITY_SIDECAR_UI_TOKEN",
  "ANTIGRAVITY_SIDECAR_WEB_PORT",
  "ANTIGRAVITY_AGENTAPI_EXE",
];

// Strip harness-injected isolated credential overrides so ACP agents see the user's real login
const HARNESS_ISOLATION_ENV_KEYS = [
  "GEMINI_HOME",
  "AGY_CLI_FORCE_FILE_TOKEN_STORAGE",
  "AGY_ACP_FORCE_FILE_STORAGE",
  "ANTIGRAVITY_APP_DATA_DIR",
];

const IS_WIN = process.platform === "win32";

function getWindowsExecutableExts() {
  const raw = (process.env.PATHEXT || ".COM;.EXE;.BAT;.CMD")
    .split(";")
    .map((e) => e.trim())
    .filter(Boolean)
    .map((e) => (e.startsWith(".") ? e.toLowerCase() : `.${e.toLowerCase()}`));
  const unique = [...new Set(raw)];
  const preferred = [".exe", ".cmd", ".bat", ".com"].filter((e) => unique.includes(e));
  return [...preferred, ...unique.filter((e) => !preferred.includes(e))];
}

function isExecutableFile(filePath) {
  try {
    const st = fs.statSync(filePath);
    if (!st.isFile()) return false;
    if (!IS_WIN) fs.accessSync(filePath, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function expandBinaryCandidates(dir, name) {
  if (!IS_WIN || path.extname(name)) return [path.join(dir, name)];
  return getWindowsExecutableExts().map((ext) => path.join(dir, `${name}${ext}`));
}

export function resolveExecutableInCommonPaths(binary) {
  if (!binary || typeof binary !== "string") return null;
  const trimmed = binary.trim();
  if (!trimmed) return null;
  if (path.isAbsolute(trimmed) || trimmed.includes("/") || (IS_WIN && trimmed.includes("\\"))) {
    if (isExecutableFile(trimmed)) return trimmed;
    if (IS_WIN && !path.extname(trimmed)) {
      for (const ext of getWindowsExecutableExts()) {
        if (isExecutableFile(`${trimmed}${ext}`)) return `${trimmed}${ext}`;
      }
    }
    return null;
  }

  const home = os.homedir();
  const candidates = [];
  const envPath = process.env.PATH || "";
  for (const dir of envPath.split(path.delimiter)) {
    if (dir) candidates.push(...expandBinaryCandidates(dir, trimmed));
  }
  const commonDirs = [
    path.join(home, ".local", "bin"),
    path.join(home, ".opencode", "bin"),
    path.join(home, ".pi", "agent", "bin"),
    path.join(home, ".gemini", "antigravity-insiders", "bin"),
    path.join(home, ".gemini", "antigravity", "bin"),
    "/opt/homebrew/bin",
    "/usr/local/bin",
    path.join(home, ".npm-global", "bin"),
    path.join(home, ".volta", "bin"),
    path.join(home, ".cargo", "bin"),
    path.dirname(process.execPath),
  ];
  if (IS_WIN) {
    const localAppData = process.env.LOCALAPPDATA || path.join(home, "AppData", "Local");
    const appData = process.env.APPDATA || path.join(home, "AppData", "Roaming");
    commonDirs.push(
      path.join(localAppData, "Programs", "OpenAI", "Codex", "bin"),
      path.join(appData, "npm"),
    );
  }
  for (const dir of commonDirs) {
    if (dir) candidates.push(...expandBinaryCandidates(dir, trimmed));
  }

  const nvmDir = path.join(home, ".nvm", "versions", "node");
  if (fs.existsSync(nvmDir)) {
    try {
      const versions = fs.readdirSync(nvmDir).sort().reverse();
      for (const v of versions) {
        candidates.push(...expandBinaryCandidates(path.join(nvmDir, v, "bin"), trimmed));
      }
    } catch {
      // ignore
    }
  }

  const seen = new Set();
  for (const cand of candidates) {
    if (!cand) continue;
    const key = IS_WIN ? cand.toLowerCase() : cand;
    if (seen.has(key)) continue;
    seen.add(key);
    if (isExecutableFile(cand)) return cand;
  }
  return null;
}

/**
 * Resolve ACP launch command & args for a discovered backend profile.
 * Returns `{ binaryPath, args, env }` or `null` if no ACP binary is available.
 */
export function resolveAcpLaunch(backend, { binaryOverride = "", extraArgs = [] } = {}) {
  const profile = backend?.profile || backend || {};
  const acpCfg = profile.acp && typeof profile.acp === "object" ? profile.acp : null;
  if (!acpCfg && !binaryOverride) return null;

  const candidates = [];
  if (binaryOverride) candidates.push(binaryOverride);
  if (acpCfg?.binary) candidates.push(acpCfg.binary);
  if (Array.isArray(acpCfg?.fallback_binaries)) {
    candidates.push(...acpCfg.fallback_binaries);
  }
  if (!acpCfg?.binary && (backend?.resolved_binary || profile.binary)) {
    candidates.push(backend?.resolved_binary || profile.binary);
  }

  let binaryPath = null;
  for (const cand of candidates) {
    const resolved = resolveExecutableInCommonPaths(cand);
    if (resolved) {
      binaryPath = resolved;
      break;
    }
  }
  if (!binaryPath) return null;

  const baseArgs = Array.isArray(acpCfg?.args) ? acpCfg.args.filter((a) => typeof a === "string") : [];
  const args = [...baseArgs, ...extraArgs.filter((a) => typeof a === "string")];
  const env = acpCfg?.env && typeof acpCfg.env === "object" ? acpCfg.env : {};
  return { binaryPath, args, env };
}

export function buildAcpEnv(binaryPath, extraEnv = {}, { stripHarnessIsolation = true } = {}) {
  const env = { ...process.env };
  for (const key of SENSITIVE_HOST_ENV_KEYS) {
    delete env[key];
  }
  if (stripHarnessIsolation) {
    for (const key of HARNESS_ISOLATION_ENV_KEYS) {
      delete env[key];
    }
  }
  const home = os.homedir();
  const extraDirs = [
    path.dirname(process.execPath),
    binaryPath ? path.dirname(binaryPath) : "",
    path.join(home, ".local", "bin"),
    path.join(home, ".opencode", "bin"),
    path.join(home, ".pi", "agent", "bin"),
    "/opt/homebrew/bin",
    "/opt/homebrew/sbin",
    "/usr/local/bin",
    "/usr/bin",
    "/bin",
  ].filter(Boolean);

  const currentParts = (env.PATH || "").split(path.delimiter).filter(Boolean);
  const merged = [];
  const seen = new Set();
  for (const p of [...currentParts, ...extraDirs]) {
    if (!seen.has(p)) {
      seen.add(p);
      merged.push(p);
    }
  }
  env.PATH = merged.join(path.delimiter);
  for (const [k, v] of Object.entries(extraEnv || {})) {
    if (typeof k === "string" && typeof v === "string") env[k] = v;
  }
  return env;
}

export class AcpRpcClient extends EventEmitter {
  #child = null;
  #nextId = 1;
  #pending = new Map();
  #stdoutDecoder = new StringDecoder("utf8");
  #stdoutBuffer = "";
  #stderrTail = [];
  #closed = false;
  #initialized = false;
  #initInfo = null;
  #generation = 1;

  constructor({
    binaryPath,
    args = [],
    env = {},
    cwd = process.cwd(),
    generation = 1,
    clientName = "agy_orch_panel",
    clientTitle = "Orch Console",
    clientVersion = "0.1.0",
    stripHarnessIsolation = true,
  } = {}) {
    super();
    this.binaryPath = binaryPath;
    this.args = Array.isArray(args) ? args : [];
    this.extraEnv = env;
    this.cwd = cwd;
    this.#generation = generation;
    this.clientName = clientName;
    this.clientTitle = clientTitle;
    this.clientVersion = clientVersion;
    this.stripHarnessIsolation = stripHarnessIsolation;
  }

  get generation() {
    return this.#generation;
  }

  get initialized() {
    return this.#initialized && !this.#closed;
  }

  get initInfo() {
    return this.#initInfo;
  }

  get pid() {
    return this.#child?.pid ?? null;
  }

  get stderrTail() {
    return this.#stderrTail.slice(-30);
  }

  async start({ timeoutMs = 15_000 } = {}) {
    if (!this.binaryPath) {
      throw new Error("ACP binary path is required");
    }
    const env = buildAcpEnv(this.binaryPath, this.extraEnv, {
      stripHarnessIsolation: this.stripHarnessIsolation,
    });
    const isWinBatch = IS_WIN && /\.(cmd|bat)$/i.test(this.binaryPath);
    this.#child = spawn(this.binaryPath, this.args, {
      cwd: this.cwd && fs.existsSync(this.cwd) ? this.cwd : os.homedir(),
      stdio: ["pipe", "pipe", "pipe"],
      env,
      detached: !IS_WIN,
      shell: isWinBatch,
      windowsHide: true,
    });

    this.#child.stdout.on("data", (chunk) => {
      this.#onStdoutData(chunk);
    });

    this.#child.stderr.on("data", (chunk) => {
      const text = chunk.toString("utf8");
      for (const line of text.split("\n")) {
        const trimmed = line.trim();
        if (trimmed) {
          this.#stderrTail.push(trimmed.slice(0, 600));
          if (this.#stderrTail.length > 80) this.#stderrTail.shift();
          this.emit("stderr", trimmed);
        }
      }
    });

    this.#child.on("error", (err) => {
      this.#handleClose(`spawn_error: ${err.message}`);
    });

    this.#child.on("exit", (code, signal) => {
      this.#handleClose(`exit code=${code} signal=${signal}`);
    });

    const initResult = await this.request(
      "initialize",
      {
        protocolVersion: 1,
        clientCapabilities: {},
        clientInfo: {
          name: this.clientName,
          title: this.clientTitle,
          version: this.clientVersion,
        },
      },
      timeoutMs,
    );

    this.#initialized = true;
    this.#initInfo = initResult || {};
    return this.#initInfo;
  }

  #onStdoutData(chunk) {
    this.#stdoutBuffer += this.#stdoutDecoder.write(chunk);
    let idx;
    while ((idx = this.#stdoutBuffer.indexOf("\n")) !== -1) {
      const line = this.#stdoutBuffer.slice(0, idx).trim();
      this.#stdoutBuffer = this.#stdoutBuffer.slice(idx + 1);
      if (!line || !line.startsWith("{")) continue;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        continue;
      }
      if (!msg || typeof msg !== "object") continue;

      const hasId = Object.prototype.hasOwnProperty.call(msg, "id") && msg.id !== undefined && msg.id !== null;
      const hasMethod = typeof msg.method === "string" && msg.method.length > 0;

      if (hasId && hasMethod) {
        this.emit("serverRequest", {
          id: msg.id,
          method: msg.method,
          params: msg.params ?? {},
          generation: this.#generation,
        });
      } else if (hasMethod && !hasId) {
        this.emit("notification", {
          method: msg.method,
          params: msg.params ?? {},
          generation: this.#generation,
        });
      } else if (hasId && !hasMethod) {
        const pending = this.#pending.get(msg.id);
        if (!pending) continue;
        this.#pending.delete(msg.id);
        clearTimeout(pending.timer);
        if (msg.error) {
          const err = new Error(msg.error.message || `ACP error (${msg.error.code})`);
          err.code = msg.error.code;
          err.data = msg.error.data;
          err.method = pending.method;
          pending.reject(err);
        } else {
          pending.resolve(msg.result);
        }
      }
    }
  }

  #writeFrame(obj) {
    if (this.#closed || !this.#child || !this.#child.stdin || this.#child.stdin.destroyed) {
      throw new Error("ACP transport is closed");
    }
    this.#child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...obj })}\n`, "utf8");
  }

  request(method, params = {}, timeoutMs = 30_000) {
    if (this.#closed || !this.#child) {
      return Promise.reject(new Error(`ACP process not running (method=${method})`));
    }
    const id = this.#nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        const err = new Error(`ACP RPC timeout after ${timeoutMs}ms: ${method}`);
        err.code = "RPC_TIMEOUT";
        err.method = method;
        reject(err);
      }, timeoutMs);
      if (typeof timer.unref === "function") timer.unref();
      this.#pending.set(id, { resolve, reject, timer, method });
      try {
        this.#writeFrame({ id, method, params });
      } catch (err) {
        clearTimeout(timer);
        this.#pending.delete(id);
        reject(err);
      }
    });
  }

  notify(method, params) {
    const frame = params !== undefined ? { method, params } : { method };
    this.#writeFrame(frame);
  }

  respondServerRequest(requestId, result) {
    this.#writeFrame({ id: requestId, result });
  }

  respondServerError(requestId, code, message) {
    this.#writeFrame({ id: requestId, error: { code, message } });
  }

  #handleClose(reason) {
    if (this.#closed) return;
    this.#closed = true;
    this.#initialized = false;
    for (const [id, pending] of this.#pending.entries()) {
      clearTimeout(pending.timer);
      const err = new Error(`ACP process closed (${reason}) during ${pending.method}`);
      err.code = "BACKEND_LOST";
      pending.reject(err);
      this.#pending.delete(id);
    }
    this.emit("exit", { reason, generation: this.#generation });
  }

  async stop() {
    if (!this.#child) return;
    const child = this.#child;
    const pid = child.pid;
    this.#handleClose("stopped");
    try {
      child.stdin?.end();
    } catch {
      // ignore
    }
    if (pid && child.exitCode === null && child.signalCode === null) {
      try {
        if (process.platform !== "win32") process.kill(-pid, "SIGTERM");
        else child.kill("SIGTERM");
      } catch {
        // already exited
      }
      if (child.exitCode === null && child.signalCode === null) {
        await new Promise((resolve) => {
          const t = setTimeout(() => {
            try {
              if (process.platform !== "win32") process.kill(-pid, "SIGKILL");
              else child.kill("SIGKILL");
            } catch {
              // ignore
            }
            resolve();
          }, 1200);
          if (typeof t.unref === "function") t.unref();
          child.once("exit", () => {
            clearTimeout(t);
            resolve();
          });
        });
      }
    }
  }
}
