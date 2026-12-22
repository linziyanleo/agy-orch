# Changelog

## 0.3.1 - 2026-12-22

- Default `scripts/install.mjs install` to real-directory copy mode (`--copy`) on macOS, Linux, and Windows so Antigravity does not hit its hardcoded system protection boundary rule when loading `/agy-orch` (`SKILL.md`) through symlinked plugin directories pointing outside `~/.gemini/config/` (such as `~/.local/share/agy-orch-repo` or `~/.gemini/antigravity/agy-orch-repo`).
- Support cross-platform in-place migration from legacy plugin/skill symlinks to real directory copies (`install --dir "$REPO" --copy --with-skill`) without deleting the source checkout, restore the previous symlink on copy error, and emit actionable symlink boundary warnings in `install.mjs doctor` on macOS/Linux as well as Windows.
- Document `Matches hardcoded system protection boundary rule` troubleshooting and symlink migration steps in `INSTALL.md`, `README.md`, and `README.zh-CN.md`, with regression coverage in `tests/windows-and-install-guide.test.ts`.

## 0.3.0 - 2026-12-15

- Add DeepSeek Harness (DSH) as an optional built-in backend for ACP chat and headless dispatch, review and delegation. Codex remains the default.
- Track DSH session IDs for explicit resume, require a completed final event, and report unsupported headless model or effort overrides. No configuration migration is required.

## 0.2.3 - 2026-12-14

- Fix non-interactive Codex CLI execution failing when `~/.codex/config.toml` or a saved thread uses `approval_policy = "on-request"` by adding `-c approval_policy="never"` to `exec.base_args` in `skills/agy-orch/backends/codex.json`, covering both `codex exec` and `codex exec resume` while keeping `-s` sandbox isolation intact and leaving external Codex configs untouched.
- Update `skills/agy-orch/references/backends-and-config.md` and add unit/E2E coverage in `tests/unit.test.ts` and `tests/cli-e2e.test.ts` for `codex exec` and `codex exec resume` argument construction and custom backend profile backward compatibility.

## 0.2.2 - 2026-12-12

- Add a built-in cross-platform installation guide (`INSTALL.md`) bundled into release archives and update the one-sentence install prompts in `README.md` and `README.zh-CN.md` to instruct agents to read `INSTALL.md` and choose OS/shell-appropriate steps.
- Fix Windows plugin discovery and installation in `scripts/install.mjs`: default to real-directory `--copy` on Windows (avoiding NTFS Junctions skipped by Antigravity), stage temporary directories outside `plugins/` with retry fallback to prevent `EPERM` rename locks, support `--with-skill` and `--skill-only` real-directory skill installs without `npx`, and auto-heal existing Windows Junctions.
- Fix Windows runtime and diagnostics across `scripts/install.mjs`, `skills/agy-orch/scripts/runtime/`, and `sidecars/agy_orch_panel/`: guard POSIX file-mode checks in `findPanels()`, resolve `.exe`/`.cmd`/`.bat` via `PATHEXT` for `codex`/ACP/`agy` backends, use System32 `tar.exe` on Windows, add `taskkill` process-tree cleanup in `lock.ts`, and report Antigravity `GetAllPlugins` host discovery and Windows Junction warnings in `doctor`.

## 0.2.1 - 2026-12-12

- Fix flat monochrome mode brand logo disappearing in sandboxed `plugin://` / `SafeContentFrame` webviews by rendering an inline `currentColor` monochrome SVG in `OrchLogo`, inlining the `.boot-mark` SVG mask data URI, and adding `Access-Control-Allow-Origin` / `Cross-Origin-Resource-Policy` headers for static logo assets in `worker.mjs`.
- Add a color-preserving hover orbital and buoyancy animation for the flat monochrome `OrchLogo` matching the Liquid Glass mode rhythm without dimming opacity or changing color, with `prefers-reduced-motion` support.

## 0.2.0 - 2026-12-11

- Remove host System Settings → Models card DOM injection (`settings-bridge.mjs` / `settings-inject.js`); keep all role, agent, and hot-update settings inside native Sidecar Orch Console and `scripts/install.mjs`.
- Honestly disclose lightweight read-only CDP diagnostics (`DevToolsActivePort` `/json/list` probe in `install.mjs doctor/status`) across `README.md`, `README.zh-CN.md`, and `SECURITY.md`, with automated disclosure regression tests.
- Document Antigravity minimum compatible versions (`>= 2.34.0` Stable, `>= 2.37.0` recommended; Insiders `>= 20261101000000`) and lower Node.js engine threshold from `>= 24.0.0` to `>= 22.18.0` (Node 24 LTS recommended) with Node `[22, 24]` CI matrix and `doctor` compatibility output.
- Add Liquid Glass On/Off toggle in Orch Console Settings with flat component rendering and CSS `mask-image` alpha-tinted monochrome line icons, plus redrawn transparent monochrome line-art logo (`assets/logo-mono.svg`) compatible with monochrome icon themes.
- Add GitHub Release CI/CD packaging (`scripts/release-pack.mjs`, `.github/workflows/release.yml`), `latest.json` + SHA-256 verified hot-update with atomic backup/rollback, release versioning specification (`docs/RELEASE-VERSIONING.md`), and one-sentence README install prompt.
- Fix initial "Tasks → Current Conversation" (`scope="conversation"`) failing to detect existing conversation runs on first entry by keeping `conversationId`/`workspaceUris` synced live, queuing forced polls, guarding out-of-order responses, and removing 30s empty host-context negative caching.

## 0.1.0 - 2026-11-25

- Initial release of `agy-orch` skill and zero-dependency Node 24 TypeScript runtime.
- Core commands: `triage`, `review-plan`, `delegate`, `review-changes`, `start`, `status`, `result`, `list`, `cancel`, `check-freshness`, `dispose`, `backends`, and `config`.
- Bundled backend profiles for `codex`, `agy`, `qodercli`, `pi`, and `claude-code`.
- Workspace fingerprinting, single-writer lock with `--worktree` isolation, process-group cancellation/timeout tracking, anti-overdesign disposition gate, and anti-recursion protection.
