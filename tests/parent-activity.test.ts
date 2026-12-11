import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createPanelServer } from "../sidecars/agy_orch_panel/main.mjs";
import { readParentActivity } from "../sidecars/agy_orch_panel/parent-activity.mjs";

function writeJson(file: string, value: unknown) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value));
}

test("parent group counts latest attempts across filters and opens only this parent's public artifacts", async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "agy-parent-"));
  const state = path.join(home, "state");
  const runs = path.join(state, "runs");
  const conversation = randomUUID();
  const brain = path.join(home, ".gemini", "antigravity", "brain", conversation);
  t.mock.method(os, "homedir", () => home);
  const prev = process.env.AGY_ORCH_STATE_DIR;
  process.env.AGY_ORCH_STATE_DIR = state;
  t.after(() => {
    if (prev === undefined) delete process.env.AGY_ORCH_STATE_DIR;
    else process.env.AGY_ORCH_STATE_DIR = prev;
    fs.rmSync(home, { recursive: true, force: true });
  });

  function run(id: string, task: string, status: string, parent: string | null = conversation) {
    writeJson(path.join(runs, id + ".json"), {
      run_id: id, task_id: task, conversation_id: parent, command: "dispatch", backend: "codex",
      cwd: home, effective_cwd: home, started_at: "2026-03-01T01:00:0" + id.at(-1) + ".000Z",
      execution_status: status, prompt_path: path.join(home, "unrelated-private"),
    });
  }
  run("run-1", "compiler", "completed");
  run("run-2", "docs", "completed");
  run("run-3", "compiler", "running");
  const generatedId = "task-2026-03-01T01-00-02-000Z-abcdef";
  run("run-4", generatedId, "failed");
  run("run-5", "independent", "completed", null);
  run("run-6", "other-parent", "completed", randomUUID());
  fs.writeFileSync(path.join(home, "unrelated-private"), "private text");
  fs.writeFileSync(path.join(runs, "run-3.prompt.txt"), "Please follow the shared instructions.\nScope: Parser and emitter");
  fs.writeFileSync(path.join(runs, "run-4.prompt.txt"), "Inspect installer branch\n分析要求（覆盖 Windows 全部 11 个示例，逐一检查）：");
  fs.symlinkSync(path.join(home, "unrelated-private"), path.join(runs, "run-2.prompt.txt"));
  fs.writeFileSync(path.join(runs, "run-1.events.jsonl"),
    JSON.stringify({ type: "item.completed", item: { type: "reasoning", text: "private text" } }));

  const panel = createPanelServer({ port: 0, isStandalone: true });
  const port = await panel.listen();
  t.after(() => panel.close());
  const base = `http://127.0.0.1:${port}/api/runs`;
  const headers = { "X-Sidecar-Token": panel.token, "Content-Type": "application/json" };
  async function parent(body: object, runId = "run-4") {
    return fetch(`${base}/${runId}/parent-activity`, { method: "POST", headers, body: JSON.stringify(body) });
  }
  const { runs: listed } = panel.runStore.listRuns({ scope: "conversation", conversationId: conversation });
  assert.equal(listed.length, 4);
  assert.deepEqual(listed[0].groupProgress, { completed: 1, total: 3 });
  assert.equal(listed[0].goalTitle, "Inspect installer branch");
  assert.equal(listed[0].taskScope, "覆盖 Windows 全部 11 个示例");
  assert.equal(listed[1].goalTitle, "compiler");
  assert.equal(listed[1].taskScope, "Parser and emitter");
  assert.equal(listed[2].taskScope, "");
  const filtered = await (await fetch(`${base}?scope=conversation&conversationId=${conversation}&limit=1&status=completed`, { headers })).json();
  assert.equal(filtered.runs.length, 1);
  assert.deepEqual(filtered.runs[0].groupProgress, { completed: 1, total: 3 });
  assert.ok(!JSON.stringify(listed).includes("private text"));
  const detail = await (await fetch(base + "/run-1", { headers })).json();
  assert.ok(!JSON.stringify(detail.events.items).includes("private text"));
  assert.equal(detail.events.items[0].itemType, "reasoning");
  assert.deepEqual(await (await parent({})).json(), { reports: [], timeline: [] });
  assert.equal((await parent({}, "run-5")).status, 404);
  assert.equal((await fetch(base + "/run-4/parent-activity", { method: "POST", body: "{}" })).status, 401);

  const agents = path.join(brain, ".system_generated", "subagents");
  const messages = path.join(brain, ".system_generated", "messages");
  const watcher = randomUUID();
  writeJson(path.join(agents, watcher + ".json"), { conversationId: watcher, subagentDescriptor: { role: "Build monitor" } });
  const message = {
    sender: watcher, recipient: conversation, timestamp: new Date().toISOString(),
    sourceMetadata: { contentKind: "CONTENT_KIND_CONVERSATION", tool: { toolCall: { name: "send_message", argumentsJson: "private text" } } },
    content: "private text",
  };
  writeJson(path.join(messages, randomUUID() + ".json"), message);
  writeJson(path.join(messages, randomUUID() + ".json"), { ...message, recipient: randomUUID() });
  writeJson(path.join(messages, randomUUID() + ".json"), { ...message, sender: randomUUID() });
  const report = "résumé final.md";
  writeJson(path.join(brain, report + ".metadata.json"), { userFacing: true, summary: "Build results" });
  fs.writeFileSync(path.join(brain, report), "# Final\nCompiled successfully");
  const activity = await (await parent({})).json();
  assert.deepEqual(activity.reports, [{ name: report, summary: "Build results" }]);
  assert.deepEqual(activity.timeline.map((e: { kind: string }) => e.kind).sort(), ["watcherReported", "watcherWaiting"]);
  assert.ok(!JSON.stringify(activity).includes("private text"));
  assert.equal((await (await parent({ reportName: report })).json()).text, "# Final\nCompiled successfully");
  assert.equal((await parent({ reportName: report }, "run-6")).status, 404);
  writeJson(path.join(brain, report + ".metadata.json"), { userFacing: false });
  assert.equal((await parent({ reportName: report })).status, 404);
});

test("a report requires a regular public markdown file in the actual session directory", t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "agy-report-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const id = randomUUID();
  const dir = path.join(home, ".gemini", "antigravity-insiders", "brain", id);
  const external = path.join(home, "external.md");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(external, "outside");
  for (const file of ["linked.md", "missing-meta.md", "linked-meta.md", "large.md", "implementation_plan.md"]) {
    if (file !== "missing-meta.md" && file !== "linked-meta.md") writeJson(path.join(dir, file + ".metadata.json"), { userFacing: true });
    if (file === "linked.md") fs.symlinkSync(external, path.join(dir, file));
    else fs.writeFileSync(path.join(dir, file), file);
  }
  writeJson(external + ".metadata.json", { userFacing: true });
  fs.symlinkSync(external + ".metadata.json", path.join(dir, "linked-meta.md.metadata.json"));
  fs.truncateSync(path.join(dir, "large.md"), 1024 * 1024 + 1);
  assert.deepEqual(readParentActivity(id, null, home), { reports: [], timeline: [] });
  for (const name of ["../external.md", external, ".system_generated/logs/transcript.jsonl", "linked.md", "missing-meta.md", "large.md", "linked-meta.md"]) {
    assert.equal(readParentActivity(id, name, home), null);
  }
  const other = randomUUID();
  fs.symlinkSync(home, path.join(path.dirname(dir), other));
  assert.equal(readParentActivity(other, "external.md", home), null);
});

test("readParentActivity honors ANTIGRAVITY_APP_DATA_DIR and returns file path for single report reads", (t) => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "agy-parent-appdata-"));
  const customAppData = path.join(tempRoot, "custom-appdata");
  const conversation = randomUUID();
  const brainDir = path.join(customAppData, "brain", conversation);
  const reportFile = path.join(brainDir, "summary-report.md");
  const prevAppData = process.env.ANTIGRAVITY_APP_DATA_DIR;
  process.env.ANTIGRAVITY_APP_DATA_DIR = customAppData;
  t.mock.method(os, "homedir", () => path.join(tempRoot, "empty-home"));
  t.after(() => {
    if (prevAppData === undefined) delete process.env.ANTIGRAVITY_APP_DATA_DIR;
    else process.env.ANTIGRAVITY_APP_DATA_DIR = prevAppData;
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  writeJson(path.join(brainDir, "summary-report.md.metadata.json"), {
    userFacing: true,
    summary: "AppData summary",
  });
  fs.writeFileSync(reportFile, "# Summary Report\n\nBody text.\n");

  const index = readParentActivity(conversation, null) as {
    reports: Array<{ name: string; summary: string }>;
    timeline: unknown[];
  };
  assert.equal(index.reports.length, 1);
  assert.equal(index.reports[0].name, "summary-report.md");
  assert.equal(index.reports[0].summary, "AppData summary");

  const doc = readParentActivity(conversation, "summary-report.md") as {
    name: string;
    path?: string;
    text: string;
  } | null;
  assert.deepEqual(doc, {
    name: "summary-report.md",
    path: fs.realpathSync(reportFile),
    text: "# Summary Report\n\nBody text.\n",
  });
});

test("runsStateCursor and parentReportCursor stay stable when idle and update when a user-facing report changes", (t) => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "agy-parent-cursor-"));
  const stateDir = path.join(tempRoot, "state");
  const appData = path.join(tempRoot, "appdata");
  const runsDir = path.join(stateDir, "runs");
  const conversation = randomUUID();
  const brainDir = path.join(appData, "brain", conversation);
  const prevState = process.env.AGY_ORCH_STATE_DIR;
  const prevAppData = process.env.ANTIGRAVITY_APP_DATA_DIR;
  process.env.AGY_ORCH_STATE_DIR = stateDir;
  process.env.ANTIGRAVITY_APP_DATA_DIR = appData;
  t.mock.method(os, "homedir", () => path.join(tempRoot, "empty-home"));
  t.after(() => {
    if (prevState === undefined) delete process.env.AGY_ORCH_STATE_DIR;
    else process.env.AGY_ORCH_STATE_DIR = prevState;
    if (prevAppData === undefined) delete process.env.ANTIGRAVITY_APP_DATA_DIR;
    else process.env.ANTIGRAVITY_APP_DATA_DIR = prevAppData;
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  fs.mkdirSync(brainDir, { recursive: true });
  writeJson(path.join(runsDir, "run-complete.json"), {
    run_id: "run-complete",
    task_id: "shard-a",
    conversation_id: conversation,
    command: "dispatch",
    backend: "codex",
    cwd: tempRoot,
    effective_cwd: tempRoot,
    started_at: "2026-12-11T04:00:00.000Z",
    execution_status: "completed",
  });

  const panel = createPanelServer({ port: 0, isStandalone: true });
  t.after(() => panel.close());
  const initialCursor = panel.runStore.getStateCursor();
  assert.equal(panel.runStore.getStateCursor(), initialCursor);

  const initialList = panel.runStore.listRuns({
    scope: "conversation",
    conversationId: conversation,
    force: true,
  });
  assert.equal(initialList.runs[0]?.parentReportCursor, "");

  // Write a user-facing report after all child tasks have already completed.
  const reportFile = path.join(brainDir, "final-summary.md");
  const metaFile = reportFile + ".metadata.json";
  fs.writeFileSync(reportFile, "# Final Summary\nInitial draft\n");
  writeJson(metaFile, { userFacing: true, summary: "Final draft" });

  // Forced refresh (or advancing past the 1s throttle) picks up the new report in both cursors.
  const afterCreateList = panel.runStore.listRuns({
    scope: "conversation",
    conversationId: conversation,
    force: true,
  });
  const afterCreateCursor = panel.runStore.getStateCursor();
  assert.notEqual(afterCreateCursor, initialCursor);
  assert.ok(afterCreateList.runs[0]?.parentReportCursor);
  assert.equal(panel.runStore.getStateCursor(), afterCreateCursor);

  // Updating the report file bumps mtime/size and changes both parentReportCursor and stateCursor.
  fs.writeFileSync(reportFile, "# Final Summary\nUpdated content with much longer body\n");
  const updatedTime = new Date(Date.now() + 5000);
  fs.utimesSync(reportFile, updatedTime, updatedTime);
  const afterUpdateList = panel.runStore.listRuns({
    scope: "conversation",
    conversationId: conversation,
    force: true,
  });
  const afterUpdateCursor = panel.runStore.getStateCursor();
  assert.notEqual(afterUpdateList.runs[0]?.parentReportCursor, afterCreateList.runs[0]?.parentReportCursor);
  assert.notEqual(afterUpdateCursor, afterCreateCursor);
});
