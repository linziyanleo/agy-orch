import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { RunStore } from "../sidecars/agy_orch_panel/run-store.mjs";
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

test("reportSources and getCitedSource preserve line ranges, columns, file URLs, and balanced-paren paths", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "orch-citation-ranges-"));
  const state = path.join(dir, "state");
  const prevState = process.env.AGY_ORCH_STATE_DIR;
  process.env.AGY_ORCH_STATE_DIR = state;
  t.after(() => {
    if (prevState === undefined) delete process.env.AGY_ORCH_STATE_DIR;
    else process.env.AGY_ORCH_STATE_DIR = prevState;
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const repo = path.join(dir, "repo");
  const git = (...args: string[]) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" }).trim();
  fs.mkdirSync(path.join(repo, "src"), { recursive: true });
  fs.mkdirSync(path.join(repo, "app", "(dashboard)"), { recursive: true });
  fs.writeFileSync(
    path.join(repo, "src", "range.ts"),
    Array.from({ length: 30 }, (_, i) => `export const line${i + 1} = ${i + 1};`).join("\n") + "\n",
  );
  fs.writeFileSync(
    path.join(repo, "app", "(dashboard)", "page.tsx"),
    Array.from({ length: 15 }, (_, i) => `// page line ${i + 1}`).join("\n") + "\n",
  );
  git("init", "-q");
  git("add", ".");
  git("-c", "user.name=test", "-c", "user.email=t@example.net", "commit", "-qm", "fixtures");
  const head = git("rev-parse", "HEAD");
  const fileUrlRange = `${pathToFileURL(path.join(repo, "src", "range.ts")).href}#L10-L25`;

  const run = {
    run_id: "run-range-test",
    task_id: "range-test",
    command: "dispatch",
    cwd: repo,
    effective_cwd: repo,
    started_at: "2026-12-11T04:00:00Z",
    post_fingerprint: { is_git: true, head, entries: {} },
    parsed_output: {
      text: [
        `See [hash range](src/range.ts#L10-L25),`,
        `[url range](${fileUrlRange}),`,
        `[line col](src/range.ts:10:5),`,
        `and [route file](app/(dashboard)/page.tsx#L12).`,
      ].join(" "),
    },
  } as RunRecord;

  const saved = reportSources(run, true)!;
  assert.deepEqual(saved.links, [
    { target: "src/range.ts#L10-L25", path: "src/range.ts", line: 10, endLine: 25 },
    { target: fileUrlRange, path: "src/range.ts", line: 10, endLine: 25 },
    { target: "src/range.ts:10:5", path: "src/range.ts", line: 10 },
    { target: "app/(dashboard)/page.tsx#L12", path: "app/(dashboard)/page.tsx", line: 12 },
  ]);

  fs.mkdirSync(path.join(state, "runs"), { recursive: true });
  fs.writeFileSync(
    path.join(state, "runs", "run-range-test.json"),
    JSON.stringify({ ...run, report_sources: saved }),
  );
  const store = new RunStore();

  const rangeSource = await store.getCitedSource("run-range-test", "src/range.ts#L10-L25");
  assert.ok(rangeSource);
  assert.equal(rangeSource.path, "src/range.ts");
  assert.equal(rangeSource.highlightStart, 10);
  assert.equal(rangeSource.highlightEnd, 25);
  assert.ok(rangeSource.firstLine <= 10);
  assert.ok(rangeSource.firstLine + rangeSource.lines.length - 1 >= 25);

  const urlSource = await store.getCitedSource("run-range-test", fileUrlRange);
  assert.ok(urlSource);
  assert.equal(urlSource.highlightStart, 10);
  assert.equal(urlSource.highlightEnd, 25);

  const colSource = await store.getCitedSource("run-range-test", "src/range.ts:10:5");
  assert.ok(colSource);
  assert.equal(colSource.highlightStart, 10);
  assert.equal(colSource.highlightEnd, 10);

  const parenSource = await store.getCitedSource("run-range-test", "app/(dashboard)/page.tsx#L12");
  assert.ok(parenSource);
  assert.equal(parenSource.path, "app/(dashboard)/page.tsx");
  assert.equal(parenSource.highlightStart, 12);
  assert.equal(parenSource.highlightEnd, 12);
});
