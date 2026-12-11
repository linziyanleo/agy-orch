import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { reportSources } from "../skills/agy-orch/scripts/runtime/report-sources.ts";
import type { RunRecord } from "../skills/agy-orch/scripts/runtime/types.ts";

test("a report pins citations in a nested worktree to the common Git object store", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "orch-citations-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const repo = path.join(dir, "main");
  const wt = path.join(dir, "scratch");
  const git = (...args: string[]) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" }).trim();
  fs.mkdirSync(repo);
  git("init", "-q");
  fs.mkdirSync(path.join(repo, "src"));
  fs.writeFileSync(path.join(repo, "src", "a.ts"), "original\n");
  git("add", "src/a.ts");
  git("-c", "user.name=test", "-c", "user.email=t@example.net", "commit", "-qm", "base");
  git("worktree", "add", "-q", "--detach", wt);
  const cwd = path.join(wt, "src");
  const head = git("rev-parse", "HEAD");
  const run = { command: "dispatch", effective_cwd: cwd, post_fingerprint: {
    is_git: true, head, entries: { "src/dirty.ts": {} },
  }, parsed_output: { text: `[a](${cwd}/a.ts:1) [dirty](dirty.ts) [outside](/tmp/file) [remote](https://example.org)` } } as RunRecord;
  const saved = reportSources(run, true)!;
  assert.equal(saved.commit, head);
  assert.deepEqual(saved.links, [{ target: cwd + "/a.ts:1", path: "src/a.ts", line: 1 }]);
  git("worktree", "remove", wt);
  const afterCleanup = reportSources({ ...run, report_sources: saved })!;
  assert.equal(execFileSync("git", ["--git-dir", afterCleanup.gitDir!, "cat-file", "blob", head + ":" + saved.links[0].path], { encoding: "utf8" }), "original\n");
});
