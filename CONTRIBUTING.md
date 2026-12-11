# Contributing to agy-orch

Thank you for contributing to `agy-orch`. This guide covers local development, testing, backend profile additions, and pull request expectations.

## Development Setup

- Node.js `>= 22.18.0` (`Node 24 LTS` recommended; native TypeScript execution with zero third-party runtime dependencies).
- Antigravity host compatibility:
  - Full plugin + Sidecar UI (`plugin.json` + `sidecars/agy_orch_panel/`): Antigravity Stable `>= 2.34.0` (`>= 2.37.0` recommended) or Antigravity Insiders build `>= 20261101000000` (`1.0.20261101+`).
  - Skill + CLI only (`skills/agy-orch/`): any Antigravity App or CLI version supporting native Skills discovery (`~/.gemini/config/skills/` or `~/.agents/skills/`).
  - See [docs/research/compatibility-and-node-threshold.md](docs/research/compatibility-and-node-threshold.md) for the full compatibility matrix and Node.js API audit.
- Python 3 with `pyyaml` if you run `skill-creator` validation (`quick_validate.py`) against `skills/agy-orch/SKILL.md`.
- Git for worktree and workspace fingerprint tests.

Clone the repository and link the skill directory without overwriting any existing local skills:

```bash
git clone https://github.com/linziyanleo/agy-orch.git
cd agy-orch
ln -s "$(pwd)/skills/agy-orch" ~/.gemini/config/skills/agy-orch
```

## Running Checks

Before opening a pull request, verify:

```bash
npm test
node skills/agy-orch/scripts/agy-orch.mjs help
node skills/agy-orch/scripts/agy-orch.mjs backends
```

Keep these invariants intact when changing runtime or skill behavior:

- No third-party runtime dependencies in `skills/agy-orch/scripts/runtime/`.
- Keep `skills/agy-orch/` self-contained so copying `skills/agy-orch/` alone continues to run without external repository files.
- Never load executable paths, binary names, or command templates from target repository `.agy-orch/config.json`.
- Never fall back silently on invalid `--model` or `--effort`, and never reintroduce `--last` for session resumption.
- Keep `SKILL.md` under 500 lines and sync any CLI flag changes with `skills/agy-orch/SKILL.md`, `skills/agy-orch/references/`, `README.md`, and `README.zh-CN.md`.

## Frontend & Liquid Glass Interaction Guidelines

- UI source lives under `web-src/` (`npm --prefix web-src run typecheck && npm run build:web` compiles into `sidecars/agy_orch_panel/web/`). Keep `gsap` and all UI build/runtime packages confined to `web-src/package.json`—never add third-party dependencies to root `package.json` or `skills/agy-orch/`.
- Follow the rest-light / focus-elevated shadow discipline documented in [docs/design/frontend-interaction-and-liquid-glass-spec.md](docs/design/frontend-interaction-and-liquid-glass-spec.md): Liquid Glass components must keep shadows whisper-light when unfocused and elevate smoothly on focus, active press/drag, or selection using `glass-elevation.ts` (`gsap`), without stacking CSS `box-shadow` transitions or resizing WebGL canvases per frame.
- Preserve `/model-picker.js` and `/role-form.js` script tags in `sidecars/agy_orch_panel/web/index.html`, and verify both `npm test` and local sidecar hot reload after UI builds.

## Adding or Updating a Backend Profile

Backend definitions live under `skills/agy-orch/backends/*.json`.

1. Verify actual CLI flags and exit/JSONL behavior against the target CLI `--help` output rather than assuming compatibility.
2. Ensure `resume.never_use_last` remains `true` and map `sandbox_map` accurately for `read-only` vs `workspace-write`.
3. Add or update unit tests in `tests/unit.test.ts` and document the profile in `skills/agy-orch/references/backends-and-config.md`.

## Pull Request Guidelines

- Keep changes focused and describe what was tested (clearly separating real CLI runs from mock/unit tests).
- Do not include machine-specific absolute paths (such as `/Users/<name>/...`) or credentials in commits or docs.
- Confirm your contributions are licensed under the project's [MIT License](LICENSE).
