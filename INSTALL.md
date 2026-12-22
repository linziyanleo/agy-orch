# agy-orch Installation Guide

This document is the single source of truth for installing, verifying, upgrading, and uninstalling `agy-orch` across macOS, Linux, and Windows. AI agents executing a user's install prompt should read this file first, inspect the local environment, and run the matching path below.

## 1. Environment Pre-check

Collect these facts before choosing an install path:

- Operating system: macOS, Linux, or Windows.
- Active shell: `bash`/`zsh` vs Windows PowerShell vs `cmd.exe`.
- Home directory: resolve the absolute home path first (`$HOME` on macOS/Linux, `$env:USERPROFILE` in PowerShell, `%USERPROFILE%` in `cmd.exe`, or `node -p "os.homedir()"`). Never pass an unexpanded `~` literal to `node` or `cmd.exe`.
- Node.js version: run `node -v`. Requires `>= 22.18.0` (Node 24 LTS recommended).
- Git: run `git --version`.
- Local CLI agents on `PATH`: e.g. `codex` (default), `claude`, `agy`, `opencode`, `pi`, `qodercli`.
- Target host:
  - Full Plugin + Sidecar UI (`Orch Console`): Antigravity `>= 2.34.0` (`>= 2.37.0` recommended; Insiders `>= 20261101000000`).
  - Skill + CLI only: Antigravity `< 2.34.0`, or Claude Code / Codex / Cursor / standalone CLI usage.

### Antigravity Sandbox & `.gemini/` Permission Boundary (Important for AI Agents)

Antigravity's official global customization roots are `<HOME>/.gemini/config/plugins/` and `<HOME>/.gemini/config/skills/` (highest priority across App, CLI, and IDE; `~/.agents/skills/` is secondary cross-tool discovery and `~/.gemini/antigravity/skills/` is legacy IDE-only).

However, **the Antigravity host process** has access to `~/.gemini/`, while **agents running inside Antigravity's Terminal Sandbox** (`Request Review` / `Auto` presets) do **not**:

- By default, Antigravity's OS-level terminal sandbox mounts only the active workspace and temp directories with **no network access**, blocking `~/.gemini/`, `~/.config/`, and `~/.local/state/` (`EPERM` / `EACCES` / `Operation not permitted`).
- Even outside the sandbox, Antigravity protects hidden/configuration paths under `~/.gemini/config/` (and legacy/enterprise non-workspace defaults only allow `~/.gemini/antigravity/`, not `~/.gemini/config/`).
- **Required agent behavior during installation**:
  1. Run `git clone` / `git pull` and `node "$REPO/scripts/install.mjs" ...` **outside the terminal sandbox (unsandboxed)** and ask the user to approve the host permission prompt.
  2. Never try to bypass the installer by writing directly into `~/.gemini/config/` with file-edit tools (`write_file`) or retrying inside the sandbox.
  3. If the user's permission preset or enterprise policy blocks unsandboxed commands or `~/.gemini/config/` writes, stop retrying and hand the user the exact shell commands in Section 2 to run directly in their own system terminal, then verify with `doctor`.

## 2. Standard Installation (Full Plugin + Sidecar UI + Global Skill)

### Step A: Clone or update the source checkout

Target checkout directory: `<HOME>/.gemini/antigravity/agy-orch-repo` (on Windows: `<USERPROFILE>\.gemini\antigravity\agy-orch-repo`).

- macOS / Linux (`bash`/`zsh`):

```bash
REPO="$HOME/.gemini/antigravity/agy-orch-repo"
git -C "$REPO" pull --ff-only 2>/dev/null || git clone https://github.com/linziyanleo/agy-orch.git "$REPO"
```

- Windows (PowerShell):

```powershell
$Repo = Join-Path $env:USERPROFILE ".gemini\antigravity\agy-orch-repo"
if (Test-Path (Join-Path $Repo ".git")) {
  git -C $Repo pull --ff-only
} else {
  git clone https://github.com/linziyanleo/agy-orch.git $Repo
}
```

### Step B: Run `scripts/install.mjs install`

Run the bundled installer with Node using the absolute path to `install.mjs`:

- macOS / Linux:

```bash
node "$REPO/scripts/install.mjs" install --with-skill
```

- Windows (PowerShell):

```powershell
node (Join-Path $Repo "scripts\install.mjs") install --with-skill
```

What `install.mjs install --with-skill` does automatically across platforms:

- All platforms (macOS, Linux, and Windows):
  - Defaults to real-directory copy mode (`--copy`) at `<HOME>/.gemini/config/plugins/agy-orch` (no symlink escaping outside `~/.gemini/config/`). This avoids Antigravity's hardcoded system protection boundary rule blocking `SKILL.md` reads through symlinked plugin paths (for example symlinks pointing into `~/.local/share/agy-orch-repo` or `~/.gemini/antigravity/agy-orch-repo`), and also avoids NTFS Junction discovery skips on Windows.
  - Copies the global skill as a real directory at `<HOME>/.gemini/config/skills/agy-orch` when `--with-skill` is passed (and automatically replaces any existing symlink or NTFS Junction at that path unless `--no-skill` is set).
  - On Windows, runs without `npx` (avoiding PowerShell ExecutionPolicy blocks on `npx.ps1`) and stages temporary directories outside `plugins/` with retry fallback.
  - Important: Do **not** pass `--link` on Windows (Antigravity on Windows skips NTFS Junction directories during plugin discovery). On macOS/Linux, `--link` remains available only as an explicit opt-in for local plugin development (avoid pointing symlinks into `~/.local/` or `~/.gemini/antigravity/`, and pair with `--with-skill` so `~/.gemini/config/skills/agy-orch` stays a real directory copy).

### Migrating an older symlink or Windows Junction install

If an earlier install created a symlink (for example `~/.gemini/config/plugins/agy-orch -> ~/.local/share/agy-orch-repo` or `~/.gemini/antigravity/agy-orch-repo`) or a Windows NTFS Junction:

- macOS / Linux:

```bash
node "$REPO/scripts/install.mjs" install --dir "$REPO" --copy --with-skill
```

- Windows (PowerShell):

```powershell
node (Join-Path $Repo "scripts\install.mjs") install --dir $Repo --copy --with-skill
```

This unlinks only the symlink/Junction (without deleting your original source checkout) and replaces both `~/.gemini/config/plugins/agy-orch` and `~/.gemini/config/skills/agy-orch` with real directory copies. If `install` still reports `PLUGIN_PATH_EXISTS` (for example after changing the source path of an existing copy), run `uninstall` first and then `install --with-skill`.

### Optional: Cross-agent installation via `skills` CLI

Only needed if the user explicitly wants `~/.agents/skills/agy-orch` managed by the external `skills` CLI:

- macOS / Linux: `npx -y skills add linziyanleo/agy-orch --skill agy-orch -g -y --copy` (`--copy` avoids symlinked skills that can trigger Antigravity's system protection boundary rule).
- Windows PowerShell: `npx.cmd -y skills add linziyanleo/agy-orch --skill agy-orch -g -y --copy` (both `npx.cmd` and `--copy` are required on Windows to bypass PowerShell `npx.ps1` policy and avoid creating a Junction).

## 3. Skill + CLI Only Mode (No Sidecar UI)

Use this mode when installing for Claude Code, Codex, Cursor, or Antigravity `< 2.34.0`:

```bash
node "<REPO>/scripts/install.mjs" install --skill-only
```

This initializes `<HOME>/.config/agy-orch/config.json` and copies `skills/agy-orch` as a real directory to `<HOME>/.gemini/config/skills/agy-orch` without registering a Sidecar plugin. For other agents, copy `<REPO>/skills/agy-orch` as a real directory into that agent's global skills folder (such as `~/.claude/skills/agy-orch`, `~/.codex/skills/agy-orch`, or `~/.agents/skills/agy-orch`).

## 4. Verification & Acceptance Criteria

Run both commands after installation:

```bash
node "<REPO>/scripts/install.mjs" doctor
node "<REPO>/bin/agy-orch.mjs" backends
```

Do not treat `ok: true` alone as full success. Inspect and report every item below:

- `compatibility.nodeSupported`: must be `true` (`nodeVersion >= 22.18.0`).
- `plugin`: `installed: true`, `verified: true`, `enabled: true`, and `plugin.symlink: false` for standard installs on all platforms (only `true` if `--link` was intentionally requested for local dev).
- `skill`: `installed: true` (or `bundledInPlugin: true` for plugin-only installs), and `skill.symlink: false`.
- `hostDiscovery`: when running inside Antigravity (`ANTIGRAVITY_LS_ADDRESS` and `ANTIGRAVITY_CSRF_TOKEN` present), `checked: true` and `discovered: true` confirm the host Language Server sees the plugin live.
- `sidecar`: Antigravity scans `~/.gemini/config/plugins/` periodically (roughly every 10-20 seconds) and usually starts `agy-orch/agy_orch_panel` live without restarting. If `sidecar.running` is still `false` right after install, wait a few seconds and re-run `doctor` once; if still `false`, report it clearly and suggest reloading or restarting Antigravity manually (do not restart Antigravity automatically).
- `codex` and `backends`: verify at least one local CLI backend shows `available: true` with a non-null executable path.
- `warnings`: report every warning verbatim; a healthy install returns `warnings: []`.

## 5. Upgrade & Uninstall

- Check for latest GitHub Release (SHA-256 verified) or git update:

```bash
node "<REPO>/scripts/install.mjs" upgrade --check
```

- Apply zero-restart hot update (also syncs installed global skill copies):

```bash
node "<REPO>/scripts/install.mjs" upgrade
```

- Uninstall plugin registration and managed directories (user config `~/.config/agy-orch` and run history `~/.local/state/agy-orch` are preserved):

```bash
node "<REPO>/scripts/install.mjs" uninstall
```

## 6. Troubleshooting Permission Errors on `~/.gemini/`

If installation or runtime reports `EPERM`, `EACCES`, `Operation not permitted`, `Permission denied`, or missing files under `~/.gemini/` or `~/.config/`:

1. **Symlinked plugin/skill blocked by `Matches hardcoded system protection boundary rule` when loading `/agy-orch` (`SKILL.md`)**:
   - When `~/.gemini/config/plugins/agy-orch` (or `~/.gemini/config/skills/agy-orch`) is a symlink pointing outside `~/.gemini/config/` (for example to `~/.local/share/agy-orch-repo` or `~/.gemini/antigravity/agy-orch-repo`), Antigravity evaluates the resolved `realpath` target and can hard-deny reading `SKILL.md` with `Permission denied ... Matches hardcoded system protection boundary rule`.
   - **Fix**: Migrate to a real directory copy (outside the terminal sandbox / in your local system terminal), then verify with `doctor` that `plugin.symlink: false`, `skill.symlink: false`, and `warnings: []`:

```bash
REPO="$HOME/.gemini/antigravity/agy-orch-repo"
(git -C "$REPO" pull --ff-only 2>/dev/null || git clone https://github.com/linziyanleo/agy-orch.git "$REPO") && node "$REPO/scripts/install.mjs" install --dir "$REPO" --copy --with-skill && node "$REPO/scripts/install.mjs" doctor
```

   - Upgrading Antigravity CLI/App (`>= 1.6.1`) also relaxes false positives on `~/.gemini/config/skills/` symlinks, but real-directory `--copy` avoids the symlink protection boundary error across all Antigravity versions and does not depend on the source checkout path.
2. **Antigravity Terminal Sandbox / Permission Preset block**:
   - Under `Request Review`, `Auto`, or enterprise policies, sandboxed agent commands cannot access `~/.gemini/config/`, `~/.config/agy-orch/`, `~/.local/state/agy-orch/`, or outbound network.
   - **During install**: Approve the unsandboxed terminal prompt when Antigravity asks, or run the Section 2 commands directly in your local system terminal (macOS Terminal / iTerm / Linux shell / Windows PowerShell).
   - **During `/agy-orch` runtime**: Invoking `node "$SKILL_DIR/scripts/agy-orch.mjs"` also needs unsandboxed execution because it reads from `$SKILL_DIR` (`~/.gemini/config/...`), writes run state under `~/.local/state/agy-orch/`, and launches external CLIs (`codex`, `claude`, etc.) that require host credentials and network access. Moving the skill to `~/.agents/skills/` does **not** bypass the terminal sandbox.
3. **POSIX directory ownership mismatch (macOS / Linux)**:
   - If a prior `sudo` command created `~/.gemini/` or `~/.config/` files owned by `root`, restore ownership to your user account:

```bash
sudo chown -R "$(whoami)" "$HOME/.gemini" "$HOME/.config/agy-orch" 2>/dev/null || sudo chown -R "$(whoami)" "$HOME/.gemini"
```

4. **Windows file lock or Junction issue**:
   - Use `install.mjs` (which stages outside `plugins/` with retry and copies real directories by default) rather than `npx` or manual NTFS Junctions. If an antivirus or watcher holds a handle, close other terminals accessing `~/.gemini/config/` and re-run `node "<REPO>\scripts\install.mjs" install --copy --with-skill`.
