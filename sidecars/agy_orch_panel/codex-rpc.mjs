/**
 * Phase 2: Line-delimited JSON-RPC transport for `codex app-server --listen stdio://`.
 *
 * Protocol facts verified against codex-cli 0.175.0:
 * - NDJSON framing (one UTF-8 JSON object per line, no `"jsonrpc": "2.0"` field)
 * - Client request:  { id, method, params }
 * - Client response: { id, result } or { id, error }
 * - Server response: { id, result } or { id, error } (no method)
 * - Server request:  { id, method, params } (has both id and method; independent ID space!)
 * - Notification:    { method, params, emittedAtMs? } (no id)
 */
import { EventEmitter } from "node:events";
import { execFileSync, spawn } from "node:child_process";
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

export function resolveCodexBinary() {
  const override = process.env.AGY_ORCH_CODEX_BIN?.trim();
  if (override) {
    if (isExecutableFile(override)) return override;
    if (IS_WIN && !path.extname(override)) {
      for (const ext of getWindowsExecutableExts()) {
        if (isExecutableFile(`${override}${ext}`)) return `${override}${ext}`;
      }
    }
  }

  const home = os.homedir();
  const candidates = [];

  // 1. Check current PATH
  const envPath = process.env.PATH || "";
  for (const dir of envPath.split(path.delimiter)) {
    if (!dir) continue;
    candidates.push(...expandBinaryCandidates(dir, "codex"));
  }

  // 2. Common macOS/Linux/Windows user install paths (for GUI apps launched with minimal PATH)
  const commonDirs = [
    path.join(home, ".local", "libexec", "codex-retained-runtime", "entry"),
    "/opt/homebrew/bin",
    path.join(home, ".local", "bin"),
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
      path.join(localAppData, "Programs", "codex"),
      path.join(appData, "npm"),
    );
  }
  for (const dir of commonDirs) {
    if (dir) candidates.push(...expandBinaryCandidates(dir, "codex"));
  }

  // 3. nvm node installs
  const nvmDir = path.join(home, ".nvm", "versions", "node");
  if (fs.existsSync(nvmDir)) {
    try {
      const versions = fs.readdirSync(nvmDir).sort().reverse();
      for (const v of versions) {
        candidates.push(...expandBinaryCandidates(path.join(nvmDir, v, "bin"), "codex"));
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

export function buildSanitizedCodexEnv(binaryPath) {
  const env = { ...process.env };
  for (const key of SENSITIVE_HOST_ENV_KEYS) {
    delete env[key];
  }
  const home = os.homedir();
  const extraDirs = [
    path.dirname(process.execPath),
    binaryPath ? path.dirname(binaryPath) : "",
    path.join(home, ".local", "bin"),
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
  return env;
}

export function probeCodexVersion(binaryPath) {
  if (!binaryPath) return null;
  try {
    const isWinBatch = IS_WIN && /\.(cmd|bat)$/i.test(binaryPath);
    const out = execFileSync(binaryPath, ["--version"], {
      encoding: "utf8",
      timeout: 4000,
      env: buildSanitizedCodexEnv(binaryPath),
      stdio: ["ignore", "pipe", "ignore"],
      shell: isWinBatch,
      windowsHide: true,
    }).trim();
    return out || null;
  } catch {
    return null;
  }
}

export class CodexRpcClient extends EventEmitter {
  #child = null;
  #nextId = 1;
  #pending = new Map(); // id -> { resolve, reject, timer, method }
  #stdoutDecoder = new StringDecoder("utf8");
  #stdoutBuffer = "";
  #stderrTail = [];
  #closed = false;
  #initialized = false;
  #initInfo = null;
  #generation = 0;

  constructor({ binaryPath, generation = 1, clientName = "agy_orch_panel", clientVersion = "0.1.0" } = {}) {
    super();
    this.binaryPath = binaryPath || resolveCodexBinary();
    this.#generation = generation;
    this.clientName = clientName;
    this.clientVersion = clientVersion;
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

  async start() {
    if (!this.binaryPath) {
      throw new Error("Codex CLI binary not found on PATH or standard install directories");
    }

    const env = buildSanitizedCodexEnv(this.binaryPath);
    const isWinBatch = IS_WIN && /\.(cmd|bat)$/i.test(this.binaryPath);
    this.#child = spawn(this.binaryPath, ["app-server", "--listen", "stdio://"], {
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
        clientInfo: {
          name: this.clientName,
          title: "agy-orch Panel",
          version: this.clientVersion,
        },
        capabilities: {
          experimentalApi: true,
        },
      },
      15_000
    );

    this.notify("initialized");
    this.#initialized = true;
    this.#initInfo = initResult;
    return initResult;
  }

  #onStdoutData(chunk) {
    this.#stdoutBuffer += this.#stdoutDecoder.write(chunk);
    let idx;
    while ((idx = this.#stdoutBuffer.indexOf("\n")) !== -1) {
      const line = this.#stdoutBuffer.slice(0, idx).trim();
      this.#stdoutBuffer = this.#stdoutBuffer.slice(idx + 1);
      if (!line) continue;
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
        // ServerRequest (interactive approval / user input / dynamic tool)
        this.emit("serverRequest", {
          id: msg.id,
          method: msg.method,
          params: msg.params ?? {},
          generation: this.#generation,
        });
      } else if (hasMethod && !hasId) {
        // ServerNotification
        this.emit("notification", {
          method: msg.method,
          params: msg.params ?? {},
          emittedAtMs: msg.emittedAtMs ?? Date.now(),
          generation: this.#generation,
        });
      } else if (hasId && !hasMethod) {
        // Response to client request
        const pending = this.#pending.get(msg.id);
        if (!pending) continue;
        this.#pending.delete(msg.id);
        clearTimeout(pending.timer);
        if (msg.error) {
          const err = new Error(msg.error.message || `RPC error (${msg.error.code})`);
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
      throw new Error("codex app-server transport is closed");
    }
    this.#child.stdin.write(`${JSON.stringify(obj)}\n`, "utf8");
  }

  request(method, params = {}, timeoutMs = 30_000) {
    if (this.#closed || !this.#child) {
      return Promise.reject(new Error(`codex app-server not running (method=${method})`));
    }
    const id = this.#nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        const err = new Error(`RPC timeout after ${timeoutMs}ms: ${method}`);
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
      const err = new Error(`codex app-server closed (${reason}) during ${pending.method}`);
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
    if (pid) {
      try {
        if (process.platform !== "win32") process.kill(-pid, "SIGTERM");
        else child.kill("SIGTERM");
      } catch {
        // already exited
      }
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
