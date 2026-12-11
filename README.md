<p align="center">
  <img src="assets/logo.png" alt="agy-orch" width="128" />
</p>
<h1 align="center">agy-orch</h1>
<p align="center">
  <a href="README.md">English</a> · <a href="README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <a href="https://github.com/linziyanleo/agy-orch/actions/workflows/ci.yml"><img src="https://github.com/linziyanleo/agy-orch/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License: MIT" /></a>
  <a href="package.json"><img src="https://img.shields.io/badge/node-%3E%3D24.0.0-brightgreen.svg" alt="Node 24+" /></a>
</p>

Call any CLI agent you need from Antigravity to review plans, catch subtle bugs, and run bounded fixes, with a native **Orch Console (`Orch 控制台`)** Liquid Glass Sidecar UI, universal **ACP v1** multi-agent integration, and an Antigravity **Settings → Models** configuration & zero-restart hot-update card. Uses Codex by default.

Antigravity handles UI, product framing, and user decisions well, while bringing in a second agent with a fresh context helps catch state races, permission bugs, and tricky backend logic. `agy-orch` ships as both an Antigravity Skill and a native Sidecar UI Plugin:
- The native **Orch Console** opens beside an Antigravity conversation or in the sidebar with a Liquid Glass interface, right-aligned independent `中 / En` language switching, true light/dark themes, and a smooth sliding **Tasks ↔ Chat** workspace. It tracks multi-agent Skill runs, review findings, and pending approvals, supports Gmail-style swipe-to-archive & one-click stale review cleanup, lets you start new tasks or multi-agent **ACP v1** interactive conversations with file/image attachments and Codex **Computer Use**, and lets you continue eligible sessions with **Takeover**.
- **Standalone Settings Dialog & Zero-Restart Hot-Update**: Manage `reviewer` / `implementer` / `dispatcher` and custom roles via Liquid Glass role cards (emoji icons, agent/model/effort routing, prompts, output schemas, unlimited rounds), add or configure custom CLI / **ACP v1** agents (`~/.config/agy-orch/backends/<id>.json`), and run **Check Update / Hot Update / Hot Reload** directly from **Orch Console → Settings** or Antigravity's **Settings → Models** view without restarting the host app.

<p align="center">
  <img src="assets/architecture.png" alt="agy-orch multi-agent architecture" width="840" />
</p>

## One-Line Agent Install (Recommended)

Copy and send this prompt to your AI Agent (Antigravity / Claude Code / Codex / Cursor, etc.) to pull the latest repo and self-install automatically:

> **💬 Copy and send to your Agent (One-Line Install / Upgrade)**:
> Clone `https://github.com/linziyanleo/agy-orch.git` into `~/.gemini/antigravity/agy-orch-repo` (or run `git pull --ff-only` if it already exists), then run:
> 1. `node ~/.gemini/antigravity/agy-orch-repo/scripts/install.mjs install` (links and enables the Antigravity plugin + `Orch 控制台` Sidecar and initializes user config; Antigravity loads the bundled plugin Skill automatically);
> 2. `npx -y skills add linziyanleo/agy-orch --skill agy-orch -g -y` (globally installs the `agy-orch` Skill for other local AI Agents such as Claude Code / Codex / Cursor);
> 3. `node ~/.gemini/antigravity/agy-orch-repo/scripts/install.mjs doctor` and report `plugin.enabled`, `codex.available`, `sidecar.running`, and `cdp.available`;
> 4. Do not kill or restart Antigravity if running inside an active Antigravity session; let me know I can use **Settings → Models** or **Orch Console → Settings** anytime for zero-restart hot updates.

## Inside the Orch Console

**Needs attention** brings unresolved findings and pending approvals to the top. Select an item to open the review or the conversation that needs a decision. Switch UI language directly from the right-aligned header `中 / En` control (independent of host theme settings), slide smoothly between **Tasks** and **Chat**, press `/` to search recent runs by title or ID, filter by workspace scope, **Active / Archived** state, command, or **Agent**, swipe task cards left to archive, clear expired reviews in one click, or click the floating bottom-right **`+`** button to launch a new task with attachments and optional Codex **Computer Use**.

![Wide Orch Console with Liquid Glass UI showing multi-agent tasks on the left, execution events in the center, review finding disposition controls on the right, and the floating + New Task button](assets/screenshots/workbench-review.png)

The screenshot shows the plugin with demo data. In a narrow pane, a task opens on its own. At 900 px the list stays beside the detail view. At 1240 px review findings get a separate column. Filter by unresolved or originally blocking findings, open the cited file, and save one decision at a time. Each finding keeps its own disposition history.

### Multi-Agent ACP Chat, Attachments & Computer Use

The **Chat (`对话`)** workspace connects to **Codex** (native `app-server` or `codex-acp`), **Antigravity CLI** (`agy acp`), **Qoder CLI** (`qodercli --acp`), **OpenCode** (`opencode acp`), **Claude Code** (`claude-agent-acp`), and custom **ACP v1** agents—discovering live models and reasoning effort levels per agent and preserving your selected effort from the very first turn. Use **Steer** to add instructions while a turn is running, interrupt a turn, or click the composer's bottom-right **`+`** button (or drag-and-drop / paste) to attach images, files, or local file paths, and toggle **Computer Use** for Codex sessions. Empty reasoning blocks stay compact and non-expandable, while populated reasoning blocks expand smoothly on click.

![Multi-Agent Orch Console Chat showing Codex low reasoning effort, Computer Use badge, attached file chip, collapsible vs empty reasoning blocks, and the open + attachment and Computer Use menu](assets/screenshots/chat-acp-attachments.png)

### Choosing a model, agent, and runtime settings

In **Chat** or **New Conversation**, click the pill showing the active model and reasoning effort. Search the live catalog by name or ID, filter by Agent (with **`ACP`** badges for ACP-ready backends), or star favorites. Choose localized reasoning efforts, service tier, sandbox, and approval policy—or jump straight to **`+ Configure other Agents`** to add a new CLI / ACP agent.

- For a new conversation, select the Agent, protocol (Codex `app-server` / `ACP`), model, effort, workspace directory, and optional Git worktree isolation before creating the session.
- In an existing conversation, **Apply** updates the configuration for the next turn; **Escape** or **Cancel** discards edits.
- In **Settings → Roles** or the host's **Settings → Models** card, switch between discovered backend catalogs (`codex`, `agy`, `qodercli`, `opencode`, `claude-code`, `pi`, and custom agents), inherit defaults, or enter a custom model ID.

<a href="assets/screenshots/model-picker-chat.png"><img src="assets/screenshots/model-picker-chat.png" alt="Dark chat model dialog showing ACP badge, localized reasoning efforts, sandbox and approval policy controls" width="48%" /></a>
<a href="assets/screenshots/model-picker-role.png"><img src="assets/screenshots/model-picker-role.png" alt="Light role model dialog showing multi-agent ACP badges, bundled brand icons, inherited defaults and custom model input" width="48%" /></a>

### Settings modal: Liquid Glass role cards, Agent CLI management & Hot Update

Click the header settings icon to open the standalone Liquid Glass **Settings & Hot Update** dialog:
- **Roles**: Displays each role as a Liquid Glass card with its emoji icon, Agent, model, reasoning effort, and max rounds (leave max rounds blank for unlimited). Click **Edit** to customize prompts, output schemas, or model routing, or **+ Add Role** to create custom roles.
- **Agents**: Inspect all auto-discovered CLI & **ACP v1** backends, or create/edit custom profiles saved to `~/.config/agy-orch/backends/<id>.json` with quick-fill templates (**ACP**, **Claude Code**, **Codex**, **Plain CLI**).
- **Updates & Environment**: Unified zero-restart hot update (hover-expanding circular download button), **Check Update**, **Hot Reload**, Git commit status, and runtime diagnostics.

![Standalone Liquid Glass Settings modal displaying a 2x2 grid of role cards with emoji icons, agent logos, model and effort badges, max rounds, and the + Add Role button](assets/screenshots/settings-roles.png)

The screenshots show the plugin with demo data. Backend logos are bundled locally from [LobeHub Icons](https://icons.lobehub.com/). To try the standalone model picker mockup, open [docs/design/model-config-picker.html](docs/design/model-config-picker.html).

## Why agy-orch works better than a shell wrapper

- Small edits stay fast and medium tasks stay light. After `/agy-orch` is invoked, Antigravity routes by problem type and risk: simple Q&A, copy/style tweaks, or localized small edits stay directly in Antigravity; tasks that benefit from native Codex exploration use passthrough `dispatch` (no persona or schema injection, read-only by default, explicit `--write` to edit); high-risk or multi-module changes use full handoff packets, reviews, and `dispose`.
- Reviewers stop bloating your PR. External agents in a fresh context love proposing retry queues, plugin layers, and refactors nobody asked for. Every finding must include an exact `file:line`, trigger, impact, and minimal fix. The lead agent then runs `dispose` to accept minimal fixes and reject speculative abstractions, while refusing to auto-approve unresolved real bugs after 2 rounds.
- Sessions never get mixed up. Resuming with a generic `--last` flag (like `codex exec resume --last`) grabs the wrong thread as soon as you run two tasks side by side. `agy-orch` binds each `task_id` to its own `backend_session_id` and blocks cross-repo collisions.
- Old approvals expire when code changes. After a `review-changes` pass, editing a file marks the previous verdict stale so you never ship on outdated review feedback.
- Parallel fixes stay isolated. Concurrent edits in the same folder hit a write lock; pass `--worktree` to run multiple delegated tasks in parallel git worktrees, with full process-group (`-pgid`) cleanup if you cancel or hit a timeout.
- Zero npm runtime dependencies. Runs directly on Node 24 and leaves your backend CLI configs (such as `~/.codex/config.toml`) untouched.

## What a real run looks like

Suppose you fix a double-submit bug in checkout and ask Antigravity to get a second opinion (using the default `codex` backend):

1. The reviewer inspects the diff in a read-only sandbox and returns two structured items:
   - `F1` (`real_defect`): `src/checkout/submit.ts:24` sets `inFlight = true` before `validateCart()`. A validation throw leaves the button locked forever.
   - `F2` (`engineering_tradeoff`): Extract a generic retry middleware for future forms.
2. Antigravity runs `dispose`: accepts the minimal fix for `F1`, rejects `F2` as `reject_overdesign` ("single form, retry layer out of scope").
3. You apply the 3-line fix. `check-freshness` flips the Round 1 verdict to `stale_by_code_change`.
4. Antigravity runs Round 2 with `--resume` on the exact same backend thread to verify the fix before wrapping up.

## Install & Zero-Restart Hot Update

Requires macOS or Linux, Node.js 24+, Git, and at least one local agent CLI on `PATH` ([Codex CLI](https://github.com/openai/codex) by default, or another configured backend).

### Option 1: Self-Installer & Hot-Updater Script (Recommended — Skill + `Orch Console` + Settings Panel)

```bash
git clone https://github.com/linziyanleo/agy-orch.git ~/.gemini/antigravity/agy-orch-repo
node ~/.gemini/antigravity/agy-orch-repo/scripts/install.mjs install
node ~/.gemini/antigravity/agy-orch-repo/scripts/install.mjs doctor
```

Upgrade in place with zero Antigravity restart (or click **Update now** inside **Settings → Models** / **Orch Console → Settings**):

```bash
# Check upstream without modifying local repo
node ~/.gemini/antigravity/agy-orch-repo/scripts/install.mjs upgrade --check

# Fast-forward pull and hot-reload the Sidecar in place
node ~/.gemini/antigravity/agy-orch-repo/scripts/install.mjs upgrade

# Cleanly uninstall plugin registration (preserves ~/.config/agy-orch and ~/.local/state/agy-orch)
node ~/.gemini/antigravity/agy-orch-repo/scripts/install.mjs uninstall
```

### Option 2: Antigravity CLI plugin

```bash
agy plugin install https://github.com/linziyanleo/agy-orch
```

### Option 3: Agent Skills CLI (Skill only)

```bash
npx skills add linziyanleo/agy-orch --skill agy-orch
```

<details>
<summary>Local development: clone and symlink from your working checkout</summary>

```bash
git clone https://github.com/linziyanleo/agy-orch.git
cd agy-orch
node scripts/install.mjs install
```

`scripts/install.mjs install` detects the current checkout and symlinks it into `~/.gemini/config/plugins/agy-orch` (pass `--copy` to copy instead). `skills/agy-orch/` is self-contained (runtime, local ESM `package.json`, schemas, and backend profiles), so you can also copy it directly into `<your-repo>/.agents/skills/agy-orch`.

</details>

Manually inspect config and discovered backends (`install.mjs install` already runs `config init`):

```bash
node ~/.gemini/config/plugins/agy-orch/skills/agy-orch/scripts/agy-orch.mjs config init
node ~/.gemini/config/plugins/agy-orch/skills/agy-orch/scripts/agy-orch.mjs backends
```

## Using it in Antigravity

Just talk to Antigravity normally:

- "Change the submit button padding to 12px in `src/styles/button.css`."
  Routed directly to Antigravity without calling an external CLI.
- "`/agy-orch` pass this auth race investigation straight to Codex in read-only mode."
  Runs passthrough `dispatch` (read-only by default, zero persona/schema injection; add `--write` explicitly when edits are intended).
- "I fixed double-submit in `src/checkout/submit.ts`. Have a second agent review it for async races or stuck state."
  Runs a read-only `review-changes` (on the default `codex` backend), triages findings, and reports concrete bugs with `file:line` evidence.
- "Review my refund state-machine plan with `claude-code` first, and push back on anything out of scope."
  Runs `review-plan --backend claude-code` and filters speculative suggestions through `dispose`.
- "Delegate the rate-limiter fix in `src/rate-limit/` in a separate worktree while I keep working here."
  Runs `start delegate --worktree` on the configured implementer backend and checks modified files against `src/rate-limit/` when it finishes.

## Direct CLI usage

Every command outputs JSON to stdout.

Dispatch a prompt verbatim without persona/schema injection (read-only by default; pass `--write` explicitly to allow edits):

```bash
node "$SKILL_DIR/scripts/agy-orch.mjs" dispatch --cwd "$(pwd)" --task-id demo-diag-1 \
  --prompt "Inspect src/auth/session.ts and explain how concurrent 401 refreshes race."
node "$SKILL_DIR/scripts/agy-orch.mjs" dispatch --cwd "$(pwd)" --task-id demo-edit-1 --write --worktree \
  --prompt "Fix flag parsing in scripts/export.mjs and add a unit test."
```

Triage a task:

```bash
node "$SKILL_DIR/scripts/agy-orch.mjs" triage \
  --summary "Adjust primary button padding and label text" \
  --files "src/styles/button.css" \
  --kind style
```

Run a read-only plan review from the current repo:

```bash
cat <<'EOF' | node "$SKILL_DIR/scripts/agy-orch.mjs" review-plan --cwd "$(pwd)" --task-id demo-plan-1 --packet -
{
  "original_request": "Add an idempotency key check to POST /api/orders.",
  "goal": "Check the plan for concurrency races and unnecessary complexity.",
  "acceptance_criteria": [
    "Replaying the same idempotency key returns the original order without duplicates."
  ],
  "constraints": ["Reuse the existing SQLite transaction helper."],
  "non_goals": ["Adding Redis or an external queue."],
  "relevant_files": ["README.md"],
  "plan": "1. Add UNIQUE constraint on orders.idempotency_key. 2. Catch duplicate insert inside the transaction and return the stored row."
}
EOF
```

Adjudicate findings, check freshness after edits, or run parallel tasks in isolated worktrees:

```bash
node "$SKILL_DIR/scripts/agy-orch.mjs" dispose --run-id "$RUN_ID" --decisions '[{"finding_id":"F1","action":"minimal_fix","reason":"Handle UNIQUE conflict in transaction"}]'
node "$SKILL_DIR/scripts/agy-orch.mjs" check-freshness --run-id "$REVIEW_RUN_ID"
node "$SKILL_DIR/scripts/agy-orch.mjs" review-changes --cwd "$(pwd)" --task-id demo-review-1 --resume --packet /path/to/packet.json
node "$SKILL_DIR/scripts/agy-orch.mjs" start delegate --cwd "$(pwd)" --task-id demo-worker-1 --worktree --packet /path/to/delegate.json
node "$SKILL_DIR/scripts/agy-orch.mjs" status --task-id demo-worker-1
node "$SKILL_DIR/scripts/agy-orch.mjs" cancel --run-id "$RUN_ID"
```

By default, CLI commands return progressive disclosure views rather than dumping full file-fingerprint maps or every finding field: `start`, `status`, and `cancel` return a slim `status` view (`output_summary` and `FingerprintSummary`), while `result` and synchronous execution commands return a `summary` view (`finding_counts`, index-only `findings`, `details_omitted`, and `next_actions`). Drill down on demand:

```bash
node "$SKILL_DIR/scripts/agy-orch.mjs" result --run-id "$RUN_ID" --blocking-only
node "$SKILL_DIR/scripts/agy-orch.mjs" result --run-id "$RUN_ID" --finding F1,F2 --category real_defect
node "$SKILL_DIR/scripts/agy-orch.mjs" result --run-id "$RUN_ID" --events-tail 20 --stderr-tail 40
node "$SKILL_DIR/scripts/agy-orch.mjs" result --run-id "$RUN_ID" --full
```

Worktrees are created under `${AGY_ORCH_STATE_DIR:-~/.local/state/agy-orch}/worktrees/<run_id>` so you can inspect `git -C "$WORKTREE_PATH" diff`, apply changes back, and clean up with `git worktree remove "$WORKTREE_PATH"`.

## Configuration and backends

Edit [config/model.json](skills/agy-orch/config/model.json) to choose each role's harness, model, optional effort and Markdown prompt. Change the referenced Markdown to adjust role instructions. Run `config resolve --role reviewer` to see the effective values, their sources and the prompt path.

CLI flags override environment variables, project `.agy-orch/config.json`, user `~/.config/agy-orch/config.json`, skill role defaults and backend defaults, in that order. Switching backends drops model and effort inherited from the former backend. The prompt follows the selected role. Passthrough `dispatch` sends the caller's text verbatim.

`codex` is the default backend and supports both native `app-server` and `codex-acp`, plus image attachments and `--enable computer_use`. Bundled JSON profiles for `agy` (`agy acp`), `qodercli` (`qodercli --acp`), `opencode` (`opencode acp`), `claude-code` (`claude-agent-acp`), and `pi` live in `skills/agy-orch/backends/` with universal **ACP v1** model/effort discovery and interactive session support. You can also wire up any custom CLI or ACP agent from **Orch Console → Settings → Agents** or by dropping a profile into `~/.config/agy-orch/backends/<name>.json`.

More details:
- Packet format and schemas: [handoff-and-schemas.md](skills/agy-orch/references/handoff-and-schemas.md)
- Triage and 2-round disposition rules: [triage-and-disposition.md](skills/agy-orch/references/triage-and-disposition.md)
- Custom backends and config: [backends-and-config.md](skills/agy-orch/references/backends-and-config.md)
- End-to-end walkthrough (Chinese): [agy-orch接入配置与使用说明](docs/2026-11-25-14-37%20agy-orch接入配置与使用说明.md)

## Contributing and license

Run `npm test` before opening a PR. See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md). Released under the [MIT License](LICENSE).
