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
import vm from "node:vm";

import { createPanelServer } from "../sidecars/agy_orch_panel/main.mjs";
import { buildSettingsInjection, getRendererSocket } from "../sidecars/agy_orch_panel/settings-bridge.mjs";

const exec = promisify(execFile);
const root = path.resolve(import.meta.dirname, "..");
const installer = path.join(root, "scripts", "install.mjs");

function tempDir(t: TestContext) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agy-orch-settings-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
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
  const codex = path.join(base, "bin", "codex");
  write(codex, "#!/bin/sh\nprintf 'codex-cli installer-test\\n'\n");
  fs.chmodSync(codex, 0o755);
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
  const installed = await f.run(["install", "--repo", f.bare, "--branch", "releases/test"]);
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
  let stopping = false;
  let current: ReturnType<typeof spawn>;
  let retired = 0;
  function launch() {
    current = spawn(process.execPath, [path.join(f.plugin, "sidecars/agy_orch_panel/main.mjs")], {
      cwd: f.home, env: { ...f.env, ANTIGRAVITY_SIDECAR_WEB_PORT: String(port) }, stdio: "ignore",
    });
    current.once("exit", (code) => {
      if (!stopping && code === 0) {
        retired++;
        launch();
      }
    });
  }
  launch();
  async function stop() {
    stopping = true;
    if (current.exitCode !== null || current.signalCode !== null) return;
    const exited = once(current, "exit");
    current.kill("SIGTERM");
    await exited;
  }
  const instanceDir = path.join(f.state, "panel-instances");
  const getInstance = async () => {
    const entry = fs.existsSync(instanceDir) && fs.readdirSync(instanceDir).find((name) => name.endsWith(".json"));
    return entry ? readJson(path.join(instanceDir, entry)) : undefined;
  };
  try {
    await waitFor(getInstance);
    assert.deepEqual((await f.run(["status"])).sidecar, { running: true, ports: [port] });
    const upgrade = await f.run(["upgrade"]);
    assert.equal(upgrade.beforeCommit, original);
    assert.equal(upgrade.afterCommit, updated);
    assert.equal(upgrade.sidecars[0].status, "restarted");
    assert.equal(retired, 1);
    const instance = await waitFor(getInstance);
    const apiCommit = f.advance("host-update.txt");
    const response = await fetch(`http://127.0.0.1:${port}/api/system/hot-update`, {
      method: "POST", body: "{}",
      headers: { Origin: "null", "X-Sidecar-Token": instance.token, "Content-Type": "application/json" },
    });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.git.localHead, apiCommit);
    assert.equal(result.restarting, true);
    assert.equal(result.previousBootId, instance.bootId);
    await waitFor(async () => {
      const ready = await getInstance();
      return ready?.bootId !== instance.bootId ? ready : undefined;
    });
    assert.equal(retired, 2);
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
  const local = await f.run(["install"], { cwd: f.source });
  assert.equal(local.plugin.target, fs.realpathSync(f.source));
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

  const fake = path.join(home, "codex.mjs");
  write(fake, `#!${process.execPath}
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
  fs.chmodSync(fake, 0o755);
  const fakeAgy = path.join(home, "agy.mjs");
  write(fakeAgy, `#!${process.execPath}
if (process.argv.includes("--help")) {
  console.log("  --effort  Reasoning effort (none|low|medium|high|xhigh|max)");
} else if (process.argv.includes("models")) {
  process.stdout.write("\\r⠋ Fetching available models...\\rgemini-4-neon-xhigh\\tGemini 4 Neon (XHigh)\\nclaude-opus-5-5-high  Claude Opus 5.5 (High)\\n");
}
`);
  fs.chmodSync(fakeAgy, 0o755);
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
  assert.equal(result.roles.lead.backend, "agy");
  assert.equal(result.roles.reviewer.model, "old-model");
  assert.equal(result.roles.implementer.backend, "codex");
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
    lead: { backend: "codex" } } });
  assert.equal(saved.status, 200);
  assert.equal((await saved.json()).roles.reviewer.timeout_sec, 77);
  const persisted = readJson(config);
  assert.deepEqual(persisted, { defaults: { max_rounds: 8 }, roles: {
    reviewer: { agent: "keep", model: "live-test-model", effort: "ultra", max_rounds: 4, timeout_sec: 77 },
    custom: { backend: "codex" }, lead: { backend: "codex" },
  }, other: { kept: true } });
  for (const changes of [
    { backend: "unknown-backend" }, { model: 123 }, { effort: "invalid effort" },
    { timeout_sec: 0 }, { max_rounds: 1.5 }, { binary: "/tmp/executable" }, { prompt: "role.md" },
  ]) {
    assert.equal((await request({ roles: { lead: { model: "also-rejected" }, reviewer: changes } })).status, 400);
  }
  const malformed = await fetch(endpoint, { method: "POST", headers, body: '{"roles":{"__proto__":{"model":"bad"}}}' });
  assert.equal(malformed.status, 400);
  assert.deepEqual(readJson(config), persisted);
  assert.deepEqual(fs.readdirSync(path.dirname(config)), ["config.json"]);
});

test("native settings bridge builds a private, idempotent renderer payload and filters CDP targets", () => {
  const options = { port: 48124, token: 'one-boot"token\\\n', bootId: "boot-one" };
  const source = buildSettingsInjection(options);
  const script = new vm.Script(source);
  assert.match(source, /AGY Orch 模型与热更新配置/);
  assert.match(source, /\/api\/config\/roles/);
  assert.match(source, /\/api\/system\/hot-update/);
  let listeners = 0;
  let disconnected = 0;
  const document = {
    documentElement: { dataset: {} },
    getElementById: () => null,
    querySelectorAll: () => [],
  };
  const context = vm.createContext({
    document, AbortController,
    MutationObserver: class {
      observe() { listeners++; }
      disconnect() { disconnected++; }
    },
  });
  assert.equal(script.runInContext(context), true);
  assert.equal(script.runInContext(context), true);
  assert.equal(listeners, 1);
  assert.equal(new vm.Script(buildSettingsInjection({ ...options, bootId: "boot-two" })).runInContext(context), true);
  assert.equal(listeners, 2);
  assert.equal(disconnected, 1);
  assert.deepEqual(document.documentElement.dataset, { agyOrchSettingsBoot: "boot-two" });
  const mainPage = { title: "Workspace - Antigravity Insiders", type: "page", id: "abc123",
    url: "http://127.0.0.1:9000/c/thread", webSocketDebuggerUrl: "ws://localhost:9223/devtools/page/abc123" };
  assert.equal(getRendererSocket(mainPage, 9223), "ws://127.0.0.1:9223/devtools/page/abc123");
  assert.equal(getRendererSocket({ ...mainPage, type: "iframe" }, 9223), null);
  assert.equal(getRendererSocket({ ...mainPage, url: "https://example.test/" }, 9223), null);
  assert.equal(getRendererSocket({ ...mainPage, webSocketDebuggerUrl: "ws://example.test:9223/devtools/page/abc123" }, 9223), null);
});
