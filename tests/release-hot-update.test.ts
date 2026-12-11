import assert from "node:assert/strict";
import { execFile, execFileSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";

import {
  applyReleaseHotUpdate,
  compareSemver,
  inspectGitUpdateStatus,
  inspectReleaseUpdateStatus,
} from "../scripts/install.mjs";
import { packRelease } from "../scripts/release-pack.mjs";
import { createPanelServer } from "../sidecars/agy_orch_panel/worker.mjs";

const exec = promisify(execFile);
const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const INSTALLER = path.join(REPO_ROOT, "scripts", "install.mjs");

function tempDir(t: TestContext, prefix = "agy-orch-rel-") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function writeFile(file: string, content: string) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, "utf8");
}

function readJson(file: string) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

async function getFreePort(): Promise<number> {
  const server = http.createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as { port: number };
  await new Promise((resolve) => server.close(resolve));
  return port;
}

async function waitFor<T>(fn: () => Promise<T | undefined>, timeoutMs = 10_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const val = await fn();
    if (val !== undefined) return val;
    await delay(80);
  }
  throw new Error("Timed out waiting for condition");
}

function copyPluginTree(dest: string) {
  const items = [
    "package.json",
    "plugin.json",
    "bin",
    "scripts",
    "skills",
    "sidecars",
    "assets",
    "INSTALL.md",
    "README.md",
    "README.zh-CN.md",
    "LICENSE",
    "CHANGELOG.md",
  ];
  fs.mkdirSync(dest, { recursive: true });
  for (const item of items) {
    fs.cpSync(path.join(REPO_ROOT, item), path.join(dest, item), { recursive: true });
  }
}

function setRepoVersion(
  dir: string,
  version: string,
  {
    changelogBullets = [`Release v${version} improvements.`],
    appMarker = "",
    skillMarker = "",
    extraFiles = {} as Record<string, string>,
  } = {},
) {
  const pkg = readJson(path.join(dir, "package.json"));
  pkg.version = version;
  writeFile(path.join(dir, "package.json"), `${JSON.stringify(pkg, null, 2)}\n`);

  const plugin = readJson(path.join(dir, "plugin.json"));
  plugin.version = version;
  writeFile(path.join(dir, "plugin.json"), `${JSON.stringify(plugin, null, 2)}\n`);

  const existingChangelog = fs.readFileSync(path.join(dir, "CHANGELOG.md"), "utf8");
  const section = `## ${version} - 2026-12-11\n\n${changelogBullets.map((b) => `- ${b}`).join("\n")}\n\n`;
  writeFile(path.join(dir, "CHANGELOG.md"), existingChangelog.replace(/^# Changelog\n+/m, `# Changelog\n\n${section}`));

  if (appMarker) {
    writeFile(path.join(dir, "sidecars/agy_orch_panel/web/app.js"), `// ${appMarker}\n`);
  }
  if (skillMarker) {
    fs.appendFileSync(path.join(dir, "skills/agy-orch/SKILL.md"), `\n<!-- ${skillMarker} -->\n`, "utf8");
  }
  for (const [rel, content] of Object.entries(extraFiles)) {
    writeFile(path.join(dir, rel), content);
  }
}

interface LoopbackReleaseServer {
  origin: string;
  setRelease: (state: {
    manifest?: Record<string, unknown> | null;
    manifestStatus?: number;
    tarballBuffer?: Buffer;
    tarballFilename?: string;
    tarballRedirectTo?: string;
    shaSumsText?: string;
    apiPayload?: Record<string, unknown> | null;
    apiStatus?: number;
  }) => void;
  close: () => Promise<void>;
}

async function startLoopbackReleaseServer(t: TestContext): Promise<LoopbackReleaseServer> {
  let state: {
    manifest?: Record<string, unknown> | null;
    manifestStatus?: number;
    tarballBuffer?: Buffer;
    tarballFilename?: string;
    tarballRedirectTo?: string;
    shaSumsText?: string;
    apiPayload?: Record<string, unknown> | null;
    apiStatus?: number;
  } = {};

  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url || "/", "http://127.0.0.1");
    const pathname = reqUrl.pathname;

    if (pathname === "/releases/latest/download/latest.json") {
      if (state.manifestStatus && state.manifestStatus !== 200) {
        res.writeHead(state.manifestStatus, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: `HTTP ${state.manifestStatus}` }));
        return;
      }
      if (!state.manifest) {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ message: "Not Found" }));
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(state.manifest));
      return;
    }

    if (pathname === "/repos/linziyanleo/agy-orch/releases/latest") {
      if (state.apiStatus && state.apiStatus !== 200) {
        res.writeHead(state.apiStatus, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ message: "API Error" }));
        return;
      }
      if (!state.apiPayload) {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ message: "Not Found" }));
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(state.apiPayload));
      return;
    }

    if (pathname.endsWith("/SHA256SUMS.txt") && state.shaSumsText) {
      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
      res.end(state.shaSumsText);
      return;
    }

    if (pathname.startsWith("/releases/download/") && state.tarballFilename && pathname.endsWith(`/${state.tarballFilename}`)) {
      if (state.tarballRedirectTo) {
        res.writeHead(302, { Location: state.tarballRedirectTo });
        res.end();
        return;
      }
      if (state.tarballBuffer) {
        res.writeHead(200, { "Content-Type": "application/gzip" });
        res.end(state.tarballBuffer);
        return;
      }
    }

    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Not Found");
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as { port: number };
  const origin = `http://127.0.0.1:${port}`;
  const close = () => new Promise<void>((resolve) => server.close(() => resolve()));
  t.after(() => close());

  return {
    origin,
    setRelease(next) {
      state = next;
    },
    close,
  };
}

test("release-pack.mjs: builds clean tarball, SHA256SUMS.txt, and latest.json, and enforces version parity", async (t) => {
  const base = tempDir(t, "agy-pack-");
  const srcRepo = path.join(base, "repo");
  const outDir = path.join(base, "out");
  const notesPath = path.join(base, "RELEASE_NOTES.md");
  copyPluginTree(srcRepo);

  // Add files that MUST be excluded from release tarballs
  writeFile(path.join(srcRepo, "web-src/node_modules/fake/index.js"), "module.exports = 1;\n");
  writeFile(path.join(srcRepo, ".git/HEAD"), "ref: refs/heads/main\n");
  writeFile(path.join(srcRepo, "sidecars/agy_orch_panel/debug.log"), "noisy log\n");
  writeFile(path.join(srcRepo, "sidecars/agy_orch_panel/.DS_Store"), "mac\n");

  setRepoVersion(srcRepo, "0.2.0", {
    changelogBullets: [
      "Added GitHub Release SHA-256 verified hot-update.",
      "Added release-pack.mjs and GitHub Actions release workflow.",
    ],
  });

  const packed = await packRelease({
    root: srcRepo,
    outDir,
    skipWebBuild: true,
    expectTag: "v0.2.0",
    notesOut: notesPath,
  });

  assert.equal(packed.ok, true);
  assert.equal(packed.version, "0.2.0");
  assert.equal(packed.tag, "v0.2.0");
  assert.ok(fs.existsSync(packed.tarballPath));
  assert.ok(fs.existsSync(packed.shaSumsPath));
  assert.ok(fs.existsSync(packed.manifestPath));
  assert.ok(fs.existsSync(notesPath));

  const latest = readJson(packed.manifestPath);
  assert.equal(latest.schemaVersion, 1);
  assert.equal(latest.name, "agy-orch");
  assert.equal(latest.channel, "stable");
  assert.equal(latest.version, "0.2.0");
  assert.equal(latest.tag, "v0.2.0");
  assert.equal(latest.minNodeVersion, "22.18.0");
  assert.ok(latest.minAntigravityVersion);
  assert.ok(latest.minInsidersBuild);
  assert.deepEqual(latest.changelog, [
    "Added GitHub Release SHA-256 verified hot-update.",
    "Added release-pack.mjs and GitHub Actions release workflow.",
  ]);
  assert.equal(latest.releaseBundle.filename, "agy-orch-v0.2.0.tar.gz");
  assert.equal(
    latest.releaseBundle.url,
    "https://github.com/linziyanleo/agy-orch/releases/download/v0.2.0/agy-orch-v0.2.0.tar.gz",
  );
  assert.equal(latest.releaseUrl, "https://github.com/linziyanleo/agy-orch/releases/tag/v0.2.0");

  // Verify SHA-256 matches actual tarball bytes and SHA256SUMS.txt
  const actualSha = crypto.createHash("sha256").update(fs.readFileSync(packed.tarballPath)).digest("hex");
  assert.equal(latest.releaseBundle.sha256, actualSha);
  assert.equal(latest.releaseBundle.bytes, fs.statSync(packed.tarballPath).size);
  assert.equal(fs.readFileSync(packed.shaSumsPath, "utf8"), `${actualSha}  agy-orch-v0.2.0.tar.gz\n`);

  // Verify tarball entries include expected release paths and exclude dev/temp files
  const entries = execFileSync("tar", ["-tzf", packed.tarballPath], { encoding: "utf8" })
    .split("\n")
    .filter(Boolean);
  assert.ok(entries.includes("plugin.json"));
  assert.ok(entries.includes("package.json"));
  assert.ok(entries.includes("bin/agy-orch.mjs"));
  assert.ok(entries.includes("scripts/install.mjs"));
  assert.ok(entries.includes("skills/agy-orch/SKILL.md"));
  assert.ok(entries.includes("sidecars/agy_orch_panel/main.mjs"));
  assert.ok(entries.includes("assets/logo.png"));
  assert.ok(entries.includes("CHANGELOG.md"));
  assert.equal(entries.some((e) => e.includes("web-src")), false);
  assert.equal(entries.some((e) => e.includes("node_modules")), false);
  assert.equal(entries.some((e) => e.startsWith(".git") || e.includes("/.git")), false);
  assert.equal(entries.some((e) => e.endsWith(".log") || e.endsWith(".DS_Store")), false);

  // Verify prerelease channel inference
  setRepoVersion(srcRepo, "0.3.0-rc.1");
  const prePacked = await packRelease({ root: srcRepo, outDir, skipWebBuild: true, expectTag: "v0.3.0-rc.1" });
  assert.equal(prePacked.manifest.channel, "rc");

  // Verify version mismatch & tag mismatch rejections
  await assert.rejects(
    () => packRelease({ root: srcRepo, outDir, skipWebBuild: true, expectTag: "v0.9.9" }),
    (err: { code?: string }) => err.code === "TAG_MISMATCH",
  );
  const brokenPlugin = readJson(path.join(srcRepo, "plugin.json"));
  brokenPlugin.version = "0.3.1";
  writeFile(path.join(srcRepo, "plugin.json"), `${JSON.stringify(brokenPlugin, null, 2)}\n`);
  await assert.rejects(
    () => packRelease({ root: srcRepo, outDir, skipWebBuild: true }),
    (err: { code?: string }) => err.code === "VERSION_MISMATCH",
  );
});

test("release update checks & guards: SemVer, API fallback, tampered SHA-256, untrusted URL, minNodeVersion, and rollback", async (t) => {
  assert.equal(compareSemver("0.2.0", "0.1.0"), 1);
  assert.equal(compareSemver("0.2.0", "0.2.0"), 0);
  assert.equal(compareSemver("0.2.0-rc.1", "0.2.0"), -1);
  assert.equal(compareSemver("0.2.0-beta.2", "0.2.0-beta.10"), -1);

  const base = tempDir(t, "agy-guards-");
  const installedDir = path.join(base, "installed");
  const releaseSrc = path.join(base, "release-src");
  const distDir = path.join(base, "dist");
  copyPluginTree(installedDir);
  setRepoVersion(installedDir, "0.1.0");
  copyPluginTree(releaseSrc);
  setRepoVersion(releaseSrc, "0.2.0", {
    changelogBullets: ["Guard test release v0.2.0."],
    appMarker: "v0.2.0-marker",
  });

  const server = await startLoopbackReleaseServer(t);
  const packed = await packRelease({
    root: releaseSrc,
    outDir: distDir,
    skipWebBuild: true,
    baseUrl: `${server.origin}/releases/download/v0.2.0`,
    releaseUrl: `${server.origin}/releases/tag/v0.2.0`,
  });
  const tarBuf = fs.readFileSync(packed.tarballPath);
  const shaSumsText = fs.readFileSync(packed.shaSumsPath, "utf8");
  const manifestUrl = `${server.origin}/releases/latest/download/latest.json`;

  // 1. Same version -> hasRemoteUpdate: false
  server.setRelease({
    manifest: { ...packed.manifest, version: "0.1.0", tag: "v0.1.0" },
    tarballBuffer: tarBuf,
    tarballFilename: packed.manifest.releaseBundle.filename,
  });
  const sameStatus = await inspectReleaseUpdateStatus(installedDir, { fetchRemote: true, manifestUrl });
  assert.equal(sameStatus.source, "latest-json");
  assert.equal(sameStatus.hasRemoteUpdate, false);
  assert.equal(sameStatus.compatible, true);

  // 2. Higher version -> hasRemoteUpdate: true
  server.setRelease({
    manifest: packed.manifest,
    tarballBuffer: tarBuf,
    tarballFilename: packed.manifest.releaseBundle.filename,
  });
  const newerStatus = await inspectReleaseUpdateStatus(installedDir, { fetchRemote: true, manifestUrl });
  assert.equal(newerStatus.source, "latest-json");
  assert.equal(newerStatus.latestVersion, "0.2.0");
  assert.equal(newerStatus.hasRemoteUpdate, true);
  assert.equal(newerStatus.compatible, true);
  assert.deepEqual(newerStatus.changelog, ["Guard test release v0.2.0."]);

  // 3. latest.json 404 -> smooth fallback to GitHub Releases API + SHA256SUMS.txt
  server.setRelease({
    manifest: null,
    manifestStatus: 404,
    tarballBuffer: tarBuf,
    tarballFilename: packed.manifest.releaseBundle.filename,
    shaSumsText,
    apiPayload: {
      tag_name: "v0.2.0",
      html_url: `${server.origin}/releases/tag/v0.2.0`,
      published_at: "2026-12-11T00:00:00Z",
      body: "- Fallback API bullet 1\n- Fallback API bullet 2",
      assets: [
        {
          name: packed.manifest.releaseBundle.filename,
          size: tarBuf.byteLength,
          browser_download_url: packed.manifest.releaseBundle.url,
        },
        {
          name: "SHA256SUMS.txt",
          browser_download_url: `${server.origin}/releases/download/v0.2.0/SHA256SUMS.txt`,
        },
      ],
    },
  });
  const apiStatus = await inspectReleaseUpdateStatus(installedDir, { fetchRemote: true, manifestUrl });
  assert.equal(apiStatus.source, "github-api");
  assert.equal(apiStatus.hasRemoteUpdate, true);
  assert.equal(apiStatus.releaseBundle?.sha256, packed.manifest.releaseBundle.sha256);
  assert.deepEqual(apiStatus.changelog, ["Fallback API bullet 1", "Fallback API bullet 2"]);

  // 4. Tampered SHA-256 -> rejected BEFORE extracting; installed files untouched
  const tamperedBuf = Buffer.from(tarBuf);
  tamperedBuf[tamperedBuf.length - 1] ^= 0xff;
  server.setRelease({
    manifest: packed.manifest,
    tarballBuffer: tamperedBuf,
    tarballFilename: packed.manifest.releaseBundle.filename,
  });
  await assert.rejects(
    () => applyReleaseHotUpdate(installedDir, { manifestUrl }),
    (err: { code?: string }) => err.code === "CHECKSUM_MISMATCH",
  );
  assert.equal(readJson(path.join(installedDir, "plugin.json")).version, "0.1.0");

  // 5. Untrusted bundle URL & untrusted redirect -> rejected with UNTRUSTED_UPDATE_URL
  server.setRelease({
    manifest: {
      ...packed.manifest,
      releaseBundle: {
        ...packed.manifest.releaseBundle,
        url: "https://evil.example.com/releases/agy-orch-v0.2.0.tar.gz",
      },
    },
  });
  await assert.rejects(
    () => applyReleaseHotUpdate(installedDir, { manifestUrl }),
    (err: { code?: string }) => err.code === "UNTRUSTED_UPDATE_URL",
  );

  server.setRelease({
    manifest: packed.manifest,
    tarballFilename: packed.manifest.releaseBundle.filename,
    tarballRedirectTo: "https://evil.example.com/hijack.tar.gz",
  });
  await assert.rejects(
    () => applyReleaseHotUpdate(installedDir, { manifestUrl }),
    (err: { code?: string }) => err.code === "UNTRUSTED_UPDATE_URL",
  );

  // 6. Node version below minNodeVersion -> incompatible & blocked
  server.setRelease({
    manifest: { ...packed.manifest, minNodeVersion: "99.0.0" },
    tarballBuffer: tarBuf,
    tarballFilename: packed.manifest.releaseBundle.filename,
  });
  const incompatStatus = await inspectReleaseUpdateStatus(installedDir, { fetchRemote: true, manifestUrl });
  assert.equal(incompatStatus.hasRemoteUpdate, true);
  assert.equal(incompatStatus.compatible, false);
  assert.match(incompatStatus.incompatReason || "", /99\.0\.0/);
  await assert.rejects(
    () => applyReleaseHotUpdate(installedDir, { manifestUrl }),
    (err: { code?: string }) => err.code === "INCOMPATIBLE_RUNTIME",
  );
  assert.equal(readJson(path.join(installedDir, "plugin.json")).version, "0.1.0");

  // 7. Mid-apply write error -> complete atomic rollback restores original files untouched
  if (typeof process.getuid === "function" && process.getuid() !== 0) {
    server.setRelease({
      manifest: packed.manifest,
      tarballBuffer: tarBuf,
      tarballFilename: packed.manifest.releaseBundle.filename,
    });
    const readonlySubdir = path.join(installedDir, "skills/agy-orch/schemas");
    fs.chmodSync(readonlySubdir, 0o555);
    try {
      await assert.rejects(
        () => applyReleaseHotUpdate(installedDir, { manifestUrl }),
        (err: { rolledBack?: boolean }) => err.rolledBack === true,
      );
      // Earlier-alphabet files like plugin.json & bin/agy-orch.mjs MUST be rolled back to 0.1.0
      assert.equal(readJson(path.join(installedDir, "plugin.json")).version, "0.1.0");
      assert.equal(readJson(path.join(installedDir, "package.json")).version, "0.1.0");
      assert.equal(fs.existsSync(path.join(installedDir, ".agy-orch-release.json")), false);
    } finally {
      fs.chmodSync(readonlySubdir, 0o755);
    }
  }
});

test("live Sidecar Blue-Green Release hot-update (non-git install): downloads Release, verifies SHA-256, syncs skills, swaps worker on same port", async (t) => {
  const base = tempDir(t, "agy-e2e-nongit-");
  const home = path.join(base, "home");
  const pluginDir = path.join(home, ".gemini/config/plugins/agy-orch");
  const configDir = path.join(home, ".config/agy-orch");
  const stateDir = path.join(home, ".local/state/agy-orch");
  const releaseSrc = path.join(base, "release-src");
  const distDir = path.join(base, "dist");

  copyPluginTree(pluginDir);
  setRepoVersion(pluginDir, "0.1.0");
  assert.equal(fs.existsSync(path.join(pluginDir, ".git")), false);

  // Seed user config, state, and installed global skills
  writeFile(path.join(configDir, "config.json"), '{"defaults":{"max_rounds":7}}\n');
  writeFile(path.join(stateDir, "keep-state.txt"), "do-not-touch");
  const agentSkillDir = path.join(home, ".agents/skills/agy-orch");
  const geminiSkillLink = path.join(home, ".gemini/config/skills/agy-orch");
  fs.mkdirSync(path.dirname(agentSkillDir), { recursive: true });
  fs.mkdirSync(path.dirname(geminiSkillLink), { recursive: true });
  fs.cpSync(path.join(pluginDir, "skills/agy-orch"), agentSkillDir, { recursive: true });
  fs.symlinkSync(agentSkillDir, geminiSkillLink);

  // Build real v0.2.0 Release via release-pack.mjs
  copyPluginTree(releaseSrc);
  setRepoVersion(releaseSrc, "0.2.0", {
    changelogBullets: ["Zero-restart GitHub Release hot update in non-git install."],
    appMarker: "release-0.2.0-nongit-web",
    skillMarker: "release-0.2.0-nongit-skill",
  });

  const server = await startLoopbackReleaseServer(t);
  const packed = await packRelease({
    root: releaseSrc,
    outDir: distDir,
    skipWebBuild: true,
    baseUrl: `${server.origin}/releases/download/v0.2.0`,
    releaseUrl: `${server.origin}/releases/tag/v0.2.0`,
  });
  server.setRelease({
    manifest: packed.manifest,
    tarballBuffer: fs.readFileSync(packed.tarballPath),
    tarballFilename: packed.manifest.releaseBundle.filename,
  });

  const port = await getFreePort();
  const env = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    XDG_CONFIG_HOME: path.join(home, ".config"),
    AGY_ORCH_CONFIG_DIR: configDir,
    AGY_ORCH_STATE_DIR: stateDir,
    ANTIGRAVITY_SIDECAR_WEB_PORT: String(port),
    ANTIGRAVITY_SIDECAR_UI_TOKEN: "",
    AGY_ORCH_PANEL_NO_LISTEN: "",
    AGY_ORCH_LOOPBACK_UPDATE_ORIGIN: server.origin,
  };

  const supervisor = spawn(process.execPath, [path.join(pluginDir, "sidecars/agy_orch_panel/main.mjs")], {
    cwd: home,
    env,
    stdio: "ignore",
  });
  t.after(async () => {
    if (supervisor.exitCode === null && supervisor.signalCode === null) {
      const exited = once(supervisor, "exit");
      supervisor.kill("SIGTERM");
      await exited;
    }
  });

  const instanceDir = path.join(stateDir, "panel-instances");
  const getInstance = async () => {
    const entry = fs.existsSync(instanceDir) && fs.readdirSync(instanceDir).find((name) => name.endsWith(".json"));
    return entry ? readJson(path.join(instanceDir, entry)) : undefined;
  };

  const first = await waitFor(getInstance);
  const headers = { Origin: "null", "X-Sidecar-Token": first.token, "Content-Type": "application/json" };

  // 1. Detect Release update via Sidecar API
  const statusRes = await fetch(`http://127.0.0.1:${port}/api/system/update-status?fetch=1`, { headers });
  assert.equal(statusRes.status, 200);
  const statusData = await statusRes.json();
  assert.equal(statusData.updateMode, "release");
  assert.equal(statusData.hasRemoteUpdate, true);
  assert.equal(statusData.release.currentVersion, "0.1.0");
  assert.equal(statusData.release.latestVersion, "0.2.0");
  assert.equal(statusData.release.tag, "v0.2.0");
  assert.equal(statusData.release.compatible, true);
  assert.equal(statusData.git.hasRemoteUpdate, true);

  // 2. Apply one-click Release hot-update over API
  const updRes = await fetch(`http://127.0.0.1:${port}/api/system/hot-update`, {
    method: "POST",
    headers,
    body: "{}",
  });
  assert.equal(updRes.status, 200);
  const updData = await updRes.json();
  assert.equal(updData.ok, true);
  assert.equal(updData.mode, "release");
  assert.equal(updData.previousVersion, "0.1.0");
  assert.equal(updData.newVersion, "0.2.0");
  assert.equal(updData.restarting, true);
  assert.equal(updData.syncedSkills.some((s: { mode: string }) => s.mode === "synced"), true);

  // 3. Verify Blue-Green worker swap on exact same port with supervisor staying alive
  const next = await waitFor(async () => {
    const cur = await getInstance();
    return cur?.bootId !== first.bootId ? cur : undefined;
  });
  assert.equal(supervisor.exitCode, null);
  assert.equal(next.port, port);

  const health = await (await fetch(`http://127.0.0.1:${port}/api/health`)).json();
  assert.equal(health.sidecarVersion, "0.2.0");
  assert.equal(health.bootId, next.bootId);
  assert.notEqual(health.bootId, first.bootId);

  const appJs = await (await fetch(`http://127.0.0.1:${port}/app.js`)).text();
  assert.match(appJs, /release-0\.2\.0-nongit-web/);

  // 4. Verify .agy-orch-release.json, synced skills, and untouched user config/state
  const meta = readJson(path.join(pluginDir, ".agy-orch-release.json"));
  assert.equal(meta.version, "0.2.0");
  assert.equal(meta.tag, "v0.2.0");
  assert.equal(meta.sha256, packed.manifest.releaseBundle.sha256);
  assert.equal(meta.releaseUrl, packed.manifest.releaseUrl);
  assert.ok(Array.isArray(meta.files) && meta.files.includes("plugin.json"));
  assert.match(fs.readFileSync(path.join(geminiSkillLink, "SKILL.md"), "utf8"), /release-0\.2\.0-nongit-skill/);
  assert.deepEqual(readJson(path.join(configDir, "config.json")), { defaults: { max_rounds: 7 } });
  assert.equal(fs.readFileSync(path.join(stateDir, "keep-state.txt"), "utf8"), "do-not-touch");

  // 5. Subsequent check reports up-to-date
  const afterRes = await fetch(`http://127.0.0.1:${port}/api/system/update-status?fetch=1`, { headers });
  const afterData = await afterRes.json();
  assert.equal(afterData.release.currentVersion, "0.2.0");
  assert.equal(afterData.release.hasRemoteUpdate, false);
  assert.equal(afterData.hasRemoteUpdate, false);
});

test("live Sidecar Blue-Green Release hot-update (git symlink install): dirty guard, v0.1.0 -> v0.2.0 -> v0.3.0 consecutive updates, and CLI check", async (t) => {
  const base = tempDir(t, "agy-e2e-git-");
  const home = path.join(base, "home");
  const checkoutDir = path.join(home, ".gemini/antigravity/agy-orch-repo");
  const pluginLink = path.join(home, ".gemini/config/plugins/agy-orch");
  const configDir = path.join(home, ".config/agy-orch");
  const stateDir = path.join(home, ".local/state/agy-orch");
  const releaseSrcV2 = path.join(base, "release-src-v2");
  const releaseSrcV3 = path.join(base, "release-src-v3");
  const distV2 = path.join(base, "dist-v2");
  const distV3 = path.join(base, "dist-v3");

  // Prepare git checkout at v0.1.0 and symlink ~/.gemini/config/plugins/agy-orch -> checkoutDir
  copyPluginTree(checkoutDir);
  setRepoVersion(checkoutDir, "0.1.0");
  const gitEnv = { ...process.env, HOME: home, GIT_CONFIG_NOSYSTEM: "1" };
  execFileSync("git", ["init", "-q", "--initial-branch=main"], { cwd: checkoutDir, env: gitEnv });
  execFileSync("git", ["config", "user.email", "release-test@example.test"], { cwd: checkoutDir, env: gitEnv });
  execFileSync("git", ["config", "user.name", "Release Test"], { cwd: checkoutDir, env: gitEnv });
  execFileSync("git", ["add", "."], { cwd: checkoutDir, env: gitEnv });
  execFileSync("git", ["commit", "-q", "-m", "v0.1.0"], { cwd: checkoutDir, env: gitEnv });

  fs.mkdirSync(path.dirname(pluginLink), { recursive: true });
  fs.symlinkSync(checkoutDir, pluginLink);
  writeFile(path.join(home, ".gemini/config/agy-orch-install.json"), JSON.stringify({
    source: checkoutDir,
    managed: true,
    mode: "link",
  }));

  // Seed separate copied global skill directory to confirm skill sync
  const skillCopyDir = path.join(home, ".gemini/antigravity/skills/agy-orch");
  fs.mkdirSync(path.dirname(skillCopyDir), { recursive: true });
  fs.cpSync(path.join(checkoutDir, "skills/agy-orch"), skillCopyDir, { recursive: true });

  const server = await startLoopbackReleaseServer(t);

  // Build v0.2.0 and v0.3.0 Release bundles
  copyPluginTree(releaseSrcV2);
  setRepoVersion(releaseSrcV2, "0.2.0", {
    changelogBullets: ["Git symlink release v0.2.0."],
    appMarker: "release-0.2.0-git-web",
    skillMarker: "release-0.2.0-git-skill",
    extraFiles: { "skills/agy-orch/references/v2-temp.md": "temporary in v2\n" },
  });
  const packedV2 = await packRelease({
    root: releaseSrcV2,
    outDir: distV2,
    skipWebBuild: true,
    baseUrl: `${server.origin}/releases/download/v0.2.0`,
    releaseUrl: `${server.origin}/releases/tag/v0.2.0`,
  });

  copyPluginTree(releaseSrcV3);
  setRepoVersion(releaseSrcV3, "0.3.0", {
    changelogBullets: ["Consecutive release v0.3.0."],
    appMarker: "release-0.3.0-git-web",
    skillMarker: "release-0.3.0-git-skill",
    extraFiles: { "skills/agy-orch/references/v3-added.md": "added in v3\n" },
  });
  const packedV3 = await packRelease({
    root: releaseSrcV3,
    outDir: distV3,
    skipWebBuild: true,
    baseUrl: `${server.origin}/releases/download/v0.3.0`,
    releaseUrl: `${server.origin}/releases/tag/v0.3.0`,
  });

  server.setRelease({
    manifest: packedV2.manifest,
    tarballBuffer: fs.readFileSync(packedV2.tarballPath),
    tarballFilename: packedV2.manifest.releaseBundle.filename,
  });

  const port = await getFreePort();
  const env = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    XDG_CONFIG_HOME: path.join(home, ".config"),
    AGY_ORCH_CONFIG_DIR: configDir,
    AGY_ORCH_STATE_DIR: stateDir,
    GIT_CONFIG_NOSYSTEM: "1",
    ANTIGRAVITY_SIDECAR_WEB_PORT: String(port),
    ANTIGRAVITY_SIDECAR_UI_TOKEN: "",
    AGY_ORCH_PANEL_NO_LISTEN: "",
    AGY_ORCH_LOOPBACK_UPDATE_ORIGIN: server.origin,
  };

  // Verify CLI `install.mjs upgrade --check` sees Release v0.2.0
  const { stdout: cliCheckOut } = await exec(process.execPath, [INSTALLER, "upgrade", "--check", "--dir", checkoutDir], {
    env,
    timeout: 15_000,
  });
  const cliCheck = JSON.parse(cliCheckOut);
  assert.equal(cliCheck.ok, true);
  assert.equal(cliCheck.mode, "release");
  assert.equal(cliCheck.release.hasRemoteUpdate, true);
  assert.equal(cliCheck.release.latestVersion, "0.2.0");

  // Launch supervised main.mjs through the symlinked plugin path
  const supervisor = spawn(process.execPath, [path.join(pluginLink, "sidecars/agy_orch_panel/main.mjs")], {
    cwd: home,
    env,
    stdio: "ignore",
  });
  t.after(async () => {
    if (supervisor.exitCode === null && supervisor.signalCode === null) {
      const exited = once(supervisor, "exit");
      supervisor.kill("SIGTERM");
      await exited;
    }
  });

  const instanceDir = path.join(stateDir, "panel-instances");
  const getInstance = async () => {
    const entry = fs.existsSync(instanceDir) && fs.readdirSync(instanceDir).find((name) => name.endsWith(".json"));
    return entry ? readJson(path.join(instanceDir, entry)) : undefined;
  };

  const first = await waitFor(getInstance);
  const headers = { Origin: "null", "X-Sidecar-Token": first.token, "Content-Type": "application/json" };

  // 1. Dirty worktree must block Release hot-update with 409 DIRTY_WORKTREE
  writeFile(path.join(checkoutDir, "local-uncommitted.txt"), "work in progress\n");
  const dirtyRes = await fetch(`http://127.0.0.1:${port}/api/system/hot-update`, {
    method: "POST",
    headers,
    body: "{}",
  });
  assert.equal(dirtyRes.status, 409);
  const dirtyBody = await dirtyRes.json();
  assert.equal(dirtyBody.code, "DIRTY_WORKTREE");
  fs.unlinkSync(path.join(checkoutDir, "local-uncommitted.txt"));

  // 2. Clean git symlink install upgrades v0.1.0 -> v0.2.0 via Release
  const updV2Res = await fetch(`http://127.0.0.1:${port}/api/system/hot-update`, {
    method: "POST",
    headers,
    body: "{}",
  });
  assert.equal(updV2Res.status, 200);
  const updV2 = await updV2Res.json();
  assert.equal(updV2.previousVersion, "0.1.0");
  assert.equal(updV2.newVersion, "0.2.0");
  assert.equal(updV2.restarting, true);

  const afterV2 = await waitFor(async () => {
    const cur = await getInstance();
    return cur?.bootId !== first.bootId ? cur : undefined;
  });
  assert.equal(supervisor.exitCode, null);
  assert.equal(afterV2.port, port);
  const healthV2 = await (await fetch(`http://127.0.0.1:${port}/api/health`)).json();
  assert.equal(healthV2.sidecarVersion, "0.2.0");
  assert.ok(fs.existsSync(path.join(checkoutDir, ".git")));
  assert.ok(fs.existsSync(path.join(checkoutDir, "skills/agy-orch/references/v2-temp.md")));
  assert.match(fs.readFileSync(path.join(skillCopyDir, "SKILL.md"), "utf8"), /release-0\.2\.0-git-skill/);

  // 3. Consecutive Release upgrade v0.2.0 -> v0.3.0 on the SAME git symlink install works without false DIRTY_WORKTREE
  server.setRelease({
    manifest: packedV3.manifest,
    tarballBuffer: fs.readFileSync(packedV3.tarballPath),
    tarballFilename: packedV3.manifest.releaseBundle.filename,
  });

  const statusV3 = await (await fetch(`http://127.0.0.1:${port}/api/system/update-status?fetch=1`, { headers })).json();
  assert.equal(statusV3.git.isGitRepo, true);
  assert.equal(statusV3.git.dirty, false);
  assert.equal(statusV3.release.currentVersion, "0.2.0");
  assert.equal(statusV3.release.latestVersion, "0.3.0");
  assert.equal(statusV3.release.hasRemoteUpdate, true);

  const updV3Res = await fetch(`http://127.0.0.1:${port}/api/system/hot-update`, {
    method: "POST",
    headers,
    body: "{}",
  });
  assert.equal(updV3Res.status, 200);
  const updV3 = await updV3Res.json();
  assert.equal(updV3.previousVersion, "0.2.0");
  assert.equal(updV3.newVersion, "0.3.0");
  assert.equal(updV3.restarting, true);

  const afterV3 = await waitFor(async () => {
    const cur = await getInstance();
    return cur?.bootId !== afterV2.bootId ? cur : undefined;
  });
  assert.equal(supervisor.exitCode, null);
  assert.equal(afterV3.port, port);

  const healthV3 = await (await fetch(`http://127.0.0.1:${port}/api/health`)).json();
  assert.equal(healthV3.sidecarVersion, "0.3.0");
  assert.notEqual(healthV3.bootId, afterV2.bootId);
  assert.equal(fs.existsSync(path.join(checkoutDir, "skills/agy-orch/references/v2-temp.md")), false);
  assert.equal(fs.existsSync(path.join(checkoutDir, "skills/agy-orch/references/v3-added.md")), true);
  assert.match(fs.readFileSync(path.join(skillCopyDir, "SKILL.md"), "utf8"), /release-0\.3\.0-git-skill/);
});

test("release API fallback handles HTTP 503 and preserves/enforces minNodeVersion via notes and extracted package.json", async (t) => {
  const base = tempDir(t, "agy-api-fallback-");
  const installedDir = path.join(base, "installed");
  const releaseSrc = path.join(base, "release-src");
  const distDir = path.join(base, "dist");

  copyPluginTree(installedDir);
  setRepoVersion(installedDir, "0.1.0");
  copyPluginTree(releaseSrc);
  setRepoVersion(releaseSrc, "0.2.0", { changelogBullets: ["Requires newer Node."] });
  // Declare engines.node >=24.0.0 in the release bundle
  const relPkg = readJson(path.join(releaseSrc, "package.json"));
  relPkg.engines = { ...(relPkg.engines || {}), node: ">=24.0.0" };
  writeFile(path.join(releaseSrc, "package.json"), `${JSON.stringify(relPkg, null, 2)}\n`);

  const server = await startLoopbackReleaseServer(t);
  const notesPath = path.join(distDir, "RELEASE_NOTES.md");
  const packed = await packRelease({
    root: releaseSrc,
    outDir: distDir,
    skipWebBuild: true,
    baseUrl: `${server.origin}/releases/download/v0.2.0`,
    releaseUrl: `${server.origin}/releases/tag/v0.2.0`,
    notesOut: notesPath,
  });
  const tarBuf = fs.readFileSync(packed.tarballPath);
  const shaSumsText = fs.readFileSync(packed.shaSumsPath, "utf8");
  const notesBody = fs.readFileSync(notesPath, "utf8");
  const manifestUrl = `${server.origin}/releases/latest/download/latest.json`;

  // 1. latest.json returns 503 -> falls back to GitHub Releases API and preserves minNodeVersion from release notes
  server.setRelease({
    manifest: null,
    manifestStatus: 503,
    tarballBuffer: tarBuf,
    tarballFilename: packed.manifest.releaseBundle.filename,
    shaSumsText,
    apiPayload: {
      tag_name: "v0.2.0",
      html_url: `${server.origin}/releases/tag/v0.2.0`,
      published_at: "2026-12-11T00:00:00Z",
      body: notesBody,
      assets: [
        {
          name: packed.manifest.releaseBundle.filename,
          size: tarBuf.byteLength,
          browser_download_url: packed.manifest.releaseBundle.url,
        },
        {
          name: "SHA256SUMS.txt",
          browser_download_url: `${server.origin}/releases/download/v0.2.0/SHA256SUMS.txt`,
        },
      ],
    },
  });

  const statusOn22 = await inspectReleaseUpdateStatus(installedDir, {
    fetchRemote: true,
    manifestUrl,
    nodeVersion: "v22.18.0",
  });
  assert.equal(statusOn22.source, "github-api");
  assert.equal(statusOn22.hasRemoteUpdate, true);
  assert.equal(statusOn22.minNodeVersion, "24.0.0");
  assert.equal(statusOn22.compatible, false);
  assert.match(statusOn22.incompatReason || "", /24\.0\.0/);

  const statusOn24 = await inspectReleaseUpdateStatus(installedDir, {
    fetchRemote: true,
    manifestUrl,
    nodeVersion: "v24.0.0",
  });
  assert.equal(statusOn24.source, "github-api");
  assert.equal(statusOn24.compatible, true);

  // 2. Even if GitHub API release body omits Node requirement entirely, applyReleaseHotUpdate
  // inspects extracted package.json engines.node BEFORE modifying installed files.
  server.setRelease({
    manifest: null,
    manifestStatus: 404,
    tarballBuffer: tarBuf,
    tarballFilename: packed.manifest.releaseBundle.filename,
    shaSumsText,
    apiPayload: {
      tag_name: "v0.2.0",
      html_url: `${server.origin}/releases/tag/v0.2.0`,
      published_at: "2026-12-11T00:00:00Z",
      body: "- Minimal notes without version info",
      assets: [
        {
          name: packed.manifest.releaseBundle.filename,
          size: tarBuf.byteLength,
          browser_download_url: packed.manifest.releaseBundle.url,
        },
        {
          name: "SHA256SUMS.txt",
          browser_download_url: `${server.origin}/releases/download/v0.2.0/SHA256SUMS.txt`,
        },
      ],
    },
  });
  await assert.rejects(
    () => applyReleaseHotUpdate(installedDir, { manifestUrl, nodeVersion: "v22.18.0" }),
    (err: { code?: string }) => err.code === "INCOMPATIBLE_RUNTIME",
  );
  assert.equal(readJson(path.join(installedDir, "plugin.json")).version, "0.1.0");
});

test("git archive-overlay preserves cumulative removedFiles across consecutive upgrades without false DIRTY_WORKTREE", async (t) => {
  const base = tempDir(t, "agy-cumul-removed-");
  const checkoutDir = path.join(base, "repo");
  const home = path.join(base, "home");
  fs.mkdirSync(home, { recursive: true });

  // Git checkout at v0.1.0 tracking legacy-tracked.md
  copyPluginTree(checkoutDir);
  setRepoVersion(checkoutDir, "0.1.0", {
    extraFiles: { "skills/agy-orch/references/legacy-tracked.md": "tracked at v0.1.0\n" },
  });
  const gitEnv = { ...process.env, HOME: home, GIT_CONFIG_NOSYSTEM: "1" };
  execFileSync("git", ["init", "-q", "--initial-branch=main"], { cwd: checkoutDir, env: gitEnv });
  execFileSync("git", ["config", "user.email", "release-test@example.test"], { cwd: checkoutDir, env: gitEnv });
  execFileSync("git", ["config", "user.name", "Release Test"], { cwd: checkoutDir, env: gitEnv });
  execFileSync("git", ["add", "."], { cwd: checkoutDir, env: gitEnv });
  execFileSync("git", ["commit", "-q", "-m", "v0.1.0"], { cwd: checkoutDir, env: gitEnv });

  const server = await startLoopbackReleaseServer(t);
  const manifestUrl = `${server.origin}/releases/latest/download/latest.json`;

  async function buildAndServe(version: string, includeLegacy: boolean) {
    const src = path.join(base, `src-${version}`);
    const dist = path.join(base, `dist-${version}`);
    copyPluginTree(src);
    setRepoVersion(src, version, {
      extraFiles: includeLegacy ? { "skills/agy-orch/references/legacy-tracked.md": `legacy in ${version}\n` } : {},
    });
    const packed = await packRelease({
      root: src,
      outDir: dist,
      skipWebBuild: true,
      baseUrl: `${server.origin}/releases/download/v${version}`,
      releaseUrl: `${server.origin}/releases/tag/v${version}`,
    });
    server.setRelease({
      manifest: packed.manifest,
      tarballBuffer: fs.readFileSync(packed.tarballPath),
      tarballFilename: packed.manifest.releaseBundle.filename,
    });
  }

  // v0.1.0 -> v0.2.0 (legacy-tracked.md still present)
  await buildAndServe("0.2.0", true);
  await applyReleaseHotUpdate(checkoutDir, { manifestUrl });
  assert.equal((await inspectGitUpdateStatus(checkoutDir)).dirty, false);

  // v0.2.0 -> v0.3.0 (legacy-tracked.md deleted in v0.3.0)
  await buildAndServe("0.3.0", false);
  await applyReleaseHotUpdate(checkoutDir, { manifestUrl });
  assert.equal(fs.existsSync(path.join(checkoutDir, "skills/agy-orch/references/legacy-tracked.md")), false);
  assert.equal((await inspectGitUpdateStatus(checkoutDir)).dirty, false);

  // v0.3.0 -> v0.4.0 (legacy-tracked.md stays absent in v0.4.0)
  await buildAndServe("0.4.0", false);
  await applyReleaseHotUpdate(checkoutDir, { manifestUrl });
  assert.equal((await inspectGitUpdateStatus(checkoutDir)).dirty, false);

  // v0.4.0 -> v0.5.0 MUST succeed without false DIRTY_WORKTREE!
  await buildAndServe("0.5.0", false);
  const resV5 = await applyReleaseHotUpdate(checkoutDir, { manifestUrl });
  assert.equal(resV5.newVersion, "0.5.0");
  assert.equal((await inspectGitUpdateStatus(checkoutDir)).dirty, false);
});

test("live Sidecar hot-update rolls back cleanly on broken replacement worker or skill sync failure and stays retryable", async (t) => {
  const base = tempDir(t, "agy-rollback-live-");
  const home = path.join(base, "home");
  const pluginDir = path.join(home, ".gemini/config/plugins/agy-orch");
  const configDir = path.join(home, ".config/agy-orch");
  const stateDir = path.join(home, ".local/state/agy-orch");
  const skillCopyDir = path.join(home, ".agents/skills/agy-orch");

  copyPluginTree(pluginDir);
  setRepoVersion(pluginDir, "0.1.0", { skillMarker: "orig-skill-0.1.0" });
  fs.mkdirSync(path.dirname(skillCopyDir), { recursive: true });
  fs.cpSync(path.join(pluginDir, "skills/agy-orch"), skillCopyDir, { recursive: true });

  const server = await startLoopbackReleaseServer(t);

  // Build broken v0.2.0 bundle (valid SHA-256, but worker.mjs throws immediately on boot)
  const brokenSrc = path.join(base, "broken-src");
  const brokenDist = path.join(base, "broken-dist");
  copyPluginTree(brokenSrc);
  setRepoVersion(brokenSrc, "0.2.0", { skillMarker: "broken-skill-0.2.0" });
  writeFile(path.join(brokenSrc, "sidecars/agy_orch_panel/worker.mjs"), 'throw new Error("simulated broken worker boot");\n');
  const brokenPacked = await packRelease({
    root: brokenSrc,
    outDir: brokenDist,
    skipWebBuild: true,
    baseUrl: `${server.origin}/releases/download/v0.2.0`,
    releaseUrl: `${server.origin}/releases/tag/v0.2.0`,
  });

  // Build valid v0.2.0 bundle for subsequent retry
  const goodSrc = path.join(base, "good-src");
  const goodDist = path.join(base, "good-dist");
  copyPluginTree(goodSrc);
  setRepoVersion(goodSrc, "0.2.0", { appMarker: "good-0.2.0-web", skillMarker: "good-skill-0.2.0" });
  const goodPacked = await packRelease({
    root: goodSrc,
    outDir: goodDist,
    skipWebBuild: true,
    baseUrl: `${server.origin}/releases/download/v0.2.0`,
    releaseUrl: `${server.origin}/releases/tag/v0.2.0`,
  });

  const port = await getFreePort();
  const env = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    XDG_CONFIG_HOME: path.join(home, ".config"),
    AGY_ORCH_CONFIG_DIR: configDir,
    AGY_ORCH_STATE_DIR: stateDir,
    ANTIGRAVITY_SIDECAR_WEB_PORT: String(port),
    ANTIGRAVITY_SIDECAR_UI_TOKEN: "",
    AGY_ORCH_PANEL_NO_LISTEN: "",
    AGY_ORCH_LOOPBACK_UPDATE_ORIGIN: server.origin,
  };

  const supervisor = spawn(process.execPath, [path.join(pluginDir, "sidecars/agy_orch_panel/main.mjs")], {
    cwd: home,
    env,
    stdio: "ignore",
  });
  t.after(async () => {
    if (supervisor.exitCode === null && supervisor.signalCode === null) {
      const exited = once(supervisor, "exit");
      supervisor.kill("SIGTERM");
      await exited;
    }
  });

  const instanceDir = path.join(stateDir, "panel-instances");
  const getInstance = async () => {
    const entry = fs.existsSync(instanceDir) && fs.readdirSync(instanceDir).find((name) => name.endsWith(".json"));
    return entry ? readJson(path.join(instanceDir, entry)) : undefined;
  };

  const first = await waitFor(getInstance);
  const headers = { Origin: "null", "X-Sidecar-Token": first.token, "Content-Type": "application/json" };

  // 1. Broken worker bundle MUST fail with 502 HOT_RELOAD_FAILED, roll back disk + skills, and stay retryable
  server.setRelease({
    manifest: brokenPacked.manifest,
    tarballBuffer: fs.readFileSync(brokenPacked.tarballPath),
    tarballFilename: brokenPacked.manifest.releaseBundle.filename,
  });
  const badRes = await fetch(`http://127.0.0.1:${port}/api/system/hot-update`, {
    method: "POST",
    headers,
    body: "{}",
  });
  assert.equal(badRes.status, 502);
  const badData = await badRes.json();
  assert.equal(badData.code, "HOT_RELOAD_FAILED");
  assert.equal(badData.rolledBack, true);
  assert.equal(readJson(path.join(pluginDir, "plugin.json")).version, "0.1.0");
  assert.match(fs.readFileSync(path.join(skillCopyDir, "SKILL.md"), "utf8"), /orig-skill-0\.1\.0/);
  assert.doesNotMatch(fs.readFileSync(path.join(skillCopyDir, "SKILL.md"), "utf8"), /broken-skill-0\.2\.0/);
  const healthAfterBad = await (await fetch(`http://127.0.0.1:${port}/api/health`)).json();
  assert.equal(healthAfterBad.bootId, first.bootId);
  assert.equal(healthAfterBad.sidecarVersion, "0.1.0");

  // 2. Skill sync failure MUST fail with 500 SKILL_SYNC_FAILED, roll back disk, and NOT let watchTimer swap to 0.2.0
  server.setRelease({
    manifest: goodPacked.manifest,
    tarballBuffer: fs.readFileSync(goodPacked.tarballPath),
    tarballFilename: goodPacked.manifest.releaseBundle.filename,
  });
  if (typeof process.getuid === "function" && process.getuid() !== 0) {
    fs.chmodSync(skillCopyDir, 0o555);
    try {
      const skillFailRes = await fetch(`http://127.0.0.1:${port}/api/system/hot-update`, {
        method: "POST",
        headers,
        body: "{}",
      });
      assert.equal(skillFailRes.status, 500);
      const skillFailData = await skillFailRes.json();
      assert.equal(skillFailData.code, "SKILL_SYNC_FAILED");
      assert.equal(skillFailData.rolledBack, true);
      assert.equal(readJson(path.join(pluginDir, "plugin.json")).version, "0.1.0");
    } finally {
      fs.chmodSync(skillCopyDir, 0o755);
    }
    const healthAfterSkillFail = await (await fetch(`http://127.0.0.1:${port}/api/health`)).json();
    assert.equal(healthAfterSkillFail.bootId, first.bootId);
    assert.equal(healthAfterSkillFail.sidecarVersion, "0.1.0");
  }

  // 3. Retry with good v0.2.0 bundle MUST succeed (never stuck in 409 ACTIVE_WORK_IN_PROGRESS)
  const retryRes = await fetch(`http://127.0.0.1:${port}/api/system/hot-update`, {
    method: "POST",
    headers,
    body: "{}",
  });
  assert.equal(retryRes.status, 200);
  const retryData = await retryRes.json();
  assert.equal(retryData.ok, true);
  assert.equal(retryData.newVersion, "0.2.0");
  assert.equal(retryData.restarting, true);

  const swapped = await waitFor(async () => {
    const cur = await getInstance();
    return cur?.bootId !== first.bootId ? cur : undefined;
  });
  assert.equal(supervisor.exitCode, null);
  assert.equal(swapped.port, port);
  const healthFinal = await (await fetch(`http://127.0.0.1:${port}/api/health`)).json();
  assert.equal(healthFinal.sidecarVersion, "0.2.0");
  assert.match(fs.readFileSync(path.join(skillCopyDir, "SKILL.md"), "utf8"), /good-skill-0\.2\.0/);
});

test("draining worker rejects new work (turns/threads/runs) with 503 SIDECAR_RELOADING during reload window", async (t) => {
  let resolveSwap!: (res: { ok: boolean; requestId: string; error?: string }) => void;
  let markSwapStarted!: () => void;
  const swapStarted = new Promise<void>((resolve) => {
    markSwapStarted = resolve;
  });

  const panel = createPanelServer({
    port: 0,
    isStandalone: true,
    onHotReload: () => {},
    reloadCoordinator: {
      swap: async () => {
        markSwapStarted();
        return await new Promise((resolve) => {
          resolveSwap = resolve;
        });
      },
      retireDone: () => {},
      syncWatchedSignature: () => {},
    },
  });
  const port = await panel.listen();
  t.after(() => panel.close());

  const base = `http://127.0.0.1:${port}`;
  const headers = { "X-Sidecar-Token": panel.token, "Content-Type": "application/json" };

  // Start hot-reload; worker enters draining/retiring state while replacement worker is booting
  const reloadPromise = fetch(`${base}/api/system/hot-reload`, {
    method: "POST",
    headers,
    body: "{}",
  });
  await swapStarted;

  const [turnRes, threadRes, runRes] = await Promise.all([
    fetch(`${base}/api/codex/threads/t-1/turns`, {
      method: "POST",
      headers,
      body: JSON.stringify({ text: "hello during reload" }),
    }),
    fetch(`${base}/api/codex/threads`, {
      method: "POST",
      headers,
      body: JSON.stringify({ cwd: process.cwd() }),
    }),
    fetch(`${base}/api/runs/start`, {
      method: "POST",
      headers,
      body: JSON.stringify({ command: "dispatch", prompt: "test during reload", cwd: process.cwd() }),
    }),
  ]);

  assert.equal(turnRes.status, 503);
  assert.equal((await turnRes.json()).code, "SIDECAR_RELOADING");
  assert.equal(threadRes.status, 503);
  assert.equal((await threadRes.json()).code, "SIDECAR_RELOADING");
  assert.equal(runRes.status, 503);
  assert.equal((await runRes.json()).code, "SIDECAR_RELOADING");

  // Simulate replacement boot failure -> hot-reload returns 502 and worker clears retiring state cleanly
  resolveSwap({ ok: false, requestId: "req-1", error: "simulated boot failure" });
  const reloadRes = await reloadPromise;
  assert.equal(reloadRes.status, 502);
  assert.equal((await reloadRes.json()).code, "HOT_RELOAD_FAILED");

  const health = await (await fetch(`${base}/api/health`)).json();
  assert.equal(health.reloading, false);
});

test("live Sidecar hot-update rolls back completely when new worker exits right after ready or skill subdir is partially read-only", async (t) => {
  const base = tempDir(t, "agy-postready-partialskill-");
  const home = path.join(base, "home");
  const pluginDir = path.join(home, ".gemini/config/plugins/agy-orch");
  const configDir = path.join(home, ".config/agy-orch");
  const stateDir = path.join(home, ".local/state/agy-orch");
  const skillCopyDir = path.join(home, ".agents/skills/agy-orch");

  copyPluginTree(pluginDir);
  setRepoVersion(pluginDir, "0.2.0", { skillMarker: "orig-skill-0.2.0" });
  fs.mkdirSync(path.dirname(skillCopyDir), { recursive: true });
  fs.cpSync(path.join(pluginDir, "skills/agy-orch"), skillCopyDir, { recursive: true });

  const server = await startLoopbackReleaseServer(t);

  // 1. Build v0.2.1 bundle whose worker emits `ready` and IMMEDIATELY exits before serving traffic
  const crashAfterReadySrc = path.join(base, "crash-after-ready-src");
  const crashAfterReadyDist = path.join(base, "crash-after-ready-dist");
  copyPluginTree(crashAfterReadySrc);
  setRepoVersion(crashAfterReadySrc, "0.2.1", { skillMarker: "crash-after-ready-0.2.1" });
  writeFile(
    path.join(crashAfterReadySrc, "sidecars/agy_orch_panel/worker.mjs"),
    [
      'import http from "node:http";',
      'const server = http.createServer((_req, res) => { res.writeHead(200); res.end("{}"); });',
      'server.listen(0, "127.0.0.1", () => {',
      '  const addr = server.address();',
      '  process.send?.({ type: "ready", port: addr.port, bootId: "crash-boot", pid: process.pid });',
      '  process.exit(1);',
      '});',
      "",
    ].join("\n"),
  );
  const crashPacked = await packRelease({
    root: crashAfterReadySrc,
    outDir: crashAfterReadyDist,
    skipWebBuild: true,
    baseUrl: `${server.origin}/releases/download/v0.2.1`,
    releaseUrl: `${server.origin}/releases/tag/v0.2.1`,
  });

  // 2. Build valid v0.2.1 bundle for partial skill-dir read-only rollback test & final retry
  const goodSrc = path.join(base, "good-0.2.1-src");
  const goodDist = path.join(base, "good-0.2.1-dist");
  copyPluginTree(goodSrc);
  setRepoVersion(goodSrc, "0.2.1", { appMarker: "good-0.2.1-web", skillMarker: "good-skill-0.2.1" });
  const goodPacked = await packRelease({
    root: goodSrc,
    outDir: goodDist,
    skipWebBuild: true,
    baseUrl: `${server.origin}/releases/download/v0.2.1`,
    releaseUrl: `${server.origin}/releases/tag/v0.2.1`,
  });

  const port = await getFreePort();
  const env = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    XDG_CONFIG_HOME: path.join(home, ".config"),
    AGY_ORCH_CONFIG_DIR: configDir,
    AGY_ORCH_STATE_DIR: stateDir,
    ANTIGRAVITY_SIDECAR_WEB_PORT: String(port),
    ANTIGRAVITY_SIDECAR_UI_TOKEN: "",
    AGY_ORCH_PANEL_NO_LISTEN: "",
    AGY_ORCH_LOOPBACK_UPDATE_ORIGIN: server.origin,
  };

  const supervisor = spawn(process.execPath, [path.join(pluginDir, "sidecars/agy_orch_panel/main.mjs")], {
    cwd: home,
    env,
    stdio: "ignore",
  });
  t.after(async () => {
    if (supervisor.exitCode === null && supervisor.signalCode === null) {
      const exited = once(supervisor, "exit");
      supervisor.kill("SIGTERM");
      await exited;
    }
  });

  const instanceDir = path.join(stateDir, "panel-instances");
  const getInstance = async () => {
    const entry = fs.existsSync(instanceDir) && fs.readdirSync(instanceDir).find((name) => name.endsWith(".json"));
    return entry ? readJson(path.join(instanceDir, entry)) : undefined;
  };

  const first = await waitFor(getInstance);
  const headers = { Origin: "null", "X-Sidecar-Token": first.token, "Content-Type": "application/json" };

  // Case A: worker exits immediately after sending `ready` -> MUST fail with 502 and roll back disk + skills
  server.setRelease({
    manifest: crashPacked.manifest,
    tarballBuffer: fs.readFileSync(crashPacked.tarballPath),
    tarballFilename: crashPacked.manifest.releaseBundle.filename,
  });
  const crashRes = await fetch(`http://127.0.0.1:${port}/api/system/hot-update`, {
    method: "POST",
    headers,
    body: "{}",
  });
  assert.equal(crashRes.status, 502);
  const crashBody = await crashRes.json();
  assert.equal(crashBody.code, "HOT_RELOAD_FAILED");
  assert.equal(crashBody.rolledBack, true);
  assert.equal(readJson(path.join(pluginDir, "plugin.json")).version, "0.2.0");
  assert.match(fs.readFileSync(path.join(skillCopyDir, "SKILL.md"), "utf8"), /orig-skill-0\.2\.0/);
  assert.doesNotMatch(fs.readFileSync(path.join(skillCopyDir, "SKILL.md"), "utf8"), /crash-after-ready-0\.2\.1/);
  const healthAfterCrash = await (await fetch(`http://127.0.0.1:${port}/api/health`)).json();
  assert.equal(healthAfterCrash.bootId, first.bootId);
  assert.equal(healthAfterCrash.sidecarVersion, "0.2.0");

  // Case B: skill root writable (SKILL.md updated first), but a stale file sits inside a read-only subdir ->
  // unlink fails -> SKILL.md MUST ALSO roll back to 0.2.0 (not stay at 0.2.1!)
  server.setRelease({
    manifest: goodPacked.manifest,
    tarballBuffer: fs.readFileSync(goodPacked.tarballPath),
    tarballFilename: goodPacked.manifest.releaseBundle.filename,
  });
  if (typeof process.getuid === "function" && process.getuid() !== 0) {
    const lockedSubdir = path.join(skillCopyDir, "references/00-locked-old");
    const lockedStale = path.join(lockedSubdir, "stale.md");
    writeFile(lockedStale, "old stale file\n");
    fs.chmodSync(lockedSubdir, 0o555);
    try {
      const partialRes = await fetch(`http://127.0.0.1:${port}/api/system/hot-update`, {
        method: "POST",
        headers,
        body: "{}",
      });
      assert.equal(partialRes.status, 500);
      const partialBody = await partialRes.json();
      assert.equal(partialBody.code, "SKILL_SYNC_FAILED");
      assert.equal(partialBody.rolledBack, true);
      assert.equal(readJson(path.join(pluginDir, "plugin.json")).version, "0.2.0");
      const skillMdAfter = fs.readFileSync(path.join(skillCopyDir, "SKILL.md"), "utf8");
      assert.match(skillMdAfter, /orig-skill-0\.2\.0/, "SKILL.md must be restored even when another subdir is read-only");
      assert.doesNotMatch(skillMdAfter, /good-skill-0\.2\.1/);
      assert.equal(fs.existsSync(lockedStale), true);
    } finally {
      fs.chmodSync(lockedSubdir, 0o755);
      fs.rmSync(lockedSubdir, { recursive: true, force: true });
    }
  }

  // Case C: retry after restoring permissions succeeds immediately and live /api/health already reflects 0.2.1
  const okRes = await fetch(`http://127.0.0.1:${port}/api/system/hot-update`, {
    method: "POST",
    headers,
    body: "{}",
  });
  assert.equal(okRes.status, 200);
  const okBody = await okRes.json();
  assert.equal(okBody.ok, true);
  assert.equal(okBody.swapped, true);
  assert.equal(okBody.newVersion, "0.2.1");
  const healthFinal = await (await fetch(`http://127.0.0.1:${port}/api/health`)).json();
  assert.equal(healthFinal.sidecarVersion, "0.2.1");
  assert.equal(healthFinal.bootId, okBody.nextBootId);
  assert.notEqual(healthFinal.bootId, first.bootId);
});

test("forced git hot-update with local edits rolls back broken upstream commit while preserving user edits", async (t) => {
  const base = tempDir(t, "agy-dirty-force-git-");
  const home = path.join(base, "home");
  const upstreamDir = path.join(base, "upstream.git");
  const workDir = path.join(base, "work");
  const checkoutDir = path.join(home, ".gemini/antigravity/agy-orch-repo");
  const configDir = path.join(home, ".config/agy-orch");
  const stateDir = path.join(home, ".local/state/agy-orch");
  const gitEnv = { ...process.env, HOME: home, GIT_CONFIG_NOSYSTEM: "1" };

  // Seed bare upstream with v0.2.0 (including a sparse-excluded doc and on Linux a non-UTF-8 filename)
  copyPluginTree(workDir);
  setRepoVersion(workDir, "0.2.0");
  writeFile(path.join(workDir, "docs/RELEASE-VERSIONING.md"), "# Versioning v0.2.0\n");
  const isLinux = process.platform === "linux";
  const workDirBuf = Buffer.from(workDir);
  const checkoutDirBuf = Buffer.from(checkoutDir);
  const nonUtfModRel = Buffer.from([0x62, 0x61, 0x64, 0xff, 0x2e, 0x74, 0x78, 0x74]); // bad\xff.txt
  const nonUtfAddRel = Buffer.from([0x6e, 0x65, 0x77, 0xfe, 0x2e, 0x74, 0x78, 0x74]); // new\xfe.txt
  const joinBufPath = (baseBuf: Buffer, relBuf: Buffer) => Buffer.concat([baseBuf, Buffer.from("/"), relBuf]);
  if (isLinux) {
    fs.writeFileSync(joinBufPath(workDirBuf, nonUtfModRel), "non-utf8 v0.2.0\n");
  }
  execFileSync("git", ["init", "-q", "--bare", upstreamDir], { env: gitEnv });
  execFileSync("git", ["init", "-q", "--initial-branch=main"], { cwd: workDir, env: gitEnv });
  execFileSync("git", ["config", "user.email", "release-test@example.test"], { cwd: workDir, env: gitEnv });
  execFileSync("git", ["config", "user.name", "Release Test"], { cwd: workDir, env: gitEnv });
  execFileSync("git", ["add", "-A"], { cwd: workDir, env: gitEnv });
  execFileSync("git", ["commit", "-q", "-m", "v0.2.0"], { cwd: workDir, env: gitEnv });
  execFileSync("git", ["remote", "add", "origin", upstreamDir], { cwd: workDir, env: gitEnv });
  execFileSync("git", ["push", "-q", "-u", "origin", "main"], { cwd: workDir, env: gitEnv });
  const goodHead = execFileSync("git", ["rev-parse", "HEAD"], { cwd: workDir, env: gitEnv, encoding: "utf8" }).trim();

  // Clone installed checkout at v0.2.0, enable sparse-checkout excluding /docs/, and stage edits that MATCH the upcoming upstream bad commit:
  // - README.md: staged version matches upstream, PLUS an extra unstaged worktree edit on top (MM)
  // - LICENSE: staged version matches upstream exactly (M )
  fs.mkdirSync(path.dirname(checkoutDir), { recursive: true });
  execFileSync("git", ["clone", "-q", "--branch", "main", upstreamDir, checkoutDir], { env: gitEnv });
  execFileSync("git", ["sparse-checkout", "set", "--no-cone", "/*", "!/docs/"], { cwd: checkoutDir, env: gitEnv });
  assert.equal(fs.existsSync(path.join(checkoutDir, "docs/RELEASE-VERSIONING.md")), false);
  const origReadme = fs.readFileSync(path.join(checkoutDir, "README.md"), "utf8");
  const stagedReadme = `${origReadme}\n<!-- shared staged note -->\n`;
  const worktreeReadme = `${stagedReadme}<!-- extra unstaged note -->\n`;
  writeFile(path.join(checkoutDir, "README.md"), stagedReadme);
  execFileSync("git", ["add", "README.md"], { cwd: checkoutDir, env: gitEnv });
  writeFile(path.join(checkoutDir, "README.md"), worktreeReadme);

  const origLicense = fs.readFileSync(path.join(checkoutDir, "LICENSE"), "utf8");
  const stagedLicense = `${origLicense}\n# identical to upstream\n`;
  writeFile(path.join(checkoutDir, "LICENSE"), stagedLicense);
  execFileSync("git", ["add", "LICENSE"], { cwd: checkoutDir, env: gitEnv });

  // Also test staged deletion replaced by a directory containing an untracked file, AND git add -N intent-to-add
  execFileSync("git", ["rm", "-q", "README.zh-CN.md"], { cwd: checkoutDir, env: gitEnv });
  writeFile(path.join(checkoutDir, "README.zh-CN.md", "keep.txt"), "precious untracked file\n");
  writeFile(path.join(checkoutDir, "intent-added.txt"), "intent to add content\n");
  execFileSync("git", ["add", "-N", "intent-added.txt"], { cwd: checkoutDir, env: gitEnv });

  writeFile(path.join(checkoutDir, "untracked-note.txt"), "keep untracked\n");
  const statusBefore = execFileSync("git", ["status", "--porcelain"], {
    cwd: checkoutDir,
    env: gitEnv,
    encoding: "utf8",
  });
  const cachedDiffBefore = execFileSync("git", ["diff", "--cached"], {
    cwd: checkoutDir,
    env: gitEnv,
    encoding: "utf8",
  });
  const wtDiffBefore = execFileSync("git", ["diff"], {
    cwd: checkoutDir,
    env: gitEnv,
    encoding: "utf8",
  });
  assert.match(statusBefore, /^MM README\.md$/m);
  assert.match(statusBefore, /^M  LICENSE$/m);
  assert.match(statusBefore, /^D  README\.zh-CN\.md$/m);
  assert.match(statusBefore, /^ A intent-added\.txt$/m);

  // Advance upstream to a broken v0.2.1 commit containing the SAME staged README.md/LICENSE,
  // a change to sparse-excluded docs/RELEASE-VERSIONING.md, and (on Linux) modified & added non-UTF-8 files!
  setRepoVersion(workDir, "0.2.1");
  writeFile(path.join(workDir, "README.md"), stagedReadme);
  writeFile(path.join(workDir, "LICENSE"), stagedLicense);
  writeFile(path.join(workDir, "docs/RELEASE-VERSIONING.md"), "# Versioning v0.2.1\n");
  if (isLinux) {
    fs.writeFileSync(joinBufPath(workDirBuf, nonUtfModRel), "non-utf8 v0.2.1\n");
    fs.writeFileSync(joinBufPath(workDirBuf, nonUtfAddRel), "non-utf8 added in v0.2.1\n");
  }
  writeFile(path.join(workDir, "sidecars/agy_orch_panel/worker.mjs"), 'throw new Error("broken git upstream worker");\n');
  execFileSync("git", ["add", "-A"], { cwd: workDir, env: gitEnv });
  execFileSync("git", ["commit", "-q", "-m", "broken v0.2.1"], { cwd: workDir, env: gitEnv });
  execFileSync("git", ["push", "-q", "origin", "main"], { cwd: workDir, env: gitEnv });

  const port = await getFreePort();
  const uiToken = "test-force-git-ui-token";
  const env = {
    ...gitEnv,
    USERPROFILE: home,
    XDG_CONFIG_HOME: path.join(home, ".config"),
    AGY_ORCH_CONFIG_DIR: configDir,
    AGY_ORCH_STATE_DIR: stateDir,
    ANTIGRAVITY_SIDECAR_WEB_PORT: String(port),
    ANTIGRAVITY_SIDECAR_UI_TOKEN: uiToken,
    AGY_ORCH_PANEL_NO_LISTEN: "",
  };
  const supervisor = spawn(process.execPath, [path.join(checkoutDir, "sidecars/agy_orch_panel/main.mjs")], {
    cwd: home,
    env,
    stdio: "ignore",
  });
  t.after(async () => {
    if (supervisor.exitCode === null && supervisor.signalCode === null) {
      const exited = once(supervisor, "exit");
      supervisor.kill("SIGTERM");
      await exited;
    }
  });

  const instanceDir = path.join(stateDir, "panel-instances");
  const getInstance = async () => {
    const entry = fs.existsSync(instanceDir) && fs.readdirSync(instanceDir).find((name) => name.endsWith(".json"));
    return entry ? readJson(path.join(instanceDir, entry)) : undefined;
  };
  const first = await waitFor(getInstance);

  // Force git update with local README.md edit -> new worker fails -> MUST roll back HEAD to goodHead AND keep README.md edit!
  const res = await fetch(`http://127.0.0.1:${port}/api/system/hot-update`, {
    method: "POST",
    headers: { "X-Sidecar-Token": uiToken, "Content-Type": "application/json" },
    body: JSON.stringify({ mode: "git", force: true }),
  });
  assert.equal(res.status, 502);
  const body = await res.json();
  assert.equal(body.code, "HOT_RELOAD_FAILED");
  assert.equal(body.rolledBack, true);

  const headAfter = execFileSync("git", ["rev-parse", "HEAD"], { cwd: checkoutDir, env: gitEnv, encoding: "utf8" }).trim();
  const statusAfter = execFileSync("git", ["status", "--porcelain"], {
    cwd: checkoutDir,
    env: gitEnv,
    encoding: "utf8",
  });
  const cachedDiffAfter = execFileSync("git", ["diff", "--cached"], {
    cwd: checkoutDir,
    env: gitEnv,
    encoding: "utf8",
  });
  const wtDiffAfter = execFileSync("git", ["diff"], {
    cwd: checkoutDir,
    env: gitEnv,
    encoding: "utf8",
  });
  assert.equal(headAfter, goodHead, "git HEAD must roll back to pre-update commit even with dirty local edits");
  assert.equal(readJson(path.join(checkoutDir, "plugin.json")).version, "0.2.0");
  assert.equal(fs.readFileSync(path.join(checkoutDir, "README.md"), "utf8"), worktreeReadme, "local README.md edits must be preserved");
  assert.equal(fs.readFileSync(path.join(checkoutDir, "LICENSE"), "utf8"), stagedLicense, "staged LICENSE must be preserved");
  assert.equal(
    fs.readFileSync(path.join(checkoutDir, "README.zh-CN.md", "keep.txt"), "utf8"),
    "precious untracked file\n",
    "untracked file inside directory replacing staged-deleted file must be preserved",
  );
  assert.equal(
    fs.readFileSync(path.join(checkoutDir, "intent-added.txt"), "utf8"),
    "intent to add content\n",
    "git add -N file must be preserved",
  );
  assert.equal(statusAfter, statusBefore, "staged/unstaged/intent-to-add/untracked git status must be identical after rollback");
  assert.equal(cachedDiffAfter, cachedDiffBefore, "staged diff must survive rollback even when identical to upstream");
  assert.equal(wtDiffAfter, wtDiffBefore, "unstaged worktree diff must survive rollback");
  assert.equal(
    fs.existsSync(path.join(checkoutDir, "docs/RELEASE-VERSIONING.md")),
    false,
    "sparse-checkout excluded files must not be materialized on rollback",
  );
  if (isLinux) {
    assert.equal(
      fs.readFileSync(joinBufPath(checkoutDirBuf, nonUtfModRel), "utf8"),
      "non-utf8 v0.2.0\n",
      "modified non-UTF-8 filename must roll back to original content",
    );
    assert.equal(
      fs.existsSync(joinBufPath(checkoutDirBuf, nonUtfAddRel)),
      false,
      "added non-UTF-8 filename must be removed on rollback",
    );
  }
  const health = await (await fetch(`http://127.0.0.1:${port}/api/health`)).json();
  assert.equal(health.bootId, first.bootId);
  assert.equal(health.sidecarVersion, "0.2.0");
});

test("live Sidecar hot-update cancels timed-out swaps without late cutover and aborts when panel-instances is read-only", async (t) => {
  const base = tempDir(t, "agy-timeout-readonly-inst-");
  const home = path.join(base, "home");
  const pluginDir = path.join(home, ".gemini/config/plugins/agy-orch");
  const configDir = path.join(home, ".config/agy-orch");
  const stateDir = path.join(home, ".local/state/agy-orch");

  copyPluginTree(pluginDir);
  setRepoVersion(pluginDir, "0.2.0");

  const server = await startLoopbackReleaseServer(t);

  // 1. Slow-probing v0.2.1 bundle: emits ready after 350ms, then delays /api/health by 700ms (exceeding 750ms swap budget)
  const slowSrc = path.join(base, "slow-src");
  const slowDist = path.join(base, "slow-dist");
  copyPluginTree(slowSrc);
  setRepoVersion(slowSrc, "0.2.1");
  writeFile(
    path.join(slowSrc, "sidecars/agy_orch_panel/worker.mjs"),
    [
      'import http from "node:http";',
      'const bootId = "late-slow-boot";',
      'const server = http.createServer((req, res) => {',
      '  if (req.url === "/api/health") {',
      '    setTimeout(() => {',
      '      res.writeHead(200, { "Content-Type": "application/json" });',
      '      res.end(JSON.stringify({ ok: true, bootId, sidecarVersion: "0.2.1" }));',
      '    }, 700);',
      '    return;',
      '  }',
      '  res.writeHead(200); res.end("ok");',
      '});',
      'server.listen(0, "127.0.0.1", () => {',
      '  const addr = server.address();',
      '  setTimeout(() => {',
      '    process.send?.({ type: "ready", port: addr.port, bootId, pid: process.pid });',
      '  }, 350);',
      '});',
      "",
    ].join("\n"),
  );
  const slowPacked = await packRelease({
    root: slowSrc,
    outDir: slowDist,
    skipWebBuild: true,
    baseUrl: `${server.origin}/releases/download/v0.2.1`,
    releaseUrl: `${server.origin}/releases/tag/v0.2.1`,
  });

  // 2. Healthy v0.2.1 bundle
  const goodSrc = path.join(base, "good-src");
  const goodDist = path.join(base, "good-dist");
  copyPluginTree(goodSrc);
  setRepoVersion(goodSrc, "0.2.1", { appMarker: "good-0.2.1-inst" });
  const goodPacked = await packRelease({
    root: goodSrc,
    outDir: goodDist,
    skipWebBuild: true,
    baseUrl: `${server.origin}/releases/download/v0.2.1`,
    releaseUrl: `${server.origin}/releases/tag/v0.2.1`,
  });

  const port = await getFreePort();
  const env = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    XDG_CONFIG_HOME: path.join(home, ".config"),
    AGY_ORCH_CONFIG_DIR: configDir,
    AGY_ORCH_STATE_DIR: stateDir,
    ANTIGRAVITY_SIDECAR_WEB_PORT: String(port),
    ANTIGRAVITY_SIDECAR_UI_TOKEN: "",
    AGY_ORCH_PANEL_NO_LISTEN: "",
    AGY_ORCH_LOOPBACK_UPDATE_ORIGIN: server.origin,
    AGY_ORCH_SWAP_TIMEOUT_MS: "750",
  };

  const supervisor = spawn(process.execPath, [path.join(pluginDir, "sidecars/agy_orch_panel/main.mjs")], {
    cwd: home,
    env,
    stdio: "ignore",
  });
  t.after(async () => {
    if (supervisor.exitCode === null && supervisor.signalCode === null) {
      const exited = once(supervisor, "exit");
      supervisor.kill("SIGTERM");
      await exited;
    }
  });

  const instanceDir = path.join(stateDir, "panel-instances");
  const getInstance = async () => {
    const entry = fs.existsSync(instanceDir) && fs.readdirSync(instanceDir).find((name) => name.endsWith(".json"));
    return entry ? readJson(path.join(instanceDir, entry)) : undefined;
  };
  const first = await waitFor(getInstance);
  const headers = { Origin: "null", "X-Sidecar-Token": first.token, "Content-Type": "application/json" };

  // Case 1: Slow replacement worker exceeds swap deadline -> 502 + rollback + NO late cutover after waiting 1s
  server.setRelease({
    manifest: slowPacked.manifest,
    tarballBuffer: fs.readFileSync(slowPacked.tarballPath),
    tarballFilename: slowPacked.manifest.releaseBundle.filename,
  });
  const slowRes = await fetch(`http://127.0.0.1:${port}/api/system/hot-update`, {
    method: "POST",
    headers,
    body: "{}",
  });
  assert.equal(slowRes.status, 502);
  const slowBody = await slowRes.json();
  assert.equal(slowBody.code, "HOT_RELOAD_FAILED");
  assert.equal(slowBody.rolledBack, true);
  assert.equal(readJson(path.join(pluginDir, "plugin.json")).version, "0.2.0");

  await delay(1000);
  const healthAfterWait = await (await fetch(`http://127.0.0.1:${port}/api/health`)).json();
  assert.equal(healthAfterWait.bootId, first.bootId, "timed-out replacement worker must never cut over late");
  assert.equal(healthAfterWait.sidecarVersion, "0.2.0");
  assert.equal((await getInstance())?.bootId, first.bootId);

  // Case 2: Read-only panel-instances dir prevents instance file update -> MUST fail with 502 & roll back (NOT 200!)
  server.setRelease({
    manifest: goodPacked.manifest,
    tarballBuffer: fs.readFileSync(goodPacked.tarballPath),
    tarballFilename: goodPacked.manifest.releaseBundle.filename,
  });
  if (typeof process.getuid === "function" && process.getuid() !== 0) {
    fs.chmodSync(instanceDir, 0o555);
    try {
      const roRes = await fetch(`http://127.0.0.1:${port}/api/system/hot-update`, {
        method: "POST",
        headers,
        body: "{}",
      });
      assert.equal(roRes.status, 502);
      const roBody = await roRes.json();
      assert.equal(roBody.code, "HOT_RELOAD_FAILED");
      assert.equal(roBody.rolledBack, true);
      assert.equal(readJson(path.join(pluginDir, "plugin.json")).version, "0.2.0");
      const healthRo = await (await fetch(`http://127.0.0.1:${port}/api/health`)).json();
      assert.equal(healthRo.bootId, first.bootId);
      assert.equal((await getInstance())?.bootId, first.bootId);
    } finally {
      fs.chmodSync(instanceDir, 0o755);
    }
  }

  // Case 3: Once panel-instances is writable again, retry succeeds cleanly with matching bootId everywhere
  const okRes = await fetch(`http://127.0.0.1:${port}/api/system/hot-update`, {
    method: "POST",
    headers,
    body: "{}",
  });
  assert.equal(okRes.status, 200);
  const okBody = await okRes.json();
  assert.equal(okBody.swapped, true);
  assert.equal(okBody.newVersion, "0.2.1");
  const healthFinal = await (await fetch(`http://127.0.0.1:${port}/api/health`)).json();
  assert.equal(healthFinal.bootId, okBody.nextBootId);
  assert.equal(healthFinal.sidecarVersion, "0.2.1");
  assert.equal((await getInstance())?.bootId, okBody.nextBootId);

  // Case 4: Supervisor started with read-only parent stateDir (panel-instances never existed) ->
  // hot-update MUST STILL fail with 502 & roll back instead of returning 200 swapped: true
  if (typeof process.getuid === "function" && process.getuid() !== 0) {
    const roPluginDir = path.join(base, "ro-plugin");
    const roStateDir = path.join(base, "ro-state");
    copyPluginTree(roPluginDir);
    setRepoVersion(roPluginDir, "0.2.0");
    fs.mkdirSync(roStateDir, { recursive: true });
    fs.chmodSync(roStateDir, 0o555);
    t.after(() => {
      try { fs.chmodSync(roStateDir, 0o755); } catch { /* ignore */ }
    });

    const roPort = await getFreePort();
    const roToken = "ro-parent-ui-token";
    const roSup = spawn(process.execPath, [path.join(roPluginDir, "sidecars/agy_orch_panel/main.mjs")], {
      cwd: home,
      env: {
        ...env,
        AGY_ORCH_STATE_DIR: roStateDir,
        ANTIGRAVITY_SIDECAR_WEB_PORT: String(roPort),
        ANTIGRAVITY_SIDECAR_UI_TOKEN: roToken,
      },
      stdio: "ignore",
    });
    t.after(async () => {
      if (roSup.exitCode === null && roSup.signalCode === null) {
        const exited = once(roSup, "exit");
        roSup.kill("SIGTERM");
        await exited;
      }
    });

    const initialRoHealth = await waitFor(async () => {
      try {
        const r = await fetch(`http://127.0.0.1:${roPort}/api/health`);
        return r.ok ? await r.json() : undefined;
      } catch {
        return undefined;
      }
    });
    assert.equal(fs.existsSync(path.join(roStateDir, "panel-instances")), false);

    const roParentRes = await fetch(`http://127.0.0.1:${roPort}/api/system/hot-update`, {
      method: "POST",
      headers: { "X-Sidecar-Token": roToken, "Content-Type": "application/json" },
      body: "{}",
    });
    assert.equal(roParentRes.status, 502);
    const roParentBody = await roParentRes.json();
    assert.equal(roParentBody.code, "HOT_RELOAD_FAILED");
    assert.equal(roParentBody.rolledBack, true);
    assert.equal(readJson(path.join(roPluginDir, "plugin.json")).version, "0.2.0");
    const afterRoHealth = await (await fetch(`http://127.0.0.1:${roPort}/api/health`)).json();
    assert.equal(afterRoHealth.bootId, initialRoHealth.bootId);
    assert.equal(afterRoHealth.sidecarVersion, "0.2.0");
  }
});
