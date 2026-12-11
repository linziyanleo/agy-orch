---
title: Lightweight Watcher Subagent for Non-Swarm Async Runs
date created: "2026-11-26 22:28"
creator: linziyanleo with Coding Agent
background: In normal Antigravity sessions outside /swarm, detached delegate or high-effort review runs often take several minutes. A lightweight watcher subagent isolates periodic status polling from the lead context while preserving lead ownership of handoff, disposition, and session continuity.
references: ["../SKILL.md", "./swarm-bridge.md", "./handoff-and-schemas.md"]
---

# Lightweight Watcher Subagent for Non-Swarm Async Runs

Use a lightweight watcher subagent (`flash_lite`, or `flash` when unavailable) to monitor long-running detached `agy-orch` jobs in normal single-session conversations so the lead agent stays responsive without paying lead-model tokens or cluttering the main context with polling loops.

## When to Use and When to Skip

Use this pattern when:

- Running `start delegate` or `start dispatch` (especially with `--worktree` while the lead edits independent UI or docs in parallel).
- Running high-effort or large-diff `start review-changes` or `start review-plan` expected to exceed a quick synchronous turn.

Skip this pattern when:

- `triage` returned `skip_heavy_flow` (handle directly in the lead session).
- A quick synchronous check finishes within one turn without blocking parallel work.
- Working inside an active `/swarm` session (use native Swarm proxy members and `swarm-post` per [swarm-bridge.md](./swarm-bridge.md)).

## Ownership Boundaries

The lead agent and the watcher subagent keep strict boundaries so session state and workspace writes stay deterministic:

- The lead always runs `triage`, constructs the handoff packet, and executes `node "$AGY_ORCH" start ...` before launching the watcher. Running `start` in the lead surfaces fast-fail errors (`invalid_packet`, `invalid_parameter`, `writer_lock_held`, missing `images`) immediately and keeps `run_id`, `task_id`, and `worktree_path` in the lead context rather than hiding them inside a subagent.
- On-disk state (`task_id -> backend_session_id` and `runs/<run_id>.json`) remains the source of truth; the watcher never becomes the sole holder of session IDs.
- The watcher is strictly read-only. It only runs `status` and `result` and waits via native `schedule` (`DurationSeconds: 30` or `45`, never shell `sleep`). It never edits repository files, never runs `dispose`, never runs `--resume` or `steer`, and never calls `cancel` unless the lead explicitly asks it to abort.

## Launching the Watcher (`invoke_subagent`)

Invoke `invoke_subagent` with:

- `TypeName`: `"self"` (the watcher needs `run_command` and `schedule`; `research` lacks shell tools).
- `Model`: `"flash_lite"` (fall back to `"flash"` if `flash_lite` is unavailable).
- `Role`: `"Async Run Watcher"`.
- `Workspace`: `"inherit"`.

Pass this brief with the resolved `$AGY_ORCH` and a comma-separated `$RUN_IDS` containing all dispatched IDs, including a single ID when applicable. Include each run's intended scope for drift checks.

```text
Monitor this fixed group of detached runs as one read-only observer.

1. Run `node "$AGY_ORCH" status --run-ids "$RUN_IDS"`. Keep the returned cursor in watcher context. On each wakeup issue that same command once with `--since "$CURSOR"` and retain its new cursor. An unchanged status returns empty `runs`. Every poll still includes `activity` for each running ID.
2. While waiting, use native `schedule` (DurationSeconds 30 or 45, TimerCondition "never") and end the turn. Keep ordinary activity in toolSummary. Report intermediate progress to the lead only when terminal_count advances or a new anomaly appears. completed_count counts successful runs. terminal_count also includes failed, timed-out, partial and cancelled runs.
3. Track activity.updated_at and activity.summary separately for each ID. Escalate after 6 consecutive polls without an advancing timestamp (including missing activity), or after 2+ polls showing repeated command failures or edits outside that run's intended scope. Inspect only the affected ID with `node "$AGY_ORCH" status --stored --run-id "$RUN_ID" --events-tail 20 --stderr-tail 40`.
4. Inspect newly affected attention_run_ids. A missing or unreadable record has a null execution_status: report its ID and error to the lead for resolution; it cannot count as terminal. For a terminal failure or boundary violation, read `node "$AGY_ORCH" result --stored --run-id "$RUN_ID" --stderr-tail 40`. Keep the result for handback.
5. On notify_final, skip the intermediate progress update. Read each remaining `node "$AGY_ORCH" result --stored --run-id "$RUN_ID"` once, adding `--blocking-only` for unresolved blocking findings. Send one combined final handback and stop scheduling. A repeated terminal read with the returned cursor has all_terminal=true and notify_final=false.
6. For each run include run_id, task_id, backend/model/effort, execution_status, acceptance_status, worktree_path if present, changed_files_count and key paths, finding_counts and blocking IDs/titles (or delegate summary/modified_files/tests_run), and the drill-down command from next_actions.
```

## Lead Follow-Up After Handback

Once the watcher returns its report:

- If the watcher escalated drift or a stall on a still-running job, inspect `--events-tail` / `--stderr-tail` and either redirect via `node "$AGY_ORCH" steer --run-id "$RUN_ID" --message "..." [--background]` (limit to 1–2 steers) or abort with `cancel`.
- Verify cited `file:line` findings locally (or inspect `git -C "$WORKTREE_PATH" diff` for `--worktree` runs), drilling down with `result --finding <ids>` when needed.
- Run `dispose` from the lead session to accept minimal fixes, reject overdesign, or dispute false positives with `counter_evidence`.
- Integrate verified `--worktree` changes back into the target workspace, remove temporary worktrees, and deliver final verification to the user.
