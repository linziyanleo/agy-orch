---
name: agy-orch
license: MIT
description: "Use only when the user explicitly invokes agy-orch (/agy-orch, $agy-orch, /skill:agy-orch) or explicitly asks to use agy-orch to route tasks across direct lead execution, minimal passthrough dispatch (read-only by default, --write for edits, zero persona/schema injection), or full orchestration of external specialist/reviewer CLIs (Codex by default, extensible to qodercli, pi, claude-code) via handoff packets, read-only plan/code review, scoped delegation, mid-run steering, freshness checks, and finding disposition. Do not activate automatically on general coding, debugging, or review tasks unless requested."
disable-model-invocation: true
---

# agy-orch

Explicit-only skill: activate only when the user explicitly invokes `/agy-orch` (`$agy-orch`, `/skill:agy-orch`) or asks to use `agy-orch`. Merely editing backend logic, auth, concurrency, or multi-file changes—or mentioning an external CLI in passing—does not activate this skill automatically. Once invoked, the lead agent (`agy` / Gemini) first assesses problem type, scope, and risk to choose among three routes: handle directly in `agy`, run minimal passthrough `dispatch` to a native external CLI (`codex` by default, or `qodercli`, `pi`, `claude-code`, and custom JSON profiles) without injecting persona or schema rules, or run the full bounded orchestration workflow.

## Setup and Entrypoint

Set `SKILL_DIR` to the directory containing this `SKILL.md` (for example `~/.gemini/config/skills/agy-orch`, `~/.gemini/config/plugins/agy-orch/skills/agy-orch`, or `<repo>/skills/agy-orch`), then invoke the bundled zero-dependency Node CLI:

```bash
AGY_ORCH="$SKILL_DIR/scripts/agy-orch.mjs"
node "$AGY_ORCH" help
```

> **Antigravity Sandbox Note**: Running `agy-orch.mjs` reads from `$SKILL_DIR` (under `~/.gemini/config/`), reads/writes `~/.config/agy-orch/` and `~/.local/state/agy-orch/`, and spawns external CLIs (`codex`, `claude`, etc.) requiring host credentials and network access. When Antigravity's terminal sandbox (`Request Review` / `Auto`) blocks these paths (`EPERM` / `EACCES` / `ENOENT`), run `agy-orch` commands **outside the sandbox** (requesting user approval if prompted) rather than retrying inside the sandbox.

Commands print structured JSON to stdout by default. Inspect available backends and effective configuration before starting work:

```bash
node "$AGY_ORCH" backends
node "$AGY_ORCH" config show --cwd "$REPO"
node "$AGY_ORCH" config resolve --cwd "$REPO" --role reviewer
node "$AGY_ORCH" config init
```

The host session selects its own model. Edit [config/model.json](config/model.json) or user settings to bind worker roles (`reviewer`, `implementer`, `dispatcher`, or custom roles) to a harness, model, optional effort, Markdown prompt, and output schema. A role's prompt applies across model and harness overrides. `dispatch` sends only the caller's text. `config init` creates an empty user override file when absent.

## Mode Routing (Lead-First Gate)

Before creating a handoff packet or spawning an external CLI, the lead (`agy`) evaluates the request's problem type, scope, and risk (honoring explicit user mode overrides such as requesting passthrough dispatch or full review), briefly states the selected route and reason, and picks one of three modes:

1. **Direct in Lead (`agy`)** — handle directly without calling an external CLI:
   - General Q&A, code reading/explanation, style/copy/docs tweaks, and low-risk localized single-file edits with clear behavior.
   - `node "$AGY_ORCH" triage --summary "..." --files "..." --kind "..."` remains available as an optional deterministic check when confirming trivial (`skip_heavy_flow`) vs full-workflow risk.
2. **Passthrough (`dispatch`)** — minimal translation and native specialist dispatch:
   - Use when a clean-context external CLI (`codex` by default) is helpful without persona/governance prompts, handoff packet boilerplate, JSON output schemas, or `dispose` (for example exploratory debugging/root-cause diagnosis, quick second opinions, or straightforward single-goal tasks where native specialist behavior is preferred).
   - Lead acts strictly as translator and dispatcher: clarify the user's intent and relevant repository paths into a direct plain prompt without adding role framing or governance rules, then run `dispatch` (read-only by default; pass `--write` explicitly only when file edits are intended, and `--worktree` when isolating edits).
3. **Full Workflow (`review-plan`, `delegate`, `review-changes`, `dispose`)** — formal spec and guarded orchestration:
   - Use for high-risk or multi-module engineering work: auth/permissions, concurrency/state races, schema/migrations, architecture refactors, locked evaluations, strict `scope.allowed_paths` write boundaries, or explicit plan/code review with anti-overdesign disposition.
   - Run `triage` if helpful to pick between `review-changes` (moderate risk) and `review-plan`, `delegate`, `review-changes` (high risk).

Read `references/triage-and-disposition.md` for the full mode routing matrix, triage rules, and disposition protocol.

## Passthrough Dispatch (`dispatch`)

`dispatch` forwards the prompt text verbatim to the external backend with **zero** persona/governance prompt injection and **no** `--output-schema`, while keeping `task_id` session binding (never `--last`), process-group timeouts/cancellation, anti-recursion (`AGY_ORCH_ACTIVE=1`), optional `--worktree` isolation, and workspace mutation snapshots (`changed_files`):

```bash
# Default read-only passthrough (fails with boundary_violation if workspace files change)
node "$AGY_ORCH" dispatch --cwd "$REPO" --task-id diag-auth \
  --prompt "Inspect src/auth/session.ts and explain why concurrent 401 refreshes race."

# Explicit writable passthrough (workspace-write + writer.lock; optional --worktree)
node "$AGY_ORCH" dispatch --cwd "$REPO" --task-id fix-script --write [--worktree] \
  --prompt-file /tmp/dispatch-prompt.txt

# Continue the exact same native session (accepts --prompt - for stdin)
node "$AGY_ORCH" dispatch --cwd "$REPO" --task-id diag-auth --resume \
  --prompt "Check whether retry middleware masks the first 401."
```

- Uses the `dispatcher` role by default (leaving `model` and `effort` to the backend CLI's own defaults unless configured or overridden).
- Default sandbox is `read-only`; pass `--write` explicitly to allow workspace edits (`workspace-write` + `writer.lock`). Writable `dispatch` records exact `changed_files` without enforcing `scope.allowed_paths`.
- Supports `start dispatch` / `--background`, `status`, `result` (`parsed_output.text`, capped at 8,000 chars in summary view; pass `--full` for complete text), `steer` (cancels and resumes the exact session with the verbatim steering message while preserving the target run's read-only/write sandbox), `cancel`, and `swarm-post`.

When saving a dispatch report outside its worktree, cite the commit and repository-relative path. For local Markdown citations, `result --full` includes `report_sources` with these coordinates when available. Keep the original response in the run history.

## Role Split (Full Workflow)

- Lead (`agy` / Gemini): owns requirement framing, literal specification authoring, scope control, UI/visual/layout/UX authoring, task splitting, skeptical local verification and adversarial triage (`dispose`) of reviewer findings, integration, visual acceptance, and all user communication.
- Specialist / Reviewer (`reviewer` and `implementer`, default `codex`): interprets prompts literally and excels at deep falsification and bounded execution. Prefer `review-plan` and `review-changes` for auditing (including frontend state races, duplicate submit, and auth/permission guards), and use `delegate` for backend logic, complex state/concurrency logic, bounded bug fixes, or measurable optimization once interfaces, `scope.allowed_paths`, and runnable verification checks are pinned down (keep open-ended UX/product shaping in Lead, or lock the spec with `review-plan` first).

## Mandatory Context Handoff (Full Workflow)

External specialists start with a clean context, cannot see the lead conversation, and treat prompt wording literally. Write `goal`, `acceptance_criteria`, `constraints`, `non_goals`, and `extra_instructions` as formal, falsifiable engineering specifications: avoid vague verbs (`carefully check`, `consider`, `improve`, `ensure clean`), and state exact invariants, runnable verification commands, and stopping boundaries. Before invoking the CLI, check the packet for unstated boundaries a hyper-literal model could misinterpret—encode repo-verifiable facts into `constraints` / `non_goals`, and ask the user only on genuine product ambiguity. Always pass a complete handoff packet JSON via `--packet <file>` or `--packet -` containing:

- `original_request` (non-empty string): verbatim user request.
- `goal` (non-empty string): concrete target outcome.
- `acceptance_criteria` (non-empty `string[]`): verifiable pass conditions or target metrics.
- `constraints` (`string[]`): technical or policy boundaries.
- `non_goals` (`string[]`): explicit exclusions so the specialist does not expand scope.
- `relevant_files` (`string[]`): paths the specialist should read first.
- `scope.allowed_paths` (non-empty `string[]`, required for `delegate`): path prefixes or globs that `delegate` may modify. When fixing a reproducible bug or optimizing a measurable target, verify the repro test or benchmark locally first and exclude existing test/benchmark files from `scope.allowed_paths` whenever the specialist should satisfy—not edit—that check, so runtime `boundary_violation` prevents test weakening. When a measurable metric stalls under minimal-change defaults, optionally run a separate exploration `--task-id` with `--worktree` and port only verified minimal edits back to the main workspace.
- Optional fields: `plan` (for `review-plan`), `diff_summary`, `images` (`string[]` of local screenshot/image paths, absolute or relative to `--cwd`, forwarded to backends with `capabilities.image` such as Codex `-i` on both initial and `--resume` runs; unsupported backends fail fast with `invalid_parameter`), `extra_instructions`.

Read `references/handoff-and-schemas.md` for complete packet templates, literal-spec rules, output schemas, and `steer` / status payloads.

## Execution Commands

Run synchronous foreground commands or spawn detached background workers with `start` / `--background`:

```bash
# Plan review (read-only sandbox)
node "$AGY_ORCH" review-plan --cwd "$REPO" --task-id feat-auth --packet /tmp/plan-packet.json

# Bounded implementation (workspace-write sandbox + writer.lock)
node "$AGY_ORCH" delegate --cwd "$REPO" --task-id feat-auth --packet /tmp/delegate-packet.json [--worktree]

# Code review (read-only sandbox)
node "$AGY_ORCH" review-changes --cwd "$REPO" --task-id feat-auth --packet /tmp/review-packet.json
```

Common flags on `dispatch`, `review-plan`, `delegate`, `review-changes`, and `start <cmd>`:

- `--cwd <dir>`: target repository path (canonicalized via `realpath`).
- `--task-id <id>`: logical task identifier used for round tracking and explicit `--resume`.
- `--role <name>`, `--backend <name>`, `--model <model>`, `--effort <effort>`, `--timeout-sec <n>`: override resolved role settings.
- `--write` (`dispatch` only): switch from default `read-only` to `workspace-write` with `writer.lock`.
- `--resume`: resume the exact `backend_session_id` stored for `--task-id` (requires matching `cwd` and `backend`; never falls back to `--last`).
- `--worktree`: create an isolated git worktree under `${AGY_ORCH_STATE_DIR:-~/.local/state/agy-orch}/worktrees/<run_id>` (useful when parallelizing `delegate` or writable `dispatch`); subsequent `--resume` or `steer` runs on the same `--task-id` automatically reuse that worktree so uncommitted edits are preserved.
- `--background` (or `start <dispatch|review-plan|delegate|review-changes|steer>`): detach execution so `status`, `result`, `steer`, and `cancel` manage the run across commands.
- `--full`: return the raw `RunRecord` (plus `live_activity` on `status` or `kill_result` on `cancel`) instead of the default slim/summary view. Cannot be combined with `--finding`, `--blocking-only`, or `--category`.

Manage async, drifting, or completed runs:

```bash
node "$AGY_ORCH" status --run-ids "$RUN_IDS" [--since "$CURSOR"]  # comma-separated; one ID also works
node "$AGY_ORCH" status --run-id "$RUN_ID" [--events-tail 20] [--stderr-tail 40] [--full] [--stored]
node "$AGY_ORCH" steer (--run-id "$RUN_ID" | --task-id feat-auth) (--message "Reuse src/db/tx.ts; stop editing schema" | --message-file /tmp/steer.txt) [--background] [--full]
node "$AGY_ORCH" result --task-id feat-auth [--blocking-only] [--finding F1,F2] [--category real_defect] [--events-tail 20] [--stderr-tail 40] [--full] [--stored]
node "$AGY_ORCH" list --cwd "$REPO" --limit 20
node "$AGY_ORCH" cancel --run-id "$RUN_ID" [--full]
```

`steer` performs bounded course correction without rewriting the full handoff packet: if the target run is still `running`, it cancels the process group (`-pgid`), extracts `backend_session_id`, snapshots `changed_files`, blocks immediately if `boundary_violation` occurred, and resumes the exact session (and existing `worktree_path`). For full-workflow runs, it sends a compact steering prompt while keeping the stored `scope.allowed_paths` and output schema intact; for `dispatch` runs, it sends `--message` verbatim while preserving the target run's read-only or `--write` sandbox. Limit steering to 1–2 corrections per task; if the specialist still drifts, revert and re-scope in Lead.

Default CLI outputs use progressive disclosure to keep context small:

- `start`, single-run `status`, and `cancel` return a `disclosure_level: "status"` view: `pre_fingerprint` and `post_fingerprint` are summarized without `entries`, `parsed_output` and `dispositions` are replaced by `output_summary`, `changed_files` is capped (20 on `start`/`status`, 50 on `cancel`) alongside `changed_files_count`, and `details_omitted` / `next_actions` are included (`status` includes `live_activity`; `start` omits it).
- `result` and synchronous `dispatch`, `review-plan`, `delegate`, and `review-changes` return a `disclosure_level: "summary"` view (never including `live_activity`): `dispatch` runs return `parsed_output: { text, text_length, truncated }` (capped at 8,000 chars in summary view; `--full` returns untruncated text), review runs return `finding_counts` and index-only `findings` (omitting `evidence`, `trigger`, `impact`, `minimal_fix`), `delegate` runs cap `modified_files` (20), `tests_run` (10), and `open_issues` (10) with `*_count` fields, and `dispositions_count` replaces the top-level `dispositions` array.
- Drill down on `result` with `--blocking-only` (unresolved blocking findings), `--finding <csv>`, or `--category <csv>` (`requirement_gap`, `real_defect`, `engineering_tradeoff`, `optional_polish`) to get `disclosure_level: "detail"` with full finding objects and matched dispositions, or attach `--events-tail <n>` and `--stderr-tail <n>` (`1..500`) on `status` or `result`.

## Lightweight Watcher Subagent (Non-Swarm Async Runs)

Outside `/swarm`, long-running `start delegate` / `start dispatch` (e.g. parallel `--worktree` edits) or high-effort `start review-changes` / `start review-plan` runs can take minutes. Run `node "$AGY_ORCH" start ...` in the lead first so fast-fail validation errors surface immediately and `run_id` / `task_id` stay in lead context, then delegate polling to a read-only watcher via `invoke_subagent` (`TypeName: "self"`, `Model: "flash_lite"` or `"flash"`, `Role: "Async Run Watcher"`).

Give one watcher the comma-separated run IDs. It polls `status --run-ids "$RUN_IDS"` once per native 30–45s timer, passing the last `cursor` with `--since` after the first poll. It reports changes in the terminal count or new anomalies, tracks stalls and drift per running ID, and sends one final handback for the group on `notify_final`. The batch reads saved status. For single-run detail, `status` and `result` accept `--stored` to read the recorded freshness without recomputing or saving it. See the [watcher brief and escalation rules](references/async-watcher.md).

## Swarm Bridge

In Antigravity `/swarm`, assign a native proxy member to run `start` and keep the returned `run_id`. Poll `status --run-id "$RUN_ID"` in short, separate tool calls. Use `live_activity.summary` as the next call's `toolSummary`.

When the run ends, format a board update with `swarm-post --run-id "$RUN_ID" --mention "$LEAD" --done --raw` and send it with native `post_message`. For non-running runs where findings, failures, long summaries (> 160 chars), or truncated lists (> 4 items) omit detail, `swarm-post` appends a `Details · agy-orch result --run-id ...` drill-down hint (`--blocking-only`, `--stderr-tail 40`, or default summary). See [Swarm bridge proxy briefs](references/swarm-bridge.md) for reviewer and implementer templates.

## Anti-Overdesign Disposition Protocol

Review commands enforce `schemas/review-output.schema.json`. Each finding has a `category` (`requirement_gap`, `real_defect`, `engineering_tradeoff`, `optional_polish`), `blocking` boolean, `evidence`, `trigger`, `impact`, `minimal_fix`, and `files`.

- Every `real_defect` or `requirement_gap` must cite concrete `evidence` (`file:line` or symbol), `trigger`, `impact`, and `minimal_fix`. Missing or placeholder fields are flagged `insufficient_evidence: true` by the runtime. Unverifiable external contracts or runtime assumptions are reported as `UNKNOWN:` notes in `summary` (or `open_issues` on `delegate`) rather than fabricated blocking findings; verify any `UNKNOWN:` notes locally before acceptance.
- `optional_polish` is forced to `blocking: false` and never blocks acceptance.
- Record lead decisions on findings via `dispose`:

```bash
node "$AGY_ORCH" dispose --run-id "$RUN_ID" --decisions '[
  {"finding_id":"F1","action":"minimal_fix","reason":"Guard submit button with in-flight ref"},
  {"finding_id":"F2","action":"reject_overdesign","reason":"Speculative retry queue not in acceptance criteria"}
]'
```

`--decisions` accepts inline JSON, `@path/to/decisions.json`, or `-` (stdin). Valid actions are `accept`, `minimal_fix`, `defer`, `request_evidence`, `reject_overdesign`, and `dispute_false_positive`.

- Runtime `dispose` blocks `reject_overdesign` and `defer` on substantiated `real_defect` or `requirement_gap` claims (unless `insufficient_evidence: true`). When local inspection or tests disprove a `real_defect` or `requirement_gap` claim (or show its trigger violates established internal invariants), record `action: "dispute_false_positive"` with both a concrete `reason` and concrete `counter_evidence` (citing local `file:line`, caller invariant, or passing test command) so `acceptance_status` resolves cleanly without appeasement edits or extra review rounds.
- Maximum discussion budget defaults to `max_rounds = 2`. If `round >= max_rounds` and any `real_defect` or `requirement_gap` remains unresolved, `dispose` sets `acceptance_status` to `blocked` — never mark unresolved defects as approved.
- Avoid review loops: default to 1 review pass followed by minimal local fixes and local test verification; run Round 2 (`--resume` on the same `--task-id`) only when fixes alter non-trivial state, concurrency, or auth logic (or when the user explicitly asked for a clean post-fix review gate), and never mint new `--task-id` suffixes (such as `-r2` or `-final`) to bypass `max_rounds = 2`.

Read `references/triage-and-disposition.md` for task sizing and disposition state rules.

## Engineering Invariants

- Freshness after edits: whenever files in the workspace change after a `review-changes` run, run `node "$AGY_ORCH" check-freshness --task-id <id>` (or `status`/`result`). Any workspace fingerprint change marks `verdict_valid: false`, `freshness_status: "stale_by_code_change"`, and `acceptance_status: "stale"` so the prior review verdict cannot be cited as certifying post-edit files. After a small deterministic `minimal_fix` verified by local tests, finish directly with local test results; re-run `review-changes` (`--resume` within `max_rounds`) only when the fix modifies non-trivial control flow, state, concurrency, or auth boundaries, or when a clean post-edit review receipt is explicitly required.
- Write boundaries and single-writer lock: `review-plan`, `review-changes`, and default read-only `dispatch` fail with `failure_kind: "boundary_violation"` if `post_fingerprint !== pre_fingerprint`. Writable runs (`delegate` and `dispatch --write`) hold a per-workspace `writer.lock` (failing fast with `writer_lock_held` on concurrent writes in the same `cwd` unless `--worktree` is used); `delegate` additionally fails with `boundary_violation` if any file outside `scope.allowed_paths` is modified, whereas `dispatch --write` reports exact `changed_files` without path-restriction failure.
- Trustworthy result and parameter validation: `execution_status` (`running | completed | failed | cancelled | timed_out | partial`) is tracked separately from `acceptance_status` (`pending_triage | approved | changes_requested | blocked | stale`). Exit code `0` without `turn.completed` (for Codex JSONL) or valid schema output fails explicitly (`missing_terminal_event`, `empty_output`, or `invalid_output_schema`). Invalid `--model` or `--effort` fails with `invalid_parameter` and never falls back silently.
- Timeout, cancel, and session continuity before recovery: `backend_session_id` is persisted as soon as the backend emits session start across completion, timeout, cancellation, and failure, and `--resume` / `steer` on a `--worktree` task automatically reuses that task's existing isolated worktree directory. `cancel` and `--timeout-sec` terminate the child process group (`-pgid` `SIGTERM` -> 2s -> `SIGKILL`), snapshot `post_fingerprint` plus `changed_files` (marking `execution_status: "partial"` on timeout with edits and recording `boundary_violation` if out-of-scope files were touched). Inspect `changed_files` and logs (`raw_events_path`, `stderr_path`) before deciding whether to `steer`, `--resume`, fix, or revert.
- Anti-recursion guard: spawned backends receive `AGY_ORCH_ACTIVE=1`; nested `agy-orch` invocations fail immediately with `failure_kind: "recursion_blocked"`.
- Extensible backends and config: read `references/backends-and-config.md` to configure models, reasoning effort, roles, and custom agents (`codex`, `qodercli`, `pi`, `claude-code`, etc.) in `~/.config/agy-orch/` without altering `~/.codex/config.toml`.
