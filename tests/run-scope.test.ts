import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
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
