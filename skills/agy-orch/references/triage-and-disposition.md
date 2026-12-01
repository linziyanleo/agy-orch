# Mode Routing, Triage Rules, Anti-Overdesign, and 2-Round Disposition

Guidance for routing explicit `/agy-orch` requests across direct lead execution, passthrough `dispatch`, and full guarded workflows, plus filtering speculative reviewer suggestions and enforcing the 2-round disposition protocol.

## Mode Routing Matrix (Lead-First Gate)

Once the user explicitly invokes `/agy-orch`, the lead (`agy`) assesses the task's type, scope, and risk first—honoring explicit user mode requests (e.g. "直通给 codex" or "走完整审阅")—and selects one of three routes:

### 1. Direct in Lead (`agy`)

Handle directly in the lead session without spawning an external CLI when the request is:
- General Q&A, concept explanation, or straightforward repository reading/summarization.
- Style, copy, CSS, layout, typo, or documentation updates.
- Low-risk localized single-file edits whose behavior and verification path are already clear.

### 2. Passthrough Mode (`dispatch`)

Use `dispatch` when a clean-context external specialist (`codex` by default) is helpful without role/persona setup, governance prompt boilerplate, handoff packets, JSON output schemas, or `dispose` adjudication:
- Exploratory root-cause debugging or second opinions on an error, log, or module.
- Straightforward single-goal implementation or script edits where native Codex exploration and free-form output are preferred.
- Explicit user request to translate/clarify the task and hand it directly to Codex as-is.

Passthrough operating rules:
- Lead acts strictly as translator and dispatcher: clarify user intent and relevant repo paths into a direct prompt without adding persona framing or governance rules.
- Keep `dispatch` read-only by default (diagnosing, analyzing, answering, reviewing informally).
- Pass `--write` explicitly only when file edits are intended (combining with `--worktree` when isolating edits from the main workspace).
- Continue multi-turn passthrough work via `dispatch --task-id <id> --resume --prompt "..."` (never `--last`).

### 3. Full Workflow (`review-plan`, `delegate`, `review-changes`, `dispose`)

Use full guarded orchestration when the task involves:
- Auth/permissions, concurrency/async races, duplicate submission, state machines, database schemas/migrations, or cross-module refactors.
- Locked evaluation files (repro tests/benchmarks that must remain outside `scope.allowed_paths`).
- Formal plan or code review requiring structured `file:line` evidence, anti-overdesign `dispose`, and freshness invalidation.

## Task Sizing and Triage Gate (Deterministic Helper)

For full-workflow sizing or confirming trivial style/copy skips, you may also run `node "$AGY_ORCH" triage --summary "..." --files "..." --kind "..."`:

### Skip Heavy Flow (`decision: "skip_heavy_flow"`)

Handle directly in Gemini without `review-plan`, `delegate`, or `review-changes` when ALL of the following hold:
- Task kind is `style`, `copy`, `css`, `typo`, `docs`, `layout`, or `text` (or a single `.css`/`.scss`/`.less`/`.svg`/`.md`/`.txt` file).
- Touches at most 1–2 files (or only style/doc files).
- Summary has no signals of auth/permissions, state machines, async/concurrency races, duplicate submission, APIs, database/migrations, locks, timeouts, or regressions.

Examples that skip:
- Adjusting CSS spacing, colors, font sizes, or responsive breakpoints.
- Updating UI button labels, error copy, or README wording.
- Tweaking a single presentational component's markup without changing event handlers or async state.

### Use `agy-orch` (`decision: "use_agy_orch"`)

Invoke selective commands based on risk:
- Moderate risk (`["review-changes"]`): single-module logic fix, frontend component with async state/submit handlers, auth guard check, or 2–3 modified files.
- High risk (`["review-plan", "delegate", "review-changes"]`): `kind` in `arch | security | auth | migration | concurrency | schema`, 4+ affected files, or plan/refactor/database migration work.

When the user explicitly requests a Codex plan review or code review, invoke `review-plan` or `review-changes` even if the file count is small.

## Anti-Overdesign Checklist

External reviewers running in clean context tend to suggest defensive layers or edge-case guards that were never requested. Verify every finding locally before accepting it: inspect the cited `file:line`, trace real callers in the repository, and confirm whether the trigger actually crosses an external trust boundary. Reject or defer a suggestion when any of these apply:

- Speculative abstraction: introducing a plugin registry, factory, event bus, or generic wrapper for one call site.
- Unrequested infrastructure: adding retry queues, distributed locks, telemetry pipelines, or caching layers without a demonstrated failure path in `acceptance_criteria`.
- Internal over-defense: adding redundant nil/type checks, defensive copies, escaping, or silent fallback branches inside internal functions whose callers and types already guarantee the invariant (validate once at external CLI/network/config/storage boundaries; trust internal invariants).
- Unreachable edge-case inflation: constructing synthetic triggers (such as malformed internal IDs or impossible state combinations) with no reachable entrypoint within declared scope.
- Scope expansion: refactoring untouched modules or renaming public APIs listed under `non_goals` or `constraints`.
- Hypothetical defect: claiming a bug under `real_defect` or `requirement_gap` without citing concrete `evidence` (`file:line` or symbol), `trigger`, `impact`, and `minimal_fix`.

## Disposition Decision Matrix

After `review-plan` or `review-changes` completes, run `dispose` to record the lead's decision for every finding:

- `optional_polish`:
  - `reject_overdesign` or `defer`: dismissed without blocking (`blocking_after: false`).
  - `accept`, `minimal_fix`, or `dispute_false_positive` (requires concrete `reason` + `counter_evidence` to set `accepted: true`): handled, non-blocking.
- `engineering_tradeoff`:
  - `reject_overdesign` or `defer`: **must include a non-empty `reason`** explaining why the tradeoff is intentional or out of scope; clears blocking (`blocking_after: false`). Without `reason`, `accepted` is `false` and blocking remains.
  - `dispute_false_positive`: requires **both** a non-empty, non-placeholder `reason` and `counter_evidence` (local `file:line`, symbol invariant, or passing test command) to clear blocking (`accepted: true`, `blocking_after: false`); otherwise `accepted` is `false` and `blocking_after` stays `finding.blocking`.
  - `accept` or `minimal_fix`: clears blocking.
  - `request_evidence`: stays blocking (`blocking_after: true`).
- `real_defect` or `requirement_gap`:
  - `accept` or `minimal_fix`: clears blocking (`blocking_after: false`) once verified/scheduled for fix.
  - `request_evidence`: keeps `blocking_after: true`.
  - `reject_overdesign` or `defer`: **blocked by runtime** unless the runtime already flagged `insufficient_evidence: true` on that finding AND a non-empty `reason` is provided for `reject_overdesign`. Substantiated defects cannot be dismissed as overdesign.
  - `dispute_false_positive`: requires **both** a non-empty, non-placeholder `reason` and `counter_evidence` (local `file:line`, symbol invariant, or passing test command) to clear blocking (`accepted: true`, `blocking_after: false`). Without both concrete fields, `accepted` is `false` and `blocking_after` remains `true`.
  - Locally disproved claims: if a reviewer mislabels a false positive or internal over-defensive suggestion as `real_defect` with non-placeholder text, do not apply appeasement code or spin extra rounds; verify locally and record `dispute_false_positive` with `reason` and `counter_evidence` so the run resolves to `approved` cleanly.
- Omitted findings: any finding left out of `--decisions` whose category is `real_defect`, `requirement_gap`, or `blocking: true` remains in `unresolved_blocking_ids`.

## 2-Round Budget and Acceptance Outcome

Each `review-plan` or `review-changes` invocation increments `round` on `task_id` (default `max_rounds = 2`). Never rotate or suffix `--task-id` (for example `-r2` or `-final`) to reset `round` and evade `max_rounds`:

1. **Round 1**: Run review -> verify findings locally -> triage with `dispose`.
   - If `unresolved_blocking_ids` is empty and no boundary/freshness error exists -> `acceptance_status: "approved"`.
   - If blocking findings remain (`unresolved_blocking_ids.length > 0`) and `round < max_rounds` -> `acceptance_status: "changes_requested"`. Fix only verified real issues (via lead or `delegate`), then verify locally with tests. Small, deterministic minimal fixes verified by local tests can conclude after Round 1 without spending Round 2; reserve Round 2 (`--task-id <id> --resume`) for non-trivial logic, state, concurrency, or auth rework, or when an explicit post-fix review gate is requested.
2. **Round 2 (or `round >= max_rounds`)**:
   - If all blocking defects are resolved -> `acceptance_status: "approved"`.
   - If any `real_defect` or `requirement_gap` (or `request_evidence` / missing decision) remains unresolved -> `acceptance_status` becomes **`blocked`**. The runtime never auto-approves unresolved defects when hitting `max_rounds`; surface the blocker and evidence (or local counter-evidence if disproved) to the user.
3. **Post-fix Freshness Invalidation**:
   - Editing any file after a `review-changes` run invalidates its verdict (`freshness_status: "stale_by_code_change"`, `verdict_valid: false`, `acceptance_status: "stale"`) so the stale review cannot be cited as certifying the new diff. Small, deterministic minimal fixes verified by local tests can conclude with local test evidence without re-running `review-changes`; run Round 2 (`--task-id <id> --resume`) only when edits touch non-trivial state, concurrency, or auth behavior, or when post-edit review verification is explicitly required.
