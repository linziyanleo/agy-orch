/**
 * Live model & reasoning-effort catalog discovery for Antigravity CLI (`agy`).
 * Parses `agy models` and `agy --help` dynamically without hardcoding models or effort tiers.
 */
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { resolveBinary } from "../../skills/agy-orch/scripts/runtime/config.ts";

const execFileAsync = promisify(execFile);
const ANSI_RE = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;
const CACHE_TTL_MS = 10 * 60_000;

export function resolveAgyBinary(preferredPath = "") {
  if (preferredPath) {
    const direct = resolveBinary(preferredPath);
    if (direct) return direct;
  }
  const fromPath = resolveBinary("agy");
  if (fromPath) return fromPath;
  const home = os.homedir();
  const candidates = [
    path.join(home, ".local", "bin", "agy"),
    path.join(home, ".gemini", "antigravity-insiders", "bin", "agy"),
    path.join(home, ".gemini", "antigravity", "bin", "agy"),
    "/opt/homebrew/bin/agy",
    "/usr/local/bin/agy",
  ];
  for (const candidate of candidates) {
    const resolved = resolveBinary(candidate);
    if (resolved) return resolved;
  }
  return null;
}

export function parseAgyEffortsFromHelp(helpText) {
  const clean = String(helpText || "").replace(ANSI_RE, "");
  const match = /--effort\b[^\n]*\(([a-z0-9_| -]+)\)/i.exec(clean);
  if (!match) return [];
  const seen = new Set();
  const efforts = [];
  for (const raw of match[1].split("|")) {
    const val = raw.trim();
    if (val && /^[a-z][a-z0-9_-]{0,39}$/i.test(val) && !seen.has(val)) {
      seen.add(val);
      efforts.push(val);
    }
  }
  return efforts;
}

export function parseAgyModelsOutput(rawOutput, efforts = []) {
  const clean = String(rawOutput || "").replace(ANSI_RE, "");
  const models = [];
  const seen = new Set();

  for (const rawLine of clean.split(/\n/)) {
    // Spinner updates use carriage returns; keep only the final visible segment on each line.
    const segments = rawLine.split("\r");
    const line = segments[segments.length - 1].trim();
    if (!line) continue;
    if (/^(?:Fetching|Error:|Usage:|Available|Flags:)/i.test(line)) continue;
    const m = /^([a-z0-9][a-z0-9._:-]{1,127})(?:\t+|\s{2,})(.+)$/i.exec(line);
    if (!m) continue;
    const id = m[1].trim();
    const label = m[2].trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    models.push({
      id,
      label: label || id,
      efforts: [...efforts],
    });
  }
  return models;
}

let cachedCatalog = null;
let cachedAt = 0;
let inFlight = null;

async function execAgy(binary, args, { env = process.env, timeout = 8000 } = {}) {
  try {
    const isWinBatch = process.platform === "win32" && /\.(cmd|bat)$/i.test(binary);
    const { stdout, stderr } = await execFileAsync(binary, args, {
      encoding: "utf8",
      env,
      timeout,
      maxBuffer: 2 * 1024 * 1024,
      shell: isWinBatch,
      windowsHide: true,
    });
    return { ok: true, stdout: stdout || "", stderr: stderr || "" };
  } catch (err) {
    return {
      ok: false,
      stdout: err?.stdout || "",
      stderr: err?.stderr || err?.message || "",
    };
  }
}

export async function getAgyModelCatalog({ binaryPath = "", forceRefresh = false } = {}) {
  const now = Date.now();
  if (!forceRefresh && cachedCatalog && now - cachedAt < CACHE_TTL_MS && !binaryPath) {
    return cachedCatalog;
  }
  if (!forceRefresh && inFlight && !binaryPath) {
    return inFlight;
  }

  const run = (async () => {
    const binary = resolveAgyBinary(binaryPath);
    if (!binary) {
      return {
        available: false,
        binaryPath: null,
        models: [],
        efforts: [],
        defaults: {},
        error: "agy binary not found",
      };
    }

    const [helpRes, modelsResRaw] = await Promise.all([
      execAgy(binary, ["--help"], { timeout: 4000 }),
      execAgy(binary, ["models"], { timeout: 8000 }),
    ]);

    const efforts = parseAgyEffortsFromHelp(`${helpRes.stdout}\n${helpRes.stderr}`);
    let modelsRes = modelsResRaw;

    // If an outer harness injected isolated token-storage env vars that hide the user's agy login,
    // retry once with those override vars stripped so the user's real agy session is visible.
    const combinedRaw = `${modelsRes.stdout}\n${modelsRes.stderr}`;
    if (
      !modelsRes.ok &&
      /sign in/i.test(combinedRaw) &&
      (process.env.AGY_CLI_FORCE_FILE_TOKEN_STORAGE || process.env.GEMINI_HOME || process.env.AGY_ACP_FORCE_FILE_STORAGE)
    ) {
      const cleanEnv = { ...process.env };
      delete cleanEnv.GEMINI_HOME;
      delete cleanEnv.AGY_CLI_FORCE_FILE_TOKEN_STORAGE;
      delete cleanEnv.AGY_ACP_FORCE_FILE_STORAGE;
      delete cleanEnv.ANTIGRAVITY_APP_DATA_DIR;
      modelsRes = await execAgy(binary, ["models"], { env: cleanEnv, timeout: 8000 });
    }

    const models = parseAgyModelsOutput(modelsRes.stdout, efforts);
    const result = {
      available: true,
      binaryPath: binary,
      models,
      efforts,
      defaults: {},
      error: models.length === 0 && !modelsRes.ok ? (modelsRes.stderr || modelsRes.stdout).trim() : null,
    };

    if (!binaryPath) {
      cachedCatalog = result;
      cachedAt = Date.now();
    }
    return result;
  })();

  if (!binaryPath) {
    inFlight = run;
    try {
      return await run;
    } finally {
      if (inFlight === run) inFlight = null;
    }
  }
  return run;
}

export function getCachedAgyModelCatalog() {
  return cachedCatalog;
}

export function clearAgyModelCatalogCache() {
  cachedCatalog = null;
  cachedAt = 0;
}
