#!/usr/bin/env node
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify, parseArgs } from "node:util";

const exec = promisify(execFile);
const DEFAULT_REPO = "https://github.com/linziyanleo/agy-orch.git";
const SIDECAR_ID = "agy-orch/agy_orch_panel";
const PANEL_ENTRY = "sidecars/agy_orch_panel/main.mjs";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const COMPATIBILITY = Object.freeze({
  minNodeVersion: "22.18.0",
  recommendedNodeVersion: "24.0.0",
  minAntigravityVersion: "2.34.0",
  recommendedAntigravityVersion: "2.37.0",
  minInsidersBuild: "20261101000000",
});

function parseSemver(version) {
  if (typeof version !== "string") return null;
  const match = version.trim().match(/^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ?? null,
  };
}

function comparePrerelease(a, b) {
  const pa = a.split(".");
  const pb = b.split(".");
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    if (i >= pa.length) return -1;
    if (i >= pb.length) return 1;
    const ia = pa[i];
    const ib = pb[i];
    if (ia === ib) continue;
    const na = /^\d+$/.test(ia);
    const nb = /^\d+$/.test(ib);
    if (na && nb) return Number(ia) - Number(ib);
    if (na !== nb) return na ? -1 : 1;
    return ia < ib ? -1 : 1;
  }
  return 0;
}

export function isNodeVersionSupported(version, min = COMPATIBILITY.minNodeVersion) {
  const current = parseSemver(version);
  const minimum = parseSemver(min);
  if (!current || !minimum) return false;
  if (current.major !== minimum.major) return current.major > minimum.major;
  if (current.minor !== minimum.minor) return current.minor > minimum.minor;
  if (current.patch !== minimum.patch) return current.patch > minimum.patch;
  if (minimum.prerelease && !current.prerelease) return true;
  if (!minimum.prerelease && current.prerelease) return false;
  if (minimum.prerelease && current.prerelease) {
    return comparePrerelease(current.prerelease, minimum.prerelease) >= 0;
  }
  return true;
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

function fail(code, message) {
  return Object.assign(new Error(message), { code });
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

async function git(cwd, args, timeout = 10_000) {
  const { stdout } = await exec("git", ["--no-optional-locks", ...args], {
    cwd, timeout, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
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

export function syncInstalledSkills(pluginRoot, home = os.homedir()) {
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
    if (realTarget === sourceSkillDir) {
      synced.push({ path: realTarget, mode: "linked" });
      continue;
    }
    if (!realTarget.startsWith(`${realHome}${path.sep}`)) continue;
    if (!fs.statSync(realTarget, { throwIfNoEntry: false })?.isDirectory()) continue;
    const targetSkillMd = path.join(realTarget, "SKILL.md");
    if (!fs.existsSync(targetSkillMd)) continue;
    try {
      if (!/^name:\s*agy-orch\s*$/m.test(fs.readFileSync(targetSkillMd, "utf8"))) continue;
    } catch {
      continue;
    }

    for (const rel of sourceFiles) {
      const to = path.resolve(realTarget, rel);
      if (to !== realTarget && !to.startsWith(`${realTarget}${path.sep}`)) continue;
      copyFileAtomic(path.join(sourceSkillDir, rel), to);
    }
    for (const rel of collectSkillFiles(realTarget)) {
      if (sourceSet.has(rel)) continue;
      const stale = path.resolve(realTarget, rel);
      if (stale.startsWith(`${realTarget}${path.sep}`)) {
        fs.rmSync(stale, { force: true });
      }
    }
    synced.push({ path: realTarget, mode: "synced", files: sourceFiles.length });
  }
  return synced;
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
  const [head, branch, status, upstreamRef] = await Promise.all([
    git(pluginRoot, ["rev-parse", "HEAD"]),
    git(pluginRoot, ["symbolic-ref", "--quiet", "--short", "HEAD"]).catch(() => null),
    git(pluginRoot, ["status", "--porcelain"]),
    git(pluginRoot, ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]).catch(() => null),
  ]);
  Object.assign(base, { localHead: head, branch, dirty: Boolean(status), upstreamRef });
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

async function syncNonGitInstall(before, { canPull }) {
  if (!canPull()) throw fail("ACTIVE_WORK_IN_PROGRESS", "当前有活跃的对话或待审批操作。");
  const repoUrl = before.remoteUrl || defaultUpdateRepo();
  const branch = before.branch || defaultUpdateBranch();
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "agy-orch-sync-"));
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

    for (const rel of nextFiles) {
      const target = path.resolve(realRoot, rel);
      if (target !== realRoot && !target.startsWith(`${realRoot}${path.sep}`)) continue;
      copyFileAtomic(path.join(temp, rel), target);
    }
    for (const rel of prevFiles) {
      if (typeof rel !== "string" || nextSet.has(rel)) continue;
      const target = path.resolve(realRoot, rel);
      if (target.startsWith(`${realRoot}${path.sep}`)) {
        fs.rmSync(target, { force: true });
      }
    }
    writeJsonAtomic(path.join(realRoot, RELEASE_META_FILE), {
      repo: repoUrl,
      branch,
      commit: newHead,
      updatedAt: new Date().toISOString(),
      files: nextFiles,
    });
    const after = {
      ...(await inspectGitUpdateStatus(realRoot)),
      remoteHead: newHead,
      hasRemoteUpdate: false,
    };
    const syncedSkills = syncInstalledSkills(realRoot);
    return {
      before,
      after,
      pulled: before.localHead !== newHead,
      pullOutput: `Synced ${branch} @ ${newHead.slice(0, 12)} (${nextFiles.length} files)`,
      syncedSkills,
    };
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

export async function pullUpdate(root, { force = false, canPull = () => true } = {}) {
  const before = await inspectGitUpdateStatus(root);
  if (!before.isGitRepo) {
    if (before.updateMode === "archive-sync") {
      return syncNonGitInstall(before, { canPull });
    }
    throw fail("NOT_GIT_REPO", "插件目录不是 Git 仓库。");
  }
  if (!before.remoteName || !before.remoteBranch) throw fail("NO_UPSTREAM", "当前分支没有配置上游跟踪分支。");
  if (before.dirty && !force) throw fail("DIRTY_WORKTREE", "工作区有未提交改动，请先处理改动或使用 --force。");
  if (!canPull()) throw fail("ACTIVE_WORK_IN_PROGRESS", "当前有活跃的对话或待审批操作。");
  let pullOutput;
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
  const syncedSkills = syncInstalledSkills(after.pluginRoot);
  return { before, after, pulled: before.localHead !== after.localHead, pullOutput, syncedSkills };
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

async function panelRequest(instance, endpoint, body) {
  const response = await fetch(`http://127.0.0.1:${instance.port}${endpoint}`, {
    headers: { "X-Sidecar-Token": instance.token, "Content-Type": "application/json" },
    ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
    redirect: "error",
    signal: AbortSignal.timeout(2500),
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
      if (!entry?.isFile() || (entry.mode & 0o077) !== 0) return null;
      const pid = Number(name.slice(0, -5));
      if (!isPidAlive(pid)) {
        fs.rmSync(file, { force: true });
        return null;
      }
      const instance = readJson(file);
      if (instance.pluginRoot !== realRoot || !Number.isInteger(instance.port)
          || instance.port < 1 || instance.port > 65535 || typeof instance.token !== "string") return null;
      const { response, data } = await panelRequest(instance, "/api/health");
      return response.ok && data.bootId === instance.bootId && data.pluginRoot === realRoot ? instance : null;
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
      const { response, data } = await panelRequest(instance, "/api/system/hot-reload", {});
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
    record: path.join(hostDir, "agy-orch-install.json"),
    defaultRepoDir: path.join(home, ".gemini", "antigravity", "agy-orch-repo"),
  };
}

async function cloneInto(destination, repo, branch) {
  const parent = path.dirname(destination);
  fs.mkdirSync(parent, { recursive: true });
  const temp = fs.mkdtempSync(path.join(parent, ".agy-orch-clone-"));
  try {
    await git(process.cwd(), ["clone", ...(branch ? ["--branch", branch] : []), "--", repo, temp], 60_000);
    if (!pluginAt(temp)) throw fail("INVALID_PLUGIN", "The repository does not contain a complete agy-orch plugin.");
    fs.renameSync(temp, destination);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

async function copyInto(source, destination) {
  const parent = path.dirname(destination);
  const temp = fs.mkdtempSync(path.join(parent, ".agy-orch-copy-"));
  try {
    const status = await inspectGitUpdateStatus(source);
    await git(source, ["clone", "--no-hardlinks", "--no-checkout", "--", source, temp]);
    if (status.remoteName) {
      const url = await git(source, ["remote", "get-url", status.remoteName]);
      const upstream = url.startsWith(".") || (!url.includes(":") && !path.isAbsolute(url))
        ? path.resolve(source, url) : url;
      await git(temp, ["remote", "set-url", "origin", upstream]);
      await git(temp, ["config", `branch.${status.branch}.merge`, `refs/heads/${status.remoteBranch}`]);
      await git(temp, ["update-ref", `refs/remotes/origin/${status.remoteBranch}`, status.remoteHead]);
    }
    await git(temp, ["reset", "--mixed", "HEAD"]);
    const files = await git(source, ["ls-files", "--cached", "--others", "--exclude-standard", "-z"]);
    for (const relative of new Set(files.split("\0").filter(Boolean))) {
      const from = path.join(source, relative);
      const entry = lstat(from);
      if (!entry || !(entry.isFile() || entry.isSymbolicLink())) continue;
      const to = path.join(temp, relative);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.cpSync(from, to, { verbatimSymlinks: true });
    }
    fs.renameSync(temp, destination);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

async function ensureRemovableClone(root) {
  if (!lstat(root)) return;
  if (!lstat(root).isDirectory() || !pluginAt(root)) throw fail("UNMANAGED_PATH", `Refusing to remove ${root}`);
  const gitStatus = await inspectGitUpdateStatus(root);
  const unknownFiles = await git(root, ["ls-files", "--others", "-z"]);
  const extraCommits = await git(root, ["rev-list", "--max-count=1", "--branches", "--tags", "HEAD", "--not", "--remotes"]);
  if (gitStatus.dirty || unknownFiles || extraCommits || (await git(root, ["stash", "list"]))) {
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
  const cwdRoot = await git(process.cwd(), ["rev-parse", "--show-toplevel"]).catch(() => "");
  const localRoot = cwdRoot && pluginAt(cwdRoot) ? cwdRoot : ROOT;
  const useLocal = flags.local || (!flags.repo && !flags.branch && !flags.dir && !record.source
    && cwdRoot && pluginAt(cwdRoot));
  const source = useLocal ? localRoot : path.resolve(flags.dir || record.source || loc.defaultRepoDir);
  const pluginEntry = lstat(loc.plugin);
  const copy = flags.copy || record.mode === "copy";
  if (pluginEntry && (copy ? !pluginEntry.isDirectory() || record.mode !== "copy" || record.source !== source
    : !pluginEntry.isSymbolicLink() || path.resolve(path.dirname(loc.plugin), fs.readlinkSync(loc.plugin)) !== source)) {
    throw fail("PLUGIN_PATH_EXISTS", `An existing install occupies ${loc.plugin}. Uninstall it before switching location or mode.`);
  }
  if (source === loc.plugin || loc.plugin.startsWith(`${source}${path.sep}`)) {
    throw fail("INVALID_INSTALL_DIR", "The source checkout must be separate from the plugin directory.");
  }
  // Validate the host config before changing the filesystem.
  readJson(loc.config);
  let managed = record.source === source && record.managed === true;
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
  if (!pluginEntry) {
    if (copy) await copyInto(source, loc.plugin);
    else fs.symlinkSync(source, loc.plugin, "junction");
  } else if (copy && !useLocal) {
    await pullUpdate(loc.plugin);
  }
  writeJsonAtomic(loc.record, { source, managed, mode: copy ? "copy" : "link" });
  setRegistration(loc.config, true);
  return { ...await doctor(loc, source), configInit };
}

async function doctor(loc, source) {
  const entry = lstat(loc.plugin);
  const verified = entry ? pluginAt(loc.plugin) : false;
  const active = verified ? loc.plugin : source;
  const [gitStatus, instances, cdp, codex] = await Promise.all([
    inspectGitUpdateStatus(active),
    findPanels(active),
    probeCdpPorts(),
    exec("codex", ["--version"], { timeout: 4000 }).then(({ stdout }) => {
      const binary = (process.env.PATH || "").split(path.delimiter).map((dir) => path.resolve(dir, "codex"))
        .find((file) => {
          try { fs.accessSync(file, fs.constants.X_OK); return fs.statSync(file).isFile(); }
          catch { return false; }
        });
      return { available: true, path: binary ?? null, version: stdout.trim() };
    }).catch(() => ({ available: false, path: null, version: null })),
  ]);
  const enabled = readJson(loc.config).plugins?.["agy-orch"]?.enabled === true;
  return { nodeVersion: process.version, compatibility: buildCompatibility(process.version),
    plugin: { path: loc.plugin, installed: Boolean(entry), verified,
    enabled, symlink: Boolean(entry?.isSymbolicLink()), target: verified ? fs.realpathSync(loc.plugin) : null },
    git: gitStatus, codex, sidecar: { running: instances.length > 0, ports: instances.map(({ port }) => port) },
    cdp: { available: cdp.some(({ available }) => available), ports: cdp.map(({ file, port, available }) =>
      ({ file, port, available })) } };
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
  else if (entry) fs.rmSync(loc.plugin, { recursive: true });
  if (record.managed && lstat(record.source)) fs.rmSync(record.source, { recursive: true });
  fs.rmSync(loc.record, { force: true });
  return { removedPlugin: loc.plugin, removedCheckout: record.managed ? record.source : null };
}

async function main([command, ...args]) {
  const options = {
    install: { repo: "string", branch: "string", dir: "string", local: "boolean", copy: "boolean" },
    upgrade: { check: "boolean", dir: "string", force: "boolean" },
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
    const local = await git(process.cwd(), ["rev-parse", "--show-toplevel"]).catch(() => "");
    if (local && pluginAt(local)) source = local;
  }
  const root = record.mode === "copy" && source === record.source && lstat(loc.plugin) ? loc.plugin : source;
  if (values.check) {
    const status = await inspectGitUpdateStatus(root, { fetchRemote: true });
    if (!status.isGitRepo && status.updateMode !== "archive-sync") throw fail("NOT_GIT_REPO", `No Git checkout at ${root}`);
    if (!status.remoteName) throw fail("NO_UPSTREAM", "The checkout has no tracking upstream.");
    if (status.fetchError) throw fail("CHECK_FAILED", status.fetchError);
    return { check: true, git: status };
  }
  const out = await pullUpdate(root, { force: values.force });
  return { beforeCommit: out.before.localHead, afterCommit: out.after.localHead, pulled: out.pulled,
    git: out.after, sidecars: await reloadPanels(out.after.pluginRoot) };
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    console.log(JSON.stringify({ ok: true, ...await main(process.argv.slice(2)) }, null, 2));
  } catch (err) {
    console.log(JSON.stringify({ ok: false, code: err.code || "INSTALLER_ERROR", error: err.message }, null, 2));
    process.exitCode = 1;
  }
}
