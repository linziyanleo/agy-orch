<p align="center">
  <img src="assets/logo.png" alt="agy-orch" width="96" />
</p>

<h1 align="center">agy-orch</h1>

<p align="center">
  <strong>Call Codex, Claude Code, and other local CLI agents from Antigravity to review plans, catch bugs, and run isolated fixes.</strong>
</p>

<p align="center">
  <a href="README.md">English</a> · <a href="README.zh-CN.md">简体中文</a> · <a href="skills/agy-orch/references/handoff-and-schemas.md">Docs</a>
</p>

<p align="center">
  <a href="https://github.com/linziyanleo/agy-orch/actions/workflows/ci.yml"><img src="https://github.com/linziyanleo/agy-orch/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License: MIT" /></a>
  <a href="docs/research/compatibility-and-node-threshold.md"><img src="https://img.shields.io/badge/antigravity-%3E%3D2.34.0%20(2.37%2B%20rec)-blue.svg" alt="Antigravity >= 2.34.0 (2.37+ recommended)" /></a>
  <a href="package.json"><img src="https://img.shields.io/badge/node-%3E%3D22.18.0%20(24%2B%20rec)-brightgreen.svg" alt="Node >= 22.18.0 (24 LTS recommended)" /></a>
</p>

<p align="center">
  <img src="assets/screenshots/workbench-review.png" alt="Orch Console" width="100%" />
</p>

## Why agy-orch

A single coding agent develops blind spots in a long session. Antigravity handles UI work and product framing well, while bringing in a second agent with a clean context (Codex by default) is much better at catching concurrency races, permission bugs, and tricky edge cases.

Calling external CLIs through ad hoc shell scripts breaks down quickly. `agy-orch` handles the failure modes directly:

| Ad hoc CLI scripts | With `agy-orch` |
| --- | --- |
| Small edits get dragged through heavy review flows | Routes by risk: small edits stay local, medium tasks use read-only `dispatch` passthrough |
| Reviewers bloat PRs with unsolicited refactors | Every finding requires `file:line`, trigger, impact, and a minimal fix, then goes through `dispose` |
| Resuming with `--last` mixes up parallel tasks | Binds each `task_id` to its own backend session and blocks cross-repo collisions |
| Old LGTM verdicts stay valid after code edits | `check-freshness` marks prior reviews stale as soon as workspace files change |
| Parallel edits overwrite each other in one folder | `--worktree` isolates each delegated run in its own Git worktree, with `-pgid` cleanup on cancel or timeout |

## Quick install

Requires macOS, Linux, or Windows, Node.js >= 22.18.0 (Node 24 LTS recommended), Antigravity >= 2.34.0 (`>= 2.37.0` recommended; Insiders `>= 20261101000000`) for the Sidecar UI (or any Antigravity version with native Skills discovery for Skill + CLI only), Git, and at least one local CLI agent on `PATH` (Codex CLI by default). See [INSTALL.md](INSTALL.md) and [compatibility notes](docs/research/compatibility-and-node-threshold.md).

Send this one-sentence prompt to your AI agent (Antigravity, Claude Code, Codex, or Cursor):

> Read the installation guide at `https://raw.githubusercontent.com/linziyanleo/agy-orch/main/INSTALL.md` (or clone `https://github.com/linziyanleo/agy-orch.git` and read `INSTALL.md`), choose the right install steps for my OS, shell, and agent environment, run the installation and `doctor` verification, and report the check results without restarting Antigravity.

> **Note on Antigravity permissions**: Antigravity's terminal sandbox blocks agent access to `~/.gemini/config/` and network by default (`Request Review` / `Auto`). Approve the unsandboxed command prompt during installation—or expand the terminal snippet below and run it directly in your local shell.

<details>
<summary>Or install and hot-update in the terminal (macOS / Linux / Windows)</summary>

```bash
# macOS / Linux (bash / zsh — defaults to real-directory copy, avoiding Antigravity symlink boundary blocks)
REPO="$HOME/.gemini/antigravity/agy-orch-repo"
(git -C "$REPO" pull --ff-only 2>/dev/null || git clone https://github.com/linziyanleo/agy-orch.git "$REPO") && node "$REPO/scripts/install.mjs" install --with-skill && node "$REPO/scripts/install.mjs" doctor

# Check latest GitHub Release & apply SHA-256 verified zero-restart hot update later
node "$REPO/scripts/install.mjs" upgrade --check
node "$REPO/scripts/install.mjs" upgrade
```

```powershell
# Windows (PowerShell — defaults to real-directory copy, no Junctions or npx needed)
$Repo = Join-Path $env:USERPROFILE ".gemini\antigravity\agy-orch-repo"
if (Test-Path (Join-Path $Repo ".git")) { git -C $Repo pull --ff-only } else { git clone https://github.com/linziyanleo/agy-orch.git $Repo }
node (Join-Path $Repo "scripts\install.mjs") install --with-skill
node (Join-Path $Repo "scripts\install.mjs") doctor
```

</details>

## How it works

`agy-orch` ships as an Antigravity Skill paired with a native Sidecar UI (`Orch Console`). The Skill routes tasks by risk and enforces structured handoff packets and review verdicts. The Sidecar console tracks active runs, blocking findings, approvals, and interactive multi-agent chats in one place.

- Codex is the default backend (native `app-server` or `codex-acp`), with built-in ACP v1 support for Antigravity CLI, Claude Code, OpenCode, Qoder CLI, Pi, and [DeepSeek Harness (DSH)](skills/agy-orch/references/backends-and-config.md#deepseek-harness). You can also add custom CLI or ACP backends from the settings modal.
- The lead agent triages every review finding through `dispose` to accept minimal fixes and reject out-of-scope abstractions. Unresolved real defects are never auto-approved after 2 rounds.
- Zero third-party npm runtime dependencies. It runs directly on Node.js >= 22.18.0 (Node 24 LTS recommended), leaves existing CLI configs such as `~/.codex/config.toml` untouched, and supports zero-restart hot updates from the settings panel.

## Architecture & CDP boundary

`agy-orch` keeps its host-integration surface minimal and transparent:

- **Native Sidecar UI**: `Orch Console` runs via Antigravity's official native Sidecar mechanism over loopback HTTP (`127.0.0.1`) and the `window.sidecar` bridge. For conversation and workspace scope matching, it opens `$ANTIGRAVITY_APP_DATA_DIR/conversation_summaries.db` strictly in read-only mode (`{ readOnly: true }` via `node:sqlite`).
- **Lightweight read-only CDP diagnostics**: `scripts/install.mjs` (`install`, `doctor`, and `status`) checks for a local Antigravity `DevToolsActivePort` file and, if present, performs a single read-only loopback probe (`GET http://127.0.0.1:<port>/json/list`, 1s timeout, `redirect: "error"`) solely to report local debug-port availability (`cdp.available`).
- **What `agy-orch` never does**: It does not unpack or modify `app.asar` or client binary signatures, does not inject cards into the host's System Settings → Models page, does not use CDP to automate chat flows, auto-send messages, or intercept/tamper with network requests, and does not read system Keychain / OAuth credentials or modify `~/.codex/config.toml`.

See [SECURITY.md](SECURITY.md) for the complete trust and host-integration boundary.

---

References: [Install guide](INSTALL.md) · [Handoff and schemas](skills/agy-orch/references/handoff-and-schemas.md) · [Triage and disposition](skills/agy-orch/references/triage-and-disposition.md) · [Backends and config](skills/agy-orch/references/backends-and-config.md) · [Release & versioning](docs/RELEASE-VERSIONING.md) · [Chinese walkthrough](docs/2026-11-25-14-37%20agy-orch接入配置与使用说明.md) · [MIT License](LICENSE)
