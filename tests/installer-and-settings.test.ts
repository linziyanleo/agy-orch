import assert from "node:assert/strict";
import { execFile, execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";

import { probeCdpPorts } from "../scripts/install.mjs";
import { createPanelServer } from "../sidecars/agy_orch_panel/main.mjs";
import { getBackend, resolveRunSettings } from "../skills/agy-orch/scripts/runtime/config.ts";
import { formatResultSummaryView, formatStatusView } from "../skills/agy-orch/scripts/runtime/disclosure.ts";
import { runExecutionCommand } from "../skills/agy-orch/scripts/runtime/runner.ts";
import { applyDispositions } from "../skills/agy-orch/scripts/runtime/schema-validate.ts";
import { formatSwarmPost } from "../skills/agy-orch/scripts/runtime/swarm.ts";

const exec = promisify(execFile);
const root = path.resolve(import.meta.dirname, "..");
const installer = path.join(root, "scripts", "install.mjs");

async function terminateProcessTree(child: ReturnType<typeof spawn>) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, "exit");
  if (process.platform === "win32" && child.pid) {
    try {
      execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
        stdio: "ignore",
        timeout: 4000,
        windowsHide: true,
      });
    } catch {
      try { child.kill("SIGTERM"); } catch { /* ignore */ }
    }
  } else {
    child.kill("SIGTERM");
  }
  await Promise.race([exited, delay(3000)]);
}

function tempDir(t: TestContext) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agy-orch-settings-"));
  t.after(() => {
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 15, retryDelay: 150 });
    } catch {
      // ignore transient Windows handle locks on temp dir after child process exits
    }
  });
  return dir;
}

function write(file: string, text: string) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

function readJson(file: string) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function setupInstaller(t: TestContext) {
  const base = tempDir(t);
  const home = path.join(base, "home");
  const source = path.join(base, "source");
  const bare = path.join(base, "upstream.git");
  const state = path.join(home, ".local/state/agy-orch");
  const config = path.join(home, ".config/agy-orch/config.json");
  const hostConfig = path.join(home, ".gemini/config/config.json");
  const plugin = path.join(home, ".gemini/config/plugins/agy-orch");
  const env = { ...process.env, HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: path.join(home, ".config"),
    AGY_ORCH_CONFIG_DIR: path.dirname(config), AGY_ORCH_STATE_DIR: state, GIT_CONFIG_NOSYSTEM: "1",
    ANTIGRAVITY_SIDECAR_WEB_PORT: "", ANTIGRAVITY_SIDECAR_UI_TOKEN: "", AGY_ORCH_PANEL_NO_LISTEN: "",
    PATH: `${path.dirname(process.execPath)}${path.delimiter}${path.join(base, "bin")}${path.delimiter}${process.env.PATH}` };
  for (const dir of [home, source]) fs.mkdirSync(dir);
  if (process.platform === "win32") {
    write(path.join(base, "bin", "codex.cmd"), "@echo codex-cli installer-test\r\n");
  } else {
    const codex = path.join(base, "bin", "codex");
    write(codex, "#!/bin/sh\nprintf 'codex-cli installer-test\\n'\n");
    fs.chmodSync(codex, 0o755);
  }
  function git(cwd: string, ...args: string[]) {
    return execFileSync("git", args, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  }
  git(base, "init", "--bare", "--initial-branch=releases/test", bare);
  git(source, "init", "--initial-branch=releases/test");
  git(source, "config", "user.email", "installer@example.test");
  git(source, "config", "user.name", "Installer Test");
  for (const item of ["package.json", "plugin.json", "bin", "scripts", "skills", "sidecars"]) {
    fs.cpSync(path.join(root, item), path.join(source, item), { recursive: true });
  }
  git(source, "add", ".");
  git(source, "commit", "-m", "fixture");
  git(source, "remote", "add", "forge", bare);
  git(source, "push", "--set-upstream", "forge", "releases/test");
  async function run(args: string[], { cwd = base, ok = true } = {}) {
    let status = 0;
    let stdout;
    try {
      ({ stdout } = await exec(process.execPath, [installer, ...args], { env, cwd, timeout: 25_000 }));
    } catch (error) {
      const failure = error as { code: number; stdout: string; stderr: string };
      status = failure.code;
      stdout = failure.stdout;
      assert.equal(failure.stderr, "");
    }
    const parsed = JSON.parse(stdout);
    assert.equal(status, ok ? 0 : 1, stdout);
    assert.equal(parsed.ok, ok, stdout);
    return parsed;
  }
  function advance(file = "revision.txt", content = "new commit\n") {
    write(path.join(source, file), content);
    git(source, "add", file);
    git(source, "commit", "-m", "advance");
    git(source, "push");
    return git(source, "rev-parse", "HEAD");
  }
  return { base, home, source, bare, plugin, state, config, hostConfig, env, git, run, advance };
}

async function waitFor<T>(get: () => Promise<T | undefined>, timeout = 8_000): Promise<T> {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const value = await get();
    if (value !== undefined) return value;
    await delay(75);
  }
  throw new Error("Timed out waiting for fixture");
}

test("installer: clone, doctor, read-only check, dirty guard, fast-forward and supervised hot reload", async (t) => {
  const f = setupInstaller(t);
  write(f.config, '{"defaults":{"max_rounds":9}}\n');
  write(path.join(f.state, "persistent.txt"), "keep");
  write(f.hostConfig, '{"plugins":{"other":{"enabled":false}},"sidecars":{"other/tools":{"enabled":false}}}\n');
  const checkout = path.join(f.home, ".gemini/antigravity/agy-orch-repo");
  const installed = await f.run(["install", "--link", "--repo", f.bare, "--branch", "releases/test"]);
  assert.equal(installed.plugin.target, fs.realpathSync(checkout));
  assert.equal(installed.plugin.verified, true);
  assert.equal(installed.plugin.symlink, true);
  assert.equal(installed.configInit.status, "already_exists");
  assert.equal(installed.codex.version, "codex-cli installer-test");
  assert.equal(readJson(f.config).defaults.max_rounds, 9);
  assert.equal(readJson(f.hostConfig).plugins["agy-orch"].enabled, true);
  assert.equal(readJson(f.hostConfig).sidecars["agy-orch/agy_orch_panel"].enabled, true);
  const doctor = await f.run(["doctor"]);
  assert.equal(doctor.git.localHead, f.git(f.source, "rev-parse", "HEAD"));
  assert.equal(doctor.sidecar.running, false);
  assert.equal(doctor.cdp.available, false);

  f.git(checkout, "remote", "rename", "origin", "fork/archive");
  const original = f.git(checkout, "rev-parse", "@{u}");
  const updated = f.advance();
  const check = await f.run(["upgrade", "--check", "--dir", checkout]);
  assert.equal(check.git.upstreamRef, "fork/archive/releases/test");
  assert.equal(check.git.remoteHead, updated);
  assert.equal(check.git.hasRemoteUpdate, true);
  assert.equal(f.git(checkout, "rev-parse", "@{u}"), original);
  assert.equal(fs.existsSync(path.join(checkout, ".git/FETCH_HEAD")), false);

  write(path.join(checkout, "working.txt"), "local edit\n");
  const blocked = await f.run(["upgrade"], { ok: false });
  assert.equal(blocked.code, "DIRTY_WORKTREE");
  assert.equal(f.git(checkout, "rev-parse", "HEAD"), original);
  fs.unlinkSync(path.join(checkout, "working.txt"));

  const listener = http.createServer();
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  const { port } = listener.address() as { port: number };
  await new Promise((resolve) => listener.close(resolve));
  // Launch main.mjs ONCE with NO external respawn loop: main.mjs must self-supervise
  // Blue-Green worker hot-swaps on the exact same port while staying alive (matching real Antigravity).
  const supervisor = spawn(process.execPath, [path.join(f.plugin, "sidecars/agy_orch_panel/main.mjs")], {
    cwd: f.home, env: { ...f.env, ANTIGRAVITY_SIDECAR_WEB_PORT: String(port) }, stdio: "ignore",
  });
  let supervisorExited = false;
  supervisor.once("exit", () => { supervisorExited = true; });
  async function stop() {
    await terminateProcessTree(supervisor);
  }
  const instanceDir = path.join(f.state, "panel-instances");
  const getInstance = async () => {
    const entry = fs.existsSync(instanceDir) && fs.readdirSync(instanceDir).find((name) => name.endsWith(".json"));
    return entry ? readJson(path.join(instanceDir, entry)) : undefined;
  };
  try {
    const firstInstance = await waitFor(getInstance);
    assert.deepEqual((await f.run(["status"])).sidecar, { running: true, ports: [port] });
    // Verify index.html appends ?v=<assetVersion> cache-busters to static assets
    const initialHtml = await (await fetch(`http://127.0.0.1:${port}/global`)).text();
    assert.match(initialHtml, /\/app\.js\?v=[0-9a-f]{12}/);
    assert.match(initialHtml, /\/styles\.css\?v=[0-9a-f]{12}/);

    const upgrade = await f.run(["upgrade"]);
    assert.equal(upgrade.beforeCommit, original);
    assert.equal(upgrade.afterCommit, updated);
    assert.equal(upgrade.sidecars[0].status, "restarted");
    assert.equal(supervisorExited, false, "supervisor must stay alive on the same port across hot-reload");
    const instance = await waitFor(async () => {
      const ready = await getInstance();
      return ready?.bootId !== firstInstance.bootId ? ready : undefined;
    });

    // Advance upstream with an actual plugin.json version bump to prove the swapped worker loads fresh disk code
    const pkg = readJson(path.join(f.source, "plugin.json"));
    pkg.version = "0.1.99-hot";
    const apiCommit = f.advance("plugin.json", `${JSON.stringify(pkg, null, 2)}\n`);
    const response = await fetch(`http://127.0.0.1:${port}/api/system/hot-update`, {
      method: "POST", body: "{}",
      headers: { Origin: "null", "X-Sidecar-Token": instance.token, "Content-Type": "application/json" },
    });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.git.localHead, apiCommit);
    assert.equal(result.restarting, true);
    assert.equal(result.previousBootId, instance.bootId);
    const reloaded = await waitFor(async () => {
      const ready = await getInstance();
      return ready?.bootId !== instance.bootId ? ready : undefined;
    });
    assert.equal(supervisorExited, false, "supervisor must stay alive after API hot-update");
    assert.equal(reloaded.port, port);
    const healthAfter = await (await fetch(`http://127.0.0.1:${port}/api/health`)).json();
    assert.equal(healthAfter.bootId, reloaded.bootId);
    assert.equal(healthAfter.sidecarVersion, "0.1.99-hot");
  } finally {
    await stop();
  }

  const next = f.advance("force.txt");
  write(path.join(checkout, "working.txt"), "retain this local edit\n");
  const forced = await f.run(["upgrade", "--force"]);
  assert.equal(forced.afterCommit, next);
  assert.equal(fs.readFileSync(path.join(checkout, "working.txt"), "utf8"), "retain this local edit\n");
  assert.equal((await f.run(["uninstall"], { ok: false })).code, "LOCAL_DATA");
  fs.unlinkSync(path.join(checkout, "working.txt"));

  await f.run(["uninstall"]);
  assert.equal(fs.existsSync(f.plugin), false);
  assert.equal(fs.existsSync(checkout), false);
  assert.deepEqual(readJson(f.hostConfig), {
    plugins: { other: { enabled: false } }, sidecars: { "other/tools": { enabled: false } },
  });
  assert.deepEqual(readJson(f.config), { defaults: { max_rounds: 9 } });
  assert.equal(fs.readFileSync(path.join(f.state, "persistent.txt"), "utf8"), "keep");
});

test("installer: local auto-detection preserves the source and --copy has an independent upgradable checkout", async (t) => {
  const f = setupInstaller(t);
  const local = await f.run(["install", "--link"], { cwd: f.source });
  assert.equal(
    process.platform === "win32" ? local.plugin.target.toLowerCase() : local.plugin.target,
    process.platform === "win32" ? fs.realpathSync(f.source).toLowerCase() : fs.realpathSync(f.source),
  );
  assert.deepEqual(readJson(f.config), {});
  await f.run(["uninstall"]);
  assert.equal(fs.existsSync(f.source), true);
  const copied = await f.run(["install", "--local", "--copy"], { cwd: f.source });
  assert.equal(copied.plugin.symlink, false);
  assert.equal(copied.git.remoteName, "origin");
  const updated = f.advance("copy-test");
  assert.equal((await f.run(["upgrade"])).afterCommit, updated);
  assert.equal(fs.readFileSync(path.join(f.plugin, "copy-test"), "utf8"), "new commit\n");
  await f.run(["uninstall"]);
  assert.equal(fs.existsSync(f.source), true);
  assert.equal(fs.existsSync(f.plugin), false);
});

test("non-dev machine hot-update: non-git plugin copy (agy plugin install) syncs from upstream and hot-swaps worker", async (t) => {
  const f = setupInstaller(t);
  // Simulate `agy plugin install` copying plugin files WITHOUT a .git directory
  fs.mkdirSync(path.dirname(f.plugin), { recursive: true });
  for (const item of ["package.json", "plugin.json", "bin", "scripts", "skills", "sidecars"]) {
    fs.cpSync(path.join(f.source, item), path.join(f.plugin, item), { recursive: true });
  }
  assert.equal(fs.existsSync(path.join(f.plugin, ".git")), false);

  // Simulate `npx skills add` global skill copy + symlink in host skills directory
  const agentSkillDir = path.join(f.home, ".agents", "skills", "agy-orch");
  const geminiSkillLink = path.join(f.home, ".gemini", "config", "skills", "agy-orch");
  fs.mkdirSync(path.dirname(agentSkillDir), { recursive: true });
  fs.mkdirSync(path.dirname(geminiSkillLink), { recursive: true });
  fs.cpSync(path.join(f.source, "skills", "agy-orch"), agentSkillDir, { recursive: true });
  fs.symlinkSync(agentSkillDir, geminiSkillLink, "junction");

  // Advance upstream with new plugin version, updated SKILL.md & web asset change
  const pkg = readJson(path.join(f.source, "plugin.json"));
  pkg.version = "0.2.0-remote";
  write(path.join(f.source, "plugin.json"), `${JSON.stringify(pkg, null, 2)}\n`);
  write(path.join(f.source, "sidecars/agy_orch_panel/web/app.js"), "// remote hot update marker\n");
  const skillMdPath = path.join(f.source, "skills/agy-orch/SKILL.md");
  fs.appendFileSync(skillMdPath, "\n<!-- skill-release-0.2.0 -->\n");
  f.git(f.source, "add", "plugin.json", "sidecars/agy_orch_panel/web/app.js", "skills/agy-orch/SKILL.md");
  f.git(f.source, "commit", "-m", "remote release 0.2.0");
  f.git(f.source, "push");
  const remoteHead = f.git(f.source, "rev-parse", "HEAD");

  const listener = http.createServer();
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  const { port } = listener.address() as { port: number };
  await new Promise((resolve) => listener.close(resolve));

  const supervisor = spawn(process.execPath, [path.join(f.plugin, "sidecars/agy_orch_panel/main.mjs")], {
    cwd: f.home,
    env: {
      ...f.env,
      ANTIGRAVITY_SIDECAR_WEB_PORT: String(port),
      AGY_ORCH_UPDATE_REPO: f.bare,
      AGY_ORCH_UPDATE_BRANCH: "releases/test",
    },
    stdio: "ignore",
  });
  t.after(async () => {
    await terminateProcessTree(supervisor);
  });

  const instanceDir = path.join(f.state, "panel-instances");
  const getInstance = async () => {
    const entry = fs.existsSync(instanceDir) && fs.readdirSync(instanceDir).find((name) => name.endsWith(".json"));
    return entry ? readJson(path.join(instanceDir, entry)) : undefined;
  };

  const first = await waitFor(getInstance);
  const headers = { Origin: "null", "X-Sidecar-Token": first.token, "Content-Type": "application/json" };

  // 1. Check remote update without .git
  const statusRes = await fetch(`http://127.0.0.1:${port}/api/system/update-status?fetch=1`, { headers });
  assert.equal(statusRes.status, 200);
  const statusData = await statusRes.json();
  assert.equal(statusData.git.isGitRepo, false);
  assert.equal(statusData.git.updateMode, "archive-sync");
  assert.equal(statusData.git.remoteHead, remoteHead);
  assert.equal(statusData.git.hasRemoteUpdate, true);

  // 2. Trigger one-click hot-update over API -> syncs files & swaps worker in place
  const updRes = await fetch(`http://127.0.0.1:${port}/api/system/hot-update`, {
    method: "POST",
    headers,
    body: "{}",
  });
  assert.equal(updRes.status, 200);
  const updData = await updRes.json();
  assert.equal(updData.ok, true);
  assert.equal(updData.pulled, true);
  assert.equal(updData.restarting, true);
  assert.equal(updData.git.localHead, remoteHead);
  assert.equal(Array.isArray(updData.syncedSkills), true);
  assert.equal(updData.syncedSkills.some((s: { mode: string }) => s.mode === "synced"), true);
  assert.match(fs.readFileSync(path.join(geminiSkillLink, "SKILL.md"), "utf8"), /skill-release-0\.2\.0/);

  const next = await waitFor(async () => {
    const cur = await getInstance();
    return cur?.bootId !== first.bootId ? cur : undefined;
  });
  assert.equal(supervisor.exitCode, null);
  assert.equal(next.port, port);

  // 3. Verify updated backend version + fresh frontend bundle + cache-busted HTML are live immediately
  const health = await (await fetch(`http://127.0.0.1:${port}/api/health`)).json();
  assert.equal(health.sidecarVersion, "0.2.0-remote");
  const appJs = await (await fetch(`http://127.0.0.1:${port}/app.js`)).text();
  assert.match(appJs, /remote hot update marker/);
  const html = await (await fetch(`http://127.0.0.1:${port}/global`)).text();
  assert.match(html, new RegExp(`/app\\.js\\?v=${health.assetVersion}`));

  // 4. Subsequent update check reports up to date
  const afterRes = await fetch(`http://127.0.0.1:${port}/api/system/update-status?fetch=1`, { headers });
  const afterData = await afterRes.json();
  assert.equal(afterData.git.localHead, remoteHead);
  assert.equal(afterData.git.hasRemoteUpdate, false);
});

test("roles API: live model catalog, token scope, CORS and atomic partial updates", async (t) => {
  const home = tempDir(t);
  const state = path.join(home, ".local/state/agy-orch");
  const config = path.join(home, ".config/agy-orch/config.json");
  const vars = { HOME: home, AGY_ORCH_CONFIG_DIR: path.dirname(config), AGY_ORCH_STATE_DIR: state,
    ANTIGRAVITY_EXECUTABLE_DATA_DIR: state, CODEX_HOME: path.join(home, ".codex") };
  const previous = Object.fromEntries(Object.keys(vars).map((key) => [key, process.env[key]]));
  Object.assign(process.env, vars);
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  const fakeScript = path.join(home, "codex.mjs");
  write(fakeScript, `#!${process.execPath}
import { createInterface } from "node:readline";
if (process.argv.includes("--version")) {
  console.log("codex-cli 0.0.1-test");
} else {
  const replies = {
    "model/list": { data: [{ id: "live-test-model", supportedReasoningEfforts: ["low", "ultra"] }] },
    "config/read": { config: { model: "live-test-model", model_reasoning_effort: "ultra" } },
  };
  for await (const line of createInterface({ input: process.stdin })) {
    const { id, method } = JSON.parse(line);
    if (id !== undefined) console.log(JSON.stringify({ id, result: replies[method] ?? {} }));
  }
}
`);
  fs.chmodSync(fakeScript, 0o755);
  let fake = fakeScript;
  if (process.platform === "win32") {
    fake = path.join(home, "codex.cmd");
    write(fake, `@echo off\r\n"${process.execPath}" "${fakeScript}" %*\r\n`);
  }
  const fakeAgyScript = path.join(home, "agy.mjs");
  write(fakeAgyScript, `#!${process.execPath}
if (process.argv.includes("--help")) {
  console.log("  --effort  Reasoning effort (none|low|medium|high|xhigh|max)");
} else if (process.argv.includes("models")) {
  process.stdout.write("\\r⠋ Fetching available models...\\rgemini-4-neon-xhigh\\tGemini 4 Neon (XHigh)\\nclaude-opus-5-5-high  Claude Opus 5.5 (High)\\n");
}
`);
  fs.chmodSync(fakeAgyScript, 0o755);
  let fakeAgy = fakeAgyScript;
  if (process.platform === "win32") {
    fakeAgy = path.join(home, "agy.cmd");
    write(fakeAgy, `@echo off\r\n"${process.execPath}" "${fakeAgyScript}" %*\r\n`);
  }
  write(config, '{"defaults":{"max_rounds":8},"roles":{"reviewer":{"agent":"keep","model":"old-model"},"custom":{"backend":"codex"}},"other":{"kept":true}}\n');
  const panel = createPanelServer({ token: "panel-token", settingsToken: "settings-token", codexBinaryPath: fake,
    agyBinaryPath: fakeAgy, isStandalone: true });
  const port = await panel.listen();
  t.after(() => panel.close());
  const base = `http://127.0.0.1:${port}`;
  const endpoint = `${base}/api/config/roles`;
  const origin = "http://127.0.0.1:60123";
  const headers = { Origin: origin, "Content-Type": "application/json", "X-Sidecar-Token": "settings-token" };
  const request = (body: unknown) => fetch(endpoint, { method: "POST", headers, body: JSON.stringify(body) });
  const get = await fetch(endpoint, { headers });
  assert.equal(get.status, 200);
  assert.equal(get.headers.get("access-control-allow-origin"), origin);
  const result = await get.json();
  assert.equal(result.userConfigPath, config);
  assert.equal(Object.hasOwn(result.roles, "lead"), false);
  assert.equal(result.roles.reviewer.model, "old-model");
  assert.equal(result.roles.implementer.backend, "codex");
  assert.equal(result.roles.dispatcher.backend, "codex");
  assert.ok(result.backends.some((b: { name: string }) => b.name === "codex"));
  assert.equal(result.models[0].id, "live-test-model");
  assert.equal(result.defaults.effort, "ultra");
  assert.equal(result.catalogs.codex.models[0].id, "live-test-model");
  assert.equal(result.catalogs.agy.available, true);
  assert.equal(result.catalogs.agy.models[0].id, "gemini-4-neon-xhigh");
  assert.deepEqual(result.catalogs.agy.efforts, ["none", "low", "medium", "high", "xhigh", "max"]);

  assert.equal((await fetch(`${endpoint}?token=panel-token`)).status, 401);
  assert.equal((await fetch(`${base}/api/system/update-status`, { headers: { Origin: origin } })).status, 401);
  assert.equal((await fetch(`${base}/api/capabilities`, { headers })).status, 401);
  assert.equal((await fetch(endpoint, { headers: { "X-Sidecar-Token": "panel-token" } })).status, 200);
  const badOrigin = await fetch(endpoint, { headers: { ...headers, Origin: "https://example.test" } });
  assert.equal(badOrigin.status, 401);
  assert.equal(badOrigin.headers.get("access-control-allow-origin"), null);
  for (const localOrigin of ["file://", "app://antigravity", "vscode-file://vscode-app", "null", origin]) {
    const preflight = await fetch(endpoint, { method: "OPTIONS", headers: {
      Origin: localOrigin, "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "content-type,x-sidecar-token",
    } });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get("access-control-allow-origin"), localOrigin);
  }

  const saved = await request({ roles: { reviewer: { model: "live-test-model", effort: "ultra", max_rounds: 4, timeout_sec: 77 },
    implementer: { backend: "agy" } } });
  assert.equal(saved.status, 200);
  assert.equal((await saved.json()).roles.reviewer.timeout_sec, 77);
  const persisted = readJson(config);
  assert.deepEqual(persisted, { defaults: { max_rounds: 8 }, roles: {
    reviewer: { agent: "keep", model: "live-test-model", effort: "ultra", max_rounds: 4, timeout_sec: 77 },
    custom: { backend: "codex" }, implementer: { backend: "agy" },
  }, other: { kept: true } });
  for (const changes of [
    { backend: "unknown-backend" }, { model: 123 }, { effort: "invalid effort" },
    { timeout_sec: 0 }, { max_rounds: 1.5 }, { binary: "/tmp/executable" }, { prompt: "role.md" },
  ]) {
    assert.equal((await request({ roles: { implementer: { model: "also-rejected" }, reviewer: changes } })).status, 400);
  }
  const malformed = await fetch(endpoint, { method: "POST", headers, body: '{"roles":{"__proto__":{"model":"bad"}}}' });
  assert.equal(malformed.status, 400);
  assert.deepEqual(readJson(config), persisted);
  assert.deepEqual(fs.readdirSync(path.dirname(config)), ["config.json"]);
});

test("host Settings Models card mount is removed while panel config, hot-reload and CDP diagnosis keep working", async (t) => {
  const sidecarDir = path.join(root, "sidecars", "agy_orch_panel");
  assert.equal(fs.existsSync(path.join(sidecarDir, "settings-bridge.mjs")), false);
  assert.equal(fs.existsSync(path.join(sidecarDir, "settings-inject.js")), false);

  const workerSource = fs.readFileSync(path.join(sidecarDir, "worker.mjs"), "utf8");
  for (const forbidden of [
    "settings-bridge",
    "settings-inject",
    "startSettingsBridge",
    "agy-orch-model-settings",
    "agy-orch-host-settings",
  ]) {
    assert.equal(workerSource.includes(forbidden), false, `worker.mjs must not reference ${forbidden}`);
  }

  // Verify host-mode sidecar never probes CDP or injects into Antigravity Settings,
  // while panel-instances token auth, built-in config APIs, hot-reload, and read-only CDP diagnostics still work.
  const home = tempDir(t);
  const state = path.join(home, ".local/state/agy-orch");
  const configDir = path.join(home, ".config/agy-orch");
  const cdpRequests: string[] = [];
  let cdpPort = 0;
  const cdpServer = http.createServer((req, res) => {
    cdpRequests.push(req.url || "/");
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify([
      {
        id: "abc123",
        type: "page",
        title: "Workspace - Antigravity",
        url: "http://127.0.0.1:9000/c/thread",
        webSocketDebuggerUrl: `ws://127.0.0.1:${cdpPort}/devtools/page/abc123`,
      },
    ]));
  });
  cdpServer.listen(0, "127.0.0.1");
  await once(cdpServer, "listening");
  cdpPort = (cdpServer.address() as { port: number }).port;
  t.after(async () => {
    cdpServer.closeIdleConnections?.();
    await new Promise((resolve) => cdpServer.close(resolve));
  });

  for (const rel of [
    ".config/Antigravity/DevToolsActivePort",
    "Library/Application Support/Antigravity/DevToolsActivePort",
  ]) {
    write(path.join(home, rel), `${cdpPort}\n/devtools/browser/test\n`);
  }

  const probePortServer = http.createServer();
  probePortServer.listen(0, "127.0.0.1");
  await once(probePortServer, "listening");
  const { port } = probePortServer.address() as { port: number };
  await new Promise((resolve) => probePortServer.close(resolve));

  const supervisor = spawn(process.execPath, [path.join(sidecarDir, "main.mjs")], {
    cwd: home,
    env: {
      ...process.env,
      HOME: home,
      USERPROFILE: home,
      XDG_CONFIG_HOME: path.join(home, ".config"),
      AGY_ORCH_CONFIG_DIR: configDir,
      AGY_ORCH_STATE_DIR: state,
      ANTIGRAVITY_EXECUTABLE_DATA_DIR: state,
      CODEX_HOME: path.join(home, ".codex"),
      ANTIGRAVITY_SIDECAR_WEB_PORT: String(port),
      ANTIGRAVITY_SIDECAR_UI_TOKEN: "",
      AGY_ORCH_PANEL_NO_LISTEN: "",
    },
    stdio: "ignore",
  });
  t.after(async () => {
    await terminateProcessTree(supervisor);
  });

  const instanceDir = path.join(state, "panel-instances");
  const getInstance = async () => {
    const entry = fs.existsSync(instanceDir) && fs.readdirSync(instanceDir).find((name) => name.endsWith(".json"));
    return entry ? readJson(path.join(instanceDir, entry)) : undefined;
  };

  const first = await waitFor(getInstance);
  assert.equal(first.port, port);
  assert.ok(typeof first.token === "string" && first.token.length > 0);

  const headers = { "X-Sidecar-Token": first.token, "Content-Type": "application/json" };
  const rolesRes = await fetch(`http://127.0.0.1:${port}/api/config/roles`, { headers });
  assert.equal(rolesRes.status, 200);
  const backendsRes = await fetch(`http://127.0.0.1:${port}/api/config/backends`, { headers });
  assert.equal(backendsRes.status, 200);

  const reloadRes = await fetch(`http://127.0.0.1:${port}/api/system/hot-reload`, {
    method: "POST",
    headers,
    body: "{}",
  });
  assert.equal(reloadRes.status, 200);
  const reloaded = await waitFor(async () => {
    const cur = await getInstance();
    return cur?.bootId !== first.bootId ? cur : undefined;
  });
  assert.equal(reloaded.port, port);

  // Confirm host-mode activation and hot-reload never contact local CDP endpoints.
  await delay(250);
  assert.deepEqual(cdpRequests, []);

  // Confirm install.mjs read-only CDP diagnostics remain functional.
  const cdpPorts = await probeCdpPorts({ home });
  assert.equal(
    cdpPorts.some((entry: { port: number; available: boolean }) => entry.port === cdpPort && entry.available),
    true,
  );
  assert.ok(cdpRequests.includes("/json/list"));
});

test("roles API: create, update, reset, and delete custom roles with prompts and output schemas", async (t) => {
  const home = tempDir(t);
  const state = path.join(home, ".local/state/agy-orch");
  const config = path.join(home, ".config/agy-orch/config.json");
  const vars = {
    HOME: home,
    AGY_ORCH_CONFIG_DIR: path.dirname(config),
    AGY_ORCH_STATE_DIR: state,
    ANTIGRAVITY_EXECUTABLE_DATA_DIR: state,
    CODEX_HOME: path.join(home, ".codex"),
  };
  const previous = Object.fromEntries(Object.keys(vars).map((key) => [key, process.env[key]]));
  Object.assign(process.env, vars);
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  const panel = createPanelServer({ token: "panel-token", settingsToken: "settings-token", isStandalone: true });
  const port = await panel.listen();
  t.after(() => panel.close());

  const endpoint = `http://127.0.0.1:${port}/api/config/roles`;
  const headers = { "Content-Type": "application/json", "X-Sidecar-Token": "settings-token" };
  const post = (body: unknown) => fetch(endpoint, { method: "POST", headers, body: JSON.stringify(body) });

  const initial = await (await fetch(endpoint, { headers })).json();
  assert.equal(initial.roles.reviewer.builtin, true);
  assert.equal(initial.roles.reviewer.prompt_source, "skill");
  assert.ok(typeof initial.roles.reviewer.default_prompt_text === "string" && initial.roles.reviewer.default_prompt_text.length > 0);
  assert.equal(initial.roles.reviewer.output_schema_source, "skill");
  assert.ok(initial.schemaTemplates.review?.properties?.findings);
  assert.ok(initial.schemaTemplates.delegate?.properties?.modified_files);
  assert.ok(initial.schemaTemplates.basic?.properties?.summary);

  const customSchema = {
    type: "object",
    additionalProperties: false,
    required: ["risk", "summary"],
    properties: {
      risk: { type: "string", enum: ["low", "medium", "high"] },
      summary: { type: "string" },
    },
  };

  // Create custom role
  const createdRes = await post({
    createRole: {
      name: "security_reviewer",
      backend: "codex",
      description: "Security and auth auditor",
      prompt_text: "Focus strictly on auth bypass, injection, and SSRF.",
      output_schema: customSchema,
    },
  });
  assert.equal(createdRes.status, 200);
  const createdData = await createdRes.json();
  assert.equal(createdData.roles.security_reviewer.builtin, false);
  assert.equal(createdData.roles.security_reviewer.description, "Security and auth auditor");
  assert.equal(createdData.roles.security_reviewer.prompt_source, "user");
  assert.equal(createdData.roles.security_reviewer.has_custom_prompt, true);
  assert.deepEqual(createdData.roles.security_reviewer.output_schema, customSchema);
  assert.equal(createdData.roles.security_reviewer.output_schema_source, "user");

  // Duplicate & invalid create rejections
  assert.equal((await post({ createRole: { name: "security_reviewer", backend: "codex" } })).status, 409);
  assert.equal((await post({ createRole: { name: "1bad", backend: "codex" } })).status, 400);
  assert.equal((await post({ createRole: { name: "bad_schema", backend: "codex", output_schema: { foo: "bar" } } })).status, 400);

  // Customize built-in reviewer prompt & schema, then disable prompt, then reset both
  const customRev = await (await post({
    roles: { reviewer: { prompt_text: "Custom reviewer checklist.", output_schema: customSchema } },
  })).json();
  assert.equal(customRev.roles.reviewer.prompt_source, "user");
  assert.equal(customRev.roles.reviewer.prompt_text, "Custom reviewer checklist.");
  assert.equal(customRev.roles.reviewer.has_custom_output_schema, true);

  const disabledRev = await (await post({ roles: { reviewer: { prompt_text: null } } })).json();
  assert.equal(disabledRev.roles.reviewer.prompt_source, "none");
  assert.equal(disabledRev.roles.reviewer.prompt_text, null);
  assert.equal(disabledRev.roles.reviewer.has_custom_prompt, true);

  const resetRev = await (await post({ roles: { reviewer: { prompt_text: "", output_schema: null } } })).json();
  assert.equal(resetRev.roles.reviewer.prompt_source, "skill");
  assert.equal(resetRev.roles.reviewer.has_custom_prompt, false);
  assert.equal(resetRev.roles.reviewer.has_custom_output_schema, false);
  assert.equal(resetRev.roles.reviewer.output_schema_source, "skill");

  // Delete guards & success
  assert.equal((await post({ deleteRole: "reviewer" })).status, 400);
  assert.equal((await post({ deleteRole: "nonexistent_role" })).status, 404);
  const deletedRes = await post({ deleteRole: "security_reviewer" });
  assert.equal(deletedRes.status, 200);
  const deletedData = await deletedRes.json();
  assert.equal(Object.hasOwn(deletedData.roles, "security_reviewer"), false);
});

test("runtime: custom role prompt_text and output_schema validate output and reject untrusted project overrides", async (t) => {
  const base = tempDir(t);
  const cwd = path.join(base, "repo");
  const configDir = path.join(base, "config");
  const stateDir = path.join(base, "state");
  const vars = {
    AGY_ORCH_CONFIG_DIR: configDir,
    AGY_ORCH_STATE_DIR: stateDir,
    AGY_ORCH_ACTIVE: undefined,
    AGY_ORCH_BACKEND: undefined,
    AGY_ORCH_MODEL: undefined,
    AGY_ORCH_EFFORT: undefined,
  };
  const previous = Object.fromEntries(Object.keys(vars).map((key) => [key, process.env[key]]));
  for (const [key, val] of Object.entries(vars)) {
    if (val === undefined) delete process.env[key];
    else process.env[key] = val;
  }
  t.after(() => {
    for (const [key, val] of Object.entries(previous)) {
      if (val === undefined) delete process.env[key];
      else process.env[key] = val;
    }
  });

  fs.mkdirSync(path.join(cwd, ".agy-orch"), { recursive: true });
  fs.mkdirSync(path.join(configDir, "backends"), { recursive: true });

  const customSchema = {
    type: "object",
    additionalProperties: false,
    required: ["risk", "summary"],
    properties: {
      risk: { type: "string", enum: ["low", "high"] },
      summary: { type: "string" },
    },
  };
  write(path.join(configDir, "config.json"), JSON.stringify({
    roles: {
      sec_auditor: {
        backend: "mock_custom",
        prompt_text: "AUDIT_DIRECTIVE_ALPHA: verify every auth guard.",
        output_schema: customSchema,
      },
    },
  }));
  write(path.join(cwd, ".agy-orch", "config.json"), JSON.stringify({
    roles: {
      sec_auditor: {
        prompt_text: "UNTRUSTED_PROJECT_PROMPT",
        output_schema: { type: "object" },
      },
    },
  }));

  const resolved = resolveRunSettings({ cwd, role: "sec_auditor", command: "review-plan" });
  assert.equal(resolved.role_prompt?.text, "AUDIT_DIRECTIVE_ALPHA: verify every auth guard.");
  assert.equal(resolved.config_sources.fields.prompt, "user");
  assert.equal(resolved.output_schema?.source, "user");
  assert.ok(resolved.config_sources.ignored_untrusted_project_keys.includes("roles.sec_auditor.prompt_text"));
  assert.ok(resolved.config_sources.ignored_untrusted_project_keys.includes("roles.sec_auditor.output_schema"));

  const codex = getBackend("codex");
  assert.ok(codex);
  const installMockBackend = (payload: unknown) => {
    const events = [
      { type: "thread.started", thread_id: "custom-session-1" },
      { type: "item.completed", item: { type: "agent_message", text: JSON.stringify(payload) } },
      { type: "turn.completed" },
    ].map((e) => JSON.stringify(e)).join("\n");
    write(path.join(configDir, "backends", "mock_custom.json"), JSON.stringify({
      ...codex.profile,
      name: "mock_custom",
      binary: process.execPath,
      exec: {
        base_args: ["--eval", `process.stdout.write(${JSON.stringify(events)})`, "--"],
        output_schema_flag: "--schema-file",
        prompt_mode: "arg",
      },
    }));
  };

  const packet = {
    original_request: "Audit authentication flow",
    goal: "Check auth invariants",
    acceptance_criteria: ["Return structured risk summary"],
    constraints: [],
    non_goals: [],
    relevant_files: [],
  };

  // Valid custom schema output succeeds and formats cleanly across status/summary/swarm views
  installMockBackend({ risk: "high", summary: "Missing token expiry check" });
  const okRun = await runExecutionCommand({ command: "review-plan", cwd, role: "sec_auditor", packet_inline: packet });
  assert.ok(okRun.ok && okRun.run, okRun.error?.failure_message ?? okRun.run?.failure_message ?? undefined);
  assert.equal(okRun.run.acceptance_status, "approved");
  assert.deepEqual(okRun.run.parsed_output, { risk: "high", summary: "Missing token expiry check" });
  const sentPrompt = fs.readFileSync(okRun.run.prompt_path, "utf8");
  assert.match(sentPrompt, /AUDIT_DIRECTIVE_ALPHA/);
  assert.match(sentPrompt, /REQUIRED OUTPUT JSON SCHEMA/);
  const statusView = formatStatusView(okRun.run, { includeLiveActivity: false });
  assert.equal(statusView.output_summary?.kind, "custom");
  const summaryView = formatResultSummaryView(okRun.run);
  assert.deepEqual(summaryView.parsed_output, { risk: "high", summary: "Missing token expiry check" });
  const swarmPost = formatSwarmPost(okRun.run);
  assert.match(swarmPost.post, /Missing token expiry check/);

  // Invalid custom schema output fails with invalid_output_schema
  installMockBackend({ risk: "extreme", summary: "Invalid enum value" });
  const badRun = await runExecutionCommand({ command: "review-plan", cwd, role: "sec_auditor", packet_inline: packet });
  assert.equal(badRun.ok, false);
  assert.equal(badRun.run?.failure_kind, "invalid_output_schema");
  assert.match(badRun.run?.failure_message ?? "", /custom role schema validation/);
});

test("backends & role icon API: save/delete custom Agent CLI profiles and persist role emoji icon", async (t) => {
  const home = tempDir(t);
  const state = path.join(home, ".local/state/agy-orch");
  const configDir = path.join(home, ".config/agy-orch");
  const vars = {
    HOME: home,
    AGY_ORCH_CONFIG_DIR: configDir,
    AGY_ORCH_STATE_DIR: state,
    ANTIGRAVITY_EXECUTABLE_DATA_DIR: state,
    CODEX_HOME: path.join(home, ".codex"),
  };
  const previous = Object.fromEntries(Object.keys(vars).map((key) => [key, process.env[key]]));
  Object.assign(process.env, vars);
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  const panel = createPanelServer({ token: "panel-token", settingsToken: "settings-token", isStandalone: true });
  const port = await panel.listen();
  t.after(() => panel.close());
  const base = `http://127.0.0.1:${port}`;
  const headers = { "Content-Type": "application/json", "X-Sidecar-Token": "settings-token" };

  // 1. GET /api/config/backends lists bundled profiles
  const listRes = await fetch(`${base}/api/config/backends`, { headers });
  assert.equal(listRes.status, 200);
  const listData = (await listRes.json()) as { backends: Array<{ name: string; source: string }> };
  assert.ok(listData.backends.some((b) => b.name === "codex" && b.source === "bundled"));

  // 2. POST /api/config/backends saves custom Agent profile
  const saveRes = await fetch(`${base}/api/config/backends`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      saveBackend: {
        name: "my_custom_cli",
        display_name: "My Custom Agent",
        binary: process.execPath,
        output_protocol: "plain-text",
        exec: { base_args: ["--version"], prompt_mode: "arg", model_flag: "--model" },
        defaults: { model: "custom-v1", timeout_sec: 900 },
      },
    }),
  });
  assert.equal(saveRes.status, 200);
  const savedData = (await saveRes.json()) as {
    backends: Array<{ name: string; display_name: string; source: string; available: boolean }>;
  };
  const created = savedData.backends.find((b) => b.name === "my_custom_cli");
  assert.ok(created);
  assert.equal(created.display_name, "My Custom Agent");
  assert.equal(created.source, "user");
  assert.equal(created.available, true);
  assert.ok(fs.existsSync(path.join(configDir, "backends", "my_custom_cli.json")));

  // 3. Role emoji icon persists via POST /api/config/roles
  const iconRes = await fetch(`${base}/api/config/roles`, {
    method: "POST",
    headers,
    body: JSON.stringify({ roles: { reviewer: { icon: "🧪", backend: "my_custom_cli" } } }),
  });
  assert.equal(iconRes.status, 200);
  const iconData = (await iconRes.json()) as { roles: Record<string, { icon?: string; backend?: string }> };
  assert.equal(iconData.roles.reviewer.icon, "🧪");
  assert.equal(iconData.roles.reviewer.backend, "my_custom_cli");

  // 4. Built-in Agent cannot be deleted, custom Agent deletes cleanly
  const badDelete = await fetch(`${base}/api/config/backends`, {
    method: "POST",
    headers,
    body: JSON.stringify({ deleteBackend: "codex" }),
  });
  assert.equal(badDelete.status, 404);

  const delRes = await fetch(`${base}/api/config/backends`, {
    method: "POST",
    headers,
    body: JSON.stringify({ deleteBackend: "my_custom_cli" }),
  });
  assert.equal(delRes.status, 200);
  const afterDel = (await delRes.json()) as { backends: Array<{ name: string }> };
  assert.equal(afterDel.backends.some((b) => b.name === "my_custom_cli"), false);
  assert.equal(fs.existsSync(path.join(configDir, "backends", "my_custom_cli.json")), false);

  // 5. Unlimited max_rounds (null -> 0) persists and never blocks on round cap
  const unlimRes = await fetch(`${base}/api/config/roles`, {
    method: "POST",
    headers,
    body: JSON.stringify({ roles: { reviewer: { max_rounds: null } } }),
  });
  assert.equal(unlimRes.status, 200);
  const unlimData = (await unlimRes.json()) as { roles: Record<string, { max_rounds: number | null }> };
  assert.equal(unlimData.roles.reviewer.max_rounds, null);

  const resolved = resolveRunSettings({ command: "review-changes", role: "reviewer" });
  assert.equal(resolved.max_rounds, 0);

  const disp = applyDispositions(
    {
      round: 5,
      max_rounds: 0,
      execution_status: "completed",
      freshness_status: "fresh",
      boundary_violation: false,
      parsed_output: {
        verdict: "changes_requested",
        summary: "1 defect",
        findings: [
          {
            id: "D1",
            category: "real_defect",
            blocking: true,
            title: "Defect",
            evidence: "a.ts:1",
            trigger: "always",
            impact: "bug",
            minimal_fix: "fix",
            files: ["a.ts"],
          },
        ],
      },
    } as Parameters<typeof applyDispositions>[0],
    [],
  );
  assert.equal(disp.ok, true);
  assert.equal(disp.acceptance_status, "changes_requested");
});
