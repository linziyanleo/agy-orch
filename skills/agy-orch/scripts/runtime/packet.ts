import fs from "node:fs";
import type { CommandKind, ExecutionStatus, HandoffPacket } from "./types.ts";

type PacketCommand = Exclude<CommandKind, "dispatch">;

export function loadPacketFromSource(source: string): unknown {
  const raw =
    source === "-"
      ? fs.readFileSync(0, "utf8")
      : fs.readFileSync(source, "utf8");
  return JSON.parse(raw);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isStringArray(value: unknown, requireNonEmpty: boolean): value is string[] {
  if (!Array.isArray(value)) return false;
  if (requireNonEmpty && value.length === 0) return false;
  return value.every((item) => typeof item === "string" && item.trim().length > 0);
}

export function validateHandoffPacket(
  raw: unknown,
  command: CommandKind
): { ok: true; packet: HandoffPacket } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, errors: ["handoff packet must be a JSON object"] };
  }

  const obj = raw as Record<string, unknown>;
  if (!isNonEmptyString(obj.original_request)) {
    errors.push("original_request must be a non-empty string");
  }
  if (!isNonEmptyString(obj.goal)) {
    errors.push("goal must be a non-empty string");
  }
  if (!isStringArray(obj.acceptance_criteria, true)) {
    errors.push("acceptance_criteria must be a non-empty string[]");
  }
  if (!isStringArray(obj.constraints, false)) {
    errors.push("constraints must be a string[]");
  }
  if (!isStringArray(obj.non_goals, false)) {
    errors.push("non_goals must be a string[]");
  }
  if (!isStringArray(obj.relevant_files, false)) {
    errors.push("relevant_files must be a string[]");
  }
  if (obj.images !== undefined && !isStringArray(obj.images, false)) {
    errors.push("images must be a string[] of non-empty paths");
  }

  if (command === "delegate") {
    const scope = obj.scope;
    if (typeof scope !== "object" || scope === null || Array.isArray(scope)) {
      errors.push("delegate requires scope.allowed_paths (non-empty string[])");
    } else {
      const allowed = (scope as Record<string, unknown>).allowed_paths;
      if (!isStringArray(allowed, true)) {
        errors.push("scope.allowed_paths must be a non-empty string[] for delegate");
      }
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, packet: obj as unknown as HandoffPacket };
}

export interface SteeringPromptContext {
  command: PacketCommand;
  packet: HandoffPacket;
  runId: string;
  taskId: string;
  depth: number;
  previousRunId: string;
  previousStatus: ExecutionStatus;
  changedFilesSoFar: string[];
  message: string;
  rolePrompt: string | null;
  customOutputSchema?: Record<string, unknown> | null;
}

function buildGovernanceLines(
  command: PacketCommand,
  packet: HandoffPacket,
  runId: string,
  taskId: string,
  depth: number,
  isResume: boolean,
  rolePrompt: string | null,
  customOutputSchema?: Record<string, unknown> | null
): string[] {
  const lines: string[] = [
    "SYSTEM GOVERNANCE & ANTI-RECURSION RULES:",
    `- You are running inside agy-orch as a bounded specialist worker (run_id=${runId}, task_id=${taskId}, depth=${depth}).`,
    "- NEVER invoke `agy-orch`, `agy-orch.mjs`, or spawn nested agy-orch orchestration loops.",
    "- Stick strictly to the requested role, scope, constraints, and non-goals below.",
    "- STOPPING CONDITION: Start from relevant_files and expand outward only to direct callers, shared state, or type/schema contracts needed to verify acceptance_criteria. Stop exploring once every acceptance criterion is verified or falsified (or once scoped edits pass target verification) and emit the JSON output.",
  ];

  if (command === "review-plan" || command === "review-changes") {
    lines.push(
      "- You are in READ-ONLY review mode. Do NOT modify any files.",
      "- Classify every finding as one of: requirement_gap | real_defect | engineering_tradeoff | optional_polish.",
      "- For real_defect and requirement_gap provide concrete evidence (file:line or symbol), trigger condition, user/system impact, and minimal_fix.",
      "- UNCERTAINTY CONTRACT: Do NOT interpolate or fabricate unverified external contracts, upstream inputs, or runtime configs into real_defect or requirement_gap findings. When an assessment depends on facts not verifiable in the workspace, omit it from blocking findings and record it in summary prefixed with 'UNKNOWN:' stating the missing evidence and conditional impact.",
      "- optional_polish items MUST have blocking=false."
    );
    if (isResume) {
      lines.push(
        "- RESUME REVIEW SCOPE: Verify whether prior unresolved blockers are resolved and check for regressions introduced by the new changes."
      );
    }
    if (customOutputSchema) {
      lines.push("- Respond with JSON matching the custom output JSON Schema below.");
    } else {
      lines.push("- Respond with JSON matching the provided review output schema.");
    }
  } else {
    const allowed = packet.scope?.allowed_paths ?? [];
    lines.push(
      "- You are in SCOPED DELEGATION mode. Modify ONLY files matching scope.allowed_paths:",
      ...allowed.map((p) => `  * ${p}`),
      "- Do NOT touch files outside scope.allowed_paths.",
      "- Treat test, benchmark, or fixture files outside scope.allowed_paths as locked evaluation contracts: run them to verify behavior, never modify or weaken them.",
      "- UNCERTAINTY CONTRACT: Do NOT guess unstated requirements or silently mask external boundary errors; if blocked by an unverifiable external contract or missing fixture, record it in open_issues prefixed with 'UNKNOWN:' (and set status=\"blocked\" when acceptance_criteria cannot be satisfied)."
    );
    if (isResume) {
      lines.push(
        "- RESUME DELEGATION SCOPE: Continue from the existing workspace state in this session, satisfy remaining acceptance_criteria or updated instructions directly, and do NOT redo completed work or widen scope."
      );
    }
    if (customOutputSchema) {
      lines.push("- Respond with JSON matching the custom output JSON Schema below.");
    } else {
      lines.push("- Respond with JSON matching the provided delegate output schema.");
    }
  }

  if (rolePrompt !== null) lines.push("", "=== ROLE INSTRUCTIONS (within the scope above) ===", rolePrompt.trimEnd());
  if (customOutputSchema) {
    lines.push("", "=== REQUIRED OUTPUT JSON SCHEMA ===", JSON.stringify(customOutputSchema, null, 2));
  }
  return lines;
}

export function buildExecutionPrompt(
  command: PacketCommand,
  packet: HandoffPacket,
  runId: string,
  taskId: string,
  depth: number,
  isResume: boolean,
  rolePrompt: string | null,
  customOutputSchema?: Record<string, unknown> | null
): string {
  const lines = buildGovernanceLines(command, packet, runId, taskId, depth, isResume, rolePrompt, customOutputSchema);

  lines.push(
    "",
    isResume ? "=== RESUMED TASK CONTEXT ===" : "=== TASK HANDOFF PACKET ===",
    `original_request: ${packet.original_request}`,
    `goal: ${packet.goal}`,
    "acceptance_criteria:",
    ...packet.acceptance_criteria.map((c) => `- ${c}`),
    "constraints:",
    ...(packet.constraints.length ? packet.constraints.map((c) => `- ${c}`) : ["- (none)"]),
    "non_goals:",
    ...(packet.non_goals.length ? packet.non_goals.map((c) => `- ${c}`) : ["- (none)"]),
    "relevant_files:",
    ...(packet.relevant_files.length ? packet.relevant_files.map((f) => `- ${f}`) : ["- (none)"])
  );

  if (packet.images && packet.images.length > 0) {
    lines.push("attached_images:", ...packet.images.map((img) => `- ${img}`));
  }

  if (packet.plan) {
    lines.push("", "proposed_plan:", packet.plan);
  }
  if (packet.diff_summary) {
    lines.push("", "diff_summary:", packet.diff_summary);
  }
  if (packet.extra_instructions) {
    lines.push("", "extra_instructions:", packet.extra_instructions);
  }

  return `${lines.join("\n")}\n`;
}

export function buildSteeringPrompt(ctx: SteeringPromptContext): string {
  const lines = buildGovernanceLines(
    ctx.command,
    ctx.packet,
    ctx.runId,
    ctx.taskId,
    ctx.depth,
    true,
    ctx.rolePrompt,
    ctx.customOutputSchema
  );

  lines.push(
    "",
    "=== COURSE-CORRECTION STEERING ===",
    `previous_run_id: ${ctx.previousRunId} (status=${ctx.previousStatus})`,
    "workspace_changed_files_so_far:",
    ...(ctx.changedFilesSoFar.length
      ? ctx.changedFilesSoFar.map((f) => `- ${f}`)
      : ["- (none)"])
  );

  if (ctx.packet.images && ctx.packet.images.length > 0) {
    lines.push("attached_images:", ...ctx.packet.images.map((img) => `- ${img}`));
  }

  lines.push(
    "",
    "steering_instruction:",
    ctx.message.trim(),
    "",
    "Treat steering_instruction as a binding course correction on top of this session's established task context. Stop pursuing any superseded hypothesis, keep all edits strictly within scope.allowed_paths (if in delegate mode), and finish with JSON matching the output schema."
  );

  return `${lines.join("\n")}\n`;
}
