# Backends, Models, Effort, and Config Precedence

Reference for configuring roles, models, reasoning effort, timeouts, and custom CLI backends in `agy-orch`.

## Config Precedence and Trust Boundary

`agy-orch` resolves settings in the following order (highest precedence first):

1. Explicit CLI flags: `--backend`, `--model`, `--effort`, `--timeout-sec`.
2. Environment variables: `AGY_ORCH_BACKEND`, `AGY_ORCH_MODEL`, `AGY_ORCH_EFFORT`, `AGY_ORCH_TIMEOUT_SEC`.
3. Project config (`<cwd>/.agy-orch/config.json`): **only** `roles` (`agent`, `backend`, `model`, `effort`, `max_rounds`, `timeout_sec`) and `defaults` (`timeout_sec`, `max_rounds`, `scope`) are honored. Untrusted keys such as `backends`, `binary`, or `commands` are stripped and recorded in `sources.ignored_untrusted_project_keys`.
4. User config (`~/.config/agy-orch/config.json`, or `$AGY_ORCH_CONFIG_DIR/config.json`).
5. Role defaults in [config/model.json](../config/model.json), beside the installed skill's entrypoint.
6. The selected backend profile's defaults, then the harness's own defaults.

For `timeout_sec`, role-level `timeout_sec` takes precedence over the backend profile's `defaults.timeout_sec`, and top-level `defaults.timeout_sec` acts as the final fallback when neither the role nor the backend profile specifies a timeout. Use `--timeout-sec`, `AGY_ORCH_TIMEOUT_SEC`, or a role's `timeout_sec` to override a bundled backend timeout.

`agy-orch` never reads or writes `~/.codex/config.toml`.

## Role bindings

In the installed skill's `config/model.json`, each role names a backend profile with `harness`. Set `model` to a model ID to pin it, or leave it null to use the backend's default. `effort`, `timeout_sec` and `max_rounds` are optional. The following entry could be added to `roles`:

```json
{
  "security_reviewer": {
    "harness": "codex",
    "model": null,
    "effort": "high",
    "prompt": "prompts/reviewer.md"
  }
}
```

Select it with `review-changes --role security_reviewer --packet packet.json`. Each role selects a Markdown file relative to `model.json`, within the installed skill, or explicitly sets `prompt: null` to omit role instructions. Several roles may reference the same file. The command determines sandbox, packet and output schema. `dispatch`, including its steering turns, always forwards the original text.

Use `config resolve --role security_reviewer` to see `role_prompt_path` and `sources.fields` for the effective backend, model, effort and prompt. Include `--command delegate` or `--command dispatch` to preview a specific invocation. A legacy role defined only in user or project config gets the selected command's default role prompt (reviewer for review, implementer for delegate). Only the installed manifest supplies prompt references.

`config init` creates an empty `{}` user override file. Existing configurations keep their explicit values, including fields written by an older `init`. To adopt a skill default locally, inspect `sources.fields` and remove only that override from its source. Keep using `backend` in user/project files and `--backend` on the CLI.

### Overriding Model or Reasoning Effort

To pin a specific model or reasoning effort, set `roles.reviewer.model` / `roles.reviewer.effort` (or `implementer`) in `~/.config/agy-orch/config.json`, add project overrides in `.agy-orch/config.json`, set `AGY_ORCH_MODEL` / `AGY_ORCH_EFFORT`, or pass `--model <id>` / `--effort <level>` on the CLI. When `--backend` or `AGY_ORCH_BACKEND` overrides a role's configured backend to a different backend, `agy-orch` does not inherit the previous backend's `model` or `effort`. When a backend rejects a supplied model or effort, `agy-orch` fails explicitly with `failure_kind: "invalid_parameter"` and never falls back silently.

You can also add custom roles (for example `security_reviewer` or `backend_coder`) in `roles` and select them with `--role <name>`.

## Bundled Backends

Run `node "$AGY_ORCH" backends` to inspect discovered backends and binary availability:

- `codex` (active by default, `codex-jsonl`):
  - New run: `codex exec --json --skip-git-repo-check -c approval_policy="never" -C <cwd> -s <read-only|workspace-write> -m <model> -c model_reasoning_effort="<effort>" [-i <image> ...] [--output-schema <file>] -o <file> -` (`--output-schema` is omitted for `dispatch`).
  - Resume run: `codex exec -C <cwd> -s <sandbox> resume --json --skip-git-repo-check -c approval_policy="never" -m <model> -c model_reasoning_effort="<effort>" [-i <image> ...] [--output-schema <file>] -o <file> <backend_session_id> -` (`-C` and `-s` are placed before `resume` because `codex exec resume` rejects them after the subcommand; `--last` is never used).
  - Non-fatal `item.completed` warning items (`item.type === "error"`) emitted by experimental Codex flags are ignored; only top-level `error` or `turn.failed` events fail the run, and `turn.completed` plus valid schema output are required for `completed`.
- `agy` (`agy`, `jsonl-generic`, `skills/agy-orch/backends/agy.json`):
  - Uses `-p --output-format stream-json --disable-slash-commands --sandbox`, `--model <model>`, `--effort <effort>`, `--mode <plan|accept-edits|auto>`, `--json-schema <file>`, and `--conversation <session_id>` on resume (`cwd` via child process `cwd`).
- `qodercli` (`qodercli`, `jsonl-generic`):
  - Uses `-p -o stream-json --max-model-request-retries 0`, `-w <cwd>`, `-m <model>`, `--reasoning-effort <effort>`, `--permission-mode <dont_ask|accept_edits|bypass_permissions>`, `-- <prompt>`, and `-r <session_id>` on resume (`output_schema: false`).
- `pi` (`pi`, `jsonl-generic`):
  - Uses `-p --mode json`, `--model <model>`, `--thinking <effort>`, `--tools <read,grep,find,ls | read,bash,edit,write>`, and `--session <session_id>` on resume (`cwd` via child process `cwd`).
- `claude-code` (`claude`, `jsonl-generic`):
  - Uses `-p --output-format stream-json --verbose`, `--model <model>`, `--effort <effort>`, `--permission-mode <plan|acceptEdits|bypassPermissions>`, `--json-schema <file>`, and `--resume <session_id>` on resume.

### DeepSeek Harness

Install [DSH](https://github.com/deepseek-ai/deepseek-harness) separately and configure its provider credentials. The tested CLI is `npm install -g @deepseek-ai/dsh@0.3.0-rc.2` (Node `^24.22.3 || >=26.13.1`). Check that `dsh --version` works on the PATH used by Antigravity. Codex remains the default.

- Select DeepSeek Harness in Console for ACP chat (`dsh --profile acp`). Model and reasoning options come from the ACP session. This version exposes no ACP sandbox modes. Permissions follow the DSH profile. Use headless dispatch for read-only tasks.
- Run `node "$AGY_ORCH" dispatch --backend dsh --task-id inspect --prompt "Summarize this repo"`. Add `--resume` with the same task ID and directory to continue. ACP and headless sessions are separate.
- Headless runs use `--profile headless --json --approval-policy never`, stdin, and `--permission-mode read-only` or `workspace-write`. Configure model and effort in DSH itself. CLI overrides are rejected. Reviews and delegation rely on agy-orch output validation.

## Adding or Overriding a Backend Profile

Place a JSON profile at `~/.config/agy-orch/backends/<name>.json` (same `name` overrides a bundled profile):

```json
{
  "name": "custom-reviewer",
  "display_name": "Custom Reviewer CLI",
  "active": true,
  "binary": "my-agent-cli",
  "output_protocol": "jsonl-generic",
  "capabilities": {
    "model": true,
    "effort": true,
    "sandbox": true,
    "resume": true,
    "output_schema": false,
    "worktree": false,
    "image": false
  },
  "defaults": {
    "model": "default-model",
    "effort": "high",
    "timeout_sec": 1800
  },
  "exec": {
    "base_args": ["-p", "--output-format", "stream-json"],
    "model_flag": "--model",
    "effort_mode": "flag",
    "effort_flag": "--effort",
    "sandbox_flag": "--permission-mode",
    "sandbox_map": {
      "read-only": "plan",
      "workspace-write": "accept-edits",
      "danger-full-access": "auto"
    },
    "prompt_mode": "arg",
    "prompt_separator": "--"
  },
  "resume": {
    "supported": true,
    "session_mode": "flag",
    "session_flag": "--resume",
    "never_use_last": true
  }
}
```

Supported `output_protocol` values: `codex-jsonl`, `jsonl-generic`, `json`, `text`.
Supported `exec.prompt_mode` values: `stdin-dash` (`-`), `stdin`, `arg` (with optional `prompt_separator`, e.g. `"--"`), `flag` (with `prompt_flag`).
Supported `exec.effort_mode` values: `codex-config` (`-c key="val"`), `flag`, `none`.
Optional image attachment support: set `"capabilities": { ..., "image": true }` and `"exec": { ..., "image_flag": "-i" }` to forward `packet.images` as repeated `<image_flag> <path>` arguments before schema/last-message flags.
Always set `"never_use_last": true` in `resume` so session continuity remains deterministic per `task_id`.
