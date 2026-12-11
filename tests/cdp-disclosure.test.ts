import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const DISCLOSURE_DOCS = [
  {
    file: "README.md",
    heading: /^## Architecture & CDP boundary$/m,
    readOnlyPattern: /read-only/i,
  },
  {
    file: "README.zh-CN.md",
    heading: /^## 架构边界与 CDP 说明$/m,
    readOnlyPattern: /只读/,
  },
  {
    file: "SECURITY.md",
    heading: /^## CDP & Host Integration Boundary$/m,
    readOnlyPattern: /read-only/i,
  },
] as const;

const FORBIDDEN_ZERO_CDP_RE =
  /(?:零[\s-]*cdp|(?<![a-z0-9])(?:0|zero)[\s-]*cdp(?![a-z0-9]))/i;

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), "utf8");
}

test("CDP disclosure docs honestly document lightweight read-only diagnostic probing", () => {
  for (const { file, heading, readOnlyPattern } of DISCLOSURE_DOCS) {
    const content = readRepoFile(file);
    assert.match(content, heading, `${file} must include its CDP boundary section heading`);
    assert.match(
      content,
      /DevToolsActivePort/,
      `${file} must disclose DevToolsActivePort discovery`,
    );
    assert.match(
      content,
      /127\.0\.0\.1:<port>\/json\/list|\/json\/list/,
      `${file} must disclose loopback /json/list diagnostic probing`,
    );
    assert.match(
      content,
      /\bdoctor\b/,
      `${file} must identify scripts/install.mjs doctor/status diagnostic usage`,
    );
    assert.match(
      content,
      readOnlyPattern,
      `${file} must specify that CDP diagnostic probing is read-only`,
    );
    assert.match(
      content,
      /conversation_summaries\.db/,
      `${file} must disclose read-only conversation_summaries.db access`,
    );
    assert.match(
      content,
      /window\.sidecar/,
      `${file} must document native Sidecar window.sidecar integration`,
    );
  }
});

test("docs and metadata never claim 'Zero CDP' / '零 CDP' / '0 CDP'", () => {
  const referencesDir = path.join(REPO_ROOT, "skills", "agy-orch", "references");
  const referenceFiles = fs
    .readdirSync(referencesDir)
    .filter((name) => name.endsWith(".md"))
    .map((name) => path.join("skills", "agy-orch", "references", name));

  const auditedFiles = [
    "README.md",
    "README.zh-CN.md",
    "SECURITY.md",
    "plugin.json",
    "CHANGELOG.md",
    "CONTRIBUTING.md",
    "skills/agy-orch/SKILL.md",
    ...referenceFiles,
  ];

  for (const relPath of auditedFiles) {
    const content = readRepoFile(relPath);
    const match = content.match(FORBIDDEN_ZERO_CDP_RE);
    assert.equal(
      match,
      null,
      `${relPath} must not contain misleading zero-CDP phrasing (found: ${JSON.stringify(match?.[0])})`,
    );
  }
});

test("zero-CDP regression pattern catches all prohibited variants", () => {
  for (const sample of [
    "零 CDP",
    "零CDP",
    "采用零CDP架构",
    "0 CDP",
    "0CDP",
    "0-CDP",
    "zero cdp",
    "Zero CDP",
    "ZERO-CDP",
    "zero-cdp",
  ]) {
    assert.match(sample, FORBIDDEN_ZERO_CDP_RE, `Expected pattern to reject ${JSON.stringify(sample)}`);
  }

  for (const allowed of [
    "Zero third-party npm runtime dependencies",
    "zero-restart hot updates",
    "轻量只读 CDP 诊断探测",
    "lightweight read-only CDP diagnostics",
  ]) {
    assert.doesNotMatch(
      allowed,
      FORBIDDEN_ZERO_CDP_RE,
      `Expected pattern to allow ${JSON.stringify(allowed)}`,
    );
  }
});
