import { hashString } from "./paths.ts";
import { loadRun } from "./store.ts";
import { inspectRunActivity } from "./swarm.ts";
import { EXECUTION_STATUSES, type RunRecord } from "./types.ts";

type RunStatus = Pick<RunRecord,
  "run_id" | "execution_status" | "acceptance_status" | "failure_kind" | "boundary_violation"
> | { run_id: string; execution_status: null; error: "not_found" | "unreadable" };

export function readBatchStatus(runIds: string[], since?: string) {
  const ids = [...new Set(runIds)].sort();
  if (!ids.length || ids.some((id) => !/^[a-zA-Z0-9_-]+$/.test(id))) {
    return { ok: false, error: "--run-ids requires a comma-separated list of run IDs" } as const;
  }
  const group = hashString(JSON.stringify(ids));
  const previous = since?.match(/^([0-9a-f]{16})\.(\d+)\.[0-9a-f]{16}$/);
  if (since !== undefined && (!previous || previous[1] !== group || Number(previous[2]) > ids.length)) {
    return { ok: false, error: "--since requires a cursor from the same group of run IDs" } as const;
  }

  const runs: RunStatus[] = [];
  const activity: Array<{ run_id: string; updated_at: string | null; summary: string | null }> = [];
  for (const id of ids) {
    let run: RunRecord | null;
    try {
      run = loadRun(id);
    } catch {
      runs.push({ run_id: id, execution_status: null, error: "unreadable" });
      continue;
    }
    if (!run || run.run_id !== id || !EXECUTION_STATUSES.includes(run.execution_status)) {
      runs.push({ run_id: id, execution_status: null, error: run === null ? "not_found" : "unreadable" });
      continue;
    }
    runs.push({
      run_id: id,
      execution_status: run.execution_status,
      acceptance_status: run.acceptance_status,
      failure_kind: run.failure_kind,
      boundary_violation: run.boundary_violation,
    });
    if (run.execution_status === "running") {
      const live = inspectRunActivity(run.raw_events_path);
      activity.push({ run_id: id, updated_at: live?.updated_at ?? null, summary: live?.summary ?? null });
    }
  }

  const terminalCount = runs.filter((r) => r.execution_status && r.execution_status !== "running").length;
  const allTerminal = terminalCount === ids.length;
  // Activity advances on ordinary polls. Keep it visible without marking group status as changed.
  const cursor = `${group}.${terminalCount}.${hashString(JSON.stringify(runs))}`;
  const changed = since !== cursor;
  const attention = runs.filter((r) => r.execution_status === null ||
    (r.execution_status !== "running" && r.execution_status !== "completed") ||
    r.failure_kind || r.boundary_violation || r.acceptance_status === "blocked" ||
    r.acceptance_status === "changes_requested" || r.acceptance_status === "stale");
  return {
    ok: true,
    total_count: ids.length,
    terminal_count: terminalCount,
    completed_count: runs.filter((r) => r.execution_status === "completed").length,
    all_terminal: allTerminal,
    notify_final: allTerminal && (!previous || Number(previous[2]) < ids.length),
    attention_run_ids: attention.map((r) => r.run_id),
    cursor,
    changed,
    runs: changed ? runs : [],
    activity,
  } as const;
}
