import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { promisify } from "node:util";

import {
  formatInstallerError,
  resolveCommandOnPath,
  resolveTarBin,
  sameFsPath,
} from "../scripts/install.mjs";
import { packRelease, RELEASE_INCLUDE_PATHS } from "../scripts/release-pack.mjs";
import { resolveBinary } from "../skills/agy-orch/scripts/runtime/config.ts";

const exec = promisify(execFile);
const ROOT = path.resolve(import.meta.dirname, "..");
const INSTALLER = path.join(ROOT, "scripts", "install.mjs");

function tempDir(t: TestContext, prefix = "agy-orch-win-install-") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  return dir;
}

test("install guide: INSTALL.md exists, is referenced by both READMEs, and is included in release bundles", async (t) => {
  const installMd = fs.readFileSync(path.join(ROOT, "INSTALL.md"), "utf8");
  assert.match(installMd, /Windows/i);
  assert.match(installMd, /macOS/i);
  assert.match(installMd, /--with-skill/);
  assert.match(installMd, /--skill-only/);
  assert.match(installMd, /Junction/i);
  assert.match(installMd, /doctor/);
  assert.match(installMd, /Terminal Sandbox/i);
  assert.match(installMd, /unsandboxed/i);
  assert.match(installMd, /\.gemini\/config\//);
  assert.doesNotMatch(installMd, /(?:零[\s-]*cdp|(?<![a-z0-9])(?:0|zero)[\s-]*cdp(?![a-z0-9]))/i);

  const readmeEn = fs.readFileSync(path.join(ROOT, "README.md"), "utf8");
  const readmeZh = fs.readFileSync(path.join(ROOT, "README.zh-CN.md"), "utf8");
  const skillMd = fs.readFileSync(path.join(ROOT, "skills", "agy-orch", "SKILL.md"), "utf8");
  assert.match(readmeEn, /INSTALL\.md/);
  assert.match(readmeEn, /terminal sandbox/i);
  assert.match(readmeZh, /INSTALL\.md/);
  assert.match(readmeZh, /终端沙箱/);
  assert.match(skillMd, /outside the sandbox/i);
  assert.ok(RELEASE_INCLUDE_PATHS.includes("INSTALL.md"));

  const outDir = tempDir(t, "agy-orch-pack-install-md-");
  const packed = await packRelease({ root: ROOT, outDir, skipWebBuild: true });
  const { stdout: listing } = await exec(resolveTarBin(), ["-tzf", packed.tarballPath], { timeout: 30_000 });
  const entries = listing.replace(/\r\n/g, "\n").split("\n").map((s) => s.trim()).filter(Boolean);
  assert.ok(entries.some((entry) => entry === "INSTALL.md" || entry.endsWith("/INSTALL.md")));
});

test("installer: --with-skill and --skill-only copy real skill directories and heal Windows junctions", async (t) => {
  const base = tempDir(t);
  const home = path.join(base, "home");
  const fixtureSrc = path.join(base, "fixture-source");
  const state = path.join(home, ".local", "state", "agy-orch");
  const configDir = path.join(home, ".config", "agy-orch");
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(fixtureSrc, { recursive: true });
  for (const item of ["package.json", "plugin.json", "bin", "scripts", "skills", "sidecars", "INSTALL.md"]) {
    fs.cpSync(path.join(ROOT, item), path.join(fixtureSrc, item), { recursive: true });
  }

  const env = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    XDG_CONFIG_HOME: path.join(home, ".config"),
    AGY_ORCH_CONFIG_DIR: configDir,
    AGY_ORCH_STATE_DIR: state,
    ANTIGRAVITY_LS_ADDRESS: "",
    ANTIGRAVITY_CSRF_TOKEN: "",
  };

  async function run(args: string[]) {
    const { stdout, stderr } = await exec(process.execPath, [INSTALLER, ...args], {
      cwd: fixtureSrc,
      env,
      timeout: 30_000,
    });
    assert.equal(stderr, "");
    return JSON.parse(stdout);
  }

  // Pre-seed a symlink/junction at ~/.gemini/config/skills/agy-orch to verify healing.
  const agentSkill = path.join(home, ".agents", "skills", "agy-orch");
  const hostSkill = path.join(home, ".gemini", "config", "skills", "agy-orch");
  fs.mkdirSync(path.dirname(agentSkill), { recursive: true });
  fs.mkdirSync(path.dirname(hostSkill), { recursive: true });
  fs.cpSync(path.join(fixtureSrc, "skills", "agy-orch"), agentSkill, { recursive: true });
  fs.symlinkSync(agentSkill, hostSkill, "junction");
  assert.equal(fs.lstatSync(hostSkill).isSymbolicLink(), true);

  // Skill-only install replaces junction with real directory copy without touching plugins.
  const skillOnly = await run(["install", "--dir", fixtureSrc, "--skill-only"]);
  assert.equal(skillOnly.ok, true);
  assert.equal(skillOnly.plugin.installed, false);
  assert.equal(skillOnly.skill.installed, true);
  assert.equal(skillOnly.skill.symlink, false);
  assert.equal(skillOnly.skillInstall.replacedSymlink, true);
  assert.equal(fs.lstatSync(hostSkill).isSymbolicLink(), false);
  assert.equal(fs.existsSync(path.join(hostSkill, "SKILL.md")), true);

  // Clean skill-only uninstall removes managed skill copy.
  const uninstalledSkill = await run(["uninstall"]);
  assert.equal(uninstalledSkill.ok, true);
  assert.equal(fs.existsSync(hostSkill), false);

  // Full install from non-git fixture: Windows defaults to real-directory copy; POSIX defaults to symlink.
  const full = await run(["install", "--dir", fixtureSrc, "--with-skill"]);
  assert.equal(full.ok, true);
  assert.equal(full.plugin.installed, true);
  assert.equal(full.plugin.verified, true);
  assert.equal(full.plugin.symlink, process.platform !== "win32");
  assert.equal(full.skill.installed, true);
  assert.equal(full.skill.symlink, false);
  assert.equal(full.skill.bundledInPlugin, true);
  assert.deepEqual(full.warnings, []);

  // Re-running uninstall cleans up plugin + managed skill.
  const uninstalled = await run(["uninstall"]);
  assert.equal(uninstalled.ok, true);
  assert.equal(fs.existsSync(path.join(home, ".gemini", "config", "plugins", "agy-orch")), false);
  assert.equal(fs.existsSync(hostSkill), false);
});

test("cross-platform helpers: sameFsPath and binary resolution handle platform conventions", (t) => {
  const binDir = tempDir(t, "agy-orch-bin-");
  const prevPath = process.env.PATH;
  const prevPathExt = process.env.PATHEXT;
  t.after(() => {
    if (prevPath === undefined) delete process.env.PATH;
    else process.env.PATH = prevPath;
    if (prevPathExt === undefined) delete process.env.PATHEXT;
    else process.env.PATHEXT = prevPathExt;
  });

  if (process.platform === "win32") {
    assert.equal(sameFsPath("C:\\Users\\Test\\Repo", "c:/users/test/repo"), true);
    const fakeShim = path.join(binDir, "mytool");
    const fakeCmd = path.join(binDir, "mytool.cmd");
    fs.writeFileSync(fakeShim, "#!/bin/sh\necho posix\n");
    fs.writeFileSync(fakeCmd, "@echo win\r\n");
    process.env.PATH = `${binDir}${path.delimiter}${prevPath || ""}`;
    process.env.PATHEXT = ".COM;.EXE;.BAT;.CMD";
    assert.equal(sameFsPath(resolveCommandOnPath("mytool"), fakeCmd), true);
    assert.equal(sameFsPath(resolveBinary("mytool"), fakeCmd), true);
  } else {
    const fakeBin = path.join(binDir, "mytool");
    fs.writeFileSync(fakeBin, "#!/bin/sh\necho posix\n");
    fs.chmodSync(fakeBin, 0o755);
    process.env.PATH = `${binDir}${path.delimiter}${prevPath || ""}`;
    assert.equal(resolveCommandOnPath("mytool"), fakeBin);
    assert.equal(resolveBinary("mytool"), fakeBin);
  }
});

test("installer error formatting: attaches sandbox hint for .gemini/.config permission failures only", () => {
  const fakeHome = process.platform === "win32" ? "C:\\Users\\tester" : "/home/tester";

  const eaccesGemini = Object.assign(
    new Error(`EACCES: permission denied, mkdir '${path.join(fakeHome, ".gemini", "config", "skills")}'`),
    { code: "EACCES", path: path.join(fakeHome, ".gemini", "config", "skills") },
  );
  const formattedGemini = formatInstallerError(eaccesGemini, fakeHome);
  assert.equal(formattedGemini.ok, false);
  assert.equal(formattedGemini.code, "EACCES");
  assert.match(formattedGemini.hint || "", /outside the sandbox/i);
  assert.match(formattedGemini.hint || "", /~\/\.gemini\/config\//);

  const gitStderrPerm = Object.assign(
    new Error("git clone exited with code 128"),
    { stderr: `fatal: could not create work tree dir '${fakeHome}/.gemini/antigravity/agy-orch-repo': Operation not permitted` },
  );
  const formattedGit = formatInstallerError(gitStderrPerm, fakeHome);
  assert.equal(formattedGit.ok, false);
  assert.equal(formattedGit.code, "INSTALLER_ERROR");
  assert.match(formattedGit.hint || "", /terminal sandbox/i);

  const unrelatedErr = Object.assign(new Error("Missing plugin.json"), { code: "INVALID_PLUGIN" });
  const formattedOther = formatInstallerError(unrelatedErr, fakeHome);
  assert.deepEqual(formattedOther, { ok: false, code: "INVALID_PLUGIN", error: "Missing plugin.json" });

  const unrelatedPerm = Object.assign(new Error("EACCES: permission denied, open '/tmp/foo'"), {
    code: "EACCES",
    path: "/tmp/foo",
  });
  const formattedUnrelatedPerm = formatInstallerError(unrelatedPerm, fakeHome);
  assert.equal("hint" in formattedUnrelatedPerm, false);
});
