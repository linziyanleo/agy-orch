<p align="center">
  <img src="assets/logo.png" alt="agy-orch" width="96" />
</p>

<h1 align="center">agy-orch</h1>

<p align="center">
  <strong>在 Antigravity 里按需拉起 Codex、Claude Code 等本机 Agent 审方案、查 Bug、做隔离改动。</strong>
</p>

<p align="center">
  <a href="README.md">English</a> · <a href="README.zh-CN.md">简体中文</a> · <a href="skills/agy-orch/references/handoff-and-schemas.md">文档</a>
</p>

<p align="center">
  <a href="https://github.com/linziyanleo/agy-orch/actions/workflows/ci.yml"><img src="https://github.com/linziyanleo/agy-orch/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License: MIT" /></a>
  <a href="docs/research/compatibility-and-node-threshold.md"><img src="https://img.shields.io/badge/antigravity-%3E%3D2.34.0%20(2.37%2B%20rec)-blue.svg" alt="Antigravity >= 2.34.0（推荐 2.37+）" /></a>
  <a href="package.json"><img src="https://img.shields.io/badge/node-%3E%3D22.18.0%20(24%2B%20rec)-brightgreen.svg" alt="Node >= 22.18.0（推荐 24 LTS）" /></a>
</p>

<p align="center">
  <img src="assets/screenshots/workbench-review.png" alt="Orch Console" width="100%" />
</p>

## 为什么做这个

单个 Agent 写久了容易在长上下文里漏掉竞态、鉴权和边界条件。Antigravity 擅长界面和需求对齐，但遇到高风险逻辑时，拉一个上下文干净的外部 Agent（默认 Codex）来复核会稳得多。

直接写脚本调外部 CLI 很容易翻车，`agy-orch` 把这些坑填平了：

| 直接调外部 CLI | 用 `agy-orch` |
| --- | --- |
| 小改动也被拖进重流程 | 按难度自动分流，小改留在本地，中等任务走 `dispatch` 只读直通 |
| 审阅器顺手提一堆过度重构 | 每条意见强制带 `file:line`、触发条件和最小修复，逐条裁决驳回过度设计 |
| `--last` 续接会话一并行就串线 | 每个 `task_id` 绑定独立后端会话，跨仓库复用直接拦住 |
| 改完代码还挂着旧 LGTM | 代码变动后自动把旧审阅标为过期，防止拿旧结论交付 |
| 多路改代码互相覆盖文件 | `--worktree` 自动开独立 Git worktree，超时或取消按进程组杀干净 |

## 30 秒安装

支持 macOS、Linux 与 Windows，需要 Node.js >= 22.18.0（推荐 Node 24 LTS）、完整 Sidecar UI 需 Antigravity >= 2.34.0（推荐 `>= 2.37.0`；Insiders 构建号 `>= 20261101000000`，仅 Skill + CLI 模式兼容任意支持原生 Skills 发现的版本）、Git，以及至少一个本机 CLI Agent（默认 Codex CLI）。详见[安装说明](INSTALL.md)与[兼容性与 Node 门槛说明](docs/research/compatibility-and-node-threshold.md)。

把下面**一句话**发给你的 AI Agent（Antigravity、Claude Code、Codex 或 Cursor）：

> 读取 `https://raw.githubusercontent.com/linziyanleo/agy-orch/main/INSTALL.md`（或克隆 `https://github.com/linziyanleo/agy-orch.git` 后读取 `INSTALL.md`），根据我当前的操作系统、Shell 和 Agent 环境选择对应的安装方式完成安装并执行 `doctor` 验收，汇报各项检查结果，不要重启 Antigravity。

> **关于 Antigravity 权限提示**：Antigravity 的终端沙箱默认会拦截 Agent 访问 `~/.gemini/config/` 与外网（`Request Review` / `Auto` 预设下均如此）。安装时请在弹窗中批准沙箱外执行，或直接展开下方终端命令在本机系统终端中运行。

<details>
<summary>或者在终端直接安装 / 热更新（macOS / Linux / Windows）</summary>

```bash
# macOS / Linux (bash / zsh — 默认复制为真实目录，避免触发 Antigravity 软链路径保护边界)
REPO="$HOME/.gemini/antigravity/agy-orch-repo"
(git -C "$REPO" pull --ff-only 2>/dev/null || git clone https://github.com/linziyanleo/agy-orch.git "$REPO") && node "$REPO/scripts/install.mjs" install --with-skill && node "$REPO/scripts/install.mjs" doctor

# 后续基于 GitHub Release（SHA-256 校验）检测并零重启热更新
node "$REPO/scripts/install.mjs" upgrade --check
node "$REPO/scripts/install.mjs" upgrade
```

```powershell
# Windows (PowerShell — 默认复制为真实目录，无需 Junction 与 npx)
$Repo = Join-Path $env:USERPROFILE ".gemini\antigravity\agy-orch-repo"
if (Test-Path (Join-Path $Repo ".git")) { git -C $Repo pull --ff-only } else { git clone https://github.com/linziyanleo/agy-orch.git $Repo }
node (Join-Path $Repo "scripts\install.mjs") install --with-skill
node (Join-Path $Repo "scripts\install.mjs") doctor
```

</details>

## 它是怎么工作的

`agy-orch` 由 Antigravity Skill 和原生 Sidecar 控制台（Orch 控制台）组成。Skill 负责任务分流、交接包约束和审阅裁决，控制台负责集中查看多 Agent 任务队列、逐条处理阻塞项以及直接发起交互对话。

- 默认支持 Codex（原生 `app-server` 或 `codex-acp`），通过 ACP v1 内置接入 Antigravity CLI、Claude Code、OpenCode、Qoder CLI、Pi 和 [DeepSeek Harness（DSH）](skills/agy-orch/references/backends-and-config.md#deepseek-harness)，也支持在设置面板里自定义其他 CLI 或 ACP 后端。
- 审阅意见由主 Agent 走 `dispose` 逐条采纳或驳回，真实缺陷在 2 轮内没解决不会自动放行。
- 无第三方 npm 运行依赖，直接跑在 Node.js >= 22.18.0（推荐 Node 24 LTS）上，不改动 `~/.codex/config.toml` 等原有配置；后续在设置面板里一键热更新，无需重启客户端。

## 架构边界与 CDP 说明

`agy-orch` 尽量保持极小的宿主接触面，并如实披露全部本机交互边界：

- **原生 Sidecar 面板**：Orch 控制台通过 Antigravity 官方原生 Sidecar 机制（本机 `127.0.0.1` 回环 HTTP + `window.sidecar` 桥接）运行；仅按只读模式（`node:sqlite` `{ readOnly: true }`）读取本机 `$ANTIGRAVITY_APP_DATA_DIR/conversation_summaries.db`，用于会话与工作区归属匹配。
- **轻量只读 CDP 诊断探测**：`scripts/install.mjs`（在 `install` / `doctor` / `status` 中调用）会检查本机 Antigravity 数据目录下是否存在 `DevToolsActivePort`；若存在，仅向本机回环发起一次只读 HTTP 探测（`GET http://127.0.0.1:<port>/json/list`，1 秒超时，`redirect: "error"`），仅用于诊断本机调试端口可用性（输出 `cdp.available` 与端口列表）。
- **明确不做的行为**：不解包或修改 `app.asar` 及客户端二进制签名；不向宿主「系统设置 → Models」页注入卡片；不通过 CDP 自动化操控对话流、自动发消息或拦截/篡改网络请求；不读取系统钥匙串或 OAuth 凭据，也不改动 `~/.codex/config.toml` 等外部 CLI 全局配置。

完整的信任与安全边界说明见 [SECURITY.md](SECURITY.md)。

---

详细参考：[安装说明](INSTALL.md) · [交接包与 Schema](skills/agy-orch/references/handoff-and-schemas.md) · [分流与裁决规则](skills/agy-orch/references/triage-and-disposition.md) · [自定义后端与配置](skills/agy-orch/references/backends-and-config.md) · [版本号与发版规范](docs/RELEASE-VERSIONING.md) · [完整使用示例](docs/2026-11-25-14-37%20agy-orch接入配置与使用说明.md) · [MIT License](LICENSE)
