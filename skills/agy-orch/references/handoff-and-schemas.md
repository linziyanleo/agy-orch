# Handoff Packets, Schemas, and CLI Payloads

Reference for constructing `agy-orch` handoff packets, interpreting structured specialist outputs, and running `dispose`.

## Passthrough Dispatch Input and Output (`dispatch`)

`dispatch` does **not** take `--packet` and does **not** inject `SYSTEM GOVERNANCE` prompts or `--output-schema`:

```bash
# Default read-only passthrough
node "$AGY_ORCH" dispatch --cwd "$REPO" --task-id diag-1 \
  --prompt "Trace why src/auth/session.ts refreshes twice on concurrent 401 responses."

# Writable passthrough (explicit --write + writer.lock; optional --worktree)
node "$AGY_ORCH" dispatch --cwd "$REPO" --task-id edit-1 --write --worktree \
  --prompt-file /tmp/prompt.txt
```

- Input flags: `--prompt <text|->` or `--prompt-file <file>` (mutually exclusive, non-empty required); `--write` switches from default `read-only` to `workspace-write` with `writer.lock`. Rejects `--packet`.
- Raw `DispatchOutput` (stored in `RunRecord.parsed_output` and returned by `--full`):

```json
{
  "text": "Native verbatim reply from the backend CLI..."
}
```

- `summary` view (`DispatchOutputSummary` returned by synchronous `dispatch` and `result`):

```json
{
  "text": "Native verbatim reply (capped at 8,000 chars in summary view)...",
  "text_length": 420,
  "truncated": false
}
```

- `status` view (`StatusOutputSummary` with `kind: "dispatch"`): `{ "kind": "dispatch", "summary": "<first 160 chars>", "text_length": 420 }`.
- `steer` on a `dispatch` run cancels the running process group if active, captures `backend_session_id` and `changed_files`, blocks if read-only `boundary_violation` occurred, and resumes the exact session (and `worktree_path`) with `--message` sent verbatim while preserving the target run's read-only or `--write` sandbox.

## Required Handoff Fields (Full Workflow)

Every `review-plan`, `delegate`, and `review-changes` call validates the packet JSON before spawning a backend:

- `original_request` (`string`, non-empty): exact user request, copied verbatim.
- `goal` (`string`, non-empty): bounded objective for this invocation.
- `acceptance_criteria` (`string[]`, non-empty): concrete checks that define completion.
- `constraints` (`string[]`, may be empty `[]`): invariants, compatibility rules, or API boundaries.
- `non_goals` (`string[]`, may be empty `[]`): out-of-scope items the specialist must not change.
- `relevant_files` (`string[]`, may be empty `[]`): repository-relative files to inspect first.

For `delegate`, the packet must also include:

- `scope.allowed_paths` (`string[]`, non-empty): path prefixes or globs (`src/api/**`, `src/auth.ts`) that `delegate` is permitted to create, modify, or delete.

Optional fields:

- `plan` (`string`): proposed implementation plan text (used in `review-plan`).
- `diff_summary` (`string`): summary of edits under review (used in `review-changes`).
- `images` (`string[]`): optional local screenshot or image file paths (absolute or relative to `--cwd`) for multimodal root-cause debugging. Paths are resolved against `--cwd` (before `--worktree` isolation), validated for existence/readability (`invalid_packet` on missing or non-file paths), canonicalized, deduplicated, and forwarded to backends declaring `capabilities.image` (such as Codex `-i` on both initial and `--resume` runs). Passing non-empty `images` to a backend without image support fails fast with `failure_kind: "invalid_parameter"`.
- `extra_instructions` (`string`): focused checks such as auth guards, race conditions, or test commands.

For full-workflow commands the runtime adds the selected role's Markdown separately from the packet. It reads the template for each new run, including `--resume` and `steer`. Pass a custom `--role` again on ordinary `--resume`; `steer` uses the target run's role. A detached worker receives the text prepared at launch. Inspect `role_prompt_path` for the source and `prompt_path` for the exact text sent on that run. Older runs also retain their rendered `prompt_path`.

## Literal Specification Authoring and Locked Evaluations

External specialist models (especially GPT/Codex) interpret prompts literally and perform best when the lead acts as a formal specification author:

- Replace vague verbs (`carefully check`, `consider`, `improve`, `ensure clean`) with falsifiable invariants, concrete failure paths, runnable verification commands, and explicit scope boundaries.
- Before invoking the CLI, review the draft packet for ambiguities or unstated trust boundaries that a hyper-literal model could misinterpret; fill repo-verifiable invariants into `constraints` and `non_goals`, and ask the user only on genuine product ambiguity.
- Lock existing evaluations outside `scope.allowed_paths`: when fixing a reproducible bug or optimizing a benchmark, run and verify the repro test or benchmark locally first. If the specialist should pass an existing test rather than write new tests, keep that test path out of `scope.allowed_paths` (include it only under `relevant_files` and `extra_instructions`) so runtime `boundary_violation` blocks test tampering or weakened assertions. Include test files in `scope.allowed_paths` only when asking the specialist to add or update tests.
- Unverifiable external assumptions (`UNKNOWN:`): runtime prompts forbid fabricating `real_defect` triggers from missing context and instruct specialists to flag workspace-unverifiable assumptions with `UNKNOWN:` in `summary` (for reviews) or `open_issues` (for delegates). Verify those notes locally before final acceptance.

## Course-Correction with `steer` and Worktree Continuity

When a running or stopped run drifts off track, use `steer` instead of re-sending a full handoff packet:

```bash
node "$AGY_ORCH" steer (--run-id "$RUN_ID" | --task-id feat-auth) \
  (--message "Stop editing schema; reuse src/db/tx.ts" | --message-file /tmp/steer.txt) \
  [--model <model>] [--effort <effort>] [--timeout-sec <n>] [--background] [--full]
```

`start steer ...` is an alias for `steer --background`. Passing `--message -` reads the instruction from stdin.

Runtime behavior:

- If the target run is `running`, `steer` cancels its process group (`-pgid`), extracts `backend_session_id` from the event stream, snapshots `changed_files`, and checks workspace boundaries.
- If the interrupted run already triggered `boundary_violation`, `steer` refuses to continue (`failure_kind: "boundary_violation"`) until out-of-scope edits are reverted.
- For completed `review-plan` or `review-changes` runs already at `max_rounds`, `steer` fails with `invalid_parameter` (it cannot bypass `max_rounds = 2`); steering an interrupted (`cancelled` / `timed_out`) review run before completion preserves the current round number.
- `steer` loads the stored packet from `<run_id>.packet.json` (rejecting `--packet`), reuses the exact `backend_session_id` (never `--last`) and existing `worktree_path` (if `--worktree` was used), and sends a compact `=== COURSE-CORRECTION STEERING ===` prompt listing `workspace_changed_files_so_far` and `steering_instruction` while keeping `scope.allowed_paths` and output schema enforcement active.
- Direct `--resume` on a `--worktree` task also automatically reuses that task's stored `worktree_path` (accepting either the base repo `--cwd` or the task's `worktree_path`, while still rejecting unrelated directories with `resume_error`).

## Packet Examples

### 1. `review-plan` Packet

```json
{
  "original_request": "Add an invite redemption endpoint with single-use token consumption.",
  "goal": "Validate the proposed redemption plan for atomicity, auth boundaries, and minimal scope.",
  "acceptance_criteria": [
    "Expired or already-redeemed tokens return 409/410 without mutating user state.",
    "Concurrent redemption requests cannot redeem the same token twice."
  ],
  "constraints": [
    "Reuse existing SQLite transaction helper in src/db/tx.ts.",
    "Do not add external rate-limiter or queue dependencies."
  ],
  "non_goals": [
    "Admin invite creation UI",
    "Bulk email notifications"
  ],
  "relevant_files": [
    "src/routes/invites.ts",
    "src/db/tx.ts"
  ],
  "plan": "1. Add POST /api/invites/redeem handler. 2. Run conditional UPDATE ... WHERE redeemed_at IS NULL inside db.transaction(). 3. Add concurrent test in tests/invites.test.ts."
}
```

### 2. `delegate` Packet

```json
{
  "original_request": "Fix double submission and stale response race on the checkout submit button.",
  "goal": "Prevent duplicate POST /api/orders calls and stale UI error overwrites in src/checkout/submit.ts.",
  "acceptance_criteria": [
    "Clicking submit twice while a request is in flight issues only one network call.",
    "Aborting or superseding an older request prevents it from overwriting newer state.",
    "Unit tests in tests/checkout-submit.test.ts pass."
  ],
  "constraints": [
    "Keep public export signature of submitOrder unchanged.",
    "No new npm dependencies."
  ],
  "non_goals": [
    "Changing button CSS or layout",
    "Global state management rewrite"
  ],
  "relevant_files": [
    "src/checkout/submit.ts",
    "tests/checkout-submit.test.ts"
  ],
  "scope": {
    "allowed_paths": [
      "src/checkout/submit.ts",
      "tests/checkout-submit.test.ts"
    ]
  },
  "extra_instructions": "Run npm test after editing and report exact test names in tests_run."
}
```

### 3. `review-changes` Packet

```json
{
  "original_request": "Fix double submission and stale response race on the checkout submit button.",
  "goal": "Review uncommitted changes in src/checkout/submit.ts for residual concurrency, error-handling, or auth defects.",
  "acceptance_criteria": [
    "No duplicate submission path remains across keyboard and pointer triggers.",
    "Error path resets in-flight guard in finally."
  ],
  "constraints": [
    "Preserve existing error return shape."
  ],
  "non_goals": [
    "Styling changes"
  ],
  "relevant_files": [
    "src/checkout/submit.ts",
    "tests/checkout-submit.test.ts"
  ],
  "images": [
    "/tmp/checkout-stuck-state.png"
  ],
  "diff_summary": "Added inFlight lock and AbortController request sequencing in src/checkout/submit.ts."
}
```

## Specialist Output Schemas

### Review Output (`schemas/review-output.schema.json`)

Used by `review-plan` and `review-changes`:

```json
{
  "verdict": "approve | changes_requested | blocked",
  "summary": "Concise review conclusion",
  "findings": [
    {
      "id": "F1",
      "category": "requirement_gap | real_defect | engineering_tradeoff | optional_polish",
      "blocking": true,
      "title": "In-flight lock not cleared on synchronous validation throw",
      "evidence": "src/checkout/submit.ts:24 sets inFlight = true before validatePayload() without try/finally",
      "trigger": "Call submitOrder() with an empty cart, then fix cart and submit again",
      "impact": "Button stays permanently locked after a validation error",
      "minimal_fix": "Move inFlight = true inside try block or validate before setting the lock",
      "files": ["src/checkout/submit.ts"]
    }
  ]
}
```

Runtime validation behavior:
- `optional_polish` items are normalized to `blocking: false`.
- `real_defect` and `requirement_gap` items with empty or placeholder (`n/a`, `none`, `-`, `todo`) `evidence`, `trigger`, `impact`, or `minimal_fix` are flagged with `"insufficient_evidence": true` and `"missing_fields": [...]`.

### Delegate Output (`schemas/delegate-output.schema.json`)

Used by `delegate`:

```json
{
  "status": "completed | blocked",
  "summary": "Guarded submitOrder against double-submit and added concurrency tests",
  "modified_files": ["src/checkout/submit.ts", "tests/checkout-submit.test.ts"],
  "tests_run": ["npm test -- tests/checkout-submit.test.ts"],
  "open_issues": []
}
```

## `dispose` Input Example

Accepts a JSON array or `{ "decisions": [...] }` via `--decisions <json|@file|->`. When using `dispute_false_positive`, both non-placeholder `reason` and `counter_evidence` are required:

```json
[
  {
    "finding_id": "F1",
    "action": "minimal_fix",
    "reason": "Fixed try/finally placement in src/checkout/submit.ts"
  },
  {
    "finding_id": "F2",
    "action": "reject_overdesign",
    "reason": "Introducing Redux Toolkit for a single submit hook exceeds scope"
  },
  {
    "finding_id": "F3",
    "action": "dispute_false_positive",
    "reason": "Caller already enforces non-null payload at CLI entry",
    "counter_evidence": "src/checkout/submit.ts:12 validates input once; internal helper is only called on line 18"
  }
]
```

## Key RunRecord Status Fields

On-disk state under `${AGY_ORCH_STATE_DIR:-~/.local/state/agy-orch}/runs/<run_id>.json` stores the full `RunRecord`. `status`, `result`, `check-freshness`, and `cancel` read from that record:

- `execution_status`: `running | completed | failed | cancelled | timed_out | partial`
- `acceptance_status`: `pending_triage | approved | changes_requested | blocked | stale`
- `failure_kind`: `null | invalid_packet | invalid_parameter | backend_unavailable | writer_lock_held | recursion_blocked | resume_error | boundary_violation | timed_out | cancelled | empty_output | missing_terminal_event | invalid_output_schema | backend_error | git_error`
- `verdict_valid`: `boolean` (`false` when failed, timed out, cancelled, boundary violated, or stale)
- `freshness_status`: `fresh | stale_by_code_change | invalid_boundary | not_applicable`
- `changed_files`: `string[]` (diff between `pre_fingerprint` and `post_fingerprint`)
- `boundary_violation` / `boundary_violations`: `boolean` / `string[]`
- `backend_session_id`: `string | null` (saved per `task_id` for explicit `--resume`)

## Progressive Disclosure Views and Drill-Down Flags

CLI outputs return progressive disclosure views by default while keeping the on-disk `RunRecord` unchanged. Every disclosure view includes `disclosure_level` (`status | summary | detail`), `details_omitted` (exact list of omitted or truncated fields), and `next_actions` (runnable follow-up commands for that `run_id`).

### Default Views

- `start` / `--background` (`disclosure_level: "status"`, `RunStatusView` without `live_activity`): keeps scalar/identity/path fields, replaces `pre_fingerprint` and `post_fingerprint` with `FingerprintSummary` (`digest`, `is_git`, `head`, `entry_count`, `computed_at`, optional `status_error`), omits `parsed_output` and `dispositions` in favor of `output_summary: StatusOutputSummary | null`, and caps `changed_files` at 20 alongside `changed_files_count`.
- `status` (`disclosure_level: "status"`, `RunStatusView`): same slim fields as `start`, plus `live_activity` (`RunLiveActivity | null`) and optional `events_tail` / `stderr_tail`.
- `cancel` (`disclosure_level: "status"`, `RunCancelView`): same slim fields as `start`, with `changed_files` capped at 50 and `kill_result`.
- `result` and synchronous `dispatch` / `review-plan` / `delegate` / `review-changes` (`disclosure_level: "summary"`, `RunSummaryView`, never includes `live_activity`):
  - Uses `FingerprintSummary`, `changed_files` capped at 20 with `changed_files_count`, and `dispositions_count` (omitting the top-level `dispositions` array).
  - For `dispatch` runs, sets `parsed_output` to `DispatchOutputSummary` (`text` capped at 8,000 chars, `text_length`, `truncated`); if truncated, `"parsed_output.text"` is listed in `details_omitted` and `--full` returns the complete text.
  - For review runs, adds `finding_counts` (`total`, `blocking`, `unresolved_blocking`, `by_category`, `insufficient_evidence`) and sets `parsed_output` to `ReviewOutputSummary` (`verdict`, `summary`, and index-only `findings` items with `id`, `category`, `blocking`, `unresolved_blocking`, `title`, `files`, optional `insufficient_evidence`, `missing_fields`, and `disposition: { action, accepted, blocking_after }`; omits `evidence`, `trigger`, `impact`, `minimal_fix`).
  - For `delegate` runs, sets `parsed_output` to `DelegateOutputSummary` (`status`, `summary`, `modified_files` capped at 20 + `modified_files_count`, `tests_run` capped at 10 + `tests_run_count`, `open_issues` capped at 10 + `open_issues_count`).

### Drill-Down Flags

- `--finding <csv>`: supported on `result` only. Filters a review run by comma-separated finding IDs and returns `disclosure_level: "detail"` (`RunDetailView`) with full `Finding` objects, matched `dispositions`, `finding_counts`, `filter`, `matched_count`, and `total_findings`. Fails with exit code 1 on non-review runs, empty CSV, or unknown finding IDs.
- `--blocking-only`: supported on `result` only. Filters a review run to unresolved blocking findings (combinable via intersection with `--finding` and `--category`).
- `--category <csv>`: supported on `result` only. Filters a review run by comma-separated categories (`requirement_gap`, `real_defect`, `engineering_tradeoff`, `optional_polish`).
- `--events-tail <n>`: supported on `status` and `result`. Reads a bounded tail (up to 256 KiB) of `raw_events_path` and attaches `events_tail` (`path`, `exists`, `truncated`, `event_count`, `events` summarized up to 240 chars each). `<n>` must be an integer between `1` and `500`.
- `--stderr-tail <n>`: supported on `status` and `result`. Reads a bounded tail (up to 64 KiB) of `stderr_path` and attaches `stderr_tail` (`path`, `exists`, `truncated`, `line_count`, `lines` capped at 500 chars each). `<n>` must be an integer between `1` and `500`.
- `--full`: supported on `review-plan`, `delegate`, `review-changes`, `start`, `status`, `result`, and `cancel`. Returns the full `RunRecord` (with `live_activity` on `status`, `kill_result` on `cancel`, and optional `events_tail` / `stderr_tail` on `status` and `result`). Cannot be combined with `--finding`, `--blocking-only`, or `--category`.
