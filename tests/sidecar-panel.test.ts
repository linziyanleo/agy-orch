import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";

import { createPanelServer } from "../sidecars/agy_orch_panel/main.mjs";
import { saveRun, saveRunPacket } from "../skills/agy-orch/scripts/runtime/store.ts";

function makeTempDir(prefix: string) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function initGitRepo(dir: string) {
  execFileSync("git", ["init", "-q"], { cwd: dir });
  execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: dir });
  execFileSync("git", ["config", "user.name", "Test"], { cwd: dir });
  fs.writeFileSync(path.join(dir, "app.ts"), "export const v = 1;\n", "utf8");
  execFileSync("git", ["add", "app.ts"], { cwd: dir });
  execFileSync("git", ["commit", "-q", "-m", "init"], { cwd: dir });
}

function writeFakeCodexAppServer(dir: string): string {
  const binPath = path.join(dir, "fake-codex.mjs");
  const script = `#!/usr/bin/env node
import readline from "node:readline";

if (process.argv.includes("--version")) {
  console.log("codex-cli 0.175.0-mock");
  process.exit(0);
}

const rl = readline.createInterface({ input: process.stdin });
let threadSeq = 1;
let turnSeq = 1;
let srvReqId = 100;
const threads = new Map();
const pendingApprovals = new Map();

function send(obj) {
  process.stdout.write(JSON.stringify(obj) + "\\n");
}

rl.on("line", (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.id !== undefined && !msg.method) {
    // Response to our serverRequest
    const pending = pendingApprovals.get(msg.id);
    if (pending) {
      pendingApprovals.delete(msg.id);
      send({ method: "serverRequest/resolved", params: { threadId: pending.threadId, requestId: msg.id } });
      const accepted = msg.result?.decision === "accept" || msg.result?.decision === "acceptForSession";
      send({
        method: "item/agentMessage/delta",
        params: {
          threadId: pending.threadId,
          turnId: pending.turnId,
          itemId: "msg-" + pending.turnId,
          delta: accepted ? "Command approved and executed." : "Command was declined.",
        },
      });
      send({
        method: "item/completed",
        params: {
          threadId: pending.threadId,
          turnId: pending.turnId,
          item: {
            id: "msg-" + pending.turnId,
            type: "agentMessage",
            text: accepted ? "Command approved and executed." : "Command was declined.",
          },
        },
      });
      send({
        method: "turn/completed",
        params: {
          threadId: pending.threadId,
          turn: { id: pending.turnId, status: accepted ? "completed" : "interrupted", durationMs: 42 },
        },
      });
    }
    return;
  }

  const { id, method, params = {} } = msg;
  if (method === "initialize") {
    send({ id, result: { userAgent: "mock", codexHome: "/tmp/mock", platformOs: "macos" } });
    return;
  }
  if (method === "initialized") return;
  if (method === "model/list") {
    send({
      id,
      result: {
        data: [
          {
            id: "gpt-6.2-sol",
            displayName: "GPT-6.2-Sol",
            isDefault: true,
            defaultReasoningEffort: "low",
            supportedReasoningEfforts: ["low", "medium", "high", "xhigh", "max", "ultra"],
            serviceTiers: [{ id: "priority", name: "Fast" }, { id: "ultrafast", name: "Ultrafast" }],
          },
        ],
      },
    });
    return;
  }
  if (method === "config/read") {
    send({
      id,
      result: {
        config: {
          model: "gpt-6.2-sol",
          model_reasoning_effort: "ultra",
          sandbox_mode: "workspace-write",
          approval_policy: "on-request",
          service_tier: "priority",
        },
      },
    });
    return;
  }
  if (method === "thread/list") {
    send({ id, result: { data: [...threads.values()] } });
    return;
  }
  if (method === "thread/start") {
    const tid = "th_mock_" + threadSeq++;
    const th = { id: tid, cwd: params.cwd, name: "Mock Thread", turns: [] };
    threads.set(tid, th);
    send({
      id,
      result: {
        thread: th,
        model: params.model || "gpt-5.4",
        sandbox: { type: params.sandbox === "workspace-write" ? "workspaceWrite" : "readOnly" },
        approvalPolicy: params.approvalPolicy || "on-request",
        reasoningEffort: "high",
      },
    });
    return;
  }
  if (method === "thread/resume") {
    const tid = params.threadId;
    const th = {
      id: tid,
      cwd: params.cwd,
      name: "Resumed Thread",
      turns: [
        {
          id: "turn_hist_1",
          status: "completed",
          items: [
            { id: "u1", type: "userMessage", content: [{ type: "text", text: "Original skill prompt" }] },
            { id: "a1", type: "agentMessage", text: "Original skill analysis" },
          ],
        },
      ],
    };
    threads.set(tid, th);
    send({
      id,
      result: {
        thread: th,
        model: "gpt-5.4",
        sandbox: { type: "readOnly" },
        approvalPolicy: params.approvalPolicy || "on-request",
        reasoningEffort: "high",
      },
    });
    return;
  }
  if (method === "thread/read") {
    const th = threads.get(params.threadId);
    if (!th && params.threadId === "codex-sess-demo-1") {
      send({ id, result: { thread: { id: params.threadId, turns: [{ items: [
        { type: "userMessage", content: [{ type: "text", text: "Question" }] },
        { type: "agentMessage", text: "Answer" },
      ] }] } } });
      return;
    }
    send({ id, result: { thread: th || { id: params.threadId, turns: [] } } });
    return;
  }
  if (method === "turn/start") {
    if (params.input?.[0]?.text === "NEED_APPROVAL please run tests" && params.sandboxPolicy?.type !== "workspaceWrite") {
      send({ id, error: { code: -32602, message: "Expected the selected sandbox policy" } }); return;
    }
    const turnId = "turn_" + turnSeq++;
    const text = params.input?.[0]?.text || "";
    send({ id, result: { turn: { id: turnId, status: "inProgress" } } });
    send({ method: "turn/started", params: { threadId: params.threadId, turn: { id: turnId, status: "inProgress" } } });

    if (text.includes("NEED_APPROVAL")) {
      const reqId = srvReqId++;
      pendingApprovals.set(reqId, { threadId: params.threadId, turnId });
      send({
        id: reqId,
        method: "item/commandExecution/requestApproval",
        params: {
          threadId: params.threadId,
          turnId,
          itemId: "cmd-" + turnId,
          command: "npm test",
          cwd: "/tmp",
          reason: "Run unit tests",
          availableDecisions: ["accept", "acceptForSession", "cancel"],
        },
      });
      return;
    }

    send({
      method: "item/agentMessage/delta",
      params: { threadId: params.threadId, turnId, itemId: "msg-" + turnId, delta: "Echo: " + text },
    });
    send({
      method: "item/completed",
      params: { threadId: params.threadId, turnId, item: { id: "msg-" + turnId, type: "agentMessage", text: "Echo: " + text } },
    });
    send({
      method: "turn/completed",
      params: { threadId: params.threadId, turn: { id: turnId, status: "completed", durationMs: 25 } },
    });
    return;
  }
  if (method === "turn/steer") {
    send({ id, result: { turnId: params.expectedTurnId } });
    return;
  }
  if (method === "turn/interrupt") {
    send({ id, result: {} });
    send({
      method: "turn/completed",
      params: { threadId: params.threadId, turn: { id: params.turnId, status: "interrupted", durationMs: 10 } },
    });
    return;
  }
  send({ id, error: { code: -32601, message: "Method not found: " + method } });
});
`;
  fs.writeFileSync(binPath, script, { mode: 0o755 });
  return binPath;
}

test("sidecar panel: auth, Phase 1 runs/events/diff/dispose, and Phase 2 app-server interactive + takeover flow", async (t) => {
  const tmp = makeTempDir("agy-panel-test-");
  const stateDir = path.join(tmp, "state");
  const repoDir = path.join(tmp, "repo");
  fs.mkdirSync(repoDir, { recursive: true });
  initGitRepo(repoDir);
  fs.writeFileSync(path.join(repoDir, "app.ts"), "export const v = 2;\n", "utf8");

  const prevStateDir = process.env.AGY_ORCH_STATE_DIR;
  process.env.AGY_ORCH_STATE_DIR = stateDir;
  t.after(() => {
    if (prevStateDir === undefined) delete process.env.AGY_ORCH_STATE_DIR;
    else process.env.AGY_ORCH_STATE_DIR = prevStateDir;
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  // Seed a realistic Phase 1 review-changes run
  const runId = "run-panel-demo-1";
  const eventsPath = path.join(stateDir, "runs", `${runId}.events.jsonl`);
  fs.mkdirSync(path.dirname(eventsPath), { recursive: true });
  fs.writeFileSync(
    eventsPath,
    [
      JSON.stringify({ type: "thread.started", thread_id: "codex-sess-demo-1" }),
      JSON.stringify({ type: "item.completed", item: { type: "command_execution", command: "git diff", exit_code: 0, aggregated_output: "+export const v = 2;" } }),
      JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "Found 1 blocking issue." } }),
    ].join("\n") + "\n",
    "utf8"
  );

  saveRunPacket(runId, {
    original_request: "Review version bump",
    goal: "Check app.ts version change",
    acceptance_criteria: ["No regressions"],
    constraints: [],
    non_goals: [],
    relevant_files: ["app.ts"],
  });
  saveRun({
    run_id: runId,
    task_id: "task-panel-1",
    conversation_id: "11111111-2222-3333-4444-555555555555",
    conversation_id_source: "host_env",
    command: "review-changes",
    role: "reviewer",
    backend: "codex",
    model: "gpt-5.4",
    effort: "high",
    sandbox: "read-only",
    timeout_sec: 600,
    round: 1,
    max_rounds: 2,
    resumed_from_session_id: null,
    cwd: repoDir,
    effective_cwd: repoDir,
    worktree_path: null,
    execution_status: "completed",
    acceptance_status: "pending_triage",
    failure_kind: null,
    failure_message: null,
    pid: null,
    pgid: null,
    worker_pid: null,
    exit_code: 0,
    signal: null,
    backend_session_id: "codex-sess-demo-1",
    pre_fingerprint: { digest: "old", is_git: true, head: "abc", entries: {}, computed_at: new Date().toISOString() },
    post_fingerprint: { digest: "old", is_git: true, head: "abc", entries: {}, computed_at: new Date().toISOString() },
    changed_files: ["app.ts"],
    boundary_violation: false,
    boundary_violations: [],
    verdict_valid: true,
    freshness_status: "fresh",
    parsed_output: {
      verdict: "changes_requested",
      summary: "One blocking bug in app.ts",
      findings: [
        {
          id: "F1",
          category: "real_defect",
          blocking: true,
          title: "Version constant changed unexpectedly",
          evidence: "app.ts:1 sets v = 2",
          trigger: "Import app.ts",
          impact: "Downstream checks expect 1",
          minimal_fix: "Restore v = 1 or update callers",
          files: ["app.ts"],
        },
        { id: "F2", category: "optional_polish", blocking: false, title: "Improve the label", evidence: "app.ts:1", trigger: "Read the label", impact: "Clarity", minimal_fix: "Rename the label", files: [] },
      ],
    },
    dispositions: [],
    started_at: new Date().toISOString(),
    ended_at: new Date().toISOString(),
    raw_events_path: eventsPath,
    stderr_path: path.join(stateDir, "runs", `${runId}.stderr.log`),
    prompt_path: path.join(stateDir, "runs", `${runId}.prompt.txt`),
    last_message_path: path.join(stateDir, "runs", `${runId}.last.json`),
  });

  const fakeCodex = writeFakeCodexAppServer(tmp);
  const token = "secret-sidecar-token-123";
  const panel = createPanelServer({
    port: 0,
    token,
    isStandalone: true,
    defaultWorkspace: repoDir,
    codexBinaryPath: fakeCodex,
  });
  const port = await panel.listen();
  t.after(async () => {
    await panel.close();
  });

  const base = `http://127.0.0.1:${port}`;
  const authHeaders = { "X-Sidecar-Token": token, "Content-Type": "application/json" };

  // 1. Static shell routes work without token; mutations and invalid tokens return 401
  const paneRes = await fetch(`${base}/pane`);
  assert.equal(paneRes.status, 200);
  const paneHtml = await paneRes.text();
  assert.match(paneHtml, /Orch Console/);
  assert.match(paneHtml, /\/i18n\.js/);
  assert.match(paneHtml, /\/logo\.png/);
  assert.doesNotMatch(paneHtml, /type="module"/);

  const logoRes = await fetch(`${base}/logo.png`);
  assert.equal(logoRes.status, 200);
  assert.match(logoRes.headers.get("content-type") || "", /image\/png/);
  const logoBytes = Buffer.from(await logoRes.arrayBuffer());
  assert.deepEqual([...logoBytes.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);

  const scripts = [...paneHtml.matchAll(/<script src="([^"]+)"/g)].map(match => match[1]);
  assert.deepEqual(
    scripts.slice(-3).map((src) => src.replace(/\?v=[0-9a-f]{12}$/, "")),
    ["/model-picker.js", "/role-form.js", "/app.js"],
  );
  assert.ok(scripts.slice(-3).every((src) => /\?v=[0-9a-f]{12}$/.test(src)));
  const pickerAsset = await fetch(`${base}/model-picker.js`);
  assert.equal(pickerAsset.status, 200);
  assert.match(pickerAsset.headers.get("content-type") || "", /javascript/);
  const pickerRuntime: { agyOrchModelPicker?: { mount: Function } } = {};
  new Function("globalThis", await pickerAsset.text())(pickerRuntime);
  assert.equal(typeof pickerRuntime.agyOrchModelPicker?.mount, "function");

  const i18nRes = await fetch(`${base}/i18n.js`);
  assert.equal(i18nRes.status, 200);
  const i18nCode = await i18nRes.text();
  assert.match(i18nCode, /Orch 控制台/);
  assert.match(i18nCode, /Orch Console/);
  const i18nBox: { agyOrchI18n?: { normalizeLang: (s: string) => string | null; t: (l: string, k: string) => string } } = {};
  new Function("globalThis", i18nCode)(i18nBox);
  assert.equal(i18nBox.agyOrchI18n?.normalizeLang("zh-CN"), "zh-CN");
  assert.equal(i18nBox.agyOrchI18n?.normalizeLang("zh-TW"), "zh-CN");
  assert.equal(i18nBox.agyOrchI18n?.normalizeLang("en-US"), "en");
  assert.equal(i18nBox.agyOrchI18n?.normalizeLang("ja-JP"), "en");
  assert.equal(i18nBox.agyOrchI18n?.normalizeLang("fr"), "en");
  assert.equal(i18nBox.agyOrchI18n?.t("zh-CN", "appTitle"), "Orch 控制台");
  assert.equal(i18nBox.agyOrchI18n?.t("ja", "appTitle"), "Orch Console");
  assert.equal(i18nBox.agyOrchI18n?.t("zh-CN", "langZh"), "中");
  assert.equal(i18nBox.agyOrchI18n?.t("en", "langEn"), "En");

  const badTokenGet = await fetch(`${base}/api/runs`, { headers: { "X-Sidecar-Token": "wrong-token" } });
  assert.equal(badTokenGet.status, 401);

  const unauthPost = await fetch(`${base}/api/system/hot-reload`, { method: "POST", body: "{}" });
  assert.equal(unauthPost.status, 401);

  const capRes = await fetch(`${base}/api/capabilities`, { headers: authHeaders });
  assert.equal(capRes.status, 200);
  const capJson = (await capRes.json()) as {
    uiLang: string;
    models: Array<{ id: string; serviceTiers?: Array<{ id: string }> }>;
    defaults: { model: string; effort: string; sandbox: string; approvalPolicy: string; serviceTier: string };
    options: { sandboxes: unknown[]; approvalPolicies: unknown[] };
  };
  assert.ok(capJson.uiLang === "zh-CN" || capJson.uiLang === "en");
  assert.equal(capJson.defaults.model, "gpt-6.2-sol");
  assert.equal(capJson.defaults.effort, "ultra");
  assert.equal(capJson.defaults.sandbox, "workspace-write");
  assert.equal(capJson.defaults.serviceTier, "priority");
  assert.ok(capJson.options.sandboxes.length >= 3);
  assert.ok(capJson.options.approvalPolicies.length >= 3);
  assert.ok(capJson.models[0]?.serviceTiers?.some((t) => t.id === "ultrafast"));

  const updateStatusRes = await fetch(`${base}/api/system/update-status`, { headers: authHeaders });
  assert.equal(updateStatusRes.status, 200);
  const updateStatus = (await updateStatusRes.json()) as { sidecarVersion: string; bootId: string; git: { isGitRepo: boolean } };
  assert.ok(updateStatus.bootId);
  assert.equal(typeof updateStatus.git.isGitRepo, "boolean");

  const frameRes = await fetch(`${base}/api/frame`, { headers: authHeaders });
  assert.equal(frameRes.status, 404);

  // 2. Phase 1: list runs, detail, diff, path traversal guard, dispose, share-preview
  const runsRes = await fetch(
    `${base}/api/runs?scope=conversation&conversationId=11111111-2222-3333-4444-555555555555`,
    { headers: authHeaders }
  );
  assert.equal(runsRes.status, 200);
  const runsData = (await runsRes.json()) as { runs: Array<{ runId: string; matchSource: string; canTakeover: boolean }> };
  assert.equal(runsData.runs.length, 1);
  assert.equal(runsData.runs[0].runId, runId);
  assert.equal(runsData.runs[0].matchSource, "conversation");
  assert.equal(runsData.runs[0].canTakeover, true);
  const history = await (await fetch(`${base}/api/runs/${runId}/history`, { headers: authHeaders })).json();
  assert.deepEqual(history.entries, [{ role: "user", text: "Question" }, { role: "assistant", text: "Answer" }]);
  assert.equal(panel.codexSupervisor.linkedThreadsByRunId.size, 0);

  const detailRes = await fetch(`${base}/api/runs/${runId}`, { headers: authHeaders });
  assert.equal(detailRes.status, 200);
  const detail = (await detailRes.json()) as { events: { items: unknown[] }; parsedOutput: { findings: unknown[] } };
  assert.equal(detail.events.items.length, 3);
  assert.equal(detail.parsedOutput.findings.length, 2);

  const leanUrl = `${base}/api/runs/${runId}?includeEvents=0`;
  const logLookups = t.mock.method(fs, "lstatSync");
  const lean = await (await fetch(leanUrl, { headers: authHeaders })).json();
  assert.ok(!logLookups.mock.calls.some(call => call.arguments[0] === eventsPath));
  logLookups.mock.restore();
  assert.equal("events" in lean, false);
  assert.deepEqual(lean.parsedOutput, detail.parsedOutput);
  assert.equal(lean.resultSources.events, eventsPath);
  const unchanged = await fetch(`${leanUrl}&ifRevision=${encodeURIComponent(lean.detailRevision)}`, { headers: authHeaders });
  assert.deepEqual(await unchanged.json(), { unchanged: true });
  fs.renameSync(repoDir, repoDir + "-offline");
  try {
    const offline = await (await fetch(`${leanUrl}&ifRevision=${encodeURIComponent(lean.detailRevision)}`, { headers: authHeaders })).json();
    assert.equal(offline.canTakeover, false);
    assert.equal(offline.takeoverBlockedReason, "missing_directory");
    assert.notEqual(offline.detailRevision, lean.detailRevision);
  } finally {
    fs.renameSync(repoDir + "-offline", repoDir);
  }
  const tailUrl = `${base}/api/runs/${runId}/events?limit=2`;
  const recent = await (await fetch(tailUrl, { headers: authHeaders })).json();
  const earlier = await (await fetch(`${tailUrl}&before=${encodeURIComponent(recent.nextBefore)}`, { headers: authHeaders })).json();
  assert.equal(earlier.endOffset, recent.startOffset);
  assert.equal(earlier.nextBefore, null);
  assert.deepEqual([...earlier.items, ...recent.items].map((e: { itemType: string }) => e.itemType), ["system", "command_execution", "agent_message"]);
  assert.equal((await fetch(`${tailUrl}&before=nope`, { headers: authHeaders })).status, 400);

  const diffRes = await fetch(`${base}/api/runs/${runId}/diff?file=app.ts`, { headers: authHeaders });
  assert.equal(diffRes.status, 200);
  const diffJson = (await diffRes.json()) as { unifiedDiff: string };
  assert.match(diffJson.unifiedDiff, /\+export const v = 2;/);

  const escapeDiff = await fetch(`${base}/api/runs/${runId}/diff?file=../../etc/passwd`, { headers: authHeaders });
  assert.equal(escapeDiff.status, 403);

  const disposeRes = await fetch(`${base}/api/runs/${runId}/dispose`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({
      decisions: [{ finding_id: "F1", action: "minimal_fix", reason: "Update callers to v2" }],
    }),
  });
  assert.equal(disposeRes.status, 200);
  const updated = await (await fetch(`${leanUrl}&ifRevision=${encodeURIComponent(lean.detailRevision)}`, { headers: authHeaders })).json();
  assert.notEqual(updated.detailRevision, lean.detailRevision);
  assert.equal(updated.parsedOutput.findings[0].disposition.action, "minimal_fix");
  const disposed = (await disposeRes.json()) as { unresolvedBlockingIds: string[] };
  assert.deepEqual(disposed.unresolvedBlockingIds, []);

  // A second card saves independently and leaves the earlier finding resolved.
  const updateFinding = async (finding_id: string, action: string, reason: string) => {
    const response = await fetch(`${base}/api/runs/${runId}/dispose`, {
      method: "POST", headers: authHeaders,
      body: JSON.stringify({ mode: "update", decisions: [{ finding_id, action, reason }] }),
    });
    assert.equal(response.status, 200);
    return response.json();
  };
  await updateFinding("F2", "defer", "After the version fix");
  const revised = await updateFinding("F2", "accept", "Label updated");
  const [first, second] = revised.run.parsedOutput.findings;
  assert.equal(first.disposition.action, "minimal_fix");
  assert.equal(first.history.length, 1);
  assert.deepEqual(second.history.map((d: { action: string }) => d.action), ["defer", "accept"]);
  assert.deepEqual(revised.unresolvedBlockingIds, []);
  const preview = await (await fetch(`${base}/api/runs/${runId}/share-preview`, {headers: authHeaders})).json();
  assert.deepEqual(preview.sections.map((s: { key: string }) => s.key), ["shareIntro", "shareContext", "shareFiles", "shareDecisions"]);
  assert.equal(preview.markdown, preview.sections.map((s: { markdown: string }) => s.markdown).join("\n\n"));

  // 3. Phase 1 -> Phase 2 Takeover (`resume-from-run`)
  const takeoverRes = await fetch(`${base}/api/codex/threads/resume-from-run`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({ runId }),
  });
  assert.equal(takeoverRes.status, 200);
  const takenOver = (await takeoverRes.json()) as {
    thread: { threadId: string; originRun: { runId: string }; turns: unknown[] };
  };
  assert.equal(takenOver.thread.threadId, "codex-sess-demo-1");
  assert.equal(takenOver.thread.originRun.runId, runId);
  assert.ok(takenOver.thread.turns.length >= 2);

  // 4. Phase 2: create thread + streaming turn + interactive command approval + export-summary
  const createRes = await fetch(`${base}/api/codex/threads`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({ cwd: repoDir, model: "gpt-5.4", effort: "high", sandbox: "read-only" }),
  });
  assert.equal(createRes.status, 201);
  const created = (await createRes.json()) as { thread: { threadId: string } };
  const threadId = created.thread.threadId;

  const turnRes = await fetch(`${base}/api/codex/threads/${threadId}/turns`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({ text: "NEED_APPROVAL please run tests", sandbox: "workspace-write" }),
  });
  assert.equal(turnRes.status, 200);
  const lockFiles = () => fs.readdirSync(path.join(stateDir, "locks")).filter(name => name.endsWith(".writer.lock"));
  const held = JSON.parse(fs.readFileSync(path.join(stateDir,"locks",lockFiles()[0]), "utf8"));
  assert.equal(held.task_id, threadId);
  assert.equal(held.pid, process.pid);

  // Wait briefly for mock serverRequest approval to arrive
  let threadState: {
    status: string;
    pendingApprovals: Array<{ approvalId: string; kind: string }>;
    turns: Array<{ role: string; status: string; blocks: Array<{ kind: string; text?: string }> }>;
  } | null = null;
  for (let i = 0; i < 20; i++) {
    const r = await fetch(`${base}/api/codex/threads/${threadId}`, { headers: authHeaders });
    const d = (await r.json()) as { thread: typeof threadState };
    threadState = d.thread;
    if (threadState && threadState.pendingApprovals.length > 0) break;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.ok(threadState && threadState.pendingApprovals.length === 1);
  assert.equal(threadState.pendingApprovals[0].kind, "commandExecution");

  const approvalId = threadState.pendingApprovals[0].approvalId;
  const approveRes = await fetch(`${base}/api/codex/threads/${threadId}/approvals/${approvalId}`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({ decision: "allow" }),
  });
  assert.equal(approveRes.status, 200);

  // Wait for turn completion
  for (let i = 0; i < 20; i++) {
    const r = await fetch(`${base}/api/codex/threads/${threadId}`, { headers: authHeaders });
    const d = (await r.json()) as { thread: typeof threadState };
    threadState = d.thread;
    if (threadState?.status === "idle") break;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.equal(threadState?.status, "idle");
  assert.deepEqual(lockFiles(), []);
  const lastTurn = threadState?.turns.at(-1);
  assert.equal(lastTurn?.status, "completed");
  assert.match(lastTurn?.blocks?.[0]?.text || "", /Command approved and executed/);

  const exportRes = await fetch(`${base}/api/codex/threads/${threadId}/export-summary`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({}),
  });
  assert.equal(exportRes.status, 200);
  const exported = (await exportRes.json()) as { markdown: string; sections: {key: string; markdown: string}[] };
  assert.ok(exported.sections.some(s=>s.key==="shareConclusion"));
  assert.equal(exported.markdown,exported.sections.map(s=>s.markdown).join("\n\n"));
  assert.match(exported.markdown, /Command approved and executed/);
});

test("runtime: conversation_id attribution reads ANTIGRAVITY_CONVERSATION_ID and rejects conflicting flag", (t) => {
  const tmp = makeTempDir("agy-conv-attr-");
  const repoDir = path.join(tmp, "repo");
  fs.mkdirSync(repoDir, { recursive: true });
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const cliPath = path.resolve("skills/agy-orch/scripts/agy-orch.mjs");
  const conflict = spawnSync(
    process.execPath,
    [
      cliPath,
      "dispatch",
      "--cwd",
      repoDir,
      "--conversation-id",
      "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
      "--prompt",
      "hello",
    ],
    {
      encoding: "utf8",
      env: {
        ...process.env,
        AGY_ORCH_STATE_DIR: path.join(tmp, "state"),
        ANTIGRAVITY_CONVERSATION_ID: "11111111-2222-3333-4444-555555555555",
      },
      timeout: 10_000,
    }
  );
  assert.notEqual(conflict.status, 0);
  assert.match(conflict.stdout, /conflicts with ANTIGRAVITY_CONVERSATION_ID/);
});

test("sidecar panel CSS: flex-column scroll containers and .exec-block prevent item shrink collapse", () => {
  const css = fs.readFileSync(path.resolve("sidecars/agy_orch_panel/web/styles.css"), "utf8");
  assert.match(css, /\.exec-block\s*\{[^}]*flex-shrink:\s*0;/s);
  for (const selector of [".scroll-body", ".side-nav-scroll", ".inspector-pane", ".chat-scroll", ".modal-body"]) {
    const escaped = selector.replace(".", "\\.");
    assert.match(css, new RegExp(`${escaped}\\s*>\\s*\\*\\s*\\{[^}]*flex-shrink:\\s*0;`, "s"));
  }
});

test("sidecar panel archive & clean-stale APIs: archive/restore runs & threads and clean stale reviews", async (t) => {
  const tmp = makeTempDir("agy-panel-archive-");
  const stateDir = path.join(tmp, "state");
  const repoDir = path.join(tmp, "repo");
  fs.mkdirSync(repoDir, { recursive: true });
  initGitRepo(repoDir);

  const prevState = process.env.AGY_ORCH_STATE_DIR;
  process.env.AGY_ORCH_STATE_DIR = stateDir;
  t.after(() => {
    if (prevState === undefined) delete process.env.AGY_ORCH_STATE_DIR;
    else process.env.AGY_ORCH_STATE_DIR = prevState;
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const makeRun = (runId: string, freshness: "fresh" | "stale_by_code_change") => {
    const eventsPath = path.join(stateDir, "runs", `${runId}.events.jsonl`);
    fs.mkdirSync(path.dirname(eventsPath), { recursive: true });
    fs.writeFileSync(eventsPath, "", "utf8");
    saveRunPacket(runId, {
      original_request: `Goal ${runId}`,
      goal: `Goal ${runId}`,
      acceptance_criteria: [],
      constraints: [],
      non_goals: [],
      relevant_files: ["app.ts"],
    });
    saveRun({
      run_id: runId,
      task_id: `task-${runId}`,
      conversation_id: "conv-arch-1",
      conversation_id_source: "host_env",
      command: "review-changes",
      role: "reviewer",
      backend: "codex",
      model: "gpt-5.4",
      effort: "high",
      sandbox: "read-only",
      timeout_sec: 600,
      round: 1,
      max_rounds: 2,
      resumed_from_session_id: null,
      cwd: repoDir,
      effective_cwd: repoDir,
      worktree_path: null,
      execution_status: "completed",
      acceptance_status: freshness === "fresh" ? "approved" : "stale",
      failure_kind: null,
      failure_message: null,
      pid: null,
      pgid: null,
      worker_pid: null,
      exit_code: 0,
      signal: null,
      backend_session_id: null,
      pre_fingerprint: { digest: "a", is_git: true, head: "abc", entries: {}, computed_at: new Date().toISOString() },
      post_fingerprint: { digest: "a", is_git: true, head: "abc", entries: {}, computed_at: new Date().toISOString() },
      changed_files: ["app.ts"],
      boundary_violation: false,
      boundary_violations: [],
      verdict_valid: true,
      freshness_status: freshness,
      parsed_output: { verdict: "approve", summary: "ok", findings: [] },
      dispositions: [],
      started_at: new Date().toISOString(),
      ended_at: new Date().toISOString(),
      raw_events_path: eventsPath,
      stderr_path: path.join(stateDir, "runs", `${runId}.stderr.log`),
      prompt_path: path.join(stateDir, "runs", `${runId}.prompt.txt`),
      last_message_path: path.join(stateDir, "runs", `${runId}.last.json`),
    });
  };

  makeRun("run-fresh-1", "fresh");
  makeRun("run-stale-1", "stale_by_code_change");
  makeRun("run-stale-2", "stale_by_code_change");

  const fakeCodex = writeFakeCodexAppServer(tmp);
  const panel = createPanelServer({ token: "arch-tok", isStandalone: true, codexBinaryPath: fakeCodex });
  const port = await panel.listen();
  t.after(() => panel.close());
  const base = `http://127.0.0.1:${port}`;
  const headers = { "X-Sidecar-Token": "arch-tok", "Content-Type": "application/json" };

  // Initial active runs: 3 runs, 2 stale, 0 archived
  const initRes = await fetch(`${base}/api/runs?scope=all`, { headers });
  const initData = (await initRes.json()) as { runs: Array<{ runId: string }>; staleCount: number; archivedCount: number };
  assert.equal(initData.runs.length, 3);
  assert.equal(initData.staleCount, 2);
  assert.equal(initData.archivedCount, 0);

  // Clean stale reviews -> moves both stale runs to archived
  const cleanRes = await fetch(`${base}/api/runs/clean-stale`, {
    method: "POST",
    headers,
    body: JSON.stringify({ scope: "all" }),
  });
  assert.equal(cleanRes.status, 200);
  const cleanData = (await cleanRes.json()) as { cleanedCount: number };
  assert.equal(cleanData.cleanedCount, 2);

  const afterClean = (await (await fetch(`${base}/api/runs?scope=all&archived=active`, { headers })).json()) as {
    runs: Array<{ runId: string }>;
    staleCount: number;
    archivedCount: number;
  };
  assert.deepEqual(afterClean.runs.map((r) => r.runId), ["run-fresh-1"]);
  assert.equal(afterClean.staleCount, 0);
  assert.equal(afterClean.archivedCount, 2);

  const archivedRuns = (await (await fetch(`${base}/api/runs?scope=all&archived=archived`, { headers })).json()) as {
    runs: Array<{ runId: string; archived: boolean }>;
  };
  assert.equal(archivedRuns.runs.length, 2);
  assert.ok(archivedRuns.runs.every((r) => r.archived === true));

  // Restore one run -> back in active
  const restoreRes = await fetch(`${base}/api/runs/run-stale-1/archive`, {
    method: "POST",
    headers,
    body: JSON.stringify({ archived: false }),
  });
  assert.equal(restoreRes.status, 200);
  const afterRestore = (await (await fetch(`${base}/api/runs?scope=all&archived=active`, { headers })).json()) as {
    runs: Array<{ runId: string }>;
    archivedCount: number;
  };
  assert.equal(afterRestore.runs.length, 2);
  assert.equal(afterRestore.archivedCount, 1);

  // Thread archive & filter
  const createTh = await fetch(`${base}/api/codex/threads`, {
    method: "POST",
    headers,
    body: JSON.stringify({ cwd: repoDir }),
  });
  assert.equal(createTh.status, 201);
  const { thread } = (await createTh.json()) as { thread: { threadId: string } };

  const archTh = await fetch(`${base}/api/codex/threads/${encodeURIComponent(thread.threadId)}/archive`, {
    method: "POST",
    headers,
    body: JSON.stringify({ archived: true }),
  });
  assert.equal(archTh.status, 200);

  const activeThreads = (await (await fetch(`${base}/api/codex/threads?archived=active`, { headers })).json()) as {
    threads: Array<{ threadId: string }>;
    archivedCount: number;
  };
  assert.equal(activeThreads.threads.some((th) => th.threadId === thread.threadId), false);
  assert.equal(activeThreads.archivedCount, 1);

  const archivedThreads = (await (await fetch(`${base}/api/codex/threads?archived=archived`, { headers })).json()) as {
    threads: Array<{ threadId: string; archived: boolean }>;
  };
  assert.equal(archivedThreads.threads.length, 1);
  assert.equal(archivedThreads.threads[0].threadId, thread.threadId);
  assert.equal(archivedThreads.threads[0].archived, true);
});
