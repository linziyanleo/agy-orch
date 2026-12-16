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

function setupDispatchEnv(t: TestContext) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "agy-orch-dispatch-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const stateDir = path.join(root, "state");
  const configDir = path.join(root, "config");
  const fakeBinDir = path.join(root, "bin");
  const repoDir = path.join(root, "repo");
  const argvLog = path.join(root, "mock-argv.log");
  const promptLog = path.join(root, "mock-prompts.jsonl");

  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(path.join(configDir, "backends"), { recursive: true });
  fs.mkdirSync(fakeBinDir, { recursive: true });
  fs.mkdirSync(path.join(repoDir, "src"), { recursive: true });

  execFileSync("git", ["-C", repoDir, "init"], { stdio: "ignore" });
  execFileSync("git", ["-C", repoDir, "config", "user.email", "test@example.com"], { stdio: "ignore" });
  execFileSync("git", ["-C", repoDir, "config", "user.name", "Test"], { stdio: "ignore" });
  fs.writeFileSync(path.join(repoDir, "src", "app.ts"), "export const version = 1;\n", "utf8");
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
fs.appendFileSync(${JSON.stringify(promptLog)}, JSON.stringify({ prompt, cwd: process.cwd() }) + "\\n", "utf8");

let outPath = null;
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === "-o") outPath = argv[i + 1];
}

const mode = process.env.MOCK_MODE || "plain_reply";
const threadId = process.env.MOCK_THREAD_ID || "thread-dispatch-1";

function emit(obj) {
  fs.writeSync(1, JSON.stringify(obj) + "\\n");
}

function finish(text) {
  if (outPath) fs.writeFileSync(outPath, text, "utf8");
  emit({ type: "thread.started", thread_id: threadId });
  emit({ type: "turn.started" });
  emit({ type: "item.completed", item: { id: "item_1", type: "agent_message", text } });
  emit({ type: "turn.completed" });
  process.exit(0);
}

if (mode === "plain_reply") {
  finish("Root cause: concurrent 401 refreshes lack an in-flight promise.\\n\\nSuggested fix: coalesce refresh calls.");
}

if (mode === "mutate_in_readonly") {
  fs.writeFileSync(path.join(process.cwd(), "src", "app.ts"), "export const version = 999;\\n", "utf8");
  finish("I unexpectedly edited src/app.ts while read-only.");
}

if (mode === "write_edit") {
  fs.writeFileSync(path.join(process.cwd(), "src", "app.ts"), "export const version = 2;\\n", "utf8");
  fs.writeFileSync(path.join(process.cwd(), "src", "helper.ts"), "export const helper = true;\\n", "utf8");
  finish("Updated src/app.ts and added src/helper.ts.");
}

if (mode === "write_step2") {
  const prev = fs.readFileSync(path.join(process.cwd(), "src", "app.ts"), "utf8").trim();
  fs.writeFileSync(path.join(process.cwd(), "src", "followup.ts"), \`export const seen = \${JSON.stringify(prev)};\\n\`, "utf8");
  finish("Saw previous edit: " + prev);
}

if (mode === "long_reply") {
  finish("HEADER:" + "x".repeat(9500) + ":TAIL");
}

if (mode === "hang_write" || mode === "hang_readonly_mutate") {
  emit({ type: "thread.started", thread_id: threadId });
  emit({ type: "turn.started" });
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
  if (process.env.MOCK_PID_FILE) {
    fs.writeFileSync(process.env.MOCK_PID_FILE, String(child.pid), "utf8");
  }
  if (mode === "hang_write") {
    fs.writeFileSync(path.join(process.cwd(), "src", "app.ts"), "export const version = 10;\\n", "utf8");
  } else {
    fs.writeFileSync(path.join(process.cwd(), "src", "app.ts"), "export const version = 666;\\n", "utf8");
  }
  if (process.env.MOCK_READY_FILE) {
    fs.writeFileSync(process.env.MOCK_READY_FILE, "ready\\n", "utf8");
  }
  setInterval(() => {}, 1000);
  return;
}

finish("Fallback reply: " + prompt);
`,
    { mode: 0o755 }
  );

  const bundledCodex = JSON.parse(
    fs.readFileSync(path.resolve("skills/agy-orch/backends/codex.json"), "utf8")
  );
  bundledCodex.binary = fakeCodexPath;
  fs.writeFileSync(
    path.join(configDir, "backends", "codex.json"),
    `${JSON.stringify(bundledCodex, null, 2)}\n`,
    "utf8"
  );

  const baseEnv = {
    ...process.env,
    AGY_ORCH_STATE_DIR: stateDir,
    AGY_ORCH_CONFIG_DIR: configDir,
  };

  function runCli(args: string[], extraEnv: Record<string, string> = {}, input?: string) {
    const res = spawnSync(process.execPath, [CLI_PATH, ...args], {
      cwd: repoDir,
      encoding: "utf8",
      env: { ...baseEnv, ...extraEnv },
      input,
      timeout: 15_000,
    });
    assert.ifError(res.error);
    const stdout = res.stdout.trim();
    assert.ok(stdout.length > 0, `Expected JSON stdout, got stderr: ${res.stderr}`);
    return {
      status: res.status,
      data: JSON.parse(stdout),
      stderr: res.stderr,
    };
  }

  function readArgvLog(): string[][] {
    if (!fs.existsSync(argvLog)) return [];
    return fs
      .readFileSync(argvLog, "utf8")
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as string[]);
  }

  function readPromptLog(): Array<{ prompt: string; cwd: string }> {
    if (!fs.existsSync(promptLog)) return [];
    return fs
      .readFileSync(promptLog, "utf8")
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as { prompt: string; cwd: string });
  }

  return { root, stateDir, configDir, repoDir, runCli, readArgvLog, readPromptLog };
}

test("dispatch default read-only passes prompt verbatim without persona or output-schema and accepts plain text", (t) => {
  const env = setupDispatchEnv(t);

  const resolved = env.runCli(["config", "resolve", "--cwd", env.repoDir, "--role", "dispatcher"]);
  assert.equal(resolved.status, 0);
  assert.equal(resolved.data.backend, "codex");
  assert.equal(resolved.data.model, null);
  assert.equal(resolved.data.effort, null);

  const rawPrompt = "Inspect src/app.ts and explain the refresh race.\nKeep the answer concise.";
  const res = env.runCli(
    ["dispatch", "--cwd", env.repoDir, "--task-id", "diag-1", "--prompt", rawPrompt],
    { MOCK_MODE: "plain_reply", MOCK_THREAD_ID: "thread-diag-1" }
  );
  assert.equal(res.status, 0, JSON.stringify(res.data));
  assert.equal(res.data.command, "dispatch");
  assert.equal(res.data.role, "dispatcher");
  assert.equal(res.data.sandbox, "read-only");
  assert.equal(res.data.execution_status, "completed");
  assert.equal(res.data.acceptance_status, "approved");
  assert.equal(res.data.verdict_valid, true);
  assert.equal(res.data.freshness_status, "not_applicable");
  assert.equal(res.data.round, 0);
  assert.equal(res.data.backend_session_id, "thread-diag-1");
  assert.equal(res.data.disclosure_level, "summary");
  assert.equal(res.data.parsed_output.truncated, false);
  assert.match(res.data.parsed_output.text, /Root cause: concurrent 401 refreshes/);
  assert.equal(res.data.parsed_output.text_length, res.data.parsed_output.text.length);
  assert.ok(res.data.last_message_path.endsWith(".last.txt"));

  // Prompt was sent verbatim with zero governance/persona wrapper and no --output-schema.
  const prompts = env.readPromptLog();
  assert.equal(prompts.length, 1);
  assert.equal(prompts[0].prompt, rawPrompt);
  assert.ok(!prompts[0].prompt.includes("SYSTEM GOVERNANCE"));
  assert.ok(!prompts[0].prompt.includes("bounded specialist worker"));

  const argvs = env.readArgvLog();
  assert.equal(argvs.length, 1);
  assert.ok(argvs[0].includes("-s"));
  assert.equal(argvs[0][argvs[0].indexOf("-s") + 1], "read-only");
  assert.ok(!argvs[0].includes("--output-schema"));
  assert.ok(!argvs[0].includes("--last"));

  // Status view reports kind: "dispatch" summary; dispose and finding drill-down reject dispatch runs.
  const status = env.runCli(["status", "--run-id", res.data.run_id]);
  assert.equal(status.status, 0);
  assert.equal(status.data.output_summary.kind, "dispatch");
  assert.equal(status.data.output_summary.text_length, res.data.parsed_output.text.length);

  const disp = env.runCli(["dispose", "--run-id", res.data.run_id, "--decisions", "[]"]);
  assert.equal(disp.status, 1);
  assert.match(disp.data.error, /review-plan and review-changes/);

  const detail = env.runCli(["result", "--run-id", res.data.run_id, "--blocking-only"]);
  assert.equal(detail.status, 1);
  assert.match(detail.data.error, /review run/);

  // Stdin (--prompt -) and --prompt-file work identically.
  const stdinRes = env.runCli(
    ["dispatch", "--cwd", env.repoDir, "--task-id", "diag-stdin", "--prompt", "-"],
    { MOCK_MODE: "plain_reply" },
    "Prompt via stdin"
  );
  assert.equal(stdinRes.status, 0);
  assert.equal(env.readPromptLog()[1].prompt, "Prompt via stdin");

  const promptFile = path.join(env.root, "prompt.txt");
  fs.writeFileSync(promptFile, "Prompt via file", "utf8");
  const fileRes = env.runCli(
    ["dispatch", "--cwd", env.repoDir, "--task-id", "diag-file", "--prompt-file", promptFile],
    { MOCK_MODE: "plain_reply" }
  );
  assert.equal(fileRes.status, 0);
  assert.equal(env.readPromptLog()[2].prompt, "Prompt via file");
});

test("dispatch enforces read-only boundary by default and enables workspace-write + writer.lock with --write", (t) => {
  const env = setupDispatchEnv(t);

  // Read-only dispatch mutating workspace MUST fail with boundary_violation.
  const roViolation = env.runCli(
    ["dispatch", "--cwd", env.repoDir, "--task-id", "ro-bad", "--prompt", "Just inspect"],
    { MOCK_MODE: "mutate_in_readonly" }
  );
  assert.equal(roViolation.status, 1);
  assert.equal(roViolation.data.execution_status, "failed");
  assert.equal(roViolation.data.acceptance_status, "blocked");
  assert.equal(roViolation.data.failure_kind, "boundary_violation");
  assert.equal(roViolation.data.boundary_violation, true);
  assert.deepEqual(roViolation.data.boundary_violations, ["src/app.ts"]);
  assert.equal(roViolation.data.freshness_status, "invalid_boundary");
  assert.equal(roViolation.data.verdict_valid, false);

  // Restore workspace before writable test.
  execFileSync("git", ["-C", env.repoDir, "checkout", "--", "src/app.ts"], { stdio: "ignore" });

  // Explicit --write allows edits without allowed_paths restriction and records exact changed_files.
  const writeRun = env.runCli(
    ["dispatch", "--cwd", env.repoDir, "--task-id", "edit-1", "--write", "--prompt", "Update app and add helper"],
    { MOCK_MODE: "write_edit", MOCK_THREAD_ID: "thread-edit-1" }
  );
  assert.equal(writeRun.status, 0, JSON.stringify(writeRun.data));
  assert.equal(writeRun.data.sandbox, "workspace-write");
  assert.equal(writeRun.data.execution_status, "completed");
  assert.equal(writeRun.data.acceptance_status, "approved");
  assert.equal(writeRun.data.boundary_violation, false);
  assert.deepEqual(writeRun.data.changed_files, ["src/app.ts", "src/helper.ts"]);

  const writeArgv = env.readArgvLog().at(-1)!;
  assert.equal(writeArgv[writeArgv.indexOf("-s") + 1], "workspace-write");
  assert.ok(!writeArgv.includes("--output-schema"));

  // Swarm post formats dispatch output + changed files cleanly.
  const post = env.runCli(["swarm-post", "--run-id", writeRun.data.run_id, "--mention", "lead", "--done"]);
  assert.equal(post.status, 0);
  assert.match(post.data.post, /@lead \[done\] codex .* cmd=dispatch/);
  assert.match(post.data.post, /Updated src\/app\.ts and added src\/helper\.ts\./);
  assert.match(post.data.post, /Changed files \(2\) · src\/app\.ts, src\/helper\.ts/);

  // Resuming the same task_id transitions sandbox cleanly and passes exact session ID (never --last).
  const resumed = env.runCli(
    ["dispatch", "--cwd", env.repoDir, "--task-id", "edit-1", "--resume", "--write", "--prompt", "Add followup"],
    { MOCK_MODE: "write_step2", MOCK_THREAD_ID: "thread-edit-1" }
  );
  assert.equal(resumed.status, 0, JSON.stringify(resumed.data));
  assert.equal(resumed.data.resumed_from_session_id, "thread-edit-1");
  assert.deepEqual(resumed.data.changed_files, ["src/followup.ts"]);
  assert.match(resumed.data.parsed_output.text, /version = 2/);

  const resumeArgv = env.readArgvLog().at(-1)!;
  assert.ok(resumeArgv.includes("resume"));
  assert.ok(resumeArgv.includes("thread-edit-1"));
  assert.ok(!resumeArgv.includes("--last"));
  assert.ok(!resumeArgv.includes("--output-schema"));
});

test("dispatch --write acquires writer.lock, supports --worktree resume continuity, and supports live steer without governance injection", async (t) => {
  const env = setupDispatchEnv(t);

  // Worktree continuity across --resume.
  const wt1 = env.runCli(
    ["dispatch", "--cwd", env.repoDir, "--task-id", "wt-dispatch", "--write", "--worktree", "--prompt", "Edit in worktree"],
    { MOCK_MODE: "write_edit", MOCK_THREAD_ID: "thread-wt-1" }
  );
  assert.equal(wt1.status, 0, JSON.stringify(wt1.data));
  assert.ok(wt1.data.worktree_path);
  // Main repo remains clean.
  assert.equal(fs.readFileSync(path.join(env.repoDir, "src", "app.ts"), "utf8"), "export const version = 1;\n");

  const wt2 = env.runCli(
    ["dispatch", "--cwd", env.repoDir, "--task-id", "wt-dispatch", "--resume", "--write", "--prompt", "Follow up in same worktree"],
    { MOCK_MODE: "write_step2", MOCK_THREAD_ID: "thread-wt-1" }
  );
  assert.equal(wt2.status, 0, JSON.stringify(wt2.data));
  assert.equal(wt2.data.worktree_path, wt1.data.worktree_path);
  assert.match(wt2.data.parsed_output.text, /version = 2/);

  // Detached start dispatch --write holds writer.lock and supports live steer.
  const readyFile = path.join(env.root, "ready.txt");
  const pidFile = path.join(env.root, "grandchild.pid");
  const started = env.runCli(
    ["start", "dispatch", "--cwd", env.repoDir, "--task-id", "live-disp", "--write", "--prompt", "Long writable task"],
    { MOCK_MODE: "hang_write", MOCK_THREAD_ID: "thread-live-1", MOCK_READY_FILE: readyFile, MOCK_PID_FILE: pidFile }
  );
  assert.equal(started.status, 0, JSON.stringify(started.data));
  assert.equal(started.data.execution_status, "running");
  assert.ok(started.data.next_actions.some((a: string) => a.includes("agy-orch steer")));

  await waitFor(() => fs.existsSync(readyFile) && fs.existsSync(pidFile), "dispatch worker ready");
  const grandchildPid = Number(fs.readFileSync(pidFile, "utf8").trim());
  assert.ok(isPidAlive(grandchildPid));

  // Concurrent write on same cwd fails fast with writer_lock_held.
  const contended = env.runCli(
    ["dispatch", "--cwd", env.repoDir, "--task-id", "contender", "--write", "--prompt", "Should hit writer lock"],
    { MOCK_MODE: "write_edit" }
  );
  assert.equal(contended.status, 1);
  assert.equal(contended.data.failure_kind, "writer_lock_held");

  // Live steer cancels process group, preserves workspace-write, and forwards steering message verbatim.
  const steerMsg = "  Stop rewriting app.ts and write followup.ts instead.\n\n";
  const steered = env.runCli(
    ["steer", "--run-id", started.data.run_id, "--message", steerMsg],
    { MOCK_MODE: "write_step2", MOCK_THREAD_ID: "thread-live-1" }
  );
  assert.equal(steered.status, 0, JSON.stringify(steered.data));
  assert.equal(isPidAlive(grandchildPid), false);
  assert.equal(steered.data.command, "dispatch");
  assert.equal(steered.data.sandbox, "workspace-write");
  assert.equal(steered.data.resumed_from_session_id, "thread-live-1");
  assert.match(steered.data.parsed_output.text, /version = 10/);

  const lastPrompt = env.readPromptLog().at(-1)!.prompt;
  assert.equal(lastPrompt, steerMsg);
  assert.ok(!lastPrompt.includes("SYSTEM GOVERNANCE"));
  assert.ok(!lastPrompt.includes("COURSE-CORRECTION STEERING"));

  // Cancelling a read-only dispatch that mutated files marks boundary_violation and blocks steer.
  execFileSync("git", ["-C", env.repoDir, "checkout", "--", "src/app.ts"], { stdio: "ignore" });
  fs.rmSync(path.join(env.repoDir, "src", "followup.ts"), { force: true });
  const roReady = path.join(env.root, "ro-ready.txt");
  const roStarted = env.runCli(
    ["start", "dispatch", "--cwd", env.repoDir, "--task-id", "ro-live", "--prompt", "Read only check"],
    { MOCK_MODE: "hang_readonly_mutate", MOCK_THREAD_ID: "thread-ro-live", MOCK_READY_FILE: roReady }
  );
  assert.equal(roStarted.status, 0);
  await waitFor(() => fs.existsSync(roReady), "ro-live ready");

  const blockedSteer = env.runCli(
    ["steer", "--run-id", roStarted.data.run_id, "--message", "Continue"],
    { MOCK_MODE: "plain_reply" }
  );
  assert.equal(blockedSteer.status, 1);
  assert.equal(blockedSteer.data.failure_kind, "boundary_violation");
});

test("dispatch progressive disclosure truncates long text in summary and returns complete text with --full, and CLI rejects invalid flag combinations", (t) => {
  const env = setupDispatchEnv(t);

  const longRun = env.runCli(
    ["dispatch", "--cwd", env.repoDir, "--task-id", "long-1", "--prompt", "Dump long analysis"],
    { MOCK_MODE: "long_reply" }
  );
  assert.equal(longRun.status, 0);
  assert.equal(longRun.data.disclosure_level, "summary");
  assert.equal(longRun.data.parsed_output.truncated, true);
  assert.equal(longRun.data.parsed_output.text_length, 9512);
  assert.equal(longRun.data.parsed_output.text.length, 8000);
  assert.ok(longRun.data.details_omitted.includes("parsed_output.text"));
  assert.ok(longRun.data.next_actions.includes(`agy-orch result --run-id ${longRun.data.run_id} --full`));

  const fullRes = env.runCli(["result", "--run-id", longRun.data.run_id, "--full"]);
  assert.equal(fullRes.status, 0);
  assert.equal(fullRes.data.parsed_output.text.length, 9512);
  assert.ok(fullRes.data.parsed_output.text.startsWith("HEADER:"));
  assert.ok(fullRes.data.parsed_output.text.endsWith(":TAIL"));

  // Negative CLI flag validation.
  const withPacket = env.runCli(["dispatch", "--packet", "/tmp/p.json", "--prompt", "hi"]);
  assert.equal(withPacket.status, 1);
  assert.match(withPacket.data.error, /not --packet/);

  const bothPrompts = env.runCli(["dispatch", "--prompt", "a", "--prompt-file", "/tmp/p.txt"]);
  assert.equal(bothPrompts.status, 1);
  assert.match(bothPrompts.data.error, /not both/);

  const emptyPrompt = env.runCli(["dispatch", "--prompt", "   "]);
  assert.equal(emptyPrompt.status, 1);
  assert.equal(emptyPrompt.data.failure_kind, "invalid_parameter");

  const badWrite = env.runCli(["dispatch", "--write=maybe", "--prompt", "hi"]);
  assert.equal(badWrite.status, 1);
  assert.match(badWrite.data.error, /boolean flag/);

  const writeOnReview = env.runCli(["review-changes", "--write", "--packet", "/tmp/p.json"]);
  assert.equal(writeOnReview.status, 1);
  assert.match(writeOnReview.data.error, /only supported on 'dispatch'/);

  const promptOnDelegate = env.runCli(["delegate", "--prompt", "hi"]);
  assert.equal(promptOnDelegate.status, 1);
  assert.match(promptOnDelegate.data.error, /only supported on 'dispatch'/);

  const writeOnSteer = env.runCli(["steer", "--run-id", longRun.data.run_id, "--write", "--message", "hi"]);
  assert.equal(writeOnSteer.status, 1);
  assert.match(writeOnSteer.data.error, /preserves the target run's sandbox mode/);

  const promptOnSteer = env.runCli(["steer", "--run-id", longRun.data.run_id, "--prompt", "hi"]);
  assert.equal(promptOnSteer.status, 1);
  assert.match(promptOnSteer.data.error, /not --prompt/);
});

test("DSH dispatch requires a completed final event and resumes only its recorded session", (t) => {
  const env = setupDispatchEnv(t);
  const binary = path.join(env.root, "bin", "dsh");
  fs.writeFileSync(binary, `#!/usr/bin/env node
const prompt = require("node:fs").readFileSync(0, "utf8");
const args = process.argv.slice(2);
const send = event => console.log(JSON.stringify(event));
send({type:"session", sessionId:"session-dsh"});
send({type:"text", text:"partial"});
if (prompt !== "truncated") send({
  type:"final", sessionId:"session-dsh",
  text:prompt.includes("AgyOrchReviewOutput")
    ? JSON.stringify({verdict:"approve",summary:"OK",findings:[]}) : JSON.stringify(args),
  reason:prompt === "fail" ? {kind:"error",error:{message:"provider failed"}} : {kind:"completed"}
});
`, { mode: 0o755 });
  const run = (prompt: string, ...flags: string[]) => env.runCli(
    ["dispatch", "--backend", "dsh", "--task-id", prompt, "--prompt", prompt, ...flags],
    { PATH: path.dirname(binary) + path.delimiter + process.env.PATH }
  ).data;
  const first = run("inspect");
  assert.equal(first.backend_session_id, "session-dsh", JSON.stringify(first));
  const base = ["--profile", "headless", "--json", "--approval-policy", "never", "--permission-mode"];
  assert.deepEqual(JSON.parse(first.parsed_output.text), [...base, "read-only", "-"]);
  assert.deepEqual(JSON.parse(run("inspect", "--resume").parsed_output.text),
    [...base, "read-only", "--session-id", "session-dsh", "-"]);
  assert.deepEqual(JSON.parse(run("edit", "--write").parsed_output.text), [...base, "workspace-write", "-"]);
  assert.equal(run("truncated").failure_kind, "missing_terminal_event");
  assert.equal(run("fail").failure_message, "provider failed");
  assert.equal(run("explicit", "--model", "other").failure_kind, "invalid_parameter");
  assert.equal(run("effort", "--effort", "high").failure_kind, "invalid_parameter");
  const packet = path.join(env.root, "review.json");
  fs.writeFileSync(packet, JSON.stringify({
    original_request: "Review app", goal: "Check app", acceptance_criteria: ["No regressions"],
    constraints: [], non_goals: [], relevant_files: ["src/app.ts"],
  }));
  const review = env.runCli(["review-plan", "--backend", "dsh", "--packet", packet],
    { PATH: path.dirname(binary) + path.delimiter + process.env.PATH });
  assert.equal(review.data.execution_status, "completed", JSON.stringify(review.data));
});
