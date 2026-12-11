import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

import {
  COMPATIBILITY,
  buildCompatibility,
  isNodeVersionSupported,
} from "../scripts/install.mjs";

const exec = promisify(execFile);
const ROOT = path.resolve(import.meta.dirname, "..");

test("compatibility: isNodeVersionSupported enforces >= 22.18.0 boundary cases", () => {
  // Below minimum
  assert.equal(isNodeVersionSupported("v22.17.9", "22.18.0"), false);
  assert.equal(isNodeVersionSupported("22.17.9", "22.18.0"), false);
  assert.equal(isNodeVersionSupported("v22.0.0", "22.18.0"), false);
  assert.equal(isNodeVersionSupported("v20.19.0", "22.18.0"), false);
  assert.equal(isNodeVersionSupported("v18.20.4", "22.18.0"), false);
  assert.equal(isNodeVersionSupported("v22.18.0-rc.1", "22.18.0"), false);

  // Exact minimum and above
  assert.equal(isNodeVersionSupported("v22.18.0", "22.18.0"), true);
  assert.equal(isNodeVersionSupported("22.18.0", "22.18.0"), true);
  assert.equal(isNodeVersionSupported("v22.18.1", "22.18.0"), true);
  assert.equal(isNodeVersionSupported("v22.19.0", "22.18.0"), true);
  assert.equal(isNodeVersionSupported("v23.0.0", "22.18.0"), true);
  assert.equal(isNodeVersionSupported("v24.0.0", "22.18.0"), true);
  assert.equal(isNodeVersionSupported("v24.23.0", "22.18.0"), true);
  assert.equal(isNodeVersionSupported("v24.0.0-nightly20250101", "22.18.0"), true);
  assert.equal(isNodeVersionSupported("v25.1.0", "22.18.0"), true);

  // Default minimum matches COMPATIBILITY.minNodeVersion
  assert.equal(isNodeVersionSupported("v22.17.9"), false);
  assert.equal(isNodeVersionSupported("v22.18.0"), true);
  assert.equal(isNodeVersionSupported("v24.0.0"), true);

  // Malformed inputs fail closed
  assert.equal(isNodeVersionSupported("", "22.18.0"), false);
  assert.equal(isNodeVersionSupported("not-a-version", "22.18.0"), false);
  assert.equal(isNodeVersionSupported("22.18", "22.18.0"), false);
  assert.equal(isNodeVersionSupported(null as unknown as string, "22.18.0"), false);
  assert.equal(isNodeVersionSupported("v24.0.0", "bad"), false);
});

test("compatibility: buildCompatibility reports expected thresholds and support flag", () => {
  assert.deepEqual(buildCompatibility("v22.17.9"), {
    minNodeVersion: "22.18.0",
    recommendedNodeVersion: "24.0.0",
    nodeSupported: false,
    minAntigravityVersion: "2.34.0",
    recommendedAntigravityVersion: "2.37.0",
    minInsidersBuild: "20261101000000",
  });

  assert.deepEqual(buildCompatibility("v22.18.0"), {
    minNodeVersion: "22.18.0",
    recommendedNodeVersion: "24.0.0",
    nodeSupported: true,
    minAntigravityVersion: "2.34.0",
    recommendedAntigravityVersion: "2.37.0",
    minInsidersBuild: "20261101000000",
  });

  assert.deepEqual(buildCompatibility("v24.0.0"), {
    minNodeVersion: "22.18.0",
    recommendedNodeVersion: "24.0.0",
    nodeSupported: true,
    minAntigravityVersion: "2.34.0",
    recommendedAntigravityVersion: "2.37.0",
    minInsidersBuild: "20261101000000",
  });
});

test("compatibility: package.json engines.node and CI matrix stay consistent with installer metadata", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")) as {
    engines?: { node?: string };
  };
  assert.equal(pkg.engines?.node, `>=${COMPATIBILITY.minNodeVersion}`);
  assert.equal(pkg.engines?.node, ">=22.18.0");
  assert.equal(isNodeVersionSupported(process.version, COMPATIBILITY.minNodeVersion), true);

  const ciYaml = fs.readFileSync(path.join(ROOT, ".github", "workflows", "ci.yml"), "utf8");
  assert.match(ciYaml, /node-version:\s*\[\s*["']22["']\s*,\s*["']24["']\s*\]/);

  // Ensure plugin.json stays free of non-standard compatibility fields
  const pluginManifest = JSON.parse(fs.readFileSync(path.join(ROOT, "plugin.json"), "utf8")) as Record<string, unknown>;
  assert.equal("compatibility" in pluginManifest, false);
  assert.equal("minAntigravityVersion" in pluginManifest, false);
  assert.equal("engines" in pluginManifest, false);
});

test("compatibility: install.mjs doctor outputs compatibility block while preserving legacy fields", async (t) => {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "agy-orch-doctor-compat-"));
  t.after(() => fs.rmSync(tmpHome, { recursive: true, force: true }));

  const { stdout, stderr } = await exec(
    process.execPath,
    [path.join(ROOT, "scripts", "install.mjs"), "doctor"],
    {
      cwd: tmpHome,
      env: {
        ...process.env,
        HOME: tmpHome,
        USERPROFILE: tmpHome,
        XDG_CONFIG_HOME: path.join(tmpHome, ".config"),
        AGY_ORCH_STATE_DIR: path.join(tmpHome, ".local", "state", "agy-orch"),
      },
      timeout: 15_000,
    },
  );
  assert.equal(stderr, "");
  const output = JSON.parse(stdout);
  assert.equal(output.ok, true);
  assert.equal(output.nodeVersion, process.version);
  assert.deepEqual(output.compatibility, buildCompatibility(process.version));
  assert.equal(typeof output.plugin, "object");
  assert.equal(typeof output.git, "object");
  assert.equal(typeof output.codex, "object");
  assert.equal(typeof output.sidecar, "object");
  assert.equal(typeof output.cdp, "object");
});
