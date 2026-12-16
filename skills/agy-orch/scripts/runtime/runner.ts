import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { reportSources } from "./report-sources.ts";
import { executeBackend, extractSessionIdFromRawEvents } from "./backend-runner.ts";
import { getBackend, resolveRunSettings, type ResolvedRunSettings, type ResolveRunInput } from "./config.ts";
import { ModelConfigError } from "./model-config.ts";
import {
  computeWorkspaceFingerprint,
  createIsolatedWorktree,
  diffFingerprints,
  findBoundaryViolations,
} from "./fingerprint.ts";
import {
  acquireWriterLock,
  killProcessGroup,
  releaseWriterLock,
  updateWriterLockPid,
} from "./lock.ts";
import {
  buildExecutionPrompt,
  buildSteeringPrompt,
  loadPacketFromSource,
  validateHandoffPacket,
} from "./packet.ts";
import {
  BUNDLED_SCHEMAS_DIR,
  CLI_ENTRYPOINT,
  canonicalizeCwd,
  ensureDir,
  getRunsDir,
} from "./paths.ts";
import { applyDispositions, isDelegateOutputShape, isReviewOutputShape } from "./schema-validate.ts";
import {
  createTaskExclusive,
  loadRun,
  loadRunPacket,
  loadTask,
  refreshRunFreshness,
  saveRun,
  saveRunPacket,
  saveTask,
} from "./store.ts";
import type {
  CommandKind,
  ExecutionStatus,
  FailureKind,
  FindingDispositionInput,
  HandoffPacket,
  ReviewOutput,
  RunRecord,
  SandboxMode,
  TaskRecord,
} from "./types.ts";

export interface StartRunOptions {
  command: CommandKind;
  cwd?: string;
  task_id?: string;
  conversation_id?: string | null;
  project_id?: string | null;
  packet_source?: string;
  packet_inline?: unknown;
  prompt_text?: string;
  write?: boolean;
  role?: string;
  backend?: string;
  model?: string;
  effort?: string;
  timeout_sec?: number;
  resume?: boolean;
  worktree?: boolean;
  background?: boolean;
  computer_use?: boolean;
  images?: string[];
  reuse_worktree_path?: string | null;
  steer_context?: {
    previous_run_id: string;
    previous_status: ExecutionStatus;
    message: string;
  };
}

export interface SteerRunOptions {
  run_id?: string;
  task_id?: string;
  conversation_id?: string | null;
  message?: string;
  model?: string;
  effort?: string;
  timeout_sec?: number;
  background?: boolean;
}

const STEER_PLACEHOLDER_RE = /^(n\/a|na|none|null|undefined|-+|tbd|todo|\?+)$/i;
const CONVERSATION_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{5,159}$/;

function isValidConversationId(value: string): boolean {
  return CONVERSATION_ID_RE.test(value) && !value.includes("..");
}

function resolveConversationAttribution(opts: {
  conversation_id?: string | null;
  project_id?: string | null;
}):
  | {
      ok: true;
      conversation_id: string | null;
      conversation_id_source: "host_env" | "explicit" | null;
      project_id: string | null;
    }
  | { ok: false; error: ReturnType<typeof makeErrorResult> } {
  const explicitRaw = typeof opts.conversation_id === "string" ? opts.conversation_id.trim() : "";
  const envRaw = typeof process.env.ANTIGRAVITY_CONVERSATION_ID === "string"
    ? process.env.ANTIGRAVITY_CONVERSATION_ID.trim()
    : "";
  const projectRaw = typeof opts.project_id === "string" && opts.project_id.trim()
    ? opts.project_id.trim()
    : typeof process.env.ANTIGRAVITY_PROJECT_ID === "string"
      ? process.env.ANTIGRAVITY_PROJECT_ID.trim()
      : "";

  if (explicitRaw && !isValidConversationId(explicitRaw)) {
    return {
      ok: false,
      error: makeErrorResult("invalid_parameter", `Invalid --conversation-id: '${explicitRaw}'`),
    };
  }
  const validEnv = envRaw && isValidConversationId(envRaw) ? envRaw : "";
  if (explicitRaw && validEnv && explicitRaw !== validEnv) {
    return {
      ok: false,
      error: makeErrorResult(
        "invalid_parameter",
        `--conversation-id '${explicitRaw}' conflicts with ANTIGRAVITY_CONVERSATION_ID '${validEnv}'`
      ),
    };
  }

  const projectId = projectRaw && isValidConversationId(projectRaw) ? projectRaw : null;
  if (explicitRaw) {
    return {
      ok: true,
      conversation_id: explicitRaw,
      conversation_id_source: "explicit",
      project_id: projectId,
    };
  }
  if (validEnv) {
    return {
      ok: true,
      conversation_id: validEnv,
      conversation_id_source: "host_env",
      project_id: projectId,
    };
  }
  return {
    ok: true,
    conversation_id: null,
    conversation_id_source: null,
    project_id: projectId,
  };
}

function makeId(prefix: string): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const rand = crypto.randomBytes(3).toString("hex");
  return `${prefix}-${stamp}-${rand}`;
}

export function checkAntiRecursion(): { ok: true } | { ok: false; failure_kind: FailureKind; message: string } {
  if (process.env.AGY_ORCH_ACTIVE === "1") {
    return {
      ok: false,
      failure_kind: "recursion_blocked",
      message: `Refusing nested agy-orch execution (AGY_ORCH_ACTIVE=1, parent run=${process.env.AGY_ORCH_RUN_ID ?? "unknown"})`,
    };
  }
  return { ok: true };
}

function resolvePacketImages(
  images: string[] | undefined,
  baseCwd: string
): { ok: true; images: string[] } | { ok: false; error: string } {
  if (!images || images.length === 0) {
    return { ok: true, images: [] };
  }
  const resolved: string[] = [];
  const seen = new Set<string>();
  for (const raw of images) {
    const trimmed = raw.trim();
    const candidate = path.isAbsolute(trimmed) ? path.resolve(trimmed) : path.resolve(baseCwd, trimmed);
    let stat: fs.Stats;
    try {
      stat = fs.statSync(candidate);
    } catch {
      return { ok: false, error: `Image attachment does not exist or is not accessible: ${trimmed}` };
    }
    if (!stat.isFile()) {
      return { ok: false, error: `Image attachment must be a regular file: ${trimmed}` };
    }
    try {
      fs.accessSync(candidate, fs.constants.R_OK);
    } catch {
      return { ok: false, error: `Image attachment is not readable: ${trimmed}` };
    }
    const real = fs.realpathSync(candidate);
    if (!seen.has(real)) {
      seen.add(real);
      resolved.push(real);
    }
  }
  return { ok: true, images: resolved };
}

function makeErrorResult(failure_kind: FailureKind, failure_message: string) {
  return {
    ok: false,
    execution_status: "failed" as const,
    acceptance_status: "blocked" as const,
    failure_kind,
    failure_message,
  };
}

function persistSessionId(
  runId: string,
  taskId: string,
  baseCwd: string,
  backend: string,
  sessionId: string
): void {
  const latestRun = loadRun(runId);
  if (latestRun && latestRun.backend_session_id !== sessionId) {
    latestRun.backend_session_id = sessionId;
    saveRun(latestRun);
  }
  const latestTask = loadTask(taskId);
  if (
    latestTask &&
    latestTask.cwd === baseCwd &&
    latestTask.backend === backend &&
    latestTask.backend_session_id !== sessionId
  ) {
    latestTask.backend_session_id = sessionId;
    latestTask.updated_at = new Date().toISOString();
    saveTask(latestTask);
  }
}

function readHeadSessionId(
  rawEventsPath: string,
  backendName: string,
  maxHeadBytes = 65536
): string | null {
  const backendInfo = getBackend(backendName);
  if (!backendInfo) return null;
  try {
    const fd = fs.openSync(rawEventsPath, "r");
    try {
      const stat = fs.fstatSync(fd);
      if (!stat.isFile() || stat.size === 0) return null;
      const len = Math.min(stat.size, maxHeadBytes);
      const buffer = Buffer.alloc(len);
      const bytesRead = fs.readSync(fd, buffer, 0, len, 0);
      let sliceEnd = bytesRead;
      if (stat.size > maxHeadBytes) {
        const lastNl = buffer.subarray(0, bytesRead).lastIndexOf(0x0a);
        if (lastNl !== -1) sliceEnd = lastNl + 1;
      }
      const text = buffer.toString("utf8", 0, sliceEnd);
      return extractSessionIdFromRawEvents(text, backendInfo.profile.output_protocol);
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return null;
  }
}

function loadStoredPacketForRun(runId: string, task: TaskRecord | null): HandoffPacket | null {
  const fromPacketFile = loadRunPacket(runId);
  if (fromPacketFile) return fromPacketFile;
  if (task?.latest_packet) return task.latest_packet;
  const workerMetaPath = path.join(getRunsDir(), `${runId}.worker.json`);
  if (fs.existsSync(workerMetaPath)) {
    try {
      const meta = JSON.parse(fs.readFileSync(workerMetaPath, "utf8")) as { packet?: HandoffPacket };
      if (meta.packet) return meta.packet;
    } catch {
      return null;
    }
  }
  return null;
}

function computeNextRound(
  command: CommandKind,
  existingTask: TaskRecord | null,
  previousRun?: RunRecord | null,
  isSteer = false
): number {
  if (!existingTask) return command === "delegate" || command === "dispatch" ? 0 : 1;
  if (command === "delegate" || command === "dispatch") return existingTask.round;
  if (isSteer && previousRun && previousRun.execution_status !== "completed") {
    return existingTask.round;
  }
  return existingTask.round + 1;
}

function determineReviewAcceptance(output: ReviewOutput): RunRecord["acceptance_status"] {
  const hasRealOrGap = output.findings.some(
    (f) => f.category === "real_defect" || f.category === "requirement_gap"
  );
  const hasBlocking = output.findings.some((f) => f.blocking);
  if (output.verdict === "approve" && !hasRealOrGap && !hasBlocking) {
    return "approved";
  }
  if (output.findings.length > 0) {
    return "pending_triage";
  }
  return output.verdict === "blocked" ? "blocked" : "changes_requested";
}

interface PreparedRunContext {
  run: RunRecord;
  task: TaskRecord;
  packet: HandoffPacket | null;
  prompt: string;
  schemaPath: string;
  customOutputSchema: Record<string, unknown> | null;
  backendDiscovered: NonNullable<ReturnType<typeof resolveRunSettings>["backend_profile"]>;
  lockAcquired: boolean;
  computerUse: boolean;
  images: string[];
}

function resolveExecutionSettings(input: ResolveRunInput) {
  try {
    return resolveRunSettings(input);
  } catch (err) {
    if (!(err instanceof ModelConfigError)) throw err;
    return { ok: false, error: makeErrorResult("invalid_parameter", err.message) } as const;
  }
}

function prepareRun(opts: StartRunOptions, settings?: ResolvedRunSettings):
  | { ok: true; ctx: PreparedRunContext }
  | { ok: false; error: ReturnType<typeof makeErrorResult> } {
  const recGuard = checkAntiRecursion();
  if (!recGuard.ok) {
    return { ok: false, error: makeErrorResult(recGuard.failure_kind, recGuard.message) };
  }

  const convAttr = resolveConversationAttribution({
    conversation_id: opts.conversation_id,
    project_id: opts.project_id,
  });
  if (!convAttr.ok) {
    return convAttr;
  }

  const taskId = opts.task_id?.trim() || makeId("task");
  const existingTask = loadTask(taskId);
  const existingWorktree = existingTask
    ? (existingTask.worktree_path ??
        (existingTask.latest_run_id ? (loadRun(existingTask.latest_run_id)?.worktree_path ?? null) : null))
    : null;

  let baseCwd = canonicalizeCwd(opts.cwd);
  if (!fs.existsSync(baseCwd)) {
    return {
      ok: false,
      error: makeErrorResult("invalid_parameter", `Working directory does not exist: ${baseCwd}`),
    };
  }
  if (
    existingTask &&
    existingWorktree &&
    (baseCwd === existingWorktree ||
      (fs.existsSync(existingWorktree) && baseCwd === canonicalizeCwd(existingWorktree)))
  ) {
    baseCwd = existingTask.cwd;
  }

  let packet: HandoffPacket | null = null;
  if (opts.command === "dispatch") {
    const promptCandidate = opts.steer_context ? opts.steer_context.message : opts.prompt_text;
    if (typeof promptCandidate !== "string" || promptCandidate.trim().length === 0) {
      return {
        ok: false,
        error: makeErrorResult("invalid_parameter", "dispatch requires a non-empty --prompt or --prompt-file"),
      };
    }
  } else {
    let rawPacket: unknown;
    try {
      if (opts.packet_inline !== undefined) {
        rawPacket = opts.packet_inline;
      } else if (opts.packet_source) {
        rawPacket = loadPacketFromSource(opts.packet_source);
      } else {
        return {
          ok: false,
          error: makeErrorResult("invalid_packet", "Missing required --packet <json-file|->"),
        };
      }
    } catch (err) {
      return {
        ok: false,
        error: makeErrorResult(
          "invalid_packet",
          `Failed to parse handoff packet JSON: ${err instanceof Error ? err.message : String(err)}`
        ),
      };
    }

    const packetCheck = validateHandoffPacket(rawPacket, opts.command);
    if (!packetCheck.ok) {
      return {
        ok: false,
        error: makeErrorResult("invalid_packet", packetCheck.errors.join("; ")),
      };
    }
    packet = packetCheck.packet;
  }

  const resolved = settings ?? resolveExecutionSettings({ ...opts, cwd: baseCwd });
  if ("error" in resolved) return resolved;

  if (existingTask) {
    const mismatchKind = opts.resume ? "resume_error" : "invalid_parameter";
    const mismatchPrefix = opts.resume ? "--resume " : "";
    if (existingTask.cwd !== baseCwd) {
      return {
        ok: false,
        error: makeErrorResult(
          mismatchKind,
          `${mismatchPrefix}cwd mismatch for task '${taskId}': expected '${existingTask.cwd}', got '${baseCwd}'`
        ),
      };
    }
    if (existingTask.backend !== resolved.backend) {
      return {
        ok: false,
        error: makeErrorResult(
          mismatchKind,
          `${mismatchPrefix}backend mismatch for task '${taskId}': expected '${existingTask.backend}', got '${resolved.backend}'`
        ),
      };
    }
  }

  if (!resolved.backend_profile) {
    return {
      ok: false,
      error: makeErrorResult(
        "backend_unavailable",
        `Backend '${resolved.backend}' not found in bundled or user backend profiles`
      ),
    };
  }

  if (!resolved.backend_profile.available) {
    return {
      ok: false,
      error: makeErrorResult(
        "backend_unavailable",
        `Backend '${resolved.backend}' binary '${resolved.backend_profile.binary}' is not executable or not in PATH`
      ),
    };
  }

  let normalizedPacket: HandoffPacket | null = null;
  let resolvedImages: string[] = [];
  if (packet) {
    const imageCheck = resolvePacketImages(packet.images, baseCwd);
    if (!imageCheck.ok) {
      return {
        ok: false,
        error: makeErrorResult("invalid_packet", imageCheck.error),
      };
    }
    if (imageCheck.images.length > 0) {
      const profile = resolved.backend_profile.profile;
      if (!profile.capabilities.image || !profile.exec.image_flag) {
        return {
          ok: false,
          error: makeErrorResult(
            "invalid_parameter",
            `Backend '${resolved.backend}' does not support image attachments (packet.images)`
          ),
        };
      }
    }
    resolvedImages = imageCheck.images;
    normalizedPacket = imageCheck.images.length > 0 ? { ...packet, images: imageCheck.images } : packet;
  } else if (opts.images && opts.images.length > 0) {
    const imageCheck = resolvePacketImages(opts.images, baseCwd);
    if (!imageCheck.ok) {
      return {
        ok: false,
        error: makeErrorResult("invalid_parameter", imageCheck.error),
      };
    }
    if (imageCheck.images.length > 0) {
      const profile = resolved.backend_profile.profile;
      if (profile.capabilities.image && profile.exec.image_flag) {
        resolvedImages = imageCheck.images;
      }
    }
  }

  if (opts.resume && !opts.task_id) {
    return {
      ok: false,
      error: makeErrorResult("resume_error", "--resume requires an explicit --task-id"),
    };
  }

  let resumeSessionId: string | null = null;

  if (opts.resume) {
    if (!existingTask) {
      return {
        ok: false,
        error: makeErrorResult("resume_error", `No stored task state found for task_id '${taskId}'`),
      };
    }
    if (!existingTask.backend_session_id) {
      return {
        ok: false,
        error: makeErrorResult(
          "resume_error",
          `Task '${taskId}' has no stored backend_session_id (refusing --last fallback)`
        ),
      };
    }
    if (!resolved.backend_profile.profile.resume.supported) {
      return {
        ok: false,
        error: makeErrorResult(
          "resume_error",
          `Backend '${resolved.backend}' does not support explicit session resume`
        ),
      };
    }
    resumeSessionId = existingTask.backend_session_id;
  }

  const runId = makeId("run");
  let effectiveCwd = baseCwd;
  let worktreePath: string | null = null;

  const storedWorktree =
    opts.reuse_worktree_path ??
    ((opts.resume || opts.steer_context) && existingWorktree ? existingWorktree : null);

  if (storedWorktree) {
    if (!fs.existsSync(storedWorktree)) {
      return {
        ok: false,
        error: makeErrorResult(
          "resume_error",
          `Isolated worktree for task '${taskId}' no longer exists: ${storedWorktree}`
        ),
      };
    }
    effectiveCwd = canonicalizeCwd(storedWorktree);
    worktreePath = effectiveCwd;
  } else if (opts.worktree) {
    const wt = createIsolatedWorktree(baseCwd, runId);
    if (!wt.ok) {
      return {
        ok: false,
        error: makeErrorResult("git_error", `Failed to create isolated git worktree: ${wt.error}`),
      };
    }
    effectiveCwd = canonicalizeCwd(wt.worktreePath);
    worktreePath = effectiveCwd;
  }

  const sandbox: SandboxMode =
    opts.command === "delegate" || (opts.command === "dispatch" && Boolean(opts.write))
      ? "workspace-write"
      : "read-only";

  let lockAcquired = false;
  if (sandbox === "workspace-write") {
    const lockRes = acquireWriterLock(effectiveCwd, runId, taskId);
    if (!lockRes.acquired) {
      return {
        ok: false,
        error: makeErrorResult(
          "writer_lock_held",
          `Another write run (${lockRes.existing.run_id}, task=${lockRes.existing.task_id}, pid=${lockRes.existing.pid}) holds writer lock for ${effectiveCwd}. Use --worktree for isolated parallel execution.`
        ),
      };
    }
    lockAcquired = true;
  }

  const runsDir = getRunsDir();
  ensureDir(runsDir);

  let schemaPath = "";
  let customOutputSchema: Record<string, unknown> | null = null;
  if (opts.command !== "dispatch") {
    if (resolved.output_schema?.source === "user") {
      customOutputSchema = resolved.output_schema.schema;
      schemaPath = path.join(runsDir, `${runId}.output-schema.json`);
      fs.writeFileSync(schemaPath, `${JSON.stringify(customOutputSchema, null, 2)}\n`, "utf8");
    } else {
      schemaPath =
        resolved.output_schema?.path ??
        path.join(
          BUNDLED_SCHEMAS_DIR,
          opts.command === "delegate" ? "delegate-output.schema.json" : "review-output.schema.json"
        );
    }
  }

  const preFingerprint = computeWorkspaceFingerprint(effectiveCwd);
  const depth = Number(process.env.AGY_ORCH_DEPTH ?? "0") + 1;
  const previousRunForSteer = opts.steer_context
    ? loadRun(opts.steer_context.previous_run_id)
    : null;
  let prompt: string;
  if (opts.command === "dispatch") {
    prompt = opts.steer_context ? opts.steer_context.message : opts.prompt_text!;
  } else if (opts.steer_context) {
    const changedFilesSoFar = existingTask?.baseline_fingerprint
      ? diffFingerprints(existingTask.baseline_fingerprint, preFingerprint, effectiveCwd)
      : (previousRunForSteer?.changed_files ?? []);
    prompt = buildSteeringPrompt({
      command: opts.command,
      packet: normalizedPacket!,
      runId,
      taskId,
      depth,
      previousRunId: opts.steer_context.previous_run_id,
      previousStatus: opts.steer_context.previous_status,
      changedFilesSoFar,
      message: opts.steer_context.message,
      rolePrompt: resolved.role_prompt?.text ?? null,
      customOutputSchema,
    });
  } else {
    prompt = buildExecutionPrompt(
      opts.command,
      normalizedPacket!,
      runId,
      taskId,
      depth,
      Boolean(resumeSessionId),
      resolved.role_prompt?.text ?? null,
      customOutputSchema
    );
  }
  if (schemaPath && !customOutputSchema && resolved.backend_profile.profile.output_protocol === "dsh-jsonl") {
    // Headless has no schema flag. Custom schemas are already embedded by the prompt builder.
    prompt += `\n\n=== REQUIRED OUTPUT JSON SCHEMA ===\n${fs.readFileSync(schemaPath, "utf8")}`;
  }
  const promptPath = path.join(runsDir, `${runId}.prompt.txt`);
  fs.writeFileSync(promptPath, prompt, "utf8");

  const round = computeNextRound(
    opts.command,
    existingTask,
    previousRunForSteer,
    Boolean(opts.steer_context)
  );
  const now = new Date().toISOString();

  const run: RunRecord = {
    run_id: runId,
    task_id: taskId,
    ...(convAttr.conversation_id
      ? {
          conversation_id: convAttr.conversation_id,
          conversation_id_source: convAttr.conversation_id_source,
        }
      : {}),
    ...(convAttr.project_id ? { project_id: convAttr.project_id } : {}),
    command: opts.command,
    role: resolved.role,
    backend: resolved.backend,
    model: resolved.model,
    effort: resolved.effort,
    sandbox,
    timeout_sec: resolved.timeout_sec,
    round,
    max_rounds: resolved.max_rounds,
    resumed_from_session_id: resumeSessionId,
    cwd: baseCwd,
    effective_cwd: effectiveCwd,
    worktree_path: worktreePath,
    execution_status: "running",
    acceptance_status: "pending_triage",
    failure_kind: null,
    failure_message: null,
    pid: null,
    pgid: null,
    worker_pid: null,
    exit_code: null,
    signal: null,
    backend_session_id: resumeSessionId,
    pre_fingerprint: preFingerprint,
    post_fingerprint: null,
    changed_files: [],
    boundary_violation: false,
    boundary_violations: [],
    verdict_valid: false,
    freshness_status: opts.command === "review-changes" ? "fresh" : "not_applicable",
    parsed_output: null,
    dispositions: [],
    started_at: now,
    ended_at: null,
    raw_events_path: path.join(runsDir, `${runId}.events.jsonl`),
    stderr_path: path.join(runsDir, `${runId}.stderr.log`),
    prompt_path: promptPath,
    role_prompt_path: resolved.role_prompt?.path ?? null,
    last_message_path: path.join(runsDir, `${runId}.${opts.command === "dispatch" ? "last.txt" : "last.json"}`),
  };

  const task: TaskRecord = existingTask
    ? {
        ...existingTask,
        worktree_path: worktreePath ?? existingTask.worktree_path ?? null,
        baseline_fingerprint: existingTask.baseline_fingerprint ?? preFingerprint,
        latest_packet: normalizedPacket ?? existingTask.latest_packet,
        round,
        max_rounds: resolved.max_rounds,
        latest_run_id: runId,
        run_ids: [...existingTask.run_ids, runId],
        updated_at: now,
      }
    : {
        task_id: taskId,
        cwd: baseCwd,
        backend: resolved.backend,
        backend_session_id: null,
        worktree_path: worktreePath,
        baseline_fingerprint: preFingerprint,
        ...(normalizedPacket ? { latest_packet: normalizedPacket } : {}),
        round,
        max_rounds: resolved.max_rounds,
        latest_run_id: runId,
        run_ids: [runId],
        created_at: now,
        updated_at: now,
      };

  let persistedTask = task;
  if (existingTask) {
    saveTask(persistedTask);
  } else {
    const created = createTaskExclusive(persistedTask);
    if (!created.created) {
      const raced = created.existing;
      if (raced && (raced.cwd !== baseCwd || raced.backend !== resolved.backend)) {
        if (lockAcquired) {
          releaseWriterLock(effectiveCwd, runId);
        }
        const field = raced.cwd !== baseCwd ? "cwd" : "backend";
        const expected = field === "cwd" ? raced.cwd : raced.backend;
        const got = field === "cwd" ? baseCwd : resolved.backend;
        return {
          ok: false,
          error: makeErrorResult(
            opts.resume ? "resume_error" : "invalid_parameter",
            `Concurrent ${field} mismatch for task '${taskId}': expected '${expected}', got '${got}'`
          ),
        };
      }
      if (raced) {
        persistedTask = {
          ...raced,
          worktree_path: worktreePath ?? raced.worktree_path ?? null,
          baseline_fingerprint: raced.baseline_fingerprint ?? preFingerprint,
          latest_packet: normalizedPacket ?? raced.latest_packet,
          round: computeNextRound(
            opts.command,
            raced,
            previousRunForSteer,
            Boolean(opts.steer_context)
          ),
          max_rounds: resolved.max_rounds,
          latest_run_id: runId,
          run_ids: [...raced.run_ids, runId],
          updated_at: now,
        };
        run.round = persistedTask.round;
      }
      saveTask(persistedTask);
    }
  }
  if (normalizedPacket) {
    saveRunPacket(runId, normalizedPacket);
  }
  saveRun(run);

  return {
    ok: true,
    ctx: {
      run,
      task: persistedTask,
      packet: normalizedPacket,
      prompt,
      schemaPath,
      customOutputSchema,
      backendDiscovered: resolved.backend_profile,
      lockAcquired,
      computerUse: Boolean(opts.computer_use || normalizedPacket?.computer_use),
      images: resolvedImages,
    },
  };
}

async function finishRunContext(ctx: PreparedRunContext): Promise<RunRecord> {
  const { run, task, packet, prompt, schemaPath, customOutputSchema, backendDiscovered, lockAcquired, computerUse, images } = ctx;
  let cancelledByCaller = false;

  try {
    const execRes = await executeBackend({
      command: run.command,
      backend: backendDiscovered,
      model: run.model,
      effort: run.effort,
      sandbox: run.sandbox,
      effectiveCwd: run.effective_cwd,
      prompt,
      images: images.length > 0 ? images : packet?.images,
      computerUse,
      schemaPath,
      customOutputSchema,
      lastMessagePath: run.last_message_path,
      rawEventsPath: run.raw_events_path,
      stderrPath: run.stderr_path,
      timeoutSec: run.timeout_sec,
      runId: run.run_id,
      resumeSessionId: run.resumed_from_session_id,
      onSpawn: (pid, pgid) => {
        const latest = loadRun(run.run_id) ?? run;
        if (latest.execution_status === "cancelled") {
          void killProcessGroup(pgid, 500);
          return;
        }
        latest.pid = pid;
        latest.pgid = pgid;
        saveRun(latest);
        if (lockAcquired) {
          // Keep the coordinator/worker PID as lock owner until post-run snapshot & release finish;
          // store the backend PGID separately so stale-lock recovery still covers orphan child groups.
          updateWriterLockPid(run.effective_cwd, run.run_id, process.pid, pgid);
        }
      },
      onSessionId: (sid) => {
        persistSessionId(run.run_id, task.task_id, run.cwd, run.backend, sid);
      },
    });

    if (execRes.backend_session_id) {
      persistSessionId(run.run_id, task.task_id, run.cwd, run.backend, execRes.backend_session_id);
    }

    // Re-read run in case `cancel` updated it while backend was shutting down.
    const latestRun = loadRun(run.run_id) ?? run;
    if (latestRun.execution_status === "cancelled") {
      // Leave lock release to cancelRun so cleanup and post-snapshot finish before another writer enters.
      cancelledByCaller = true;
      return latestRun;
    }

    const postFingerprint = computeWorkspaceFingerprint(run.effective_cwd);
    const changedFiles = diffFingerprints(run.pre_fingerprint, postFingerprint, run.effective_cwd);

    latestRun.post_fingerprint = postFingerprint;
    latestRun.changed_files = changedFiles;
    latestRun.exit_code = execRes.exit_code;
    latestRun.signal = execRes.signal;
    latestRun.ended_at = new Date().toISOString();
    if (execRes.backend_session_id) {
      latestRun.backend_session_id = execRes.backend_session_id;
    }

    if (execRes.timed_out) {
      latestRun.execution_status = changedFiles.length > 0 ? "partial" : "timed_out";
      latestRun.acceptance_status = "blocked";
      latestRun.failure_kind = "timed_out";
      latestRun.failure_message = execRes.failure_message;
      latestRun.verdict_valid = false;
      saveRun(latestRun);
      if (latestRun.backend_session_id) {
        const latestTask = loadTask(task.task_id) ?? task;
        if (latestTask.cwd === run.cwd && latestTask.backend === run.backend) {
          latestTask.backend_session_id = latestRun.backend_session_id;
          latestTask.updated_at = new Date().toISOString();
          saveTask(latestTask);
        }
      }
      return latestRun;
    }

    const snapshotError = postFingerprint.status_error ?? run.pre_fingerprint.status_error;
    if (snapshotError) {
      latestRun.execution_status = "failed";
      latestRun.acceptance_status = "blocked";
      latestRun.failure_kind = "git_error";
      latestRun.failure_message = `Workspace snapshot failed: ${snapshotError}`;
      latestRun.freshness_status = "invalid_boundary";
      latestRun.verdict_valid = false;
      latestRun.parsed_output = execRes.parsed_output;
      saveRun(latestRun);
      return latestRun;
    }

    if (run.sandbox === "read-only") {
      if (postFingerprint.digest !== run.pre_fingerprint.digest || changedFiles.length > 0) {
        latestRun.boundary_violation = true;
        latestRun.boundary_violations = changedFiles;
        latestRun.execution_status = "failed";
        latestRun.acceptance_status = "blocked";
        latestRun.failure_kind = "boundary_violation";
        latestRun.failure_message = `Read-only ${run.command} mutated workspace files: ${changedFiles.join(", ") || "tree digest changed"}`;
        latestRun.freshness_status = "invalid_boundary";
        latestRun.verdict_valid = false;
        latestRun.parsed_output = execRes.parsed_output;
        saveRun(latestRun);
        return latestRun;
      }
    } else if (run.command === "delegate") {
      const allowed = packet?.scope?.allowed_paths ?? [];
      const violations = findBoundaryViolations(changedFiles, allowed);
      if (violations.length > 0) {
        latestRun.boundary_violation = true;
        latestRun.boundary_violations = violations;
        latestRun.execution_status = "failed";
        latestRun.acceptance_status = "blocked";
        latestRun.failure_kind = "boundary_violation";
        latestRun.failure_message = `Delegate modified files outside scope.allowed_paths: ${violations.join(", ")}`;
        latestRun.verdict_valid = false;
        latestRun.parsed_output = execRes.parsed_output;
        saveRun(latestRun);
        return latestRun;
      }
    }

    if (!execRes.ok || !execRes.parsed_output) {
      latestRun.execution_status = "failed";
      latestRun.acceptance_status = "blocked";
      latestRun.failure_kind = execRes.failure_kind ?? "backend_error";
      latestRun.failure_message = execRes.failure_message ?? "Execution failed";
      latestRun.verdict_valid = false;
      saveRun(latestRun);
      return latestRun;
    }

    latestRun.execution_status = "completed";
    latestRun.parsed_output = execRes.parsed_output;

    if (run.command === "dispatch") {
      const sources = reportSources(latestRun, true);
      if (sources) latestRun.report_sources = sources;
      latestRun.acceptance_status = "approved";
      latestRun.verdict_valid = true;
    } else if (customOutputSchema) {
      if (run.command === "delegate" && isDelegateOutputShape(execRes.parsed_output)) {
        latestRun.acceptance_status = execRes.parsed_output.status === "completed" ? "approved" : "blocked";
      } else if (isReviewOutputShape(execRes.parsed_output)) {
        latestRun.acceptance_status = determineReviewAcceptance(execRes.parsed_output);
      } else {
        latestRun.acceptance_status = "approved";
      }
      latestRun.verdict_valid = true;
      if (run.command === "review-changes") {
        latestRun.freshness_status = "fresh";
      }
    } else if (run.command === "delegate") {
      const delOut = execRes.parsed_output as { status: "completed" | "blocked" };
      latestRun.acceptance_status = delOut.status === "completed" ? "approved" : "blocked";
      latestRun.verdict_valid = true;
    } else {
      const revOut = execRes.parsed_output as ReviewOutput;
      latestRun.acceptance_status = determineReviewAcceptance(revOut);
      latestRun.verdict_valid = true;
      if (run.command === "review-changes") {
        latestRun.freshness_status = "fresh";
      }
    }

    saveRun(latestRun);

    const latestTask = loadTask(task.task_id) ?? task;
    if (latestTask.cwd === run.cwd && latestTask.backend === run.backend) {
      if (latestRun.backend_session_id) {
        latestTask.backend_session_id = latestRun.backend_session_id;
      }
      latestTask.updated_at = new Date().toISOString();
      saveTask(latestTask);
    }

    return latestRun;
  } finally {
    if (lockAcquired && !cancelledByCaller) {
      releaseWriterLock(run.effective_cwd, run.run_id);
    }
  }
}

export async function runExecutionCommand(opts: StartRunOptions, settings?: ResolvedRunSettings): Promise<{
  ok: boolean;
  run?: RunRecord;
  error?: ReturnType<typeof makeErrorResult>;
}> {
  const prep = prepareRun(opts, settings);
  if (!prep.ok) {
    return { ok: false, error: prep.error };
  }

  const { ctx } = prep;
  if (opts.background) {
    const workerMeta = {
      schemaPath: ctx.schemaPath,
      customOutputSchema: ctx.customOutputSchema,
      packet: ctx.packet,
      prompt: ctx.prompt,
      lockAcquired: ctx.lockAcquired,
      computerUse: ctx.computerUse,
      images: ctx.images,
    };
    const metaPath = path.join(getRunsDir(), `${ctx.run.run_id}.worker.json`);
    const readyPath = path.join(getRunsDir(), `${ctx.run.run_id}.ready`);
    fs.writeFileSync(metaPath, `${JSON.stringify(workerMeta, null, 2)}\n`, "utf8");

    const worker = spawn(
      process.execPath,
      [CLI_ENTRYPOINT, "_run-worker", "--run-id", ctx.run.run_id, "--await-ready"],
      {
        cwd: ctx.run.effective_cwd,
        detached: true,
        stdio: "ignore",
        env: { ...process.env },
      }
    );
    if (worker.pid) {
      ctx.run.pid = worker.pid;
      ctx.run.pgid = worker.pid;
      ctx.run.worker_pid = worker.pid;
      saveRun(ctx.run);
      if (ctx.lockAcquired) {
        updateWriterLockPid(ctx.run.effective_cwd, ctx.run.run_id, worker.pid, worker.pid);
      }
    }
    // Signal worker only after parent has finished persisting worker identity and lock owner.
    fs.writeFileSync(readyPath, "1\n", "utf8");
    worker.unref();
    return { ok: true, run: ctx.run };
  }

  const finalRun = await finishRunContext(ctx);
  const succeeded = finalRun.execution_status === "completed";
  return { ok: succeeded, run: finalRun };
}

export async function runDetachedWorker(runId: string, awaitReady = false): Promise<number> {
  if (awaitReady) {
    const readyPath = path.join(getRunsDir(), `${runId}.ready`);
    const deadline = Date.now() + 2000;
    while (!fs.existsSync(readyPath) && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 10));
    }
    fs.rmSync(readyPath, { force: true });
  }
  const run = loadRun(runId);
  if (!run) return 1;
  const metaPath = path.join(getRunsDir(), `${runId}.worker.json`);
  if (!fs.existsSync(metaPath)) return 1;
  const meta = JSON.parse(fs.readFileSync(metaPath, "utf8")) as {
    schemaPath: string;
    customOutputSchema?: Record<string, unknown> | null;
    packet: HandoffPacket | null;
    prompt: string;
    lockAcquired: boolean;
    computerUse?: boolean;
    images?: string[];
  };
  if (run.execution_status === "cancelled") {
    if (meta.lockAcquired) releaseWriterLock(run.effective_cwd, run.run_id);
    return 0;
  }
  const task = loadTask(run.task_id);
  const backend = getBackend(run.backend);

  if (!task || !backend) {
    if (meta.lockAcquired) releaseWriterLock(run.effective_cwd, run.run_id);
    return 1;
  }

  await finishRunContext({
    run,
    task,
    packet: meta.packet,
    prompt: meta.prompt,
    schemaPath: meta.schemaPath,
    customOutputSchema: meta.customOutputSchema ?? null,
    backendDiscovered: backend,
    lockAcquired: meta.lockAcquired,
    computerUse: Boolean(meta.computerUse || meta.packet?.computer_use),
    images: Array.isArray(meta.images) ? meta.images : meta.packet?.images ?? [],
  });
  return 0;
}

export function resolveRunByIdOrTask(opts: { run_id?: string; task_id?: string }): RunRecord | null {
  if (opts.run_id) {
    return loadRun(opts.run_id);
  }
  if (opts.task_id) {
    const task = loadTask(opts.task_id);
    if (!task?.latest_run_id) return null;
    return loadRun(task.latest_run_id);
  }
  return null;
}

export async function cancelRun(runId: string): Promise<
  | { ok: true; run: RunRecord; kill_result: { dead: boolean; escalated_to_sigkill: boolean } | null }
  | { ok: false; error: string }
> {
  const run = loadRun(runId);
  if (!run) {
    return { ok: false, error: `Run '${runId}' not found` };
  }
  if (run.execution_status !== "running") {
    return { ok: true, run, kill_result: null };
  }

  // Mark cancelled on disk before signaling so an in-flight _run-worker sees it immediately.
  run.execution_status = "cancelled";
  run.acceptance_status = "blocked";
  run.failure_kind = "cancelled";
  run.failure_message = "Run cancelled by caller";
  run.verdict_valid = false;
  saveRun(run);

  const targetPgid = run.pgid ?? run.pid;
  const killRes = targetPgid ? await killProcessGroup(targetPgid, 2000) : null;
  const workerKillRes =
    run.worker_pid && run.worker_pid !== targetPgid
      ? await killProcessGroup(run.worker_pid, 2000)
      : null;

  const onDiskSession = loadRun(runId)?.backend_session_id ?? null;
  const capturedSession =
    run.backend_session_id ?? onDiskSession ?? readHeadSessionId(run.raw_events_path, run.backend);
  if (capturedSession) {
    run.backend_session_id = capturedSession;
  }

  const postFingerprint = computeWorkspaceFingerprint(run.effective_cwd);
  const changedFiles = diffFingerprints(run.pre_fingerprint, postFingerprint, run.effective_cwd);

  run.post_fingerprint = postFingerprint;
  run.changed_files = changedFiles;
  if (!postFingerprint.status_error && !run.pre_fingerprint.status_error) {
    if (run.sandbox === "read-only") {
      if (postFingerprint.digest !== run.pre_fingerprint.digest || changedFiles.length > 0) {
        run.boundary_violation = true;
        run.boundary_violations = changedFiles;
        run.freshness_status = "invalid_boundary";
      }
    } else if (run.command === "delegate") {
      const task = loadTask(run.task_id);
      const pkt = loadStoredPacketForRun(run.run_id, task);
      const allowed = pkt?.scope?.allowed_paths ?? null;
      if (allowed) {
        const violations = findBoundaryViolations(changedFiles, allowed);
        if (violations.length > 0) {
          run.boundary_violation = true;
          run.boundary_violations = violations;
        }
      }
    }
  }
  const confirmedDead =
    (killRes === null || killRes.dead) && (workerKillRes === null || workerKillRes.dead);
  run.ended_at = new Date().toISOString();
  saveRun(run);
  if (capturedSession) {
    persistSessionId(run.run_id, run.task_id, run.cwd, run.backend, capturedSession);
  }
  if (confirmedDead) {
    releaseWriterLock(run.effective_cwd, run.run_id);
  }

  return { ok: true, run, kill_result: killRes };
}

export async function steerRun(opts: SteerRunOptions): Promise<{
  ok: boolean;
  run?: RunRecord;
  error?: ReturnType<typeof makeErrorResult>;
}> {
  const recGuard = checkAntiRecursion();
  if (!recGuard.ok) {
    return { ok: false, error: makeErrorResult(recGuard.failure_kind, recGuard.message) };
  }

  const convAttr = resolveConversationAttribution({
    conversation_id: opts.conversation_id,
    project_id: opts.project_id,
  });
  if (!convAttr.ok) {
    return convAttr;
  }

  const message = typeof opts.message === "string" ? opts.message : "";
  const trimmedMessage = message.trim();
  if (!trimmedMessage || STEER_PLACEHOLDER_RE.test(trimmedMessage)) {
    return {
      ok: false,
      error: makeErrorResult("invalid_parameter", "steer requires a concrete non-empty --message"),
    };
  }

  if (!opts.run_id && !opts.task_id) {
    return {
      ok: false,
      error: makeErrorResult("invalid_parameter", "steer requires --run-id <id> or --task-id <id>"),
    };
  }

  let prevRun = resolveRunByIdOrTask({ run_id: opts.run_id, task_id: opts.task_id });
  if (!prevRun) {
    return {
      ok: false,
      error: makeErrorResult("invalid_parameter", "Run not found for --run-id / --task-id"),
    };
  }

  let task = loadTask(prevRun.task_id);
  if (task?.latest_run_id && task.latest_run_id !== prevRun.run_id) {
    const latest = loadRun(task.latest_run_id);
    if (latest?.execution_status === "running") {
      return {
        ok: false,
        error: makeErrorResult(
          "invalid_parameter",
          `Run '${prevRun.run_id}' is superseded by active run '${latest.run_id}'; steer the latest run or --task-id '${prevRun.task_id}'`
        ),
      };
    }
  }

  // Read this turn's role instructions before interrupting a live session.
  const settings = resolveExecutionSettings({
    command: prevRun.command,
    cwd: prevRun.cwd,
    role: prevRun.role,
    backend: prevRun.backend,
    model: opts.model ?? prevRun.model ?? undefined,
    effort: opts.effort ?? prevRun.effort ?? undefined,
    timeout_sec: opts.timeout_sec ?? prevRun.timeout_sec,
  });
  if ("error" in settings) return settings;

  if (prevRun.execution_status === "running") {
    const cancelRes = await cancelRun(prevRun.run_id);
    if (!cancelRes.ok) {
      return { ok: false, error: makeErrorResult("backend_error", cancelRes.error) };
    }
    prevRun = loadRun(prevRun.run_id) ?? cancelRes.run;
    task = loadTask(prevRun.task_id);
  }

  if (prevRun.boundary_violation) {
    return {
      ok: false,
      error: makeErrorResult(
        "boundary_violation",
        `Cannot steer run '${prevRun.run_id}' after workspace boundary violation (${prevRun.boundary_violations.join(", ") || "tree mutated"}). Revert out-of-scope edits before continuing.`
      ),
    };
  }

  const hasRoundCap = typeof prevRun.max_rounds === "number" && prevRun.max_rounds > 0;
  if (
    (prevRun.command === "review-plan" || prevRun.command === "review-changes") &&
    prevRun.execution_status === "completed" &&
    hasRoundCap &&
    prevRun.round >= prevRun.max_rounds
  ) {
    return {
      ok: false,
      error: makeErrorResult(
        "invalid_parameter",
        `Task '${prevRun.task_id}' already reached max_rounds (${prevRun.max_rounds}); use dispose instead of steering extra review rounds`
      ),
    };
  }

  const sessionId = task?.backend_session_id ?? prevRun.backend_session_id;
  if (!sessionId) {
    return {
      ok: false,
      error: makeErrorResult(
        "resume_error",
        `Cannot steer task '${prevRun.task_id}': no backend_session_id was captured before termination`
      ),
    };
  }
  if (!task?.backend_session_id) {
    persistSessionId(prevRun.run_id, prevRun.task_id, prevRun.cwd, prevRun.backend, sessionId);
    task = loadTask(prevRun.task_id);
  }

  const dispatch = prevRun.command === "dispatch";
  const storedPacket = dispatch ? null : loadStoredPacketForRun(prevRun.run_id, task);
  if (!dispatch && !storedPacket) {
    return {
      ok: false,
      error: makeErrorResult(
        "invalid_packet",
        `Stored handoff packet not found for run '${prevRun.run_id}'`
      ),
    };
  }

  return runExecutionCommand({
    command: prevRun.command,
    cwd: prevRun.cwd,
    task_id: prevRun.task_id,
    conversation_id: opts.conversation_id ?? prevRun.conversation_id ?? undefined,
    project_id: prevRun.project_id ?? undefined,
    packet_inline: storedPacket,
    write: dispatch && prevRun.sandbox === "workspace-write",
    resume: true,
    reuse_worktree_path: prevRun.worktree_path,
    background: opts.background,
    steer_context: {
      previous_run_id: prevRun.run_id,
      previous_status: prevRun.execution_status,
      message,
    },
  }, settings);
}

export function disposeRun(
  opts: { run_id?: string; task_id?: string; mergeExisting?: boolean },
  decisions: FindingDispositionInput[]
):
  | {
      ok: true;
      run: RunRecord;
      unresolved_blocking_ids: string[];
    }
  | { ok: false; error: string } {
  const run = resolveRunByIdOrTask(opts);
  if (!run) {
    return { ok: false, error: "Run not found for --run-id / --task-id" };
  }

  refreshRunFreshness(run);
  // The panel saves one finding at a time. CLI callers can still replace the full decision set.
  const inputs = opts.mergeExisting ? [...(run.dispositions || []), ...decisions] : decisions;
  const result = applyDispositions(run, inputs);
  if (!result.ok) {
    return { ok: false, error: result.errors.join("; ") };
  }

  const history = run.disposition_history ?? (run.dispositions || []).map(d => ({ ...d, recorded_at: null }));
  const changedIds = new Set(decisions.map(d => d.finding_id));
  const recordedAt = new Date().toISOString();
  run.disposition_history = [...history, ...result.dispositions.filter(d => changedIds.has(d.finding_id)).map(d => ({ ...d, recorded_at: recordedAt }))];
  run.dispositions = result.dispositions;
  run.acceptance_status = result.acceptance_status;
  saveRun(run);

  return {
    ok: true,
    run,
    unresolved_blocking_ids: result.unresolved_blocking_ids,
  };
}
