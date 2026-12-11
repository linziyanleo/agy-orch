#!/usr/bin/env node
import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, promisify } from "node:util";

const execFileAsync = promisify(execFile);
const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_REPO_SLUG = "linziyanleo/agy-orch";
const DEFAULT_MIN_NODE = "22.18.0";
const DEFAULT_MIN_ANTIGRAVITY = "2.34.0";
const DEFAULT_MIN_INSIDERS_BUILD = "20261101000000";

export const STRICT_SEMVER_RE =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/;

export const RELEASE_INCLUDE_PATHS = [
  "plugin.json",
  "package.json",
  "bin",
  "scripts",
  "skills/agy-orch",
  "sidecars/agy_orch_panel",
  "assets",
  "INSTALL.md",
  "README.md",
  "README.zh-CN.md",
  "LICENSE",
  "CHANGELOG.md",
];

const REQUIRED_PACK_FILES = [
  "plugin.json",
  "package.json",
  "bin/agy-orch.mjs",
  "scripts/install.mjs",
  "skills/agy-orch/SKILL.md",
  "sidecars/agy_orch_panel/main.mjs",
  "sidecars/agy_orch_panel/worker.mjs",
  "sidecars/agy_orch_panel/web/index.html",
  "sidecars/agy_orch_panel/web/app.js",
  "sidecars/agy_orch_panel/web/styles.css",
  "sidecars/agy_orch_panel/web/logo-mono.svg",
  "assets/logo.png",
  "assets/logo-mono.svg",
  "INSTALL.md",
  "README.md",
  "README.zh-CN.md",
  "LICENSE",
  "CHANGELOG.md",
];

const EXCLUDED_NAMES = new Set([
  ".git",
  "node_modules",
  "dist",
  ".DS_Store",
  ".agy-orch-release.json",
  "Thumbs.db",
]);

function fail(code, message) {
  return Object.assign(new Error(message), { code });
}

function readJsonObject(filePath) {
  let raw;
  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch (err) {
    throw fail("MISSING_FILE", `Required file not found: ${filePath} (${err.message})`);
  }
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw fail("INVALID_JSON", `Expected JSON object in ${filePath}`);
  }
  return parsed;
}

export function isValidSemver(version) {
  return typeof version === "string" && STRICT_SEMVER_RE.test(version);
}

export function inferChannelFromVersion(version) {
  const match = STRICT_SEMVER_RE.exec(String(version || ""));
  if (!match) return "stable";
  const prerelease = match[4];
  if (!prerelease) return "stable";
  const first = prerelease.split(".")[0]?.toLowerCase() || "";
  if (first === "alpha" || first === "beta" || first === "rc") return first;
  return "prerelease";
}

function parseMinNodeVersion(pkg) {
  const raw = pkg?.engines?.node;
  if (typeof raw !== "string") return DEFAULT_MIN_NODE;
  const match = raw.match(/(\d+\.\d+\.\d+)/);
  if (match) return match[1];
  const majorOnly = raw.match(/(\d+)/);
  return majorOnly ? `${majorOnly[1]}.0.0` : DEFAULT_MIN_NODE;
}

function inferRepoSlug(pkg) {
  const raw = typeof pkg?.repository === "string" ? pkg.repository : pkg?.repository?.url;
  if (typeof raw !== "string") return DEFAULT_REPO_SLUG;
  const match = raw.match(/github\.com[:/]([^/\s]+\/[^/\s#?]+?)(?:\.git)?(?:[/?#]|$)/i);
  return match ? match[1] : DEFAULT_REPO_SLUG;
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Extract changelog bullet items and raw section markdown for a specific version
 * from CHANGELOG.md (supports headings like `## 0.2.0 - 2026-12-11`, `## [v0.2.0]`, `## v0.2.0`).
 */
export function extractChangelogForVersion(markdown, version) {
  if (typeof markdown !== "string" || !markdown.trim() || !version) {
    return { bullets: [], sectionMarkdown: "" };
  }
  const cleanVer = String(version).replace(/^v/i, "");
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const headingRe = new RegExp(`^##\\s+\\[?v?${escapeRegExp(cleanVer)}\\]?(?:\\s|$|[-–—:])`, "i");
  let startIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    if (headingRe.test(lines[i].trim())) {
      startIdx = i + 1;
      break;
    }
  }
  if (startIdx < 0) return { bullets: [], sectionMarkdown: "" };

  const sectionLines = [];
  for (let i = startIdx; i < lines.length; i++) {
    if (/^##\s+/.test(lines[i])) break;
    sectionLines.push(lines[i]);
  }
  const sectionMarkdown = sectionLines.join("\n").trim();
  const bullets = [];
  for (const line of sectionLines) {
    const trimmed = line.trim();
    const bulletMatch = /^(?:[-*+])\s+(.+)$/.exec(trimmed);
    if (bulletMatch) {
      bullets.push(bulletMatch[1].trim());
    }
  }
  return { bullets, sectionMarkdown };
}

export function validateReleaseMetadata(root, { expectTag = "" } = {}) {
  const pkg = readJsonObject(path.join(root, "package.json"));
  const plugin = readJsonObject(path.join(root, "plugin.json"));

  if (!isValidSemver(pkg.version)) {
    throw fail("INVALID_VERSION", `package.json version "${pkg.version}" is not valid SemVer (X.Y.Z[-prerelease]).`);
  }
  if (!isValidSemver(plugin.version)) {
    throw fail("INVALID_VERSION", `plugin.json version "${plugin.version}" is not valid SemVer (X.Y.Z[-prerelease]).`);
  }
  if (pkg.version !== plugin.version) {
    throw fail(
      "VERSION_MISMATCH",
      `Version mismatch: package.json (${pkg.version}) !== plugin.json (${plugin.version}).`,
    );
  }
  if (plugin.name !== "agy-orch") {
    throw fail("INVALID_MANIFEST", `Unexpected plugin.json name "${plugin.name}" (expected "agy-orch").`);
  }

  const version = pkg.version;
  const tag = `v${version}`;
  if (expectTag) {
    const normalizedTag = String(expectTag).replace(/^refs\/tags\//, "").trim();
    if (normalizedTag !== tag) {
      throw fail("TAG_MISMATCH", `Tag "${normalizedTag}" does not match package.json/plugin.json version "${tag}".`);
    }
  }
  return { pkg, plugin, version, tag };
}

function shouldExcludeEntry(name) {
  if (EXCLUDED_NAMES.has(name)) return true;
  if (name.endsWith(".log") || name.endsWith(".tmp")) return true;
  return false;
}

function copyFilteredTree(src, dest, relBase, collectedFiles) {
  const stat = fs.lstatSync(src);
  if (stat.isSymbolicLink()) {
    throw fail("UNSAFE_SYMLINK", `Refusing to package symlink into release bundle: ${relBase}`);
  }
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    const entries = fs.readdirSync(src, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (shouldExcludeEntry(entry.name)) continue;
      if (relBase === ".agy-orch" && entry.name === "tmp") continue;
      const nextRel = relBase ? `${relBase}/${entry.name}` : entry.name;
      copyFilteredTree(path.join(src, entry.name), path.join(dest, entry.name), nextRel, collectedFiles);
    }
    return;
  }
  if (stat.isFile()) {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
    fs.chmodSync(dest, stat.mode & 0o777);
    collectedFiles.push(relBase);
  }
}

function computeFileSha256(filePath) {
  const hash = crypto.createHash("sha256");
  hash.update(fs.readFileSync(filePath));
  return hash.digest("hex");
}

function buildReleaseNotesMarkdown({
  version,
  tag,
  changelog,
  sectionMarkdown,
  filename,
  sha256,
  bytes,
  minNodeVersion = DEFAULT_MIN_NODE,
  minAntigravityVersion = DEFAULT_MIN_ANTIGRAVITY,
  minInsidersBuild = DEFAULT_MIN_INSIDERS_BUILD,
}) {
  const lines = [`## agy-orch ${tag}`, ""];
  if (sectionMarkdown) {
    lines.push(sectionMarkdown);
  } else if (changelog.length > 0) {
    for (const item of changelog) lines.push(`- ${item}`);
  } else {
    lines.push(`- Release ${tag}`);
  }
  lines.push(
    "",
    "### Release Verification",
    "",
    `- Bundle: \`${filename}\` (${bytes} bytes)`,
    `- SHA-256: \`${sha256}\``,
    `- Manifest: \`latest.json\` (schema v1, version \`${version}\`)`,
    `- Min Node.js: \`>= ${minNodeVersion}\``,
    `- Min Antigravity: \`>= ${minAntigravityVersion}\` (Insiders \`>= ${minInsidersBuild}\`)`,
    "",
  );
  return lines.join("\n");
}

export async function packRelease({
  root = DEFAULT_ROOT,
  outDir = "",
  skipWebBuild = false,
  repo = "",
  channel = "",
  expectTag = "",
  baseUrl = "",
  releaseUrl = "",
  minNodeVersion = "",
  minAntigravityVersion = "",
  minInsidersBuild = "",
  releasedAt = "",
  notesOut = "",
} = {}) {
  const absRoot = path.resolve(root);
  const { pkg, version, tag } = validateReleaseMetadata(absRoot, { expectTag });

  if (!skipWebBuild) {
    const webSrcDir = path.join(absRoot, "web-src");
    if (!fs.existsSync(path.join(webSrcDir, "package.json"))) {
      throw fail("MISSING_WEB_SRC", `web-src/package.json not found under ${absRoot}`);
    }
    const npmBin = process.platform === "win32" ? "npm.cmd" : "npm";
    await execFileAsync(npmBin, ["--prefix", webSrcDir, "run", "build"], {
      cwd: absRoot,
      timeout: 120_000,
    });
  }

  for (const rel of REQUIRED_PACK_FILES) {
    const full = path.join(absRoot, rel);
    if (!fs.existsSync(full)) {
      throw fail("MISSING_ARTIFACT", `Required release file missing: ${rel}`);
    }
  }

  const targetOutDir = path.resolve(outDir || path.join(absRoot, "dist", "release"));
  fs.mkdirSync(targetOutDir, { recursive: true });

  const stagingDir = fs.mkdtempSync(path.join(os.tmpdir(), "agy-orch-release-stage-"));
  const packagedFiles = [];
  try {
    for (const includeRel of RELEASE_INCLUDE_PATHS) {
      const src = path.join(absRoot, includeRel);
      if (!fs.existsSync(src)) {
        throw fail("MISSING_ARTIFACT", `Release manifest entry not found: ${includeRel}`);
      }
      copyFilteredTree(src, path.join(stagingDir, includeRel), includeRel, packagedFiles);
    }

    const topEntries = fs.readdirSync(stagingDir).sort((a, b) => a.localeCompare(b));
    const filename = `agy-orch-${tag}.tar.gz`;
    const tarballPath = path.join(targetOutDir, filename);
    fs.rmSync(tarballPath, { force: true });

    const tarBin = process.platform === "win32" && fs.existsSync(path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe"))
      ? path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe")
      : "tar";
    await execFileAsync(tarBin, ["-czf", tarballPath, "-C", stagingDir, ...topEntries], {
      cwd: absRoot,
      timeout: 60_000,
      env: { ...process.env, COPYFILE_DISABLE: "1" },
      windowsHide: true,
    });

    const bytes = fs.statSync(tarballPath).size;
    const sha256 = computeFileSha256(tarballPath);
    const repoSlug = (repo || inferRepoSlug(pkg)).replace(/^\/+|\/+$/g, "");
    const resolvedBaseUrl = (baseUrl || `https://github.com/${repoSlug}/releases/download/${tag}`).replace(/\/+$/, "");
    const resolvedReleaseUrl = releaseUrl || `https://github.com/${repoSlug}/releases/tag/${tag}`;
    const resolvedChannel = channel || inferChannelFromVersion(version);
    const resolvedMinNode = minNodeVersion || parseMinNodeVersion(pkg);
    const resolvedMinAgy = minAntigravityVersion || pkg?.agyOrch?.minAntigravityVersion || DEFAULT_MIN_ANTIGRAVITY;
    const resolvedMinInsiders =
      minInsidersBuild || pkg?.agyOrch?.minInsidersBuild || DEFAULT_MIN_INSIDERS_BUILD;
    const resolvedReleasedAt = releasedAt || new Date().toISOString();

    const changelogMd = fs.readFileSync(path.join(absRoot, "CHANGELOG.md"), "utf8");
    const { bullets, sectionMarkdown } = extractChangelogForVersion(changelogMd, version);
    const changelog = bullets.length > 0 ? bullets : [`Release ${tag}`];

    const manifest = {
      schemaVersion: 1,
      name: "agy-orch",
      channel: resolvedChannel,
      version,
      tag,
      releasedAt: resolvedReleasedAt,
      minNodeVersion: resolvedMinNode,
      minAntigravityVersion: resolvedMinAgy,
      minInsidersBuild: resolvedMinInsiders,
      changelog,
      releaseBundle: {
        filename,
        bytes,
        sha256,
        url: `${resolvedBaseUrl}/${filename}`,
      },
      releaseUrl: resolvedReleaseUrl,
    };

    const shaSumsPath = path.join(targetOutDir, "SHA256SUMS.txt");
    const manifestPath = path.join(targetOutDir, "latest.json");
    fs.writeFileSync(shaSumsPath, `${sha256}  ${filename}\n`, "utf8");
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

    if (notesOut) {
      const notesPath = path.resolve(notesOut);
      fs.mkdirSync(path.dirname(notesPath), { recursive: true });
      fs.writeFileSync(
        notesPath,
        buildReleaseNotesMarkdown({
          version,
          tag,
          changelog,
          sectionMarkdown,
          filename,
          sha256,
          bytes,
          minNodeVersion: resolvedMinNode,
          minAntigravityVersion: resolvedMinAgy,
          minInsidersBuild: resolvedMinInsiders,
        }),
        "utf8",
      );
    }

    return {
      ok: true,
      version,
      tag,
      outDir: targetOutDir,
      tarballPath,
      shaSumsPath,
      manifestPath,
      fileCount: packagedFiles.length,
      manifest,
    };
  } finally {
    fs.rmSync(stagingDir, { recursive: true, force: true });
  }
}

async function runCli(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      "skip-web-build": { type: "boolean", default: false },
      root: { type: "string" },
      "out-dir": { type: "string" },
      repo: { type: "string" },
      channel: { type: "string" },
      "expect-tag": { type: "string" },
      "base-url": { type: "string" },
      "release-url": { type: "string" },
      "min-node": { type: "string" },
      "min-antigravity": { type: "string" },
      "min-insiders-build": { type: "string" },
      "notes-out": { type: "string" },
    },
  });

  return packRelease({
    root: values.root || DEFAULT_ROOT,
    outDir: values["out-dir"] || "",
    skipWebBuild: Boolean(values["skip-web-build"]),
    repo: values.repo || "",
    channel: values.channel || "",
    expectTag: values["expect-tag"] || "",
    baseUrl: values["base-url"] || "",
    releaseUrl: values["release-url"] || "",
    minNodeVersion: values["min-node"] || "",
    minAntigravityVersion: values["min-antigravity"] || "",
    minInsidersBuild: values["min-insiders-build"] || "",
    notesOut: values["notes-out"] || "",
  });
}

const sameEntryPath = (a, b) =>
  process.platform === "win32"
    ? path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase()
    : path.resolve(a) === path.resolve(b);

if (
  process.argv[1] &&
  fs.existsSync(process.argv[1]) &&
  sameEntryPath(fs.realpathSync(process.argv[1]), fileURLToPath(import.meta.url))
) {
  try {
    const result = await runCli(process.argv.slice(2));
    console.log(JSON.stringify(result, null, 2));
  } catch (err) {
    console.error(JSON.stringify({ ok: false, code: err.code || "RELEASE_PACK_ERROR", error: err.message }, null, 2));
    process.exitCode = 1;
  }
}
