import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { pathToFileURL } from "node:url";

import { createPanelServer } from "../sidecars/agy_orch_panel/main.mjs";
import {
  buildRunsQueryString,
  buildSummaryQueryString,
  extractConversationIdFromEvent,
  extractHostContextFromMessage,
  parseConversationIdFromSearch,
  RunsSyncController,
  type RunsListResponse,
} from "../web-src/src/lib/runs-sync.ts";
import type { RunSummary } from "../web-src/src/types.ts";

function writeRunJson(runsDir: string, record: Record<string, unknown>) {
  fs.mkdirSync(runsDir, { recursive: true });
  fs.writeFileSync(path.join(runsDir, `${record.run_id}.json`), JSON.stringify(record), "utf8");
}

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeFakeRun(runId: string, overrides: Partial<RunSummary> = {}): RunSummary {
  return {
    runId,
    taskId: `task-${runId}`,
    command: "dispatch",
    backend: "codex",
    cwd: "/repo",
    effectiveCwd: "/repo",
    executionStatus: "completed",
    startedAt: "2026-12-11T04:00:00.000Z",
    ...overrides,
  };
}

test("backend: #lookupHostContext does not negative-cache empty SQLite state for 30s and runsStateCursor tracks host context arrival", async (t) => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "agy-init-conv-hostctx-"));
  const stateDir = path.join(tmpRoot, "state");
  const appData = path.join(tmpRoot, "appdata");
  const repoDir = path.join(tmpRoot, "repo");
  const worktreeDir = path.join(tmpRoot, "external-wt");
  const runsDir = path.join(stateDir, "runs");

  const prevState = process.env.AGY_ORCH_STATE_DIR;
  const prevAppData = process.env.ANTIGRAVITY_APP_DATA_DIR;
  process.env.AGY_ORCH_STATE_DIR = stateDir;
  process.env.ANTIGRAVITY_APP_DATA_DIR = appData;
  t.after(() => {
    if (prevState === undefined) delete process.env.AGY_ORCH_STATE_DIR;
    else process.env.AGY_ORCH_STATE_DIR = prevState;
    if (prevAppData === undefined) delete process.env.ANTIGRAVITY_APP_DATA_DIR;
    else process.env.ANTIGRAVITY_APP_DATA_DIR = prevAppData;
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  fs.mkdirSync(runsDir, { recursive: true });
  fs.mkdirSync(appData, { recursive: true });
  fs.mkdirSync(repoDir, { recursive: true });
  fs.mkdirSync(worktreeDir, { recursive: true });

  // Seed runs in an external worktree: one belongs to conv-current, one to conv-sibling (no project_id)
  writeRunJson(runsDir, {
    run_id: "run-mine",
    task_id: "mine",
    conversation_id: "conv-current",
    project_id: null,
    command: "dispatch",
    backend: "codex",
    cwd: worktreeDir,
    effective_cwd: worktreeDir,
    execution_status: "completed",
    started_at: "2026-12-11T04:00:01.000Z",
  });
  writeRunJson(runsDir, {
    run_id: "run-sibling",
    task_id: "sibling",
    conversation_id: "conv-sibling",
    project_id: null,
    command: "dispatch",
    backend: "codex",
    cwd: worktreeDir,
    effective_cwd: worktreeDir,
    execution_status: "completed",
    started_at: "2026-12-11T04:00:02.000Z",
  });
  writeRunJson(runsDir, {
    run_id: "run-other-proj",
    task_id: "other",
    conversation_id: "conv-other",
    project_id: "proj-other",
    command: "dispatch",
    backend: "codex",
    cwd: worktreeDir,
    effective_cwd: worktreeDir,
    execution_status: "completed",
    started_at: "2026-12-11T04:00:03.000Z",
  });

  const panel = createPanelServer({ port: 0, isStandalone: true });
  const port = await panel.listen();
  t.after(() => panel.close());
  const base = `http://127.0.0.1:${port}`;
  const headers = { "X-Sidecar-Token": panel.token };

  // 1. First request arrives BEFORE conversation_summaries.db exists and with empty workspaceUris
  const sumBefore = (await (
    await fetch(`${base}/api/summary?conversationId=conv-current&workspaceUris=`, { headers })
  ).json()) as { runsStateCursor: string };
  const convBefore = (await (
    await fetch(`${base}/api/runs?scope=conversation&conversationId=conv-current&workspaceUris=`, { headers })
  ).json()) as { runs: RunSummary[] };
  assert.deepEqual(convBefore.runs.map((r) => r.runId), ["run-mine"]);

  // Workspace query before DB exists has no effectiveRoots, so sibling is not yet recognized as workspace
  const wsBefore = (await (
    await fetch(
      `${base}/api/runs?scope=workspace&conversationId=conv-current&workspaceUris=${encodeURIComponent(pathToFileURL(repoDir).href)}`,
      { headers },
    )
  ).json()) as { runs: RunSummary[] };
  assert.deepEqual(wsBefore.runs.map((r) => r.runId), ["run-mine"]);

  // 2. Immediately flush conversation_summaries.db (well within 30s!)
  const db = new DatabaseSync(path.join(appData, "conversation_summaries.db"));
  db.exec("CREATE TABLE conversation_summaries (conversation_id TEXT, project_id TEXT, workspace_uris TEXT, title TEXT)");
  const repoUriJson = JSON.stringify([pathToFileURL(fs.realpathSync(repoDir)).href]);
  db.prepare("INSERT INTO conversation_summaries VALUES (?, ?, ?, ?)").run("conv-current", null, repoUriJson, "Current Session");
  db.prepare("INSERT INTO conversation_summaries VALUES (?, ?, ?, ?)").run("conv-sibling", null, repoUriJson, "Sibling Session");
  db.close();

  // 3. Very next request (NO 30s wait, even without force=1) must immediately see the new DB context & updated cursor
  const sumAfter = (await (
    await fetch(`${base}/api/summary?conversationId=conv-current&workspaceUris=`, { headers })
  ).json()) as { runsStateCursor: string };
  assert.notEqual(
    sumAfter.runsStateCursor,
    sumBefore.runsStateCursor,
    "runsStateCursor must change once conversation_summaries.db flushes host context",
  );

  const wsAfter = (await (
    await fetch(`${base}/api/runs?scope=workspace&conversationId=conv-current&workspaceUris=`, { headers })
  ).json()) as { runs: RunSummary[] };
  assert.deepEqual(
    wsAfter.runs.map((r) => r.runId).sort(),
    ["run-mine", "run-sibling"],
    "workspace scope should immediately recover sibling run once SQLite flushes (no 30s negative cache)",
  );
  assert.equal(wsAfter.runs.find((r) => r.runId === "run-sibling")?.matchSource, "workspace");
});

test("backend: force=1 and initial conversation scope bypass SCAN_THROTTLE_MS and respect defaultConversationId fallback", async (t) => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "agy-init-conv-force-"));
  const stateDir = path.join(tmpRoot, "state");
  const runsDir = path.join(stateDir, "runs");

  const prevState = process.env.AGY_ORCH_STATE_DIR;
  process.env.AGY_ORCH_STATE_DIR = stateDir;
  t.after(() => {
    if (prevState === undefined) delete process.env.AGY_ORCH_STATE_DIR;
    else process.env.AGY_ORCH_STATE_DIR = prevState;
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  // Seed one unrelated run so #cachedRuns.length > 0 when scan throttle activates
  writeRunJson(runsDir, {
    run_id: "run-unrelated",
    task_id: "unrelated",
    conversation_id: "conv-unrelated",
    command: "dispatch",
    backend: "codex",
    cwd: tmpRoot,
    effective_cwd: tmpRoot,
    execution_status: "completed",
    started_at: "2026-12-11T04:00:00.000Z",
  });

  const panel = createPanelServer({
    port: 0,
    isStandalone: true,
    defaultConversationId: "conv-default",
  });
  const port = await panel.listen();
  t.after(() => panel.close());
  const base = `http://127.0.0.1:${port}`;
  const headers = { "X-Sidecar-Token": panel.token };

  // Standalone preload should expose defaultConversationId when URL has no ?conversationId=
  const preloadText = await (await fetch(`${base}/preload.js`)).text();
  assert.match(preloadText, /conv-default/);

  // Warm the scan cache (sets #lastScanAt = now, #cachedRuns.length = 1)
  const warm = (await (
    await fetch(`${base}/api/runs?scope=all`, { headers })
  ).json()) as { runs: RunSummary[] };
  assert.deepEqual(warm.runs.map((r) => r.runId), ["run-unrelated"]);

  // Immediately write a run for conv-default (well within SCAN_THROTTLE_MS = 250ms)
  writeRunJson(runsDir, {
    run_id: "run-default-1",
    task_id: "default-1",
    conversation_id: "conv-default",
    command: "review-changes",
    backend: "codex",
    cwd: tmpRoot,
    effective_cwd: tmpRoot,
    execution_status: "running",
    started_at: "2026-12-11T04:01:00.000Z",
  });

  // 1. Empty conversationId query falls back to defaultConversationId and immediately detects the new run even without waiting 250ms
  const fallbackRes = (await (
    await fetch(`${base}/api/runs?scope=conversation&conversationId=`, { headers })
  ).json()) as { runs: RunSummary[] };
  assert.deepEqual(fallbackRes.runs.map((r) => r.runId), ["run-default-1"]);

  // 2. Write a second run immediately (now conv-default ALREADY has 1 cached run!) and verify force=1 bypasses throttle
  writeRunJson(runsDir, {
    run_id: "run-default-2",
    task_id: "default-2",
    conversation_id: "conv-default",
    command: "delegate",
    backend: "codex",
    cwd: tmpRoot,
    effective_cwd: tmpRoot,
    execution_status: "running",
    started_at: "2026-12-11T04:02:00.000Z",
  });

  const forcedRuns = (await (
    await fetch(`${base}/api/runs?scope=conversation&conversationId=conv-default&force=1`, { headers })
  ).json()) as { runs: RunSummary[] };
  assert.deepEqual(
    forcedRuns.runs.map((r) => r.runId).sort(),
    ["run-default-1", "run-default-2"],
  );

  const forcedSummary = (await (
    await fetch(`${base}/api/summary?conversationId=conv-default&force=1`, { headers })
  ).json()) as { runningSkillRunsCount: number };
  assert.equal(forcedSummary.runningSkillRunsCount, 2);

  // 3. Explicit conversationId overrides defaultConversationId
  writeRunJson(runsDir, {
    run_id: "run-explicit-1",
    task_id: "explicit-1",
    conversation_id: "conv-explicit",
    command: "dispatch",
    backend: "codex",
    cwd: tmpRoot,
    effective_cwd: tmpRoot,
    execution_status: "completed",
    started_at: "2026-12-11T04:03:00.000Z",
  });
  const explicitRes = (await (
    await fetch(`${base}/api/runs?scope=conversation&conversationId=conv-explicit&force=1`, { headers })
  ).json()) as { runs: RunSummary[] };
  assert.deepEqual(explicitRes.runs.map((r) => r.runId), ["run-explicit-1"]);
});

test("frontend sync: pollTick queuing prevents boot/onWorkspaceChange drop and reads synchronous workspaceUris", async () => {
  const ctrl = new RunsSyncController({ conversationId: "conv-1" });
  assert.equal(ctrl.runScope, "conversation");
  assert.deepEqual(ctrl.workspaceUris, []);

  const observedPolls: Array<{ force: boolean; uris: string[]; conv: string }> = [];
  let idleCount = 0;
  const firstPollGate = deferred<void>();

  // Poll 1 starts before workspaceUris arrive
  const p1 = ctrl.runPoll(
    true,
    async (effectiveForce) => {
      observedPolls.push({
        force: effectiveForce,
        uris: [...ctrl.workspaceUris],
        conv: ctrl.conversationId,
      });
      if (observedPolls.length === 1) {
        await firstPollGate.promise;
      }
    },
    { onIdle: () => { idleCount += 1; } },
  );

  assert.equal(ctrl.pollInFlight, true);
  assert.equal(observedPolls.length, 1);
  assert.deepEqual(observedPolls[0].uris, []);

  // While Poll 1 is in flight, onWorkspaceChange delivers real URIs synchronously and triggers pollTick(true)
  const wsRes = ctrl.applyWorkspaceUris(["file:///repo/app"]);
  assert.equal(wsRes.changed, true);
  assert.deepEqual(ctrl.workspaceUris, ["file:///repo/app"]);

  // Second forced poll MUST NOT be silently dropped; it queues pendingForcePoll
  const p2 = ctrl.runPoll(
    true,
    async () => {
      throw new Error("Should queue into active poll loop, not spawn concurrent poll");
    },
    { onIdle: () => { idleCount += 1; } },
  );
  assert.equal(ctrl.pendingForcePoll, true);

  // Release Poll 1 -> queued Poll 2 immediately runs with the updated workspaceUris and force=true
  firstPollGate.resolve();
  await Promise.all([p1, p2]);

  assert.equal(ctrl.pollInFlight, false);
  assert.equal(ctrl.pendingForcePoll, false);
  assert.equal(idleCount, 1, "onIdle should fire once after all queued polls drain");
  assert.equal(observedPolls.length, 2);
  assert.deepEqual(observedPolls[1], {
    force: true,
    uris: ["file:///repo/app"],
    conv: "conv-1",
  });
});

test("frontend sync: refreshRuns generation guard blocks stale out-of-order responses and stale errors", async () => {
  const ctrl = new RunsSyncController({
    conversationId: "conv-target",
    workspaceUris: ["file:///repo"],
    runScope: "workspace",
  });

  const req1 = deferred<RunsListResponse>();
  const req2 = deferred<RunsListResponse>();
  const requestedUrls: string[] = [];
  let appliedRuns: RunSummary[] = [];
  let applyCount = 0;

  const fetchJson = (url: string) => {
    requestedUrls.push(url);
    return requestedUrls.length === 1 ? req1.promise : req2.promise;
  };

  // Start slow workspace request (seq=1)
  const p1 = ctrl.refreshRuns({
    fetchJson,
    onApply: ({ filteredList }) => {
      applyCount += 1;
      appliedRuns = filteredList;
    },
  });

  // User switches to "conversation" scope -> triggers forced refresh (seq=2)
  ctrl.setRunFilter("conversation", "all");
  const p2 = ctrl.refreshRuns({
    fetchJson,
    force: true,
    onApply: ({ filteredList }) => {
      applyCount += 1;
      appliedRuns = filteredList;
    },
  });

  assert.equal(requestedUrls.length, 2);
  assert.match(requestedUrls[0], /scope=workspace/);
  assert.match(requestedUrls[1], /scope=conversation/);
  assert.match(requestedUrls[1], /force=1/);

  // Fast conversation request resolves FIRST
  const convRun = makeFakeRun("run-conv-1", { conversationId: "conv-target", matchSource: "conversation" });
  req2.resolve({ runs: [convRun], archivedCount: 0, staleCount: 0 });
  const r2 = await p2;
  assert.equal(r2.applied, true);
  assert.equal(r2.stale, false);
  assert.deepEqual(appliedRuns.map((r) => r.runId), ["run-conv-1"]);
  assert.equal(applyCount, 1);

  // Slow workspace request resolves LATE -> must be discarded without overwriting state
  const staleWsRun = makeFakeRun("run-old-ws", { matchSource: "workspace" });
  req1.resolve({ runs: [staleWsRun], archivedCount: 3, staleCount: 2 });
  const r1 = await p1;
  assert.equal(r1.applied, false);
  assert.equal(r1.stale, true);
  assert.equal(applyCount, 1);
  assert.deepEqual(appliedRuns.map((r) => r.runId), ["run-conv-1"]);

  // Stale rejection must also be ignored once a newer request is in flight
  const req3 = deferred<RunsListResponse>();
  const req4 = deferred<RunsListResponse>();
  const p3 = ctrl.refreshRuns({ fetchJson: () => req3.promise });
  const p4 = ctrl.refreshRuns({ fetchJson: () => req4.promise, force: true });
  req3.reject(new Error("stale timeout"));
  const r3 = await p3;
  assert.equal(r3.applied, false);
  assert.equal(r3.stale, true);
  req4.resolve({ runs: [convRun] });
  const r4 = await p4;
  assert.equal(r4.applied, true);
});

test("frontend sync: late conversationId from sidecar/URL/postMessage auto-switches scope unless user manually pinned scope", async (t) => {
  // 1. Query / event / postMessage extractors
  assert.equal(parseConversationIdFromSearch("?foo=1&conversationId=conv-url-1"), "conv-url-1");
  assert.equal(parseConversationIdFromSearch("", "#/pane?conversation_id=conv-hash-1"), "conv-hash-1");
  assert.equal(extractConversationIdFromEvent("conv-direct"), "conv-direct");
  assert.equal(extractConversationIdFromEvent({ payload: { conversationId: "conv-nested" } }), "conv-nested");
  assert.equal(extractConversationIdFromEvent(null), "");
  assert.equal(extractHostContextFromMessage({ type: "theme-change", theme: "dark" }), null);
  assert.deepEqual(
    extractHostContextFromMessage({
      type: "ag-sidecar-context",
      payload: { conversationId: "conv-msg-1", workspaceUris: ["file:///ws-a", "file:///ws-a"] },
    }),
    { conversationId: "conv-msg-1", conversationExplicit: true, workspaceUris: ["file:///ws-a"] },
  );
  assert.deepEqual(
    extractHostContextFromMessage({ type: "conversation-change", conversationId: "" }),
    { conversationId: "", conversationExplicit: true },
  );
  assert.match(buildSummaryQueryString({ conversationId: "c1", workspaceUris: [], force: true }), /force=1/);
  assert.match(
    buildRunsQueryString({
      scope: "conversation",
      command: "all",
      conversationId: "c1",
      workspaceUris: [],
      archived: "active",
      force: true,
    }),
    /scope=conversation.*force=1|force=1.*scope=conversation/,
  );

  // 2. Starts with empty conversationId -> defaults to "workspace", then late sidecar.conversationId arrives
  const ctrl = new RunsSyncController({ conversationId: "" });
  assert.equal(ctrl.runScope, "workspace");
  assert.equal(ctrl.userSelectedScope, false);

  ctrl.markRunsPolled("cursor-1|workspace|all|active||");
  const lateSync = ctrl.syncConversationId({ sidecar: { conversationId: "conv-late" } });
  assert.equal(lateSync.changed, true);
  assert.equal(lateSync.scopeChanged, true);
  assert.equal(ctrl.conversationId, "conv-late");
  assert.equal(ctrl.runScope, "conversation");
  assert.equal(ctrl.lastRunsPollKey, "", "conversationId arrival must invalidate lastRunsPollKey");

  // 3. Explicit host push via postMessage survives polling even if window.sidecar.conversationId lags behind
  const pushedSync = ctrl.syncConversationId({ sidecar: { conversationId: "conv-late" }, pushed: "conv-pushed" });
  assert.equal(pushedSync.changed, true);
  assert.equal(ctrl.conversationId, "conv-pushed");
  const pollRecheck = ctrl.syncConversationId({ sidecar: { conversationId: "conv-late" } });
  assert.equal(pollRecheck.changed, false);
  assert.equal(ctrl.conversationId, "conv-pushed");
  // Once window.sidecar.conversationId updates to a newer value, adopt it
  const sidecarMoved = ctrl.syncConversationId({ sidecar: { conversationId: "conv-host-newer" } });
  assert.equal(sidecarMoved.changed, true);
  assert.equal(ctrl.conversationId, "conv-host-newer");

  // 4. If user manually chooses "workspace", subsequent conversationId updates keep "workspace"
  ctrl.setRunFilter("workspace", "all");
  assert.equal(ctrl.userSelectedScope, true);
  const nextConv = ctrl.syncConversationId({ sidecar: { conversationId: "conv-after-manual" } });
  assert.equal(nextConv.changed, true);
  assert.equal(nextConv.scopeChanged, false);
  assert.equal(ctrl.conversationId, "conv-after-manual");
  assert.equal(ctrl.runScope, "workspace");

  // 5. End-to-end against live panel server: late conversationId + switch to "conversation" detects existing run on first call
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "agy-init-conv-e2e-"));
  const stateDir = path.join(tmpRoot, "state");
  const runsDir = path.join(stateDir, "runs");
  const prevState = process.env.AGY_ORCH_STATE_DIR;
  process.env.AGY_ORCH_STATE_DIR = stateDir;
  t.after(() => {
    if (prevState === undefined) delete process.env.AGY_ORCH_STATE_DIR;
    else process.env.AGY_ORCH_STATE_DIR = prevState;
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  writeRunJson(runsDir, {
    run_id: "run-existing-conv",
    task_id: "existing-task",
    conversation_id: "conv-live-99",
    command: "dispatch",
    backend: "codex",
    cwd: tmpRoot,
    effective_cwd: tmpRoot,
    execution_status: "completed",
    started_at: "2026-12-11T05:00:00.000Z",
  });

  const panel = createPanelServer({ port: 0, isStandalone: true });
  const port = await panel.listen();
  t.after(() => panel.close());
  const base = `http://127.0.0.1:${port}`;
  const headers = { "X-Sidecar-Token": panel.token };

  const liveCtrl = new RunsSyncController({ conversationId: "" });
  const fetchJson = async (relUrl: string) => {
    const res = await fetch(`${base}${relUrl}`, { headers });
    assert.equal(res.status, 200);
    return (await res.json()) as RunsListResponse;
  };

  // User starts in workspace (empty conversationId), then host populates sidecar.conversationId right as user clicks "当前会话"
  liveCtrl.setRunFilter("conversation", "all");
  liveCtrl.syncConversationId({ sidecar: { conversationId: "conv-live-99" } });
  let shown: RunSummary[] = [];
  const res = await liveCtrl.refreshRuns({
    fetchJson,
    force: true,
    onApply: ({ filteredList }) => {
      shown = filteredList;
    },
  });
  assert.equal(res.applied, true);
  assert.deepEqual(shown.map((r) => r.runId), ["run-existing-conv"]);
  assert.equal(shown[0].matchSource, "conversation");
});

test("frontend sync: stale async getConversationId/getWorkspaceUris never overwrite newer host-pushed events", async (t) => {
  // 1. Exact Codex repro: user clicks "当前会话" while async getConversationId() is in flight,
  // host pushes conversation B, then older getConversationId() resolves with A -> B MUST stay active
  // and subsequent polls MUST keep querying B (returning B's existing runs).
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "agy-stale-conv-race-"));
  const stateDir = path.join(tmpRoot, "state");
  const runsDir = path.join(stateDir, "runs");
  const prevState = process.env.AGY_ORCH_STATE_DIR;
  process.env.AGY_ORCH_STATE_DIR = stateDir;
  t.after(() => {
    if (prevState === undefined) delete process.env.AGY_ORCH_STATE_DIR;
    else process.env.AGY_ORCH_STATE_DIR = prevState;
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  writeRunJson(runsDir, {
    run_id: "run-conv-B",
    task_id: "task-B",
    conversation_id: "conv-B",
    command: "dispatch",
    backend: "codex",
    cwd: tmpRoot,
    effective_cwd: tmpRoot,
    execution_status: "completed",
    started_at: "2026-12-11T06:00:00.000Z",
  });

  const panel = createPanelServer({ port: 0, isStandalone: true });
  const port = await panel.listen();
  t.after(() => panel.close());
  const base = `http://127.0.0.1:${port}`;
  const headers = { "X-Sidecar-Token": panel.token };

  const ctrl = new RunsSyncController({ conversationId: "" });
  ctrl.setRunFilter("conversation", "all");

  // Start async getConversationId() while conversationId is still empty
  const slowGetter = deferred<string>();
  const snapA = ctrl.beginConversationFetch({ sidecar: { conversationId: "" } });

  // Before slowGetter returns, host pushes conv-B via onConversationChange / postMessage
  const pushedB = ctrl.syncConversationId({ sidecar: { conversationId: "" }, pushed: "conv-B" });
  assert.equal(pushedB.changed, true);
  assert.equal(ctrl.conversationId, "conv-B");

  // Now slowGetter resolves late with stale conv-A
  slowGetter.resolve("conv-A");
  const lateA = ctrl.syncConversationId({
    sidecar: { conversationId: "" },
    pushed: await slowGetter.promise,
    fetchSnapshot: snapA,
  });
  assert.equal(lateA.changed, false);
  assert.equal(lateA.stale, true);
  assert.equal(ctrl.conversationId, "conv-B", "stale getConversationId() must not overwrite pushed conv-B");

  // Subsequent poll / refresh MUST query conv-B and return B's existing run
  const queriedUrls: string[] = [];
  let shown: RunSummary[] = [];
  const res = await ctrl.refreshRuns({
    fetchJson: async (relUrl) => {
      queriedUrls.push(relUrl);
      const r = await fetch(`${base}${relUrl}`, { headers });
      assert.equal(r.status, 200);
      return (await r.json()) as RunsListResponse;
    },
    force: true,
    onApply: ({ filteredList }) => {
      shown = filteredList;
    },
  });
  assert.equal(res.applied, true);
  assert.ok(queriedUrls.every((u) => u.includes("conversationId=conv-B")));
  assert.deepEqual(shown.map((r) => r.runId), ["run-conv-B"]);

  // 2. Concurrent async getConversationId() calls resolving out of order: newer fetch wins
  const ctrl2 = new RunsSyncController({ conversationId: "" });
  const snap1 = ctrl2.beginConversationFetch({ sidecar: { conversationId: "" } });
  const snap2 = ctrl2.beginConversationFetch({ sidecar: { conversationId: "" } });
  const res2 = ctrl2.syncConversationId({ sidecar: { conversationId: "" }, pushed: "conv-newer", fetchSnapshot: snap2 });
  assert.equal(res2.changed, true);
  assert.equal(ctrl2.conversationId, "conv-newer");
  const res1 = ctrl2.syncConversationId({ sidecar: { conversationId: "" }, pushed: "conv-older", fetchSnapshot: snap1 });
  assert.equal(res1.changed, false);
  assert.equal(res1.stale, true);
  assert.equal(ctrl2.conversationId, "conv-newer");

  // 3. Synchronous sidecar.conversationId advance while async getConversationId() is in flight
  const ctrl3 = new RunsSyncController({ conversationId: "" });
  const snap3 = ctrl3.beginConversationFetch({ sidecar: { conversationId: "" } });
  const res3 = ctrl3.syncConversationId({
    sidecar: { conversationId: "conv-live-sync" },
    pushed: "conv-stale-async",
    fetchSnapshot: snap3,
  });
  assert.equal(res3.changed, true);
  assert.equal(res3.stale, true);
  assert.equal(ctrl3.conversationId, "conv-live-sync");

  // 4. Stale async getWorkspaceUris() must not overwrite newer onWorkspaceChange push
  const ctrl4 = new RunsSyncController({ conversationId: "conv-1" });
  const wsSnap = ctrl4.beginWorkspaceFetch();
  const wsPush = ctrl4.applyWorkspaceUris(["file:///repo/new"]);
  assert.equal(wsPush.changed, true);
  const wsLate = ctrl4.applyWorkspaceUris(["file:///repo/old"], { fetchSnapshot: wsSnap });
  assert.equal(wsLate.changed, false);
  assert.equal(wsLate.stale, true);
  assert.deepEqual(ctrl4.workspaceUris, ["file:///repo/new"]);
});
