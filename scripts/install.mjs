#!/usr/bin/env node
import { execFile, spawn } from "node:child_process";
import crypto, { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify, parseArgs } from "node:util";

const exec = promisify(execFile);
const OFFICIAL_REPO_SLUG = "linziyanleo/agy-orch";
const DEFAULT_REPO = `https://github.com/${OFFICIAL_REPO_SLUG}.git`;
const DEFAULT_MANIFEST_URL = `https://github.com/${OFFICIAL_REPO_SLUG}/releases/latest/download/latest.json`;
const DEFAULT_GITHUB_RELEASE_API_URL = `https://api.github.com/repos/${OFFICIAL_REPO_SLUG}/releases/latest`;
const SIDECAR_ID = "agy-orch/agy_orch_panel";
const PANEL_ENTRY = "sidecars/agy_orch_panel/main.mjs";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MAX_MANIFEST_BYTES = 2 * 1024 * 1024;
const MAX_BUNDLE_BYTES = 100 * 1024 * 1024;
const STRICT_SEMVER_RE =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/;

export const COMPATIBILITY = Object.freeze({
  minNodeVersion: "22.18.0",
  recommendedNodeVersion: "24.0.0",
  minAntigravityVersion: "2.34.0",
  recommendedAntigravityVersion: "2.37.0",
  minInsidersBuild: "20261101000000",
});

export function isNodeVersionSupported(version, min = COMPATIBILITY.minNodeVersion) {
  const cmp = compareSemver(version, min);
  return cmp !== null && cmp >= 0;
}

export function buildCompatibility(nodeVersion = process.version) {
  return {
    minNodeVersion: COMPATIBILITY.minNodeVersion,
    recommendedNodeVersion: COMPATIBILITY.recommendedNodeVersion,
    nodeSupported: isNodeVersionSupported(nodeVersion, COMPATIBILITY.minNodeVersion),
    minAntigravityVersion: COMPATIBILITY.minAntigravityVersion,
    recommendedAntigravityVersion: COMPATIBILITY.recommendedAntigravityVersion,
    minInsidersBuild: COMPATIBILITY.minInsidersBuild,
  };
}

const IS_WIN = process.platform === "win32";

function fail(code, message) {
  return Object.assign(new Error(message), { code });
}

function normalizeComparePath(filePath) {
  const resolved = path.resolve(String(filePath || ""));
  return IS_WIN ? resolved.toLowerCase() : resolved;
}

export function sameFsPath(a, b) {
  if (!a || !b) return false;
  return normalizeComparePath(a) === normalizeComparePath(b);
}

function isSubpath(parentDir, targetPath) {
  if (!parentDir || !targetPath) return false;
  const parent = normalizeComparePath(parentDir);
  const target = normalizeComparePath(targetPath);
  const prefix = parent.endsWith(path.sep) ? parent : `${parent}${path.sep}`;
  return target.startsWith(prefix);
}

export function resolveTarBin() {
  if (IS_WIN) {
    const sysTar = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe");
    if (fs.existsSync(sysTar)) return sysTar;
  }
  return "tar";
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

export function resolveCommandOnPath(command, pathEnv = process.env.PATH || "", pathextEnv = process.env.PATHEXT || "") {
  if (!command || typeof command !== "string") return null;
  const trimmed = command.trim();
  if (!trimmed) return null;
  const winExts = IS_WIN
    ? [...new Set(
        (pathextEnv || ".COM;.EXE;.BAT;.CMD")
          .split(";")
          .map((e) => e.trim())
          .filter(Boolean)
          .map((e) => (e.startsWith(".") ? e.toLowerCase() : `.${e.toLowerCase()}`)),
      )]
    : [""];
  const orderedWinExts = IS_WIN
    ? [
        ...([".exe", ".cmd", ".bat", ".com"].filter((e) => winExts.includes(e))),
        ...(winExts.filter((e) => ![".exe", ".cmd", ".bat", ".com"].includes(e))),
      ]
    : [""];

  if (path.isAbsolute(trimmed) || trimmed.includes("/") || (IS_WIN && trimmed.includes("\\"))) {
    if (isExecutableFile(trimmed)) return trimmed;
    if (IS_WIN && !path.extname(trimmed)) {
      for (const ext of orderedWinExts) {
        if (isExecutableFile(`${trimmed}${ext}`)) return `${trimmed}${ext}`;
      }
    }
    return null;
  }

  const hasExt = IS_WIN && Boolean(path.extname(trimmed));
  const dirs = String(pathEnv || "").split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    if (IS_WIN) {
      if (hasExt) {
        const cand = path.resolve(dir, trimmed);
        if (isExecutableFile(cand)) return cand;
      } else {
        for (const ext of orderedWinExts) {
          const cand = path.resolve(dir, `${trimmed}${ext}`);
          if (isExecutableFile(cand)) return cand;
        }
      }
    } else {
      const cand = path.resolve(dir, trimmed);
      if (isExecutableFile(cand)) return cand;
    }
  }
  return null;
}

async function execCommand(command, args, opts = {}) {
  const resolved = resolveCommandOnPath(command) || command;
  if (IS_WIN && /\.(cmd|bat)$/i.test(resolved)) {
    const comspec = process.env.ComSpec || "cmd.exe";
    const quoteArg = (arg) => (/[\s"&|<>^()]/.test(arg) ? `"${arg.replace(/"/g, '""')}"` : arg);
    const cmdLine = [quoteArg(resolved), ...args.map(quoteArg)].join(" ");
    return await exec(comspec, ["/d", "/s", "/c", cmdLine], { windowsHide: true, ...opts });
  }
  return await exec(resolved, args, { windowsHide: true, ...opts });
}

function stageDirFor(destination, prefix) {
  const parent = path.dirname(destination);
  const grandParent = path.dirname(parent);
  fs.mkdirSync(parent, { recursive: true });
  // On Windows, staging outside `plugins/` prevents Antigravity's directory watcher from
  // locking the temporary folder during atomic rename.
  if (IS_WIN && grandParent && grandParent !== parent && fs.existsSync(grandParent)) {
    try {
      return fs.mkdtempSync(path.join(grandParent, prefix));
    } catch {
      // fall back to parent directory
    }
  }
  return fs.mkdtempSync(path.join(parent, prefix));
}

async function moveDirWithRetry(from, to) {
  const retryable = new Set(["EPERM", "EBUSY", "EACCES"]);
  const delays = [50, 100, 200, 400, 600];
  for (let i = 0; i <= delays.length; i++) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (err) {
      if (!IS_WIN || !retryable.has(err?.code)) throw err;
      if (i < delays.length) {
        await delay(delays[i]);
        continue;
      }
      // Final fallback on Windows when AV/watcher holds a transient handle on the staged folder.
      fs.cpSync(from, to, { recursive: true });
      try {
        fs.rmSync(from, { recursive: true, force: true });
      } catch {
        // best-effort cleanup of temp staging dir
      }
      return;
    }
  }
}

function lstat(file) {
  return fs.lstatSync(file, { throwIfNoEntry: false });
}

function readJson(file, missing = {}) {
  try {
    const value = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new Error(`Expected a JSON object in ${file}`);
    }
    return value;
  } catch (err) {
    if (err.code === "ENOENT") return missing;
    throw err;
  }
}

export function writeJsonAtomic(file, value) {
  if (lstat(file)?.isSymbolicLink()) file = fs.realpathSync(file);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${randomUUID()}.tmp`;
  const mode = fs.statSync(file, { throwIfNoEntry: false })?.mode ?? 0o600;
  try {
    fs.writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`, { flag: "wx", mode });
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

async function gitBuffer(cwd, args, { timeout = 10_000, extraEnv = null, input = null } = {}) {
  return await new Promise((resolve, reject) => {
    const child = spawn("git", ["--no-optional-locks", ...args], {
      cwd,
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0", ...(extraEnv || {}) },
      stdio: ["pipe", "pipe", "pipe"],
    });
    const outChunks = [];
    const errChunks = [];
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { child.kill("SIGKILL"); } catch { /* ignore */ }
      reject(new Error(`git ${args[0] || ""} timed out after ${timeout}ms`));
    }, timeout);
    child.stdout.on("data", (chunk) => outChunks.push(chunk));
    child.stderr.on("data", (chunk) => errChunks.push(chunk));
    child.once("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });
    child.once("close", (code, signal) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code === 0) {
        resolve(Buffer.concat(outChunks));
      } else {
        const err = new Error(`git ${args[0] || ""} exited with code ${code ?? signal}`);
        err.stderr = Buffer.concat(errChunks).toString("utf8");
        reject(err);
      }
    });
    if (input !== null && input !== undefined) {
      child.stdin.end(input);
    } else {
      child.stdin.end();
    }
  });
}

function splitBufferNull(buf) {
  const out = [];
  let start = 0;
  for (let i = 0; i < buf.length; i++) {
    if (buf[i] === 0) {
      out.push(buf.subarray(start, i));
      start = i + 1;
    }
  }
  if (start < buf.length) out.push(buf.subarray(start));
  return out;
}

function isSafeRelativeGitPathBuf(relBuf) {
  if (!Buffer.isBuffer(relBuf) || relBuf.length === 0) return false;
  if (relBuf[0] === 0x2f /* / */ || relBuf[0] === 0x5c /* \ */) return false;
  if (relBuf.includes(0)) return false;
  let segStart = 0;
  for (let i = 0; i <= relBuf.length; i++) {
    if (i === relBuf.length || relBuf[i] === 0x2f || relBuf[i] === 0x5c) {
      const segLen = i - segStart;
      if (segLen === 2 && relBuf[segStart] === 0x2e && relBuf[segStart + 1] === 0x2e) return false;
      segStart = i + 1;
    }
  }
  return true;
}

function resolveRepoPathBuf(repoRoot, relBuf) {
  if (!isSafeRelativeGitPathBuf(relBuf)) return null;
  if (process.platform === "win32") {
    const resolved = path.resolve(repoRoot, relBuf.toString("utf8"));
    return resolved.startsWith(`${repoRoot}${path.sep}`) ? resolved : null;
  }
  const cleanRoot = repoRoot.endsWith(path.sep) ? repoRoot.slice(0, -1) : repoRoot;
  return Buffer.concat([Buffer.from(cleanRoot), Buffer.from("/"), relBuf]);
}

function dirnamePathBuf(filePath) {
  if (typeof filePath === "string") return path.dirname(filePath);
  const idx = filePath.lastIndexOf(0x2f);
  return idx > 0 ? filePath.subarray(0, idx) : Buffer.from("/");
}

function pruneEmptyParentsBuf(startDir, stopDir) {
  if (typeof startDir === "string") {
    pruneEmptyParents(startDir, stopDir);
    return;
  }
  const stopBuf = Buffer.from(stopDir.endsWith("/") ? stopDir.slice(0, -1) : stopDir);
  let cur = startDir;
  while (cur.length > stopBuf.length && cur.subarray(0, stopBuf.length).equals(stopBuf) && cur[stopBuf.length] === 0x2f) {
    try {
      if (fs.readdirSync(cur).length > 0) break;
      fs.rmdirSync(cur);
      cur = dirnamePathBuf(cur);
    } catch {
      break;
    }
  }
}

function copyFileAtomicRaw(fromPath, toPath) {
  const entry = lstat(fromPath);
  if (!entry) return;
  fs.mkdirSync(dirnamePathBuf(toPath), { recursive: true });
  const suffix = Buffer.from(`.${randomUUID()}.tmp`);
  const tempPath = typeof toPath === "string" ? `${toPath}${suffix.toString("utf8")}` : Buffer.concat([toPath, suffix]);
  if (entry.isSymbolicLink()) {
    const linkTarget = process.platform === "win32" ? fs.readlinkSync(fromPath) : fs.readlinkSync(fromPath, "buffer");
    try {
      fs.symlinkSync(linkTarget, tempPath);
      fs.renameSync(tempPath, toPath);
    } finally {
      fs.rmSync(tempPath, { force: true });
    }
    return;
  }
  if (!entry.isFile()) return;
  try {
    fs.copyFileSync(fromPath, tempPath);
    fs.chmodSync(tempPath, entry.mode & 0o777);
    fs.renameSync(tempPath, toPath);
  } finally {
    fs.rmSync(tempPath, { force: true });
  }
}

async function git(cwd, args, timeout = 10_000, extraEnv = null) {
  const { stdout } = await exec("git", ["--no-optional-locks", ...args], {
    cwd,
    timeout,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0", ...(extraEnv || {}) },
  });
  return stdout.trimEnd();
}

const RELEASE_META_FILE = ".agy-orch-release.json";

function readReleaseMeta(pluginRoot) {
  try {
    const meta = readJson(path.join(pluginRoot, RELEASE_META_FILE), null);
    return meta && typeof meta === "object" ? meta : null;
  } catch {
    return null;
  }
}

export function parseSemver(raw) {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/^v/i, "");
  const m = STRICT_SEMVER_RE.exec(cleaned);
  if (!m) return null;
  return {
    raw: cleaned,
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    prerelease: m[4] ? m[4].split(".") : [],
    build: m[5] || "",
  };
}

export function compareSemver(a, b) {
  const pa = typeof a === "string" ? parseSemver(a) : a;
  const pb = typeof b === "string" ? parseSemver(b) : b;
  if (!pa || !pb) return null;
  if (pa.major !== pb.major) return pa.major < pb.major ? -1 : 1;
  if (pa.minor !== pb.minor) return pa.minor < pb.minor ? -1 : 1;
  if (pa.patch !== pb.patch) return pa.patch < pb.patch ? -1 : 1;
  const aPre = pa.prerelease;
  const bPre = pb.prerelease;
  if (aPre.length === 0 && bPre.length === 0) return 0;
  if (aPre.length === 0) return 1;
  if (bPre.length === 0) return -1;
  const len = Math.max(aPre.length, bPre.length);
  for (let i = 0; i < len; i++) {
    if (i >= aPre.length) return -1;
    if (i >= bPre.length) return 1;
    const ai = aPre[i];
    const bi = bPre[i];
    if (ai === bi) continue;
    const aNum = /^\d+$/.test(ai);
    const bNum = /^\d+$/.test(bi);
    if (aNum && bNum) return Number(ai) < Number(bi) ? -1 : 1;
    if (aNum) return -1;
    if (bNum) return 1;
    return ai < bi ? -1 : 1;
  }
  return 0;
}

export function satisfiesMinVersion(current, minimum) {
  if (!minimum) return true;
  const cmp = compareSemver(current, minimum);
  return cmp !== null && cmp >= 0;
}

function sha256Buffer(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function sha256File(filePath) {
  return sha256Buffer(fs.readFileSync(filePath));
}

function timingSafeHexEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const na = a.trim().toLowerCase();
  const nb = b.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(na) || !/^[0-9a-f]{64}$/.test(nb)) return false;
  return crypto.timingSafeEqual(Buffer.from(na, "hex"), Buffer.from(nb, "hex"));
}

function readInstalledVersion(pluginRoot) {
  for (const file of ["plugin.json", "package.json", RELEASE_META_FILE]) {
    try {
      const obj = readJson(path.join(pluginRoot, file), null);
      if (typeof obj?.version === "string" && obj.version.trim()) {
        return obj.version.trim();
      }
    } catch {
      // keep looking
    }
  }
  return "0.0.0";
}

function isOfficialGitHubRepoUrl(url) {
  if (typeof url !== "string" || !url.trim()) return false;
  const normalized = url.trim();
  return /^(?:https?:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)linziyanleo\/agy-orch(?:\.git)?\/?$/i.test(
    normalized,
  );
}

function parseLoopbackOrigin(raw) {
  if (!raw || typeof raw !== "string") return null;
  let parsed;
  try {
    parsed = new URL(raw.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" || parsed.hostname !== "127.0.0.1" || !parsed.port) return null;
  return parsed.origin;
}

function resolveReleaseConfig(manifestUrlOverride = "") {
  const explicitManifest = (manifestUrlOverride || process.env.AGY_ORCH_UPDATE_MANIFEST_URL || "").trim();
  const envLoopbackRaw = (process.env.AGY_ORCH_LOOPBACK_UPDATE_ORIGIN || "").trim();
  let loopbackOrigin = null;
  if (envLoopbackRaw) {
    loopbackOrigin = parseLoopbackOrigin(envLoopbackRaw);
    if (!loopbackOrigin) {
      throw fail(
        "UNTRUSTED_UPDATE_URL",
        `AGY_ORCH_LOOPBACK_UPDATE_ORIGIN must be an http://127.0.0.1:<port> origin, got "${envLoopbackRaw}".`,
      );
    }
  }
  if (explicitManifest) {
    const inferredLoopback = parseLoopbackOrigin(explicitManifest);
    if (inferredLoopback && !loopbackOrigin) {
      loopbackOrigin = inferredLoopback;
    }
    const fallbackApiUrl = loopbackOrigin
      ? `${loopbackOrigin}/repos/${OFFICIAL_REPO_SLUG}/releases/latest`
      : DEFAULT_GITHUB_RELEASE_API_URL;
    return {
      explicit: true,
      manifestUrl: explicitManifest,
      fallbackApiUrl,
      loopbackOrigin,
    };
  }
  if (loopbackOrigin) {
    return {
      explicit: true,
      manifestUrl: `${loopbackOrigin}/releases/latest/download/latest.json`,
      fallbackApiUrl: `${loopbackOrigin}/repos/${OFFICIAL_REPO_SLUG}/releases/latest`,
      loopbackOrigin,
    };
  }
  return {
    explicit: false,
    manifestUrl: DEFAULT_MANIFEST_URL,
    fallbackApiUrl: DEFAULT_GITHUB_RELEASE_API_URL,
    loopbackOrigin: null,
  };
}

export function isAllowedReleaseUrl(rawUrl, { loopbackOrigin = null, kind = "bundle" } = {}) {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) return false;
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return false;
  }
  if (loopbackOrigin) {
    if (parsed.protocol === "http:" && parsed.hostname === "127.0.0.1" && parsed.origin === loopbackOrigin) {
      return true;
    }
  }
  if (parsed.protocol !== "https:") return false;
  const host = parsed.hostname.toLowerCase();
  if (host === "github.com" && parsed.pathname.startsWith(`/${OFFICIAL_REPO_SLUG}/releases/`)) {
    return true;
  }
  if (host === "objects.githubusercontent.com" || host === "release-assets.githubusercontent.com") {
    return true;
  }
  if (
    kind === "manifest" &&
    host === "api.github.com" &&
    parsed.pathname.startsWith(`/repos/${OFFICIAL_REPO_SLUG}/releases/`)
  ) {
    return true;
  }
  return false;
}

async function fetchWhitelisted(
  initialUrl,
  { loopbackOrigin = null, kind = "bundle", timeoutMs = 20_000, maxBytes = MAX_BUNDLE_BYTES, headers = {} } = {},
) {
  let currentUrl = initialUrl;
  const maxRedirects = 6;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    if (!isAllowedReleaseUrl(currentUrl, { loopbackOrigin, kind })) {
      throw fail("UNTRUSTED_UPDATE_URL", `Blocked untrusted release URL: ${currentUrl}`);
    }
    let response;
    try {
      response = await fetch(currentUrl, {
        method: "GET",
        redirect: "manual",
        headers: {
          "User-Agent": "agy-orch-updater",
          ...headers,
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      throw fail("RELEASE_FETCH_FAILED", err?.message || `Failed to fetch ${currentUrl}`);
    }

    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location) {
        throw fail("RELEASE_FETCH_FAILED", `Redirect without Location header from ${currentUrl}`);
      }
      currentUrl = new URL(location, currentUrl).toString();
      continue;
    }

    const chunks = [];
    let total = 0;
    if (response.body) {
      const reader = response.body.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.byteLength;
          if (total > maxBytes) {
            throw fail("RELEASE_FETCH_FAILED", `Release response exceeded size limit (${maxBytes} bytes).`);
          }
          chunks.push(Buffer.from(value));
        }
      } finally {
        reader.releaseLock();
      }
    }
    return {
      ok: response.ok,
      status: response.status,
      url: currentUrl,
      headers: response.headers,
      buffer: Buffer.concat(chunks),
    };
  }
  throw fail("RELEASE_FETCH_FAILED", `Too many redirects while fetching ${initialUrl}`);
}

export async function shouldUseReleaseUpdate(root, { manifestUrl = "" } = {}) {
  const cfg = resolveReleaseConfig(manifestUrl);
  if (cfg.explicit) return true;
  const pluginRoot = fs.existsSync(root) ? fs.realpathSync(root) : root;
  if (!fs.existsSync(pluginRoot)) return false;
  if (!fs.existsSync(path.join(pluginRoot, ".git"))) {
    const envRepo = process.env.AGY_ORCH_UPDATE_REPO?.trim();
    if (envRepo) return isOfficialGitHubRepoUrl(envRepo);
    const meta = readReleaseMeta(pluginRoot);
    if (typeof meta?.repo === "string" && meta.repo.trim()) {
      return isOfficialGitHubRepoUrl(meta.repo);
    }
    return true;
  }
  // Git checkout: check upstream remote or origin URL
  let remoteName = null;
  const branch = await git(pluginRoot, ["symbolic-ref", "--quiet", "--short", "HEAD"]).catch(() => null);
  if (branch) {
    const tracking = await git(pluginRoot, [
      "for-each-ref",
      "--format=%(upstream:remotename)",
      `refs/heads/${branch}`,
    ]).catch(() => "");
    if (tracking.trim()) remoteName = tracking.trim();
  }
  if (!remoteName) {
    const hasOrigin = await git(pluginRoot, ["remote", "get-url", "origin"]).then(() => true, () => false);
    if (hasOrigin) remoteName = "origin";
  }
  if (!remoteName) return false;
  const remoteUrl = await git(pluginRoot, ["remote", "get-url", remoteName]).catch(() => "");
  return isOfficialGitHubRepoUrl(remoteUrl);
}

function parseGitStatusPaths(porcelainOutput) {
  const paths = [];
  for (const rawLine of porcelainOutput.split("\n")) {
    if (!rawLine || rawLine.length < 4) continue;
    let filePart = rawLine.slice(3).trim();
    if (filePart.includes(" -> ")) {
      filePart = filePart.split(" -> ").at(-1).trim();
    }
    if (filePart.startsWith('"') && filePart.endsWith('"')) {
      try {
        filePart = JSON.parse(filePart);
      } catch {
        filePart = filePart.slice(1, -1);
      }
    }
    if (filePart) paths.push(filePart.replace(/\\/g, "/"));
  }
  return paths;
}

async function hasGenuineGitDirtyFiles(pluginRoot) {
  const status = await git(pluginRoot, ["status", "--porcelain", "-uall"]).catch(() => "");
  if (!status) return false;
  const changed = parseGitStatusPaths(status).filter((p) => p !== RELEASE_META_FILE);
  if (changed.length === 0) return false;

  const meta = readReleaseMeta(pluginRoot);
  if (meta?.appliedVia === "release-bundle" && meta?.fileDigests && typeof meta.fileDigests === "object") {
    const removedSet = new Set(Array.isArray(meta.removedFiles) ? meta.removedFiles : []);
    for (const rel of changed) {
      const full = path.join(pluginRoot, rel);
      const expectedDigest = meta.fileDigests[rel];
      if (!fs.existsSync(full)) {
        if (removedSet.has(rel)) continue;
        return true;
      }
      if (!expectedDigest) return true;
      try {
        const st = fs.lstatSync(full);
        if (!st.isFile()) return true;
        if (sha256File(full) !== expectedDigest) return true;
      } catch {
        return true;
      }
    }
    return false;
  }
  return true;
}

function defaultUpdateRepo() {
  return process.env.AGY_ORCH_UPDATE_REPO?.trim() || DEFAULT_REPO;
}

function defaultUpdateBranch() {
  return process.env.AGY_ORCH_UPDATE_BRANCH?.trim() || "main";
}

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code === "EPERM";
  }
}

function copyFileAtomic(from, to) {
  const entry = lstat(from);
  if (!entry) return;
  fs.mkdirSync(path.dirname(to), { recursive: true });
  if (entry.isSymbolicLink()) {
    const linkTarget = fs.readlinkSync(from);
    const temp = `${to}.${randomUUID()}.tmp`;
    try {
      fs.symlinkSync(linkTarget, temp);
      fs.renameSync(temp, to);
    } catch (err) {
      if (IS_WIN && err?.code === "EPERM" && fs.existsSync(from) && fs.statSync(from).isFile()) {
        fs.copyFileSync(from, temp);
        fs.renameSync(temp, to);
      } else {
        throw err;
      }
    } finally {
      fs.rmSync(temp, { force: true });
    }
    return;
  }
  if (!entry.isFile()) return;
  const temp = `${to}.${randomUUID()}.tmp`;
  try {
    fs.copyFileSync(from, temp);
    fs.chmodSync(temp, entry.mode & 0o777);
    fs.renameSync(temp, to);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

function collectSkillFiles(baseDir, relDir = "") {
  const dir = relDir ? path.join(baseDir, relDir) : baseDir;
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === ".git") continue;
    const rel = relDir ? path.join(relDir, entry.name) : entry.name;
    if (entry.isDirectory()) {
      out.push(...collectSkillFiles(baseDir, rel));
    } else if (entry.isFile() || entry.isSymbolicLink()) {
      out.push(rel);
    }
  }
  return out;
}

function readMinNodeFromPackage(pluginRoot) {
  try {
    const pkg = readJson(path.join(pluginRoot, "package.json"), null);
    const raw = pkg?.engines?.node;
    if (typeof raw !== "string" || !raw.trim()) return null;
    const semverMatch = raw.match(/(\d+\.\d+\.\d+)/);
    if (semverMatch) return semverMatch[1];
    const majorOnly = raw.match(/(\d+)/);
    return majorOnly ? `${majorOnly[1]}.0.0` : null;
  } catch {
    return null;
  }
}

function normalizeVersionLiteral(raw) {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const cleaned = raw.trim().replace(/^v/i, "");
  if (parseSemver(cleaned)) return cleaned;
  if (/^\d+$/.test(cleaned)) return `${cleaned}.0.0`;
  if (/^\d+\.\d+$/.test(cleaned)) return `${cleaned}.0`;
  return null;
}

function parseCompatibilityFromReleaseBody(body) {
  if (typeof body !== "string" || !body.trim()) {
    return { minNodeVersion: null, minAntigravityVersion: null, minInsidersBuild: null };
  }
  let minNodeVersion = null;
  const nodePatterns = [
    /min(?:imum)?\s+node(?:\.js)?\s*[:=]\s*`?(?:>=?\s*)?v?(\d+(?:\.\d+(?:\.\d+)?)?)`?/i,
    /minNodeVersion["']?\s*[:=]\s*["'`]?(?:>=?\s*)?v?(\d+(?:\.\d+(?:\.\d+)?)?)["'`]?/i,
    /\bnode(?:\.js)?\s*>=\s*`?v?(\d+(?:\.\d+(?:\.\d+)?)?)`?/i,
  ];
  for (const re of nodePatterns) {
    const m = re.exec(body);
    if (m) {
      minNodeVersion = normalizeVersionLiteral(m[1]);
      if (minNodeVersion) break;
    }
  }
  let minAntigravityVersion = null;
  const agyPatterns = [
    /min(?:imum)?\s+antigravity\s*[:=]\s*`?(?:>=?\s*)?v?(\d+\.\d+\.\d+)`?/i,
    /minAntigravityVersion["']?\s*[:=]\s*["'`]?(?:>=?\s*)?v?(\d+\.\d+\.\d+)["'`]?/i,
  ];
  for (const re of agyPatterns) {
    const m = re.exec(body);
    if (m) {
      minAntigravityVersion = normalizeVersionLiteral(m[1]);
      if (minAntigravityVersion) break;
    }
  }
  let minInsidersBuild = null;
  const insMatch = /insiders(?:\s+build)?\s*(?:>=|[:=])\s*`?(?:>=?\s*)?(\d{14})`?/i.exec(body);
  if (insMatch) {
    minInsidersBuild = insMatch[1];
  }
  return { minNodeVersion, minAntigravityVersion, minInsidersBuild };
}

function rollbackSkillSnapshots(snapshots) {
  const failedFiles = [];
  for (const snap of snapshots) {
    for (const rel of snap.createdFiles || []) {
      const target = path.resolve(snap.targetDir, rel);
      if (!target.startsWith(`${snap.targetDir}${path.sep}`)) continue;
      try {
        fs.rmSync(target, { force: true });
        pruneEmptyParents(path.dirname(target), snap.targetDir);
      } catch {
        if (lstat(target)) failedFiles.push(target);
      }
    }
    for (const rel of snap.modifiedFiles || []) {
      const backupFile = path.join(snap.backupPath, rel);
      const target = path.resolve(snap.targetDir, rel);
      if (!lstat(backupFile) || !target.startsWith(`${snap.targetDir}${path.sep}`)) continue;
      try {
        copyFileAtomic(backupFile, target);
      } catch {
        let unchanged = false;
        try {
          if (lstat(target)?.isFile() && lstat(backupFile)?.isFile()) {
            unchanged = sha256File(target) === sha256File(backupFile);
          }
        } catch {
          unchanged = false;
        }
        if (!unchanged) failedFiles.push(target);
      }
    }
  }
  return { complete: failedFiles.length === 0, failedFiles };
}

function syncInstalledSkillsInternal(pluginRoot, home = os.homedir(), { backupDir = "", snapshots = null } = {}) {
  const realPluginRoot = fs.existsSync(pluginRoot) ? fs.realpathSync(pluginRoot) : path.resolve(pluginRoot);
  const sourceSkillDir = path.join(realPluginRoot, "skills", "agy-orch");
  if (!fs.existsSync(path.join(sourceSkillDir, "SKILL.md"))) return [];
  const realHome = fs.existsSync(home) ? fs.realpathSync(home) : path.resolve(home);
  const candidates = [
    path.join(home, ".gemini", "config", "skills", "agy-orch"),
    path.join(home, ".gemini", "antigravity", "skills", "agy-orch"),
    path.join(home, ".agents", "skills", "agy-orch"),
    path.join(home, ".config", "magpie", "library", "skills", "agy-orch"),
    path.join(home, ".claude", "skills", "agy-orch"),
    path.join(home, ".codex", "skills", "agy-orch"),
  ];
  const sourceFiles = collectSkillFiles(sourceSkillDir);
  const sourceSet = new Set(sourceFiles);
  const seen = new Set();
  const synced = [];
  let snapIdx = 0;

  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue;
    let realTarget;
    try {
      realTarget = fs.realpathSync(candidate);
    } catch {
      continue;
    }
    if (seen.has(realTarget)) continue;
    seen.add(realTarget);
    if (sameFsPath(realTarget, sourceSkillDir)) {
      synced.push({ path: realTarget, mode: "linked" });
      continue;
    }
    if (!isSubpath(realHome, realTarget)) continue;
    if (!fs.statSync(realTarget, { throwIfNoEntry: false })?.isDirectory()) continue;
    const targetSkillMd = path.join(realTarget, "SKILL.md");
    if (!fs.existsSync(targetSkillMd)) continue;
    try {
      if (!/^name:\s*agy-orch\s*$/m.test(fs.readFileSync(targetSkillMd, "utf8"))) continue;
    } catch {
      continue;
    }

    let snap = null;
    let originalSet = null;
    if (backupDir && Array.isArray(snapshots)) {
      const originalFiles = collectSkillFiles(realTarget);
      originalSet = new Set(originalFiles);
      const backupPath = path.join(backupDir, `skill-${snapIdx++}`);
      fs.mkdirSync(backupPath, { recursive: true });
      for (const rel of originalFiles) {
        copyFileAtomic(path.join(realTarget, rel), path.join(backupPath, rel));
      }
      snap = {
        targetDir: realTarget,
        backupPath,
        originalFiles,
        createdFiles: new Set(),
        modifiedFiles: new Set(),
      };
      snapshots.push(snap);
    }

    try {
      for (const rel of sourceFiles) {
        const to = path.resolve(realTarget, rel);
        if (to !== realTarget && !to.startsWith(`${realTarget}${path.sep}`)) continue;
        copyFileAtomic(path.join(sourceSkillDir, rel), to);
        if (snap) {
          if (originalSet.has(rel)) snap.modifiedFiles.add(rel);
          else snap.createdFiles.add(rel);
        }
      }
      for (const rel of collectSkillFiles(realTarget)) {
        if (sourceSet.has(rel)) continue;
        const stale = path.resolve(realTarget, rel);
        if (stale.startsWith(`${realTarget}${path.sep}`)) {
          fs.rmSync(stale, { force: true });
          if (snap && originalSet.has(rel)) {
            snap.modifiedFiles.add(rel);
          }
        }
      }
    } catch (err) {
      throw fail("SKILL_SYNC_FAILED", `同步全局技能目录失败 (${realTarget}): ${err?.message || err}`);
    }
    synced.push({ path: realTarget, mode: "synced", files: sourceFiles.length });
  }
  return synced;
}

export function syncInstalledSkills(pluginRoot, home = os.homedir()) {
  return syncInstalledSkillsInternal(pluginRoot, home);
}

export async function inspectGitUpdateStatus(root, { fetchRemote = false } = {}) {
  const pluginRoot = fs.existsSync(root) ? fs.realpathSync(root) : root;
  const base = { pluginRoot, isGitRepo: fs.existsSync(path.join(pluginRoot, ".git")),
    updateMode: "git", branch: null, localHead: null, remoteHead: null, remoteName: null, remoteBranch: null,
    upstreamRef: null, aheadCount: null, behindCount: null, dirty: false, hasRemoteUpdate: false,
    checkedAt: new Date().toISOString() };
  if (!base.isGitRepo) {
    if (!fs.existsSync(pluginRoot) || !pluginAt(pluginRoot)) return base;
    const meta = readReleaseMeta(pluginRoot);
    const repoUrl = (typeof meta?.repo === "string" && meta.repo.trim()) || defaultUpdateRepo();
    const branch = (typeof meta?.branch === "string" && meta.branch.trim()) || defaultUpdateBranch();
    const localHead = typeof meta?.commit === "string" && /^[0-9a-f]{7,40}$/i.test(meta.commit) ? meta.commit : null;
    const archiveBase = {
      ...base,
      updateMode: "archive-sync",
      branch,
      localHead,
      remoteName: "origin",
      remoteBranch: branch,
      upstreamRef: `origin/${branch}`,
      remoteUrl: repoUrl,
    };
    if (!fetchRemote) return archiveBase;
    try {
      const out = await git(os.tmpdir(), ["ls-remote", "--exit-code", "--refs", "--", repoUrl, `refs/heads/${branch}`], 15_000);
      const remoteHead = out.split("\t")[0] || null;
      return {
        ...archiveBase,
        remoteHead,
        hasRemoteUpdate: Boolean(remoteHead && localHead !== remoteHead),
      };
    } catch (err) {
      return { ...archiveBase, fetchError: err.stderr?.trim() || err.message };
    }
  }
  const [head, branch, dirty, upstreamRef] = await Promise.all([
    git(pluginRoot, ["rev-parse", "HEAD"]),
    git(pluginRoot, ["symbolic-ref", "--quiet", "--short", "HEAD"]).catch(() => null),
    hasGenuineGitDirtyFiles(pluginRoot),
    git(pluginRoot, ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]).catch(() => null),
  ]);
  Object.assign(base, { localHead: head, branch, dirty, upstreamRef });
  if (!branch) return base;
  let remoteName = null;
  let remoteRef = null;
  if (upstreamRef) {
    const tracking = await git(pluginRoot, ["for-each-ref",
      "--format=%(upstream:remotename)%09%(upstream:remoteref)", `refs/heads/${branch}`]);
    [remoteName, remoteRef] = tracking.split("\t");
  } else {
    const hasOrigin = await git(pluginRoot, ["remote", "get-url", "origin"]).then(() => true, () => false);
    if (hasOrigin) {
      remoteName = "origin";
      remoteRef = `refs/heads/${branch}`;
      base.upstreamRef = `origin/${branch}`;
    }
  }
  if (!remoteName || !remoteRef?.startsWith("refs/heads/")) return base;
  const remoteBranch = remoteRef.slice("refs/heads/".length);
  Object.assign(base, { remoteName, remoteBranch });
  let remoteHead;
  try {
    remoteHead = fetchRemote
      ? (await git(pluginRoot, ["ls-remote", "--exit-code", "--refs", "--", remoteName, remoteRef], 15_000)).split("\t")[0]
      : await git(pluginRoot, ["rev-parse", upstreamRef ? "@{u}" : `refs/remotes/${remoteName}/${remoteBranch}`]).catch(() => null);
  } catch (err) {
    return { ...base, fetchError: err.stderr?.trim() || err.message };
  }
  if (!remoteHead) return base;
  const counts = await git(pluginRoot, ["rev-list", "--left-right", "--count", `HEAD...${remoteHead}`]).catch(() => "");
  const [aheadCount, behindCount] = counts ? counts.split(/\s+/).map(Number) : [null, null];
  return { ...base, remoteHead, aheadCount, behindCount,
    hasRemoteUpdate: behindCount == null ? head !== remoteHead : behindCount > 0 };
}

async function syncNonGitInstall(before, { canPull, onBeforeCommit = null }) {
  if (!canPull()) throw fail("ACTIVE_WORK_IN_PROGRESS", "当前有活跃的对话或待审批操作。");
  const repoUrl = before.remoteUrl || defaultUpdateRepo();
  const branch = before.branch || defaultUpdateBranch();
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "agy-orch-sync-"));
  const backupDir = fs.mkdtempSync(path.join(os.tmpdir(), "agy-orch-sync-backup-"));
  const skillBackupDir = fs.mkdtempSync(path.join(os.tmpdir(), "agy-orch-skill-backup-"));
  try {
    try {
      await git(os.tmpdir(), ["clone", "--depth", "1", "--branch", branch, "--", repoUrl, temp], 60_000);
    } catch (err) {
      throw fail("PULL_FAILED", err.stderr?.trim() || err.message);
    }
    if (!pluginAt(temp)) {
      throw fail("PULL_FAILED", "远端仓库缺少完整的 agy-orch 插件文件。");
    }
    if (!canPull()) throw fail("ACTIVE_WORK_IN_PROGRESS", "当前有活跃的对话或待审批操作。");
    const newHead = await git(temp, ["rev-parse", "HEAD"]);
    const trackedRaw = await git(temp, ["ls-files", "-z"]);
    const nextFiles = [...new Set(trackedRaw.split("\0").filter(Boolean))];
    const nextSet = new Set(nextFiles);
    const prevMeta = readReleaseMeta(before.pluginRoot);
    const prevFiles = Array.isArray(prevMeta?.files) ? prevMeta.files : [];
    const realRoot = fs.realpathSync(before.pluginRoot);
    const metaPath = path.join(realRoot, RELEASE_META_FILE);
    const hadPrevMeta = Boolean(lstat(metaPath));
    const staleFiles = prevFiles.filter((rel) => typeof rel === "string" && !nextSet.has(rel));

    const backedUpFiles = [];
    const backedUpSet = new Set();
    const createdFiles = [];
    for (const rel of [...new Set([...nextFiles, ...staleFiles])]) {
      const target = path.resolve(realRoot, rel);
      if (target !== realRoot && !target.startsWith(`${realRoot}${path.sep}`)) continue;
      const entry = lstat(target);
      if (entry && (entry.isFile() || entry.isSymbolicLink())) {
        copyFileAtomic(target, path.join(backupDir, rel));
        backedUpFiles.push(rel);
        backedUpSet.add(rel);
      }
    }
    if (hadPrevMeta) {
      copyFileAtomic(metaPath, path.join(backupDir, RELEASE_META_FILE));
    }

    const modifiedFiles = new Set();
    const skillSnapshots = [];
    let syncedSkills = [];
    try {
      for (const rel of nextFiles) {
        const target = path.resolve(realRoot, rel);
        if (target !== realRoot && !target.startsWith(`${realRoot}${path.sep}`)) continue;
        copyFileAtomic(path.join(temp, rel), target);
        if (!backedUpSet.has(rel)) createdFiles.push(rel);
        else modifiedFiles.add(rel);
      }
      for (const rel of staleFiles) {
        const target = path.resolve(realRoot, rel);
        if (target.startsWith(`${realRoot}${path.sep}`)) {
          fs.rmSync(target, { force: true });
          modifiedFiles.add(rel);
          pruneEmptyParents(path.dirname(target), realRoot);
        }
      }
      writeJsonAtomic(metaPath, {
        repo: repoUrl,
        branch,
        commit: newHead,
        updatedAt: new Date().toISOString(),
        files: nextFiles,
      });
      syncedSkills = syncInstalledSkillsInternal(realRoot, os.homedir(), {
        backupDir: skillBackupDir,
        snapshots: skillSnapshots,
      });
      if (typeof onBeforeCommit === "function") {
        await onBeforeCommit({ pluginRoot: realRoot, appliedVia: "archive-sync" });
      }
    } catch (applyErr) {
      const skillRollback = rollbackSkillSnapshots(skillSnapshots);
      let pluginRollbackOk = true;
      for (const rel of createdFiles) {
        try {
          const target = path.resolve(realRoot, rel);
          if (target.startsWith(`${realRoot}${path.sep}`)) {
            fs.rmSync(target, { force: true });
            pruneEmptyParents(path.dirname(target), realRoot);
          }
        } catch {
          pluginRollbackOk = false;
        }
      }
      for (const rel of backedUpFiles) {
        if (!modifiedFiles.has(rel)) continue;
        try {
          const backupFile = path.join(backupDir, rel);
          const target = path.resolve(realRoot, rel);
          if (lstat(backupFile)) copyFileAtomic(backupFile, target);
        } catch {
          pluginRollbackOk = false;
        }
      }
      try {
        if (hadPrevMeta && lstat(path.join(backupDir, RELEASE_META_FILE))) {
          copyFileAtomic(path.join(backupDir, RELEASE_META_FILE), metaPath);
        } else {
          fs.rmSync(metaPath, { force: true });
        }
      } catch {
        pluginRollbackOk = false;
      }
      const rolledBack = pluginRollbackOk && skillRollback.complete;
      const wrapped = fail(
        applyErr.code || "PULL_FAILED",
        rolledBack
          ? `${applyErr.message || "Sync failed"} (rolled back cleanly)`
          : `${applyErr.message || "Sync failed"} (partial rollback)`,
      );
      wrapped.rolledBack = rolledBack;
      throw wrapped;
    }

    const after = {
      ...(await inspectGitUpdateStatus(realRoot)),
      remoteHead: newHead,
      hasRemoteUpdate: false,
    };
    return {
      before,
      after,
      pulled: before.localHead !== newHead,
      pullOutput: `Synced ${branch} @ ${newHead.slice(0, 12)} (${nextFiles.length} files)`,
      syncedSkills,
    };
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
    fs.rmSync(backupDir, { recursive: true, force: true });
    fs.rmSync(skillBackupDir, { recursive: true, force: true });
  }
}

async function captureGitPrePullSnapshot(repoRoot) {
  const backupDir = fs.mkdtempSync(path.join(os.tmpdir(), "agy-orch-git-wt-"));
  try {
    const rawIndexRel = (await git(repoRoot, ["rev-parse", "--git-path", "index"], 10_000)).trim();
    const indexPath = path.resolve(repoRoot, rawIndexRel);
    const hasIndex = Boolean(lstat(indexPath)?.isFile());
    const indexBackupPath = path.join(backupDir, "index");
    if (hasIndex) {
      copyFileAtomic(indexPath, indexBackupPath);
    }
    const rawStatusBuf = await gitBuffer(repoRoot, ["status", "--porcelain=v1", "-z", "-uall"], { timeout: 10_000 });
    const entries = splitBufferNull(rawStatusBuf);
    const worktreeMap = new Map();
    let backupSeq = 0;
    const recordPath = (relBuf) => {
      if (!Buffer.isBuffer(relBuf) || relBuf.length === 0) return;
      const key = relBuf.toString("hex");
      if (worktreeMap.has(key)) return;
      const fullPath = resolveRepoPathBuf(repoRoot, relBuf);
      if (!fullPath) return;
      const st = lstat(fullPath);
      if (st && (st.isFile() || st.isSymbolicLink())) {
        const backupFile = path.join(backupDir, "wt", `f-${backupSeq++}`);
        copyFileAtomicRaw(fullPath, backupFile);
        worktreeMap.set(key, { relBuf, exists: true, backupFile });
      } else if (!st) {
        worktreeMap.set(key, { relBuf, exists: false, backupFile: null });
      }
    };
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      if (!entry || entry.length < 4) continue;
      const xy = entry.subarray(0, 2).toString("ascii");
      const relBuf = entry.subarray(3);
      if (xy[0] === "R" || xy[0] === "C" || xy[1] === "R" || xy[1] === "C") {
        const oldRelBuf = entries[++i];
        recordPath(oldRelBuf);
      }
      if (xy === "??") continue;
      recordPath(relBuf);
    }
    return { indexPath, hasIndex, indexBackupPath, worktreeMap, backupDir };
  } catch (err) {
    fs.rmSync(backupDir, { recursive: true, force: true });
    throw err;
  }
}

async function rollbackGitFastForward(repoRoot, targetHead, { snapshot = null, allowHard = false } = {}) {
  if (snapshot?.hasIndex && snapshot.indexPath) {
    try {
      const currentHead = (await git(repoRoot, ["rev-parse", "HEAD"], 10_000)).trim();
      const skipWorktreeSet = new Set();
      try {
        const lsBuf = await gitBuffer(repoRoot, ["ls-files", "-v", "-z"], {
          timeout: 15_000,
          extraEnv: { GIT_INDEX_FILE: snapshot.indexBackupPath },
        });
        for (const entry of splitBufferNull(lsBuf)) {
          if (entry.length < 3) continue;
          if (entry[0] === 0x53 /* 'S' */ || entry[0] === 0x73 /* 's' */) {
            skipWorktreeSet.add(entry.subarray(2).toString("hex"));
          }
        }
      } catch {
        // if ls-files fails, proceed without sparse skip optimization
      }

      const diffBuf =
        currentHead && currentHead !== targetHead
          ? await gitBuffer(repoRoot, ["diff", "--name-status", "--no-renames", "-z", targetHead, currentHead], {
              timeout: 15_000,
            })
          : Buffer.alloc(0);
      const tokens = diffBuf.length > 0 ? splitBufferNull(diffBuf) : [];
      const toDelete = [];
      const toRestoreFromTarget = [];
      const toRestoreFromWorktree = [];
      for (let i = 0; i + 1 < tokens.length; i += 2) {
        const st = tokens[i].toString("ascii");
        const relBuf = tokens[i + 1];
        if (!st || relBuf.length === 0) continue;
        const key = relBuf.toString("hex");
        if (snapshot.worktreeMap.has(key)) {
          toRestoreFromWorktree.push(snapshot.worktreeMap.get(key));
        } else if (st === "A") {
          toDelete.push(relBuf);
        } else if (!skipWorktreeSet.has(key)) {
          toRestoreFromTarget.push(relBuf);
        }
      }

      let restoredAll = true;
      for (const relBuf of toDelete) {
        const target = resolveRepoPathBuf(repoRoot, relBuf);
        if (!target) continue;
        try {
          fs.rmSync(target, { force: true });
          pruneEmptyParentsBuf(dirnamePathBuf(target), repoRoot);
        } catch {
          restoredAll = false;
        }
      }

      if (toRestoreFromTarget.length > 0) {
        const tmpIdx = path.join(snapshot.backupDir, "tmp-restore-index");
        await gitBuffer(repoRoot, ["read-tree", targetHead], {
          timeout: 15_000,
          extraEnv: { GIT_INDEX_FILE: tmpIdx },
        });
        const stdinBuf = Buffer.concat(toRestoreFromTarget.flatMap((b) => [b, Buffer.from([0])]));
        await gitBuffer(repoRoot, ["checkout-index", "-f", "--stdin", "-z"], {
          timeout: 15_000,
          extraEnv: { GIT_INDEX_FILE: tmpIdx },
          input: stdinBuf,
        });
      }

      for (const item of toRestoreFromWorktree) {
        const target = resolveRepoPathBuf(repoRoot, item.relBuf);
        if (!target) continue;
        try {
          if (item.exists) {
            if (item.backupFile && lstat(item.backupFile)) copyFileAtomicRaw(item.backupFile, target);
            else restoredAll = false;
          } else {
            fs.rmSync(target, { force: true });
            pruneEmptyParentsBuf(dirnamePathBuf(target), repoRoot);
          }
        } catch {
          restoredAll = false;
        }
      }

      copyFileAtomic(snapshot.indexBackupPath, snapshot.indexPath);
      await git(repoRoot, ["update-ref", "-m", "agy-orch rollback", "HEAD", targetHead], 10_000);
      const headOk = (await git(repoRoot, ["rev-parse", "HEAD"], 10_000)).trim() === targetHead;
      return headOk && restoredAll;
    } catch {
      return false;
    }
  }
  try {
    await git(repoRoot, ["read-tree", "-m", "-u", "HEAD", targetHead], 15_000);
    await git(repoRoot, ["update-ref", "-m", "agy-orch rollback", "HEAD", targetHead], 10_000);
    return (await git(repoRoot, ["rev-parse", "HEAD"])) === targetHead;
  } catch {
    if (!allowHard) return false;
    try {
      await git(repoRoot, ["reset", "--hard", targetHead], 15_000);
      return (await git(repoRoot, ["rev-parse", "HEAD"])) === targetHead;
    } catch {
      return false;
    }
  }
}

export async function pullUpdate(root, { force = false, canPull = () => true, onBeforeCommit = null } = {}) {
  const before = await inspectGitUpdateStatus(root);
  if (!before.isGitRepo) {
    if (before.updateMode === "archive-sync") {
      return syncNonGitInstall(before, { canPull, onBeforeCommit });
    }
    throw fail("NOT_GIT_REPO", "插件目录不是 Git 仓库。");
  }
  if (!before.remoteName || !before.remoteBranch) throw fail("NO_UPSTREAM", "当前分支没有配置上游跟踪分支。");
  if (before.dirty && !force) throw fail("DIRTY_WORKTREE", "工作区有未提交改动，请先处理改动或使用 --force。");
  if (!canPull()) throw fail("ACTIVE_WORK_IN_PROGRESS", "当前有活跃的对话或待审批操作。");
  let prePullSnapshot = null;
  try {
    prePullSnapshot = await captureGitPrePullSnapshot(before.pluginRoot);
  } catch {
    prePullSnapshot = null;
  }
  let pullOutput;
  const skillBackupDir = fs.mkdtempSync(path.join(os.tmpdir(), "agy-orch-skill-backup-"));
  const skillSnapshots = [];
  try {
    try {
      pullOutput = await git(
        before.pluginRoot,
        ["-c", "pull.autostash=false", "pull", "--ff-only", "--", before.remoteName, before.remoteBranch],
        30_000,
      );
    } catch (err) {
      throw fail("PULL_FAILED", err.stderr?.trim() || err.message);
    }
    const after = await inspectGitUpdateStatus(root);
    const pulled = before.localHead !== after.localHead;
    try {
      const syncedSkills = syncInstalledSkillsInternal(after.pluginRoot, os.homedir(), {
        backupDir: skillBackupDir,
        snapshots: skillSnapshots,
      });
      if (typeof onBeforeCommit === "function") {
        await onBeforeCommit({ pluginRoot: after.pluginRoot, appliedVia: "git-pull" });
      }
      return { before, after, pulled, pullOutput, syncedSkills };
    } catch (applyErr) {
      const skillRollback = rollbackSkillSnapshots(skillSnapshots);
      let gitRolledBack = !pulled;
      if (pulled && before.localHead) {
        gitRolledBack = await rollbackGitFastForward(before.pluginRoot, before.localHead, {
          snapshot: prePullSnapshot,
          allowHard: !before.dirty,
        });
      }
      const rolledBack = gitRolledBack && skillRollback.complete;
      const wrapped = fail(
        applyErr.code || "PULL_FAILED",
        rolledBack
          ? `${applyErr.message || "Update failed"} (rolled back cleanly)`
          : `${applyErr.message || "Update failed"} (partial rollback)`,
      );
      wrapped.rolledBack = rolledBack;
      throw wrapped;
    }
  } finally {
    fs.rmSync(skillBackupDir, { recursive: true, force: true });
    if (prePullSnapshot?.backupDir) {
      fs.rmSync(prePullSnapshot.backupDir, { recursive: true, force: true });
    }
  }
}

function parseChangelogBody(body) {
  if (typeof body !== "string" || !body.trim()) return [];
  const items = [];
  for (const line of body.replace(/\r\n/g, "\n").split("\n")) {
    const trimmed = line.trim();
    const m = /^[-*+]\s+(.+)$/.exec(trimmed);
    if (m) items.push(m[1].trim());
  }
  if (items.length > 0) return items.slice(0, 12);
  return body
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"))
    .slice(0, 6);
}

function parseSha256SumsText(text, targetFilename) {
  if (typeof text !== "string") return null;
  for (const line of text.replace(/\r\n/g, "\n").split("\n")) {
    const m = /^([0-9a-f]{64})\s+\*?(.+)$/i.exec(line.trim());
    if (!m) continue;
    const [, hash, file] = m;
    if (file.trim() === targetFilename || path.basename(file.trim()) === targetFilename) {
      return hash.toLowerCase();
    }
  }
  return null;
}

function normalizeLatestJsonManifest(raw, manifestUrl) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw fail("INVALID_RELEASE_MANIFEST", "latest.json must be a JSON object.");
  }
  const versionStr = typeof raw.version === "string" ? raw.version.trim().replace(/^v/i, "") : "";
  if (!parseSemver(versionStr)) {
    throw fail("INVALID_RELEASE_MANIFEST", `Invalid SemVer version in latest.json: "${raw.version}".`);
  }
  const tag = typeof raw.tag === "string" && raw.tag.trim() ? raw.tag.trim() : `v${versionStr}`;
  const rb = raw.releaseBundle && typeof raw.releaseBundle === "object" ? raw.releaseBundle : null;
  const releaseBundle =
    rb && typeof rb.url === "string" && rb.url.trim()
      ? {
          filename: typeof rb.filename === "string" && rb.filename.trim() ? rb.filename.trim() : `agy-orch-${tag}.tar.gz`,
          bytes: typeof rb.bytes === "number" && Number.isFinite(rb.bytes) && rb.bytes > 0 ? rb.bytes : null,
          sha256: typeof rb.sha256 === "string" && /^[0-9a-f]{64}$/i.test(rb.sha256.trim()) ? rb.sha256.trim().toLowerCase() : null,
          url: rb.url.trim(),
        }
      : null;
  const changelog = Array.isArray(raw.changelog)
    ? raw.changelog.filter((item) => typeof item === "string" && item.trim()).map((item) => item.trim())
    : [];
  const safeReleaseUrl =
    typeof raw.releaseUrl === "string" && /^https:\/\/github\.com\//i.test(raw.releaseUrl.trim())
      ? raw.releaseUrl.trim()
      : typeof raw.releaseUrl === "string" && /^http:\/\/127\.0\.0\.1:\d+\//.test(raw.releaseUrl.trim())
        ? raw.releaseUrl.trim()
        : `https://github.com/${OFFICIAL_REPO_SLUG}/releases/tag/${tag}`;
  return {
    latestVersion: versionStr,
    tag,
    channel: typeof raw.channel === "string" && raw.channel.trim() ? raw.channel.trim() : "stable",
    releasedAt: typeof raw.releasedAt === "string" ? raw.releasedAt : null,
    minNodeVersion: typeof raw.minNodeVersion === "string" && raw.minNodeVersion.trim() ? raw.minNodeVersion.trim() : null,
    minAntigravityVersion:
      typeof raw.minAntigravityVersion === "string" && raw.minAntigravityVersion.trim()
        ? raw.minAntigravityVersion.trim()
        : null,
    minInsidersBuild:
      typeof raw.minInsidersBuild === "string" && raw.minInsidersBuild.trim() ? raw.minInsidersBuild.trim() : null,
    changelog,
    releaseBundle,
    releaseUrl: safeReleaseUrl,
    source: "latest-json",
    manifestUrl,
  };
}

async function fetchGithubApiReleaseFallback(apiUrl, { loopbackOrigin, failedManifestUrl = "" }) {
  const res = await fetchWhitelisted(apiUrl, {
    loopbackOrigin,
    kind: "manifest",
    timeoutMs: 15_000,
    maxBytes: MAX_MANIFEST_BYTES,
    headers: { Accept: "application/vnd.github+json" },
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    throw fail("RELEASE_FETCH_FAILED", `GitHub Releases API returned HTTP ${res.status}`);
  }
  let apiData;
  try {
    apiData = JSON.parse(res.buffer.toString("utf8"));
  } catch {
    throw fail("INVALID_RELEASE_MANIFEST", "Invalid JSON from GitHub Releases API.");
  }
  const tag = typeof apiData?.tag_name === "string" ? apiData.tag_name.trim() : "";
  const versionStr = tag.replace(/^v/i, "");
  if (!parseSemver(versionStr)) {
    throw fail("INVALID_RELEASE_MANIFEST", `Invalid SemVer tag from GitHub Releases API: "${tag}".`);
  }
  const assets = Array.isArray(apiData.assets) ? apiData.assets : [];

  // If the release attaches latest.json at a tag-specific asset URL distinct from the failed latest/download URL,
  // try reading its structured compatibility/checksum metadata.
  let assetManifest = null;
  const latestAsset = assets.find((a) => typeof a?.name === "string" && a.name === "latest.json");
  if (
    latestAsset &&
    typeof latestAsset.browser_download_url === "string" &&
    latestAsset.browser_download_url.trim() &&
    latestAsset.browser_download_url.trim() !== failedManifestUrl
  ) {
    try {
      const mRes = await fetchWhitelisted(latestAsset.browser_download_url.trim(), {
        loopbackOrigin,
        kind: "manifest",
        timeoutMs: 12_000,
        maxBytes: MAX_MANIFEST_BYTES,
        headers: { Accept: "application/json" },
      });
      if (mRes.ok) {
        const parsed = normalizeLatestJsonManifest(
          JSON.parse(mRes.buffer.toString("utf8")),
          latestAsset.browser_download_url.trim(),
        );
        if (parsed.latestVersion === versionStr) {
          assetManifest = parsed;
        }
      }
    } catch {
      // fall back to release API assets + release body metadata below
    }
  }

  const tarAsset =
    assets.find((a) => typeof a?.name === "string" && a.name === `agy-orch-${tag}.tar.gz`) ||
    assets.find((a) => typeof a?.name === "string" && /^agy-orch-.*\.tar\.gz$/i.test(a.name));
  let sha256 = assetManifest?.releaseBundle?.sha256 || null;
  if (!sha256 && tarAsset && typeof tarAsset.digest === "string") {
    const dm = /^sha256:([0-9a-f]{64})$/i.exec(tarAsset.digest.trim());
    if (dm) sha256 = dm[1].toLowerCase();
  }
  if (!sha256 && tarAsset) {
    const sumsAsset = assets.find((a) => typeof a?.name === "string" && a.name === "SHA256SUMS.txt");
    if (sumsAsset?.browser_download_url) {
      try {
        const sumsRes = await fetchWhitelisted(sumsAsset.browser_download_url, {
          loopbackOrigin,
          kind: "manifest",
          timeoutMs: 12_000,
          maxBytes: 256 * 1024,
        });
        if (sumsRes.ok) {
          sha256 = parseSha256SumsText(sumsRes.buffer.toString("utf8"), tarAsset.name);
        }
      } catch {
        // leave sha256 null; applyReleaseHotUpdate will refuse unverified archives
      }
    }
  }
  const releaseBundle =
    tarAsset && typeof tarAsset.browser_download_url === "string"
      ? {
          filename: tarAsset.name,
          bytes: typeof tarAsset.size === "number" && tarAsset.size > 0 ? tarAsset.size : assetManifest?.releaseBundle?.bytes || null,
          sha256,
          url: tarAsset.browser_download_url,
        }
      : assetManifest?.releaseBundle || null;

  const bodyCompat = parseCompatibilityFromReleaseBody(apiData.body);
  const parsedChangelog = parseChangelogBody(apiData.body);

  return {
    latestVersion: versionStr,
    tag,
    channel: assetManifest?.channel || (apiData.prerelease ? "prerelease" : "stable"),
    releasedAt: typeof apiData.published_at === "string" ? apiData.published_at : assetManifest?.releasedAt || null,
    minNodeVersion: assetManifest?.minNodeVersion || bodyCompat.minNodeVersion,
    minAntigravityVersion: assetManifest?.minAntigravityVersion || bodyCompat.minAntigravityVersion,
    minInsidersBuild: assetManifest?.minInsidersBuild || bodyCompat.minInsidersBuild,
    changelog: parsedChangelog.length > 0 ? parsedChangelog : assetManifest?.changelog || [],
    releaseBundle,
    releaseUrl:
      typeof apiData.html_url === "string" && apiData.html_url.trim()
        ? apiData.html_url.trim()
        : assetManifest?.releaseUrl || `https://github.com/${OFFICIAL_REPO_SLUG}/releases/tag/${tag}`,
    source: "github-api",
    manifestUrl: apiUrl,
  };
}

export async function inspectReleaseUpdateStatus(
  root,
  { fetchRemote = false, manifestUrl = "", nodeVersion = process.version } = {},
) {
  const pluginRoot = fs.existsSync(root) ? fs.realpathSync(root) : root;
  const currentVersion = readInstalledVersion(pluginRoot);
  const localMeta = readReleaseMeta(pluginRoot);
  const base = {
    currentVersion,
    latestVersion: null,
    tag: localMeta?.tag || null,
    channel: localMeta?.channel || "stable",
    releasedAt: localMeta?.releasedAt || null,
    minNodeVersion: null,
    minAntigravityVersion: null,
    minInsidersBuild: null,
    hasRemoteUpdate: false,
    compatible: true,
    incompatReason: null,
    changelog: [],
    releaseUrl: localMeta?.releaseUrl || null,
    releaseBundle: null,
    source: "local",
    manifestUrl: null,
    checkedAt: new Date().toISOString(),
    fetchError: null,
  };

  if (!fetchRemote) return base;

  let cfg;
  try {
    cfg = resolveReleaseConfig(manifestUrl);
  } catch (err) {
    return { ...base, source: "none", fetchError: err.message, errorCode: err.code || "UNTRUSTED_UPDATE_URL" };
  }

  if (!cfg.explicit) {
    const enabled = await shouldUseReleaseUpdate(pluginRoot);
    if (!enabled) {
      return { ...base, source: "skipped" };
    }
  }

  try {
    let parsedManifest = null;
    let res = null;
    let primaryErr = null;
    try {
      res = await fetchWhitelisted(cfg.manifestUrl, {
        loopbackOrigin: cfg.loopbackOrigin,
        kind: "manifest",
        timeoutMs: 15_000,
        maxBytes: MAX_MANIFEST_BYTES,
        headers: { Accept: "application/json" },
      });
    } catch (err) {
      if (err?.code === "UNTRUSTED_UPDATE_URL") throw err;
      primaryErr = err;
    }

    if (res?.ok) {
      let jsonData;
      try {
        jsonData = JSON.parse(res.buffer.toString("utf8"));
      } catch {
        throw fail("INVALID_RELEASE_MANIFEST", "Invalid JSON in latest.json.");
      }
      parsedManifest = normalizeLatestJsonManifest(jsonData, cfg.manifestUrl);
    } else if (primaryErr || res?.status === 404 || res?.status === 429 || (res && res.status >= 500)) {
      const primaryStatus = res?.status ?? null;
      try {
        parsedManifest = await fetchGithubApiReleaseFallback(cfg.fallbackApiUrl, {
          loopbackOrigin: cfg.loopbackOrigin,
          failedManifestUrl: cfg.manifestUrl,
        });
      } catch (fallbackErr) {
        if (primaryErr) throw primaryErr;
        if (primaryStatus && primaryStatus !== 404) {
          throw fail(
            "RELEASE_FETCH_FAILED",
            `Release manifest returned HTTP ${primaryStatus} and API fallback failed (${fallbackErr.message})`,
          );
        }
        throw fallbackErr;
      }
      if (!parsedManifest) {
        if (primaryStatus === 404) {
          return {
            ...base,
            source: "none",
            manifestUrl: cfg.manifestUrl,
            fetchError: null,
          };
        }
        if (primaryErr) throw primaryErr;
        throw fail("RELEASE_FETCH_FAILED", `Release manifest returned HTTP ${primaryStatus}`);
      }
    } else {
      throw fail("RELEASE_FETCH_FAILED", `Release manifest returned HTTP ${res.status}`);
    }

    const cmp = compareSemver(parsedManifest.latestVersion, currentVersion);
    const hasRemoteUpdate = cmp !== null && cmp > 0;
    const nodeOk = !parsedManifest.minNodeVersion || satisfiesMinVersion(nodeVersion, parsedManifest.minNodeVersion);
    const cleanCurrentNode = String(nodeVersion).replace(/^v/i, "");
    const incompatReason = nodeOk
      ? null
      : `需要 Node.js >= ${parsedManifest.minNodeVersion}（当前版本 ${cleanCurrentNode}）/ Requires Node.js >= ${parsedManifest.minNodeVersion} (current: ${cleanCurrentNode})`;

    return {
      ...base,
      ...parsedManifest,
      hasRemoteUpdate,
      compatible: nodeOk,
      incompatReason,
      checkedAt: new Date().toISOString(),
      fetchError: null,
    };
  } catch (err) {
    return {
      ...base,
      source: "none",
      manifestUrl: cfg.manifestUrl,
      checkedAt: new Date().toISOString(),
      fetchError: err?.message || String(err),
      errorCode: err?.code || "RELEASE_FETCH_FAILED",
    };
  }
}

function collectReleaseFiles(baseDir, relDir = "") {
  const dir = relDir ? path.join(baseDir, relDir) : baseDir;
  const files = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const rel = relDir ? `${relDir}/${entry.name}` : entry.name;
    if (entry.name === ".git" || entry.name === RELEASE_META_FILE) {
      throw fail("INVALID_RELEASE_ARCHIVE", `Release archive contains forbidden entry: ${rel}`);
    }
    if (entry.isSymbolicLink()) {
      throw fail("INVALID_RELEASE_ARCHIVE", `Release archive contains unsupported symlink: ${rel}`);
    }
    if (entry.isDirectory()) {
      files.push(...collectReleaseFiles(baseDir, rel));
    } else if (entry.isFile()) {
      files.push(rel);
    }
  }
  return files;
}

async function extractAndVerifyArchive(tarballPath, extractDir) {
  const tarBin = resolveTarBin();
  let listing;
  try {
    ({ stdout: listing } = await exec(tarBin, ["-tzf", tarballPath], { timeout: 30_000, windowsHide: true }));
  } catch (err) {
    throw fail("INVALID_RELEASE_ARCHIVE", `Failed to inspect release archive: ${err.stderr?.trim() || err.message}`);
  }
  const entries = listing.replace(/\r\n/g, "\n").split("\n").filter(Boolean);
  if (entries.length === 0) {
    throw fail("INVALID_RELEASE_ARCHIVE", "Release archive is empty.");
  }
  for (const rawEntry of entries) {
    const normalized = rawEntry.replace(/\\/g, "/");
    if (normalized.startsWith("/") || /^[A-Za-z]:/.test(normalized)) {
      throw fail("INVALID_RELEASE_ARCHIVE", `Unsafe absolute archive entry: ${rawEntry}`);
    }
    const parts = normalized.split("/");
    if (parts.some((segment) => segment === "..")) {
      throw fail("INVALID_RELEASE_ARCHIVE", `Unsafe path traversal entry in archive: ${rawEntry}`);
    }
  }

  fs.mkdirSync(extractDir, { recursive: true });
  try {
    await exec(tarBin, ["-xzf", tarballPath, "-C", extractDir], { timeout: 60_000, windowsHide: true });
  } catch (err) {
    throw fail("INVALID_RELEASE_ARCHIVE", `Failed to extract release archive: ${err.stderr?.trim() || err.message}`);
  }

  let payloadRoot = extractDir;
  if (!pluginAt(payloadRoot)) {
    const topItems = fs.readdirSync(extractDir, { withFileTypes: true }).filter((e) => !e.name.startsWith("."));
    if (topItems.length === 1 && topItems[0].isDirectory()) {
      const candidate = path.join(extractDir, topItems[0].name);
      if (pluginAt(candidate)) payloadRoot = candidate;
    }
  }
  if (!pluginAt(payloadRoot)) {
    throw fail("INVALID_RELEASE_ARCHIVE", "Release archive does not contain a valid agy-orch plugin.");
  }
  const nextFiles = collectReleaseFiles(payloadRoot);
  if (nextFiles.length === 0) {
    throw fail("INVALID_RELEASE_ARCHIVE", "Release archive contains no files.");
  }
  return { payloadRoot, nextFiles };
}

async function tryFastForwardGitToTag(realRoot, tag, expectedVersion) {
  try {
    const status = await inspectGitUpdateStatus(realRoot, { fetchRemote: false });
    if (!status.isGitRepo || !status.branch || !status.remoteName) return false;
    const prevMeta = readReleaseMeta(realRoot);
    if (prevMeta?.appliedVia === "release-bundle") return false;
    await git(realRoot, ["fetch", "--no-tags", "--", status.remoteName, `refs/tags/${tag}:refs/tags/${tag}`], 20_000);
    await git(realRoot, ["merge-base", "--is-ancestor", "HEAD", `refs/tags/${tag}`], 5_000);
    await git(realRoot, ["merge", "--ff-only", `refs/tags/${tag}`], 15_000);
    return readInstalledVersion(realRoot) === expectedVersion;
  } catch {
    return false;
  }
}

function pruneEmptyParents(startDir, stopDir) {
  let cur = startDir;
  while (cur.startsWith(`${stopDir}${path.sep}`)) {
    try {
      if (fs.readdirSync(cur).length > 0) break;
      fs.rmdirSync(cur);
      cur = path.dirname(cur);
    } catch {
      break;
    }
  }
}

export async function applyReleaseHotUpdate(
  root,
  { canPull = () => true, manifestUrl = "", force = false, nodeVersion = process.version, onBeforeCommit = null } = {},
) {
  const realRoot = fs.existsSync(root) ? fs.realpathSync(root) : path.resolve(root);
  if (!pluginAt(realRoot)) {
    throw fail("INVALID_PLUGIN", `插件目录无效或缺少关键文件: ${realRoot}`);
  }
  if (!canPull()) {
    throw fail("ACTIVE_WORK_IN_PROGRESS", "当前有活跃的对话或待审批操作。");
  }

  const isGitRepo = fs.existsSync(path.join(realRoot, ".git"));
  if (isGitRepo && !force && (await hasGenuineGitDirtyFiles(realRoot))) {
    throw fail("DIRTY_WORKTREE", "工作区有未提交改动，请先处理改动或使用 --force。");
  }

  const cfg = resolveReleaseConfig(manifestUrl);
  const release = await inspectReleaseUpdateStatus(realRoot, { fetchRemote: true, manifestUrl, nodeVersion });
  if (release.source === "none" && !release.fetchError) {
    throw fail("NO_RELEASE_FOUND", "远端尚未发布可用的 GitHub Release。");
  }
  if (release.fetchError) {
    throw fail(release.errorCode || "RELEASE_FETCH_FAILED", release.fetchError);
  }
  if (!release.latestVersion || !release.releaseBundle?.url) {
    throw fail("INVALID_RELEASE_MANIFEST", "Release 清单缺少有效的归档包下载地址。");
  }
  if (!release.compatible) {
    throw fail("INCOMPATIBLE_RUNTIME", release.incompatReason || "当前运行环境不满足该版本的最低要求。");
  }

  const previousVersion = release.currentVersion;
  if (!release.hasRemoteUpdate && !force) {
    const gitStatus = await inspectGitUpdateStatus(realRoot, { fetchRemote: false });
    const syncedSkills = syncInstalledSkills(realRoot);
    return {
      mode: "release",
      appliedVia: "noop",
      updated: false,
      pulled: false,
      previousVersion,
      newVersion: previousVersion,
      tag: release.tag,
      releaseUrl: release.releaseUrl,
      sha256: release.releaseBundle.sha256,
      pullOutput: `Already up to date (v${previousVersion})`,
      before: gitStatus,
      after: {
        ...gitStatus,
        updateMode: "release",
        hasRemoteUpdate: false,
        releaseTag: release.tag,
        releaseVersion: release.latestVersion,
      },
      release,
      git: {
        ...gitStatus,
        updateMode: "release",
        hasRemoteUpdate: false,
        releaseTag: release.tag,
        releaseVersion: release.latestVersion,
      },
      syncedSkills,
    };
  }

  const expectedSha256 = release.releaseBundle.sha256;
  if (!expectedSha256 || !/^[0-9a-f]{64}$/i.test(expectedSha256)) {
    throw fail("INVALID_RELEASE_MANIFEST", "Release 清单缺少有效的 SHA-256 校验值，已拒绝未校验升级。");
  }

  // 1. Download archive strictly via whitelisted hosts and verify SHA-256 BEFORE extraction
  const download = await fetchWhitelisted(release.releaseBundle.url, {
    loopbackOrigin: cfg.loopbackOrigin,
    kind: "bundle",
    timeoutMs: 60_000,
    maxBytes: MAX_BUNDLE_BYTES,
  });
  if (!download.ok) {
    throw fail("RELEASE_FETCH_FAILED", `下载 Release 归档包失败 (HTTP ${download.status})。`);
  }
  if (
    typeof release.releaseBundle.bytes === "number" &&
    release.releaseBundle.bytes > 0 &&
    download.buffer.byteLength !== release.releaseBundle.bytes
  ) {
    throw fail(
      "CHECKSUM_MISMATCH",
      `Release 归档包字节数不一致：声明 ${release.releaseBundle.bytes}，实际 ${download.buffer.byteLength}。`,
    );
  }
  const actualSha256 = sha256Buffer(download.buffer);
  if (!timingSafeHexEqual(actualSha256, expectedSha256)) {
    throw fail(
      "CHECKSUM_MISMATCH",
      `Release 归档包 SHA-256 校验失败：期望 ${expectedSha256.toLowerCase()}，实际 ${actualSha256}。`,
    );
  }

  // 2. Extract to temp directory and verify plugin integrity
  const tempWork = fs.mkdtempSync(path.join(os.tmpdir(), "agy-orch-release-"));
  const backupDir = fs.mkdtempSync(path.join(os.tmpdir(), "agy-orch-backup-"));
  const skillBackupDir = fs.mkdtempSync(path.join(os.tmpdir(), "agy-orch-skill-backup-"));
  try {
    const tarballPath = path.join(tempWork, "bundle.tar.gz");
    const extractDir = path.join(tempWork, "extract");
    fs.writeFileSync(tarballPath, download.buffer, { mode: 0o600 });
    const { payloadRoot, nextFiles } = await extractAndVerifyArchive(tarballPath, extractDir);
    const extractedVersion = readInstalledVersion(payloadRoot);
    if (extractedVersion !== release.latestVersion) {
      throw fail(
        "INVALID_RELEASE_ARCHIVE",
        `归档包内版本号 (${extractedVersion}) 与清单声明 (${release.latestVersion}) 不一致。`,
      );
    }
    const extractedMinNode = readMinNodeFromPackage(payloadRoot);
    if (extractedMinNode && !satisfiesMinVersion(nodeVersion, extractedMinNode)) {
      const cleanCurrentNode = String(nodeVersion).replace(/^v/i, "");
      throw fail(
        "INCOMPATIBLE_RUNTIME",
        `需要 Node.js >= ${extractedMinNode}（当前版本 ${cleanCurrentNode}）/ Requires Node.js >= ${extractedMinNode} (current: ${cleanCurrentNode})`,
      );
    }

    if (!canPull()) {
      throw fail("ACTIVE_WORK_IN_PROGRESS", "当前有活跃的对话或待审批操作。");
    }

    const beforeGit = await inspectGitUpdateStatus(realRoot, { fetchRemote: false });
    const prevMeta = readReleaseMeta(realRoot);
    const prevFiles = Array.isArray(prevMeta?.files) ? prevMeta.files.filter((f) => typeof f === "string") : [];
    const prevRemoved = Array.isArray(prevMeta?.removedFiles)
      ? prevMeta.removedFiles.filter((f) => typeof f === "string")
      : [];
    const nextSet = new Set(nextFiles);
    const staleFiles = prevFiles.filter(
      (rel) => !nextSet.has(rel) && rel !== RELEASE_META_FILE && !rel.startsWith(".git/") && rel !== ".git",
    );

    const metaPath = path.join(realRoot, RELEASE_META_FILE);
    const hadPrevMeta = Boolean(lstat(metaPath));
    if (hadPrevMeta) {
      copyFileAtomic(metaPath, path.join(backupDir, RELEASE_META_FILE));
    }

    let appliedVia = "release-bundle";
    const backedUpFiles = [];
    const backedUpSet = new Set();
    const createdFiles = [];
    const modifiedFiles = new Set();
    const skillSnapshots = [];
    let syncedSkills = [];

    // For clean real GitHub checkouts (non-loopback), prefer clean git ff-only to the verified tag when available.
    const usedGitTag =
      isGitRepo &&
      !cfg.loopbackOrigin &&
      !force &&
      (await tryFastForwardGitToTag(realRoot, release.tag, release.latestVersion));

    if (usedGitTag) {
      appliedVia = "git-tag";
    } else {
      const affected = [...new Set([...nextFiles, ...staleFiles])];
      for (const rel of affected) {
        const target = path.resolve(realRoot, rel);
        if (!target.startsWith(`${realRoot}${path.sep}`)) {
          throw fail("INVALID_RELEASE_ARCHIVE", `Refusing path outside plugin root: ${rel}`);
        }
        const entry = lstat(target);
        if (entry) {
          if (entry.isDirectory()) {
            throw fail("RELEASE_APPLY_FAILED", `Target path is a directory where a file is expected: ${rel}`);
          }
          copyFileAtomic(target, path.join(backupDir, rel));
          backedUpFiles.push(rel);
          backedUpSet.add(rel);
        }
      }
    }

    // 3. Atomic apply + metadata write + skill sync + replacement-worker verification -> complete rollback on any error
    try {
      if (appliedVia === "release-bundle") {
        for (const rel of nextFiles) {
          const src = path.join(payloadRoot, rel);
          const target = path.resolve(realRoot, rel);
          copyFileAtomic(src, target);
          if (!backedUpSet.has(rel)) {
            createdFiles.push(rel);
          } else {
            modifiedFiles.add(rel);
          }
        }
        for (const rel of staleFiles) {
          const target = path.resolve(realRoot, rel);
          if (target.startsWith(`${realRoot}${path.sep}`)) {
            fs.rmSync(target, { force: true });
            modifiedFiles.add(rel);
            pruneEmptyParents(path.dirname(target), realRoot);
          }
        }
        if (!pluginAt(realRoot) || readInstalledVersion(realRoot) !== release.latestVersion) {
          throw fail("RELEASE_APPLY_FAILED", "热更新写入后完整性校验失败，已自动回滚。");
        }
      }

      const fileDigests = {};
      for (const rel of nextFiles) {
        const full = path.join(realRoot, rel);
        if (fs.existsSync(full) && lstat(full)?.isFile()) {
          fileDigests[rel] = sha256File(full);
        }
      }

      const cumulativeRemovedFiles =
        appliedVia === "git-tag"
          ? []
          : [...new Set([...prevRemoved, ...staleFiles])].filter((rel) => !nextSet.has(rel)).sort();

      writeJsonAtomic(metaPath, {
        schemaVersion: 1,
        version: release.latestVersion,
        tag: release.tag,
        channel: release.channel || "stable",
        sha256: actualSha256,
        bytes: download.buffer.byteLength,
        filename: release.releaseBundle.filename,
        releaseUrl: release.releaseUrl,
        releasedAt: release.releasedAt,
        appliedVia,
        updatedAt: new Date().toISOString(),
        files: nextFiles,
        removedFiles: cumulativeRemovedFiles,
        fileDigests,
      });

      syncedSkills = syncInstalledSkillsInternal(realRoot, os.homedir(), {
        backupDir: skillBackupDir,
        snapshots: skillSnapshots,
      });

      if (typeof onBeforeCommit === "function") {
        await onBeforeCommit({
          pluginRoot: realRoot,
          previousVersion,
          newVersion: release.latestVersion,
          tag: release.tag,
          appliedVia,
        });
      }
    } catch (applyErr) {
      const skillRollback = rollbackSkillSnapshots(skillSnapshots);
      let pluginRollbackOk = true;
      if (appliedVia === "git-tag" && beforeGit.localHead) {
        pluginRollbackOk = await rollbackGitFastForward(realRoot, beforeGit.localHead, {
          allowHard: !beforeGit.dirty,
        });
      } else {
        for (const rel of createdFiles) {
          try {
            const target = path.resolve(realRoot, rel);
            if (target.startsWith(`${realRoot}${path.sep}`)) {
              fs.rmSync(target, { force: true });
              pruneEmptyParents(path.dirname(target), realRoot);
            }
          } catch {
            pluginRollbackOk = false;
          }
        }
        for (const rel of backedUpFiles) {
          if (!modifiedFiles.has(rel)) continue;
          try {
            const backupFile = path.join(backupDir, rel);
            const target = path.resolve(realRoot, rel);
            if (lstat(backupFile)) {
              copyFileAtomic(backupFile, target);
            }
          } catch {
            pluginRollbackOk = false;
          }
        }
      }
      try {
        if (hadPrevMeta && lstat(path.join(backupDir, RELEASE_META_FILE))) {
          copyFileAtomic(path.join(backupDir, RELEASE_META_FILE), metaPath);
        } else {
          fs.rmSync(metaPath, { force: true });
        }
      } catch {
        pluginRollbackOk = false;
      }
      const rolledBack = pluginRollbackOk && skillRollback.complete;
      const wrapped = fail(
        applyErr.code || "RELEASE_APPLY_FAILED",
        rolledBack
          ? `${applyErr.message || "Release apply failed"} (rolled back cleanly)`
          : `${applyErr.message || "Release apply failed"} (partial rollback)`,
      );
      wrapped.rolledBack = rolledBack;
      throw wrapped;
    }

    const afterGitRaw = await inspectGitUpdateStatus(realRoot, { fetchRemote: false });
    const afterGit = {
      ...afterGitRaw,
      updateMode: "release",
      hasRemoteUpdate: false,
      releaseTag: release.tag,
      releaseVersion: release.latestVersion,
    };
    const afterRelease = {
      ...release,
      currentVersion: release.latestVersion,
      hasRemoteUpdate: false,
      checkedAt: new Date().toISOString(),
    };

    return {
      mode: "release",
      appliedVia,
      updated: previousVersion !== release.latestVersion || force,
      pulled: previousVersion !== release.latestVersion || force,
      previousVersion,
      newVersion: release.latestVersion,
      tag: release.tag,
      releaseUrl: release.releaseUrl,
      sha256: actualSha256,
      pullOutput: `Updated agy-orch v${previousVersion} -> v${release.latestVersion} (${release.tag}, SHA-256 verified)`,
      before: beforeGit,
      after: afterGit,
      release: afterRelease,
      git: afterGit,
      syncedSkills,
    };
  } finally {
    fs.rmSync(tempWork, { recursive: true, force: true });
    fs.rmSync(backupDir, { recursive: true, force: true });
    fs.rmSync(skillBackupDir, { recursive: true, force: true });
  }
}

export function getCdpPortFiles(home = os.homedir()) {
  const appData = process.platform === "darwin" ? path.join(home, "Library", "Application Support")
    : process.platform === "win32" ? process.env.APPDATA || path.join(home, "AppData", "Roaming")
    : process.env.XDG_CONFIG_HOME || path.join(home, ".config");
  const dirs = new Set([appData, path.join(home, "Library", "Application Support")]);
  return [...dirs].flatMap((dir) => ["Antigravity - Insiders", "Antigravity"].map((app) =>
    path.join(dir, app, "DevToolsActivePort")));
}

export async function probeCdpPorts({ home, signal } = {}) {
  const results = await Promise.all(getCdpPortFiles(home).map(async (file) => {
    let port;
    try {
      port = Number(fs.readFileSync(file, "utf8").split(/\r?\n/, 1)[0]);
      if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
    } catch {
      return null;
    }
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`, {
        redirect: "error",
        signal: AbortSignal.any([AbortSignal.timeout(1000), ...(signal ? [signal] : [])]),
      });
      const data = response.ok ? await response.json() : null;
      const targets = Array.isArray(data) ? data : null;
      return { file, port, available: Boolean(targets), targets };
    } catch {
      return { file, port, available: false, targets: null };
    }
  }));
  return results.filter(Boolean);
}

export function getPanelInstanceDir() {
  const state = process.env.AGY_ORCH_STATE_DIR?.trim() || path.join(os.homedir(), ".local", "state", "agy-orch");
  return path.resolve(state, "panel-instances");
}

async function panelRequest(instance, endpoint, body, { timeoutMs = 2500 } = {}) {
  const response = await fetch(`http://127.0.0.1:${instance.port}${endpoint}`, {
    headers: { "X-Sidecar-Token": instance.token, "Content-Type": "application/json" },
    ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
    redirect: "error",
    signal: AbortSignal.timeout(timeoutMs),
  });
  return { response, data: await response.json() };
}

async function findPanels(root) {
  const dir = getPanelInstanceDir();
  if (!fs.existsSync(dir) || !fs.existsSync(root)) return [];
  const realRoot = fs.realpathSync(root);
  const results = await Promise.all(fs.readdirSync(dir).filter((name) => /^\d+\.json$/.test(name)).map(async (name) => {
    try {
      const file = path.join(dir, name);
      const entry = lstat(file);
      if (!entry?.isFile() || (!IS_WIN && (entry.mode & 0o077) !== 0)) return null;
      const pid = Number(name.slice(0, -5));
      if (!isPidAlive(pid)) {
        fs.rmSync(file, { force: true });
        return null;
      }
      const instance = readJson(file);
      if (!sameFsPath(instance.pluginRoot, realRoot) || !Number.isInteger(instance.port)
          || instance.port < 1 || instance.port > 65535 || typeof instance.token !== "string") return null;
      const { response, data } = await panelRequest(instance, "/api/health");
      return response.ok && data.bootId === instance.bootId && sameFsPath(data.pluginRoot, realRoot) ? instance : null;
    } catch {
      return null;
    }
  }));
  return results.filter(Boolean);
}

async function reloadPanels(root) {
  const instances = await findPanels(root);
  return Promise.all(instances.map(async (instance) => {
    const { port } = instance;
    try {
      const { response, data } = await panelRequest(instance, "/api/system/hot-reload", {}, { timeoutMs: 22_000 });
      if (data.code === "ACTIVE_WORK_IN_PROGRESS") return { port, status: "active_work" };
      if (!response.ok) return { port, status: "failed", error: data.error };
      if (!data.restarting) return { port, status: "frontend_only" };
      const deadline = Date.now() + 12_000;
      while (Date.now() < deadline) {
        await delay(300);
        const panels = await findPanels(root);
        const next = panels.find((panel) => panel.port === port && panel.bootId !== instance.bootId)
          || panels.find((panel) => panel.bootId !== instance.bootId);
        if (next) return { port: next.port, status: "restarted", bootId: next.bootId };
      }
      return { port, status: "restart_pending" };
    } catch (err) {
      return { port, status: "failed", error: err.message };
    }
  }));
}

function pluginAt(root) {
  return readJson(path.join(root, "plugin.json")).name === "agy-orch"
    && fs.existsSync(path.join(root, PANEL_ENTRY))
    && fs.existsSync(path.join(root, "bin", "agy-orch.mjs"));
}

function locations(home) {
  const hostDir = path.join(home, ".gemini", "config");
  return {
    hostDir,
    config: path.join(hostDir, "config.json"),
    plugin: path.join(hostDir, "plugins", "agy-orch"),
    skill: path.join(hostDir, "skills", "agy-orch"),
    record: path.join(hostDir, "agy-orch-install.json"),
    defaultRepoDir: path.join(home, ".gemini", "antigravity", "agy-orch-repo"),
  };
}

async function cloneInto(destination, repo, branch) {
  const temp = stageDirFor(destination, ".agy-orch-clone-");
  try {
    await git(process.cwd(), ["clone", ...(branch ? ["--branch", branch] : []), "--", repo, temp], 60_000);
    if (!pluginAt(temp)) throw fail("INVALID_PLUGIN", "The repository does not contain a complete agy-orch plugin.");
    await moveDirWithRetry(temp, destination);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

function copyTreeFiltered(source, destination) {
  const skipNames = new Set([".git", "node_modules", "dist", ".DS_Store", "Thumbs.db"]);
  fs.mkdirSync(destination, { recursive: true });
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    if (skipNames.has(entry.name)) continue;
    const from = path.join(source, entry.name);
    const to = path.join(destination, entry.name);
    if (entry.isDirectory()) {
      copyTreeFiltered(from, to);
    } else if (entry.isFile() || entry.isSymbolicLink()) {
      copyFileAtomic(from, to);
    }
  }
}

async function copyInto(source, destination) {
  const temp = stageDirFor(destination, ".agy-orch-copy-");
  try {
    const status = await inspectGitUpdateStatus(source);
    if (!status.isGitRepo) {
      copyTreeFiltered(source, temp);
      await moveDirWithRetry(temp, destination);
      return;
    }
    await git(source, ["clone", "--no-hardlinks", "--no-checkout", "--", source, temp]);
    if (status.remoteName) {
      const url = await git(source, ["remote", "get-url", status.remoteName]);
      const upstream = url.startsWith(".") || (!url.includes(":") && !path.isAbsolute(url))
        ? path.resolve(source, url) : url;
      await git(temp, ["remote", "set-url", "origin", upstream]);
      if (status.branch && status.remoteBranch) {
        await git(temp, ["config", `branch.${status.branch}.merge`, `refs/heads/${status.remoteBranch}`]);
        if (status.remoteHead) {
          await git(temp, ["update-ref", `refs/remotes/origin/${status.remoteBranch}`, status.remoteHead]);
        }
      }
    }
    await git(temp, ["reset", "--mixed", "HEAD"]);
    const files = await git(source, ["ls-files", "--cached", "--others", "--exclude-standard", "-z"]);
    for (const relative of new Set(files.split("\0").filter(Boolean))) {
      const from = path.join(source, relative);
      const entry = lstat(from);
      if (!entry || !(entry.isFile() || entry.isSymbolicLink())) continue;
      const to = path.join(temp, relative);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      try {
        fs.cpSync(from, to, { verbatimSymlinks: true });
      } catch (err) {
        if (IS_WIN && err?.code === "EPERM") {
          fs.cpSync(from, to, { verbatimSymlinks: false });
        } else {
          throw err;
        }
      }
    }
    await moveDirWithRetry(temp, destination);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

function installGlobalSkillCopy(sourceRoot, targetSkillDir) {
  const sourceSkillDir = path.join(sourceRoot, "skills", "agy-orch");
  if (!fs.existsSync(path.join(sourceSkillDir, "SKILL.md"))) {
    throw fail("INVALID_PLUGIN", `Missing skills/agy-orch/SKILL.md under ${sourceRoot}`);
  }
  const existing = lstat(targetSkillDir);
  let replacedSymlink = false;
  if (existing?.isSymbolicLink()) {
    fs.unlinkSync(targetSkillDir);
    replacedSymlink = true;
  } else if (existing && !existing.isDirectory()) {
    throw fail("SKILL_PATH_EXISTS", `Cannot install skill at non-directory path: ${targetSkillDir}`);
  }
  fs.mkdirSync(targetSkillDir, { recursive: true });
  const sourceFiles = collectSkillFiles(sourceSkillDir);
  const sourceSet = new Set(sourceFiles);
  for (const rel of sourceFiles) {
    const to = path.resolve(targetSkillDir, rel);
    if (!sameFsPath(to, targetSkillDir) && !isSubpath(targetSkillDir, to)) continue;
    copyFileAtomic(path.join(sourceSkillDir, rel), to);
  }
  for (const rel of collectSkillFiles(targetSkillDir)) {
    if (sourceSet.has(rel)) continue;
    const stale = path.resolve(targetSkillDir, rel);
    if (isSubpath(targetSkillDir, stale)) {
      fs.rmSync(stale, { force: true });
      pruneEmptyParents(path.dirname(stale), targetSkillDir);
    }
  }
  return {
    path: targetSkillDir,
    mode: "copy",
    files: sourceFiles.length,
    replacedSymlink,
  };
}

async function probeHostPluginDiscovery() {
  const lsAddr = process.env.ANTIGRAVITY_LS_ADDRESS?.trim();
  const csrfToken = process.env.ANTIGRAVITY_CSRF_TOKEN?.trim();
  if (!lsAddr || !csrfToken) {
    return { checked: false, discovered: null, disabled: null, path: null };
  }
  try {
    const response = await fetch(
      `http://${lsAddr}/exa.language_server_pb.LanguageServerService/GetAllPlugins`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-codeium-csrf-token": csrfToken,
        },
        body: "{}",
        redirect: "error",
        signal: AbortSignal.timeout(1500),
      },
    );
    if (!response.ok) {
      return { checked: false, discovered: null, disabled: null, path: null };
    }
    const payload = await response.json();
    const plugins = Array.isArray(payload?.plugins) ? payload.plugins : [];
    const match = plugins.find(
      (p) => p?.name === "agy-orch" || (typeof p?.path === "string" && /(?:\/|\\)agy-orch\/?$/i.test(p.path)),
    );
    return {
      checked: true,
      discovered: Boolean(match),
      disabled: match ? Boolean(match.disabled) : null,
      path: match?.path ?? null,
    };
  } catch {
    return { checked: false, discovered: null, disabled: null, path: null };
  }
}

async function ensureRemovableClone(root) {
  if (!lstat(root)) return;
  if (!lstat(root).isDirectory() || !pluginAt(root)) throw fail("UNMANAGED_PATH", `Refusing to remove ${root}`);
  const gitStatus = await inspectGitUpdateStatus(root);
  if (!gitStatus.isGitRepo) return;
  const meta = readReleaseMeta(root);
  const managedReleaseFiles = new Set(
    meta?.appliedVia === "release-bundle" && Array.isArray(meta.files) ? meta.files : [],
  );
  const unknownRaw = await git(root, ["ls-files", "--others", "-z"]);
  const unknownFiles = unknownRaw
    .split("\0")
    .filter((f) => Boolean(f) && f !== RELEASE_META_FILE && !managedReleaseFiles.has(f));
  const extraCommits = await git(root, ["rev-list", "--max-count=1", "--branches", "--tags", "HEAD", "--not", "--remotes"]);
  if (gitStatus.dirty || unknownFiles.length > 0 || extraCommits || (await git(root, ["stash", "list"]))) {
    throw fail("LOCAL_DATA", `Local changes or unpublished commits in ${root}. Move the checkout to keep it before uninstalling.`);
  }
}

function setRegistration(configFile, enabled) {
  const config = readJson(configFile);
  if (enabled) {
    config.plugins ??= {};
    config.plugins["agy-orch"] = { ...config.plugins["agy-orch"], enabled: true };
    config.sidecars ??= {};
    config.sidecars[SIDECAR_ID] = { ...config.sidecars[SIDECAR_ID], enabled: true };
  } else {
    if (config.plugins) delete config.plugins["agy-orch"];
    if (config.sidecars) delete config.sidecars[SIDECAR_ID];
  }
  writeJsonAtomic(configFile, config);
}

async function install(loc, flags, record) {
  const rawCwdRoot = await git(process.cwd(), ["rev-parse", "--show-toplevel"]).catch(() => "");
  const cwdRoot = rawCwdRoot ? path.resolve(rawCwdRoot) : "";
  const localRoot = cwdRoot && pluginAt(cwdRoot) ? cwdRoot : ROOT;
  const useLocal = flags.local || (!flags.repo && !flags.branch && !flags.dir && !record.source
    && cwdRoot && pluginAt(cwdRoot));
  const source = useLocal ? localRoot : path.resolve(flags.dir || record.source || loc.defaultRepoDir);
  if (flags.copy && flags.link) {
    throw fail("USAGE", "Cannot combine --copy and --link.");
  }

  // Skill-only installation (no Antigravity plugin or Sidecar UI registration).
  if (flags["skill-only"]) {
    let managed = sameFsPath(record.source, source) && record.managed === true;
    if (!lstat(source) && !useLocal) {
      await cloneInto(source, flags.repo || DEFAULT_REPO, flags.branch);
      managed = true;
    } else if (!pluginAt(source)) {
      throw fail("INVALID_PLUGIN", `No agy-orch plugin at ${source}`);
    } else if (!useLocal) {
      const tracking = await inspectGitUpdateStatus(source);
      if ((flags.repo && flags.repo !== await git(source, ["remote", "get-url", tracking.remoteName || "origin"]))
          || (flags.branch && flags.branch !== tracking.branch)) {
        throw fail("SOURCE_MISMATCH", "The installed checkout already tracks a different repository or branch.");
      }
      if (tracking.isGitRepo) await pullUpdate(source);
    }
    const configInit = JSON.parse((await exec(process.execPath, [path.join(source, "bin", "agy-orch.mjs"),
      "config", "init"], { timeout: 10_000 })).stdout);
    const skillInstall = installGlobalSkillCopy(source, loc.skill);
    writeJsonAtomic(loc.record, {
      ...record,
      source,
      managed,
      mode: record.mode || "skill-only",
      managedSkill: true,
    });
    return { ...await doctor(loc, source), configInit, skillInstall };
  }

  const pluginEntry = lstat(loc.plugin);
  const copy = flags.copy ? true : flags.link ? false : record.mode === "copy" ? true : record.mode === "link" ? false : true;
  const existingLinkTarget = pluginEntry?.isSymbolicLink()
    ? path.resolve(path.dirname(loc.plugin), fs.readlinkSync(loc.plugin))
    : null;
  let existingLinkIsPlugin = false;
  if (existingLinkTarget) {
    try {
      existingLinkIsPlugin = pluginAt(existingLinkTarget);
    } catch {
      existingLinkIsPlugin = false;
    }
  }
  const canMigrateSymlinkToCopy =
    copy &&
    pluginEntry?.isSymbolicLink() &&
    existingLinkTarget &&
    (sameFsPath(existingLinkTarget, source) ||
      existingLinkIsPlugin ||
      Boolean(record.source && sameFsPath(existingLinkTarget, record.source)));
  if (pluginEntry && !canMigrateSymlinkToCopy && (copy
    ? !pluginEntry.isDirectory() || record.mode !== "copy" || !sameFsPath(record.source, source)
    : !pluginEntry.isSymbolicLink() || !sameFsPath(existingLinkTarget, source))) {
    throw fail("PLUGIN_PATH_EXISTS", `An existing install occupies ${loc.plugin}. Uninstall it before switching location or mode.`);
  }
  if (sameFsPath(source, loc.plugin) || isSubpath(source, loc.plugin)) {
    throw fail("INVALID_INSTALL_DIR", "The source checkout must be separate from the plugin directory.");
  }
  // Validate the host config before changing the filesystem.
  readJson(loc.config);
  let managed = sameFsPath(record.source, source) && record.managed === true;
  if (!lstat(source) && !useLocal) {
    await cloneInto(source, flags.repo || DEFAULT_REPO, flags.branch);
    managed = true;
  } else if (!pluginAt(source)) {
    throw fail("INVALID_PLUGIN", `No agy-orch plugin at ${source}`);
  } else if (!useLocal) {
    const tracking = await inspectGitUpdateStatus(source);
    if ((flags.repo && flags.repo !== await git(source, ["remote", "get-url", tracking.remoteName || "origin"]))
        || (flags.branch && flags.branch !== tracking.branch)) {
      throw fail("SOURCE_MISMATCH", "The installed checkout already tracks a different repository or branch.");
    }
    if (tracking.isGitRepo) await pullUpdate(source);
  }
  const configInit = JSON.parse((await exec(process.execPath, [path.join(source, "bin", "agy-orch.mjs"),
    "config", "init"], { timeout: 10_000 })).stdout);
  fs.mkdirSync(path.dirname(loc.plugin), { recursive: true });
  if (canMigrateSymlinkToCopy) {
    const previousLinkRaw = fs.readlinkSync(loc.plugin);
    fs.unlinkSync(loc.plugin);
    try {
      await copyInto(source, loc.plugin);
    } catch (err) {
      if (!lstat(loc.plugin)) {
        try {
          fs.symlinkSync(previousLinkRaw, loc.plugin, "junction");
        } catch {
          // best-effort restore of previous symlink
        }
      }
      throw err;
    }
  } else if (!pluginEntry) {
    if (copy) await copyInto(source, loc.plugin);
    else fs.symlinkSync(source, loc.plugin, "junction");
  } else if (copy && !useLocal) {
    await pullUpdate(loc.plugin);
  }
  const existingSkill = lstat(loc.skill);
  const shouldInstallSkill = !flags["no-skill"] && (
    Boolean(flags["with-skill"]) ||
    Boolean(existingSkill?.isSymbolicLink()) ||
    Boolean(record.managedSkill)
  );
  const skillInstall = shouldInstallSkill ? installGlobalSkillCopy(source, loc.skill) : null;
  writeJsonAtomic(loc.record, {
    source,
    managed,
    mode: copy ? "copy" : "link",
    ...(shouldInstallSkill ? { managedSkill: true } : record.managedSkill ? { managedSkill: true } : {}),
  });
  setRegistration(loc.config, true);
  return { ...await doctor(loc, source), configInit, ...(skillInstall ? { skillInstall } : {}) };
}

async function doctor(loc, source) {
  const entry = lstat(loc.plugin);
  const verified = entry ? pluginAt(loc.plugin) : false;
  const active = verified ? loc.plugin : source;
  const skillEntry = lstat(loc.skill);
  const skillVerified = Boolean(skillEntry && fs.existsSync(path.join(loc.skill, "SKILL.md")));
  const bundledSkill = Boolean(verified && fs.existsSync(path.join(loc.plugin, "skills", "agy-orch", "SKILL.md")));
  const codexBin = resolveCommandOnPath("codex");
  const [gitStatus, instances, cdp, codex, hostDiscovery] = await Promise.all([
    inspectGitUpdateStatus(active),
    findPanels(active),
    probeCdpPorts(),
    (codexBin
      ? execCommand(codexBin, ["--version"], { timeout: 4000 }).then(({ stdout }) => ({
          available: true,
          path: codexBin,
          version: stdout.trim(),
        }))
      : execCommand("codex", ["--version"], { timeout: 4000 }).then(({ stdout }) => ({
          available: true,
          path: null,
          version: stdout.trim(),
        }))
    ).catch(() => ({ available: false, path: null, version: null })),
    probeHostPluginDiscovery(),
  ]);
  const hostConfigPlugin = readJson(loc.config).plugins?.["agy-orch"];
  const enabled = hostConfigPlugin?.enabled === true
    || (hostConfigPlugin?.enabled !== false && hostDiscovery.discovered === true && hostDiscovery.disabled === false);
  const compatibility = buildCompatibility(process.version);
  const pluginTarget = verified ? fs.realpathSync(loc.plugin) : null;
  const warnings = [];
  if (!compatibility.nodeSupported) {
    warnings.push(`Node.js ${process.version} is below minimum ${compatibility.minNodeVersion}.`);
  }
  if (entry?.isSymbolicLink()) {
    if (IS_WIN) {
      warnings.push(
        "Windows NTFS Junction/symlink detected at plugin path; Antigravity on Windows skips Junction plugins and may block symlinked skill paths under system protection boundary rules. Reinstall with --copy --with-skill.",
      );
    } else {
      warnings.push(
        `Symlink detected at plugin path (${loc.plugin}${pluginTarget ? ` -> ${pluginTarget}` : ""}); Antigravity's hardcoded system protection boundary rule can deny reading SKILL.md through symlinked plugin paths (especially targets under ~/.local/ or ~/.gemini/antigravity/). Migrate to a real directory copy with: install --copy --with-skill.`,
      );
    }
  }
  if (skillEntry?.isSymbolicLink()) {
    if (IS_WIN) {
      warnings.push(
        "Windows NTFS Junction/symlink detected at global skill path (~/.gemini/config/skills/agy-orch); reinstall with --with-skill (or `skills add --copy`) for a real directory copy.",
      );
    } else {
      warnings.push(
        `Symlink detected at global skill path (${loc.skill}); Antigravity's hardcoded system protection boundary rule can deny reading symlinked skills. Replace with a real directory copy via: install --with-skill (or install --skill-only).`,
      );
    }
  }
  if (hostDiscovery.checked && verified && !hostDiscovery.discovered) {
    warnings.push(
      "Antigravity Language Server did not list agy-orch in GetAllPlugins. Verify the plugin directory is a real directory (not a symlink or Windows Junction) or reload Antigravity.",
    );
  }
  return {
    platform: process.platform,
    nodeVersion: process.version,
    compatibility,
    plugin: {
      path: loc.plugin,
      installed: Boolean(entry),
      verified,
      enabled,
      symlink: Boolean(entry?.isSymbolicLink()),
      target: pluginTarget,
    },
    skill: {
      path: loc.skill,
      installed: skillVerified,
      symlink: Boolean(skillEntry?.isSymbolicLink()),
      bundledInPlugin: bundledSkill,
    },
    hostDiscovery,
    git: gitStatus,
    codex,
    sidecar: { running: instances.length > 0, ports: instances.map(({ port }) => port) },
    cdp: { available: cdp.some(({ available }) => available), ports: cdp.map(({ file, port, available }) =>
      ({ file, port, available })) },
    warnings,
  };
}

async function uninstall(loc, record) {
  const entry = lstat(loc.plugin);
  if (entry && !entry.isSymbolicLink()) {
    if (record.mode !== "copy") throw fail("UNMANAGED_PATH", `Refusing to remove unmanaged directory ${loc.plugin}`);
    await ensureRemovableClone(loc.plugin);
  }
  if (record.managed) await ensureRemovableClone(record.source);
  if (lstat(loc.config)) setRegistration(loc.config, false);
  if (entry?.isSymbolicLink()) fs.unlinkSync(loc.plugin);
  else if (entry) fs.rmSync(loc.plugin, { recursive: true, maxRetries: 5, retryDelay: 100 });
  let removedSkill = null;
  if (record.managedSkill && lstat(loc.skill)) {
    const sk = lstat(loc.skill);
    if (sk?.isSymbolicLink()) fs.unlinkSync(loc.skill);
    else if (sk) fs.rmSync(loc.skill, { recursive: true, maxRetries: 5, retryDelay: 100 });
    removedSkill = loc.skill;
  }
  if (record.managed && lstat(record.source)) fs.rmSync(record.source, { recursive: true, maxRetries: 5, retryDelay: 100 });
  fs.rmSync(loc.record, { force: true });
  return {
    removedPlugin: loc.plugin,
    removedCheckout: record.managed ? record.source : null,
    ...(removedSkill ? { removedSkill } : {}),
  };
}

async function main([command, ...args]) {
  const options = {
    install: {
      repo: "string",
      branch: "string",
      dir: "string",
      local: "boolean",
      copy: "boolean",
      link: "boolean",
      "with-skill": "boolean",
      "no-skill": "boolean",
      "skill-only": "boolean",
    },
    upgrade: { check: "boolean", dir: "string", force: "boolean", mode: "string", "manifest-url": "string" },
    doctor: {}, status: {}, uninstall: {},
  };
  if (!Object.hasOwn(options, command)) throw fail("USAGE", "Usage: install.mjs install|upgrade|doctor|status|uninstall");
  const { values } = parseArgs({ args, options: Object.fromEntries(Object.entries(options[command])
    .map(([name, type]) => [name, { type }])) });
  const loc = locations(os.homedir());
  const record = readJson(loc.record);
  let source = path.resolve(values.dir || record.source || loc.defaultRepoDir);
  if (command === "install") return install(loc, values, record);
  if (command === "doctor" || command === "status") return doctor(loc, source);
  if (command === "uninstall") return uninstall(loc, record);
  if (!values.dir && !record.source && !lstat(source)) {
    const rawLocal = await git(process.cwd(), ["rev-parse", "--show-toplevel"]).catch(() => "");
    const local = rawLocal ? path.resolve(rawLocal) : "";
    if (local && pluginAt(local)) source = local;
  }
  const root = record.mode === "copy" && sameFsPath(source, record.source) && lstat(loc.plugin) ? loc.plugin : source;
  const upgradeMode = (values.mode || "auto").trim().toLowerCase();
  const manifestUrl = values["manifest-url"] || "";
  const preferRelease =
    upgradeMode === "release" ||
    (upgradeMode !== "git" && (await shouldUseReleaseUpdate(root, { manifestUrl })));

  if (values.check) {
    if (preferRelease) {
      const release = await inspectReleaseUpdateStatus(root, { fetchRemote: true, manifestUrl });
      if (release.source === "latest-json" || release.source === "github-api") {
        const gitLocal = await inspectGitUpdateStatus(root, { fetchRemote: false });
        return {
          check: true,
          mode: "release",
          release,
          git: {
            ...gitLocal,
            updateMode: "release",
            hasRemoteUpdate: Boolean(release.hasRemoteUpdate),
            releaseTag: release.tag,
            releaseVersion: release.latestVersion,
          },
        };
      }
      if (upgradeMode === "release") {
        if (release.fetchError) throw fail(release.errorCode || "CHECK_FAILED", release.fetchError);
        throw fail("NO_RELEASE_FOUND", "No GitHub Release found.");
      }
      // Fall through to git check when no GitHub Release exists yet (404)
    }
    const status = await inspectGitUpdateStatus(root, { fetchRemote: true });
    if (!status.isGitRepo && status.updateMode !== "archive-sync") throw fail("NOT_GIT_REPO", `No Git checkout at ${root}`);
    if (!status.remoteName) throw fail("NO_UPSTREAM", "The checkout has no tracking upstream.");
    if (status.fetchError) throw fail("CHECK_FAILED", status.fetchError);
    return { check: true, mode: status.updateMode, git: status };
  }

  if (preferRelease) {
    try {
      const out = await applyReleaseHotUpdate(root, { force: values.force, manifestUrl });
      return {
        mode: "release",
        previousVersion: out.previousVersion,
        newVersion: out.newVersion,
        tag: out.tag,
        updated: out.updated,
        pulled: out.pulled,
        pullOutput: out.pullOutput,
        release: out.release,
        git: out.git,
        syncedSkills: out.syncedSkills,
        sidecars: await reloadPanels(out.after.pluginRoot),
      };
    } catch (err) {
      if (err.code !== "NO_RELEASE_FOUND" || upgradeMode === "release" || manifestUrl) {
        throw err;
      }
      // Smooth fallback to git/archive-sync when no official GitHub Release exists yet
    }
  }
  const out = await pullUpdate(root, { force: values.force });
  return {
    mode: out.after.updateMode,
    beforeCommit: out.before.localHead,
    afterCommit: out.after.localHead,
    pulled: out.pulled,
    git: out.after,
    syncedSkills: out.syncedSkills || [],
    sidecars: await reloadPanels(out.after.pluginRoot),
  };
}

export function formatInstallerError(err, home = os.homedir()) {
  const code = err?.code || "INSTALLER_ERROR";
  const message = err?.message || String(err ?? "Unknown installer error");
  const stderr = typeof err?.stderr === "string" ? err.stderr : "";
  const combinedText = `${message}\n${stderr}`;
  const isPermCode = code === "EACCES" || code === "EPERM" || code === "EROFS";
  const isPermText = /\b(?:EACCES|EPERM|EROFS)\b|permission denied|operation not permitted|access is denied/i.test(combinedText);
  let hint;
  if (isPermCode || isPermText) {
    const protectedRoots = [
      path.join(home, ".gemini"),
      path.join(home, ".config"),
      path.join(home, ".local"),
    ];
    const candidatePaths = [err?.path, err?.dest].filter((p) => typeof p === "string" && p.length > 0);
    const touchesProtectedPath =
      candidatePaths.some((p) => protectedRoots.some((root) => sameFsPath(p, root) || isSubpath(root, p)))
      || /(?:^|[\s"'`\\/:])(?:\.gemini|\.config[\\/]agy-orch|\.local[\\/]state[\\/]agy-orch)(?:[\\/'"`\s]|$)/i.test(combinedText);
    if (touchesProtectedPath) {
      hint =
        "Antigravity's terminal sandbox blocks agent access to ~/.gemini/config/ and ~/.config/ by default " +
        "(Request Review / Auto / Enterprise policies). Re-run this command outside the sandbox (approve the host prompt) " +
        "or run it directly in your local system terminal. On macOS/Linux, if ~/.gemini was previously touched with sudo, " +
        'restore ownership with: sudo chown -R "$(whoami)" "$HOME/.gemini".';
    }
  }
  return {
    ok: false,
    code,
    error: message,
    ...(hint ? { hint } : {}),
  };
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && sameFsPath(fs.realpathSync(process.argv[1]), fileURLToPath(import.meta.url))) {
  try {
    console.log(JSON.stringify({ ok: true, ...await main(process.argv.slice(2)) }, null, 2));
  } catch (err) {
    console.log(JSON.stringify(formatInstallerError(err), null, 2));
    process.exitCode = 1;
  }
}
