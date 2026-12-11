import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { RunStore } from "../sidecars/agy_orch_panel/run-store.mjs";

test("conversation, project and unassigned scopes preserve distinct ownership", (t) => {
  const state = fs.mkdtempSync(path.join(os.tmpdir(), "run-scope-"));
  const before = process.env.AGY_ORCH_STATE_DIR;
  process.env.AGY_ORCH_STATE_DIR = state;
  t.after(() => {
    if (before === undefined) delete process.env.AGY_ORCH_STATE_DIR;
    else process.env.AGY_ORCH_STATE_DIR = before;
    fs.rmSync(state, { recursive: true });
  });
  fs.mkdirSync(path.join(state, "runs"));
  for (const [id, conversation, project, cwd] of [
    ["mine", "current", "project", "/tmp/detached"],
    ["sibling", "another", "project", "/tmp/detached"],
    ["legacy", null, null, "/repo"],
    ["foreign", "third", "other-project", "/repo"],
  ]) {
    fs.writeFileSync(path.join(state, "runs", id + ".json"), JSON.stringify({
      run_id: id, task_id: id, conversation_id: conversation, project_id: project,
      cwd, effective_cwd: cwd, started_at: "2026-12-11T04:00:00Z",
    }));
  }
  const store = new RunStore();
  const ids = (scope: string, conversationId = "current", projectId = "") =>
    store.listRuns({ scope, conversationId, projectId, workspaceUris: ["/repo"] }).runs
      .map((r: { runId: string }) => r.runId).sort();
  assert.deepEqual(ids("conversation"), ["mine"]);
  assert.deepEqual(ids("conversation", ""), []);
  assert.deepEqual(ids("workspace"), ["legacy", "mine", "sibling"]);
  assert.deepEqual(ids("workspace", "", "project"), ["legacy", "mine", "sibling"]);
  assert.deepEqual(ids("unassigned"), ["legacy"]);
});

test("workspace scope recovers external-worktree sibling runs without project_id via conversation_summaries.db", (t) => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "run-scope-host-"));
  const state = path.join(tmpRoot, "state");
  const appData = path.join(tmpRoot, "appdata");
  const repoDir = path.join(tmpRoot, "repo");
  const worktreeDir = path.join(tmpRoot, "external-worktree");
  const prevState = process.env.AGY_ORCH_STATE_DIR;
  const prevAppData = process.env.ANTIGRAVITY_APP_DATA_DIR;
  process.env.AGY_ORCH_STATE_DIR = state;
  process.env.ANTIGRAVITY_APP_DATA_DIR = appData;
  t.after(() => {
    if (prevState === undefined) delete process.env.AGY_ORCH_STATE_DIR;
    else process.env.AGY_ORCH_STATE_DIR = prevState;
    if (prevAppData === undefined) delete process.env.ANTIGRAVITY_APP_DATA_DIR;
    else process.env.ANTIGRAVITY_APP_DATA_DIR = prevAppData;
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  fs.mkdirSync(path.join(state, "runs"), { recursive: true });
  fs.mkdirSync(appData, { recursive: true });
  fs.mkdirSync(repoDir, { recursive: true });
  fs.mkdirSync(worktreeDir, { recursive: true });

  const db = new DatabaseSync(path.join(appData, "conversation_summaries.db"));
  db.exec("CREATE TABLE conversation_summaries (conversation_id TEXT, project_id TEXT, workspace_uris TEXT, title TEXT)");
  const repoUriJson = JSON.stringify([pathToFileURL(fs.realpathSync(repoDir)).href]);
  db.prepare("INSERT INTO conversation_summaries VALUES (?, ?, ?, ?)").run("conv-current", null, repoUriJson, "Current");
  db.prepare("INSERT INTO conversation_summaries VALUES (?, ?, ?, ?)").run("conv-sibling", null, repoUriJson, "Sibling");
  db.close();

  for (const [id, convId] of [
    ["mine-wt", "conv-current"],
    ["sibling-wt", "conv-sibling"],
    ["other-wt", "conv-other"],
  ]) {
    fs.writeFileSync(path.join(state, "runs", `${id}.json`), JSON.stringify({
      run_id: id,
      task_id: id,
      conversation_id: convId,
      project_id: null,
      cwd: worktreeDir,
      effective_cwd: worktreeDir,
      started_at: "2026-12-11T04:00:00Z",
    }));
  }

  const store = new RunStore();
  const workspaceRes = store.listRuns({
    scope: "workspace",
    conversationId: "conv-current",
    workspaceUris: [pathToFileURL(repoDir).href],
  });
  assert.deepEqual(
    workspaceRes.runs.map((r: { runId: string }) => r.runId).sort(),
    ["mine-wt", "sibling-wt"],
  );
  const siblingItem = workspaceRes.runs.find((r: { runId: string }) => r.runId === "sibling-wt");
  assert.equal(siblingItem?.matchSource, "workspace");

  const unassignedRes = store.listRuns({
    scope: "unassigned",
    conversationId: "conv-current",
    workspaceUris: [pathToFileURL(repoDir).href],
  });
  assert.deepEqual(unassignedRes.runs, []);
});
