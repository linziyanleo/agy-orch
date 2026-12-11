# Security Policy

## Trust Boundaries

`agy-orch` executes local CLI agents on repositories. Key security boundaries enforced by the runtime:

- Untrusted repository configs: `<cwd>/.agy-orch/config.json` may only set `roles` (`agent`, `backend`, `model`, `effort`, `max_rounds`, `timeout_sec`) and `defaults`. Keys attempting to override `backends`, `binary`, or commands are stripped and ignored.
- User backend definitions: executable backend profiles load only from `skills/agy-orch/backends/` and `${AGY_ORCH_CONFIG_DIR:-~/.config/agy-orch}/backends/`.
- Read-only enforcement: `review-plan` and `review-changes` run with read-only sandbox flags and verify `pre_fingerprint === post_fingerprint`, failing with `boundary_violation` if any file changes.
- Write boundary enforcement: `delegate` enforces `scope.allowed_paths` and a per-workspace `writer.lock` (unless `--worktree` is used).
- Anti-recursion: spawned child environments receive `AGY_ORCH_ACTIVE=1`; nested `agy-orch` calls fail with `recursion_blocked`.
- User config isolation: `agy-orch` never writes to `~/.codex/config.toml` or other external agent global config files.

## CDP & Host Integration Boundary

`agy-orch` minimizes its host-integration surface and discloses every local mechanism it uses:

- **Lightweight read-only CDP diagnostic probe (`scripts/install.mjs`)**: During `install`, `doctor`, and `status`, `getCdpPortFiles()` and `probeCdpPorts()` check whether a local Antigravity `DevToolsActivePort` file exists under the user's application data directory. When a valid port is present, `scripts/install.mjs` sends a single read-only loopback HTTP request (`GET http://127.0.0.1:<port>/json/list`, 1-second timeout, `redirect: "error"`) solely to report local debug-port availability (`cdp.available` and port status).
- **Native Sidecar loopback communication**: The `Orch Console` panel (`sidecars/agy_orch_panel/`) runs through Antigravity's official native Sidecar mechanism (`sidecar.json` views `/pane` and `/global`), binding strictly to `127.0.0.1` and communicating with the host via the `window.sidecar` bridge and `X-Sidecar-Token` authenticated loopback HTTP.
- **Read-only local SQLite index**: To match orchestration runs to their parent conversation and project scope, the Sidecar opens `$ANTIGRAVITY_APP_DATA_DIR/conversation_summaries.db` via Node's built-in `node:sqlite` strictly in read-only mode (`{ readOnly: true }`).

Explicit non-behaviors (security and compliance red lines):

- Does **not** unpack, patch, or modify `app.asar` or host client binary signatures.
- Does **not** inject or mount UI cards into the host's System Settings → Models page.
- Does **not** use CDP to automate conversation flows, auto-send messages, or intercept/tamper with network requests.
- Does **not** read system Keychain entries or OAuth credentials, and never modifies `~/.codex/config.toml` or other external CLI global config files.

## Reporting a Vulnerability

If you discover a security issue (for example, command injection, trust-boundary bypass, or symlink escape in path validation), please report it privately via GitHub Security Advisories or contact the maintainer rather than disclosing exploit details in a public issue.
