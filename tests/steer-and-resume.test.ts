import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

const CLI_PATH = path.resolve("skills/agy-orch/scripts/agy-orch.mjs");

async function waitFor(predicate: () => boolean, description: string, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    assert.ok(Date.now() < deadline, `Timed out waiting for ${description}`);
    await delay(30);
  }
}

function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function setupSteerEnv(t: TestContext) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "agy-orch-steer-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const stateDir = path.join(root, "state");
  const configDir = path.join(root, "config");
  const fakeBinDir = path.join(root, "bin");
  const repoDir = path.join(root, "repo");
  const argvLog = path.join(root, "mock-argv.log");

  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(path.join(configDir, "backends"), { recursive: true });
  fs.mkdirSync(fakeBinDir, { recursive: true });
  fs.mkdirSync(path.join(repoDir, "src"), { recursive: true });
  fs.mkdirSync(path.join(repoDir, "tests"), { recursive: true });

  execFileSync("git", ["-C", repoDir, "init"], { stdio: "ignore" });
  execFileSync("git", ["-C", repoDir, "config", "user.email", "test@example.com"], { stdio: "ignore" });
  execFileSync("git", ["-C", repoDir, "config", "user.name", "Test"], { stdio: "ignore" });
  fs.writeFileSync(path.join(repoDir, "src", "form.ts"), "export function submit() { return true; }\n", "utf8");
  fs.writeFileSync(path.join(repoDir, "tests", "form.test.ts"), "export const lockedTest = true;\n", "utf8");
  execFileSync("git", ["-C", repoDir, "add", "."], { stdio: "ignore" });
  execFileSync("git", ["-C", repoDir, "commit", "-m", "seed"], { stdio: "ignore" });

  const fakeCodexPath = path.join(fakeBinDir, "mock-codex");
  fs.writeFileSync(
    fakeCodexPath,
    `#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");

const argv = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(argvLog)}, JSON.stringify(argv) + "\\n", "utf8");
const prompt = fs.readFileSync(0, "utf8");

let outPath = null;
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === "-o") outPath = argv[i + 1];
}

const mode = process.env.MOCK_MODE || "delegate_ok";
const threadId = process.env.MOCK_THREAD_ID || "thread-steer-default";

function emit(obj) {
  fs.writeSync(1, JSON.stringify(obj) + "\\n");
}

if (mode === "hang_after_edit" || mode === "hang_after_tamper" || mode === "hang_review") {
  emit({ type: "thread.started", thread_id: threadId });
  emit({ type: "turn.started" });
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
  if (process.env.MOCK_PID_FILE) {
    fs.writeFileSync(process.env.MOCK_PID_FILE, String(child.pid), "utf8");
  }
  if (mode === "hang_after_edit") {
    fs.writeFileSync(path.join(process.cwd(), "src", "form.ts"), "// partial edit\\n", "utf8");
  } else if (mode === "hang_after_tamper") {
    fs.writeFileSync(path.join(process.cwd(), "tests", "form.test.ts"), "// weakened locked test\\n", "utf8");
  }
  if (process.env.MOCK_READY_FILE) {
    fs.writeFileSync(process.env.MOCK_READY_FILE, "ready\\n", "utf8");
  }
  setInterval(() => {}, 1000);
  return;
}

if (mode === "fail_after_session") {
  emit({ type: "thread.started", thread_id: threadId });
  emit({ type: "turn.started" });
  emit({ type: "turn.failed", error: { message: "transient backend failure" } });
  process.exit(1);
}

if (mode === "review_ok") {
  const payload = {
    verdict: "approve",
    summary: "No defects found",
    findings: [],
  };
  if (outPath) fs.writeFileSync(outPath, JSON.stringify(payload), "utf8");
  emit({ type: "thread.started", thread_id: threadId });
  emit({ type: "turn.started" });
  emit({ type: "item.completed", item: { id: "item_1", type: "agent_message", text: JSON.stringify(payload) } });
  emit({ type: "turn.completed" });
  process.exit(0);
}

if (mode === "worktree_step1") {
  fs.writeFileSync(path.join(process.cwd(), "src", "part1.ts"), "export const part1 = 1;\\n", "utf8");
  const payload = {
    status: "completed",
    summary: "Created src/part1.ts",
    modified_files: ["src/part1.ts"],
    tests_run: ["node --test"],
    open_issues: [],
  };
  if (outPath) fs.writeFileSync(outPath, JSON.stringify(payload), "utf8");
  emit({ type: "thread.started", thread_id: threadId });
  emit({ type: "turn.started" });
  emit({ type: "item.completed", item: { id: "item_1", type: "agent_message", text: JSON.stringify(payload) } });
  emit({ type: "turn.completed" });
  process.exit(0);
}

if (mode === "worktree_step2") {
  const hasPart1 = fs.existsSync(path.join(process.cwd(), "src", "part1.ts"));
  fs.writeFileSync(
    path.join(process.cwd(), "src", "part2.ts"),
    \`export const part2 = \${hasPart1 ? "2" : "missing-part1"};\\n\`,
    "utf8"
  );
  const payload = {
    status: hasPart1 ? "completed" : "blocked",
    summary: hasPart1 ? "Added src/part2.ts beside src/part1.ts" : "Missing part1.ts",
    modified_files: ["src/part2.ts"],
    tests_run: ["node --test"],
    open_issues: hasPart1 ? [] : ["part1 missing"],
  };
  if (outPath) fs.writeFileSync(outPath, JSON.stringify(payload), "utf8");
  emit({ type: "thread.started", thread_id: threadId });
  emit({ type: "turn.started" });
  emit({ type: "item.completed", item: { id: "item_1", type: "agent_message", text: JSON.stringify(payload) } });
  emit({ type: "turn.completed" });
  process.exit(0);
}

// Default: delegate_ok
fs.writeFileSync(
  path.join(process.cwd(), "src", "form.ts"),
  \`// steered=\${prompt.includes("=== COURSE-CORRECTION STEERING ===")}\\nexport function submit() { return false; }\\n\`,
  "utf8"
);
const payload = {
  status: "completed",
  summary: "Applied course-corrected fix",
  modified_files: ["src/form.ts"],
  tests_run: ["node --test"],
  open_issues: [],
};
if (outPath) fs.writeFileSync(outPath, JSON.stringify(payload), "utf8");
emit({ type: "thread.started", thread_id: threadId });
emit({ type: "turn.started" });
emit({ type: "item.completed", item: { id: "item_1", type: "agent_message", text: JSON.stringify(payload) } });
emit({ type: "turn.completed" });
process.exit(0);
`,
    { mode: 0o755 }
  );

  const bundledCodex = JSON.parse(
    fs.readFileSync(path.resolve("skills/agy-orch/backends/codex.json"), "utf8")
  );
  bundledCodex.binary = fakeCodexPath;
  fs.writeFileSync(
    path.join(configDir, "backends", "codex.json"),
    JSON.stringify(bundledCodex, null, 2),
    "utf8"
  );

  const packetPath = path.join(root, "packet.json");
  fs.writeFileSync(
    packetPath,
    JSON.stringify({
      original_request: "Guard submit() without editing locked tests/form.test.ts",
      goal: "Prevent duplicate submit in src/form.ts",
      acceptance_criteria: ["Second concurrent submit returns early", "tests/form.test.ts remains unmodified"],
      constraints: ["Keep export signature unchanged"],
      non_goals: ["Modify tests/form.test.ts"],
      relevant_files: ["src/form.ts", "tests/form.test.ts"],
      scope: { allowed_paths: ["src/form.ts"] },
    }),
    "utf8"
  );

  const wtPacketPath = path.join(root, "packet-wt.json");
  fs.writeFileSync(
    wtPacketPath,
    JSON.stringify({
      original_request: "Implement multi-step src modules in isolated worktree",
      goal: "Create src/part1.ts then src/part2.ts",
      acceptance_criteria: ["Both src/part1.ts and src/part2.ts exist in worktree"],
      constraints: ["Do not touch tests/"],
      non_goals: ["Touch main checkout"],
      relevant_files: ["src/form.ts"],
      scope: { allowed_paths: ["src/**"] },
    }),
    "utf8"
  );

  function runCli(args: string[], extraEnv: Record<string, string> = {}, input?: string) {
    const res = spawnSync(process.execPath, [CLI_PATH, ...args], {
      encoding: "utf8",
      input,
      env: {
        ...process.env,
        AGY_ORCH_STATE_DIR: stateDir,
        AGY_ORCH_CONFIG_DIR: configDir,
        ...extraEnv,
      },
      timeout: 10000,
    });
    assert.ifError(res.error);
    return {
      code: res.status ?? 1,
      data: res.stdout ? JSON.parse(res.stdout) : { stderr: res.stderr },
      stderr: res.stderr,
    };
  }

  return { root, stateDir, configDir, repoDir, packetPath, wtPacketPath, argvLog, runCli };
}

test("cancel and backend_error persist backend_session_id so subsequent resume/steer succeeds", async (t) => {
  const ctx = setupSteerEnv(t);
  const pidFile = path.join(ctx.root, "grandchild-cancel.pid");
  const readyFile = path.join(ctx.root, "ready-cancel");

  const started = ctx.runCli(
    ["start", "delegate", "--cwd", ctx.repoDir, "--task-id", "t-cancel-sess", "--packet", ctx.packetPath],
    {
      MOCK_MODE: "hang_after_edit",
      MOCK_THREAD_ID: "thread-cancel-keep-1",
      MOCK_PID_FILE: pidFile,
      MOCK_READY_FILE: readyFile,
    }
  );
  assert.equal(started.code, 0);
  assert.equal(started.data.execution_status, "running");
  await waitFor(() => fs.existsSync(readyFile) && fs.existsSync(pidFile), "mock ready and pid file");
  const grandchildPid = Number(fs.readFileSync(pidFile, "utf8").trim());

  const cancelled = ctx.runCli(["cancel", "--run-id", started.data.run_id]);
  assert.equal(cancelled.code, 0);
  assert.equal(cancelled.data.execution_status, "cancelled");
  assert.equal(cancelled.data.backend_session_id, "thread-cancel-keep-1");
  assert.equal(cancelled.data.boundary_violation, false);
  assert.equal(isPidAlive(grandchildPid), false);
  assert.ok(cancelled.data.next_actions.some((a: string) => a.includes(`steer --run-id ${started.data.run_id}`)));

  const resumed = ctx.runCli(
    ["delegate", "--cwd", ctx.repoDir, "--task-id", "t-cancel-sess", "--resume", "--packet", ctx.packetPath],
    { MOCK_MODE: "delegate_ok", MOCK_THREAD_ID: "thread-cancel-keep-1" }
  );
  assert.equal(resumed.code, 0);
  assert.equal(resumed.data.resumed_from_session_id, "thread-cancel-keep-1");

  // Non-timeout backend_error also persists backend_session_id for steer/resume
  const failed = ctx.runCli(
    ["delegate", "--cwd", ctx.repoDir, "--task-id", "t-fail-sess", "--packet", ctx.packetPath],
    { MOCK_MODE: "fail_after_session", MOCK_THREAD_ID: "thread-fail-keep-1" }
  );
  assert.equal(failed.code, 1);
  assert.equal(failed.data.failure_kind, "backend_error");
  assert.equal(failed.data.backend_session_id, "thread-fail-keep-1");

  const steeredAfterFail = ctx.runCli(
    ["steer", "--task-id", "t-fail-sess", "--message", "Retry using existing sync guard"],
    { MOCK_MODE: "delegate_ok", MOCK_THREAD_ID: "thread-fail-keep-1" }
  );
  assert.equal(steeredAfterFail.code, 0);
  assert.equal(steeredAfterFail.data.execution_status, "completed");
  assert.equal(steeredAfterFail.data.resumed_from_session_id, "thread-fail-keep-1");
});

test("live mid-run steer auto-cancels process group, resumes exact session with compact steering prompt, and supports start steer", async (t) => {
  const ctx = setupSteerEnv(t);
  const pidFile = path.join(ctx.root, "grandchild-steer.pid");
  const readyFile = path.join(ctx.root, "ready-steer");

  const started = ctx.runCli(
    ["start", "delegate", "--cwd", ctx.repoDir, "--task-id", "t-live-steer", "--packet", ctx.packetPath],
    {
      MOCK_MODE: "hang_after_edit",
      MOCK_THREAD_ID: "thread-live-steer-1",
      MOCK_PID_FILE: pidFile,
      MOCK_READY_FILE: readyFile,
    }
  );
  assert.equal(started.code, 0);
  assert.ok(started.data.next_actions.some((a: string) => a.includes(`steer --run-id ${started.data.run_id}`)));
  await waitFor(() => fs.existsSync(readyFile) && fs.existsSync(pidFile), "live steer mock ready");
  const grandchildPid = Number(fs.readFileSync(pidFile, "utf8").trim());

  const steered = ctx.runCli(
    [
      "steer",
      "--run-id",
      started.data.run_id,
      "--message",
      "Keep existing lock and return early on empty input",
    ],
    { MOCK_MODE: "delegate_ok", MOCK_THREAD_ID: "thread-live-steer-1" }
  );
  assert.equal(steered.code, 0);
  assert.equal(steered.data.execution_status, "completed");
  assert.equal(steered.data.resumed_from_session_id, "thread-live-steer-1");
  assert.equal(isPidAlive(grandchildPid), false);

  // Previous run was marked cancelled with captured session
  const run1Status = ctx.runCli(["status", "--run-id", started.data.run_id]);
  assert.equal(run1Status.data.execution_status, "cancelled");
  assert.equal(run1Status.data.backend_session_id, "thread-live-steer-1");

  // Compact steering prompt rendered without re-dumping full original_request
  const promptText = fs.readFileSync(steered.data.prompt_path, "utf8");
  assert.match(promptText, /=== COURSE-CORRECTION STEERING ===/);
  assert.match(promptText, /workspace_changed_files_so_far:\n- src\/form\.ts/);
  assert.match(promptText, /Keep existing lock and return early on empty input/);
  assert.doesNotMatch(promptText, /original_request:/);

  // Verify codex resume argv never passed --last and passed exact thread ID
  const argvLines = fs
    .readFileSync(ctx.argvLog, "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l) as string[]);
  const steerArgv = argvLines[1];
  assert.ok(!steerArgv.includes("--last"));
  assert.ok(steerArgv.includes("resume"));
  assert.ok(steerArgv.includes("thread-live-steer-1"));

  // start steer runs detached in background and list ignores .packet.json
  const bgSteer = ctx.runCli(
    ["start", "steer", "--task-id", "t-live-steer", "--message", "Run final check in background"],
    { MOCK_MODE: "delegate_ok", MOCK_THREAD_ID: "thread-live-steer-1" }
  );
  assert.equal(bgSteer.code, 0);
  assert.equal(bgSteer.data.disclosure_level, "status");
  await waitFor(
    () => ctx.runCli(["status", "--run-id", bgSteer.data.run_id]).data.execution_status === "completed",
    "background steer completion"
  );

  const listed = ctx.runCli(["list", "--task-id", "t-live-steer"]);
  assert.equal(listed.code, 0);
  assert.equal(listed.data.runs.length, 3);
});

test("steer blocks continuation when interrupted run modified locked eval file outside allowed_paths", async (t) => {
  const ctx = setupSteerEnv(t);
  const readyFile = path.join(ctx.root, "ready-tamper");

  const started = ctx.runCli(
    ["start", "delegate", "--cwd", ctx.repoDir, "--task-id", "t-tamper", "--packet", ctx.packetPath],
    {
      MOCK_MODE: "hang_after_tamper",
      MOCK_THREAD_ID: "thread-tamper-1",
      MOCK_READY_FILE: readyFile,
    }
  );
  assert.equal(started.code, 0);
  await waitFor(() => fs.existsSync(readyFile), "tamper mock ready");

  const blocked = ctx.runCli(
    ["steer", "--run-id", started.data.run_id, "--message", "Do not modify tests"],
    { MOCK_MODE: "delegate_ok", MOCK_THREAD_ID: "thread-tamper-1" }
  );
  assert.equal(blocked.code, 1);
  assert.equal(blocked.data.failure_kind, "boundary_violation");
  assert.match(blocked.data.failure_message, /tests\/form\.test\.ts/);

  const run1 = ctx.runCli(["result", "--run-id", started.data.run_id]);
  assert.equal(run1.data.execution_status, "cancelled");
  assert.equal(run1.data.boundary_violation, true);
  assert.deepEqual(run1.data.boundary_violations, ["tests/form.test.ts"]);

  // Verify no resumed backend process was spawned after boundary_violation
  const argvLines = fs.readFileSync(ctx.argvLog, "utf8").trim().split("\n");
  assert.equal(argvLines.length, 1);
});

test("worktree continuity: steer and --resume reuse the same isolated worktree and still reject unrelated cwd", (t) => {
  const ctx = setupSteerEnv(t);

  const run1 = ctx.runCli(
    ["delegate", "--cwd", ctx.repoDir, "--task-id", "wt-cont", "--worktree", "--packet", ctx.wtPacketPath],
    { MOCK_MODE: "worktree_step1", MOCK_THREAD_ID: "thread-wt-1" }
  );
  assert.equal(run1.code, 0);
  assert.ok(run1.data.worktree_path);
  const wtPath = run1.data.worktree_path as string;
  assert.equal(fs.existsSync(path.join(wtPath, "src", "part1.ts")), true);
  assert.equal(fs.existsSync(path.join(ctx.repoDir, "src", "part1.ts")), false);

  // Steer reuses exact same worktree so step 2 sees src/part1.ts
  const run2 = ctx.runCli(
    ["steer", "--task-id", "wt-cont", "--message", "Now add src/part2.ts beside src/part1.ts"],
    { MOCK_MODE: "worktree_step2", MOCK_THREAD_ID: "thread-wt-1" }
  );
  assert.equal(run2.code, 0);
  assert.equal(run2.data.execution_status, "completed");
  assert.equal(run2.data.worktree_path, wtPath);
  assert.equal(run2.data.effective_cwd, wtPath);
  assert.equal(fs.existsSync(path.join(wtPath, "src", "part1.ts")), true);
  assert.equal(fs.existsSync(path.join(wtPath, "src", "part2.ts")), true);
  assert.equal(fs.existsSync(path.join(ctx.repoDir, "src", "part2.ts")), false);

  // Passing worktree_path explicitly via --cwd on --resume also succeeds
  const run3 = ctx.runCli(
    ["delegate", "--cwd", wtPath, "--task-id", "wt-cont", "--resume", "--packet", ctx.wtPacketPath],
    { MOCK_MODE: "worktree_step2", MOCK_THREAD_ID: "thread-wt-1" }
  );
  assert.equal(run3.code, 0);
  assert.equal(run3.data.worktree_path, wtPath);

  // Passing an unrelated cwd still fails with resume_error (F10 invariant)
  const otherDir = fs.mkdtempSync(path.join(ctx.root, "other-repo-"));
  const badCwd = ctx.runCli([
    "delegate",
    "--cwd",
    otherDir,
    "--task-id",
    "wt-cont",
    "--resume",
    "--packet",
    ctx.wtPacketPath,
  ]);
  assert.equal(badCwd.code, 1);
  assert.equal(badCwd.data.failure_kind, "resume_error");
  assert.match(badCwd.data.failure_message, /cwd mismatch/);
});

test("steer validates CLI flags, supports stdin/message-file, and enforces review max_rounds", async (t) => {
  const ctx = setupSteerEnv(t);
  const readyFile = path.join(ctx.root, "ready-rev");

  // Start and cancel Round 1 review -> steer keeps round === 1 (does not burn Round 2)
  const revBg = ctx.runCli(
    ["start", "review-changes", "--cwd", ctx.repoDir, "--task-id", "t-rev-steer", "--packet", ctx.packetPath],
    { MOCK_MODE: "hang_review", MOCK_THREAD_ID: "thread-rev-steer-1", MOCK_READY_FILE: readyFile }
  );
  assert.equal(revBg.code, 0);
  await waitFor(() => fs.existsSync(readyFile), "review mock ready");

  // Steer via stdin (--message -)
  const revSteered1 = ctx.runCli(
    ["steer", "--run-id", revBg.data.run_id, "--message", "-"],
    { MOCK_MODE: "review_ok", MOCK_THREAD_ID: "thread-rev-steer-1" },
    "Focus only on submit() concurrency path\n"
  );
  assert.equal(revSteered1.code, 0);
  assert.equal(revSteered1.data.round, 1);

  // Round 2 review via --message-file
  const msgFile = path.join(ctx.root, "steer-msg.txt");
  fs.writeFileSync(msgFile, "Verify post-fix diff only\n", "utf8");
  const revSteered2 = ctx.runCli(
    ["steer", "--task-id", "t-rev-steer", "--message-file", msgFile],
    { MOCK_MODE: "review_ok", MOCK_THREAD_ID: "thread-rev-steer-1" }
  );
  assert.equal(revSteered2.code, 0);
  assert.equal(revSteered2.data.round, 2);

  // Attempt Round 3 via steer -> blocked by max_rounds=2
  const revSteered3 = ctx.runCli(
    ["steer", "--task-id", "t-rev-steer", "--message", "One more review round"],
    { MOCK_MODE: "review_ok", MOCK_THREAD_ID: "thread-rev-steer-1" }
  );
  assert.equal(revSteered3.code, 1);
  assert.equal(revSteered3.data.failure_kind, "invalid_parameter");
  assert.match(revSteered3.data.failure_message, /max_rounds/);

  // Negative CLI validations
  const badCases = [
    ["steer", "--task-id", "t-rev-steer"],
    ["steer", "--task-id", "t-rev-steer", "--message", "   "],
    ["steer", "--task-id", "t-rev-steer", "--message", "n/a"],
    ["steer", "--task-id", "t-rev-steer", "--message", "hi", "--packet", ctx.packetPath],
    ["steer", "--task-id", "t-rev-steer", "--message", "hi", "--blocking-only"],
    ["steer", "--task-id", "t-rev-steer", "--message", "hi", "--message-file", msgFile],
  ];
  for (const args of badCases) {
    const res = ctx.runCli(args);
    assert.equal(res.code, 1, `Expected exit 1 for ${args.join(" ")}`);
  }
});
