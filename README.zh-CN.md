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
  <a href="package.json"><img src="https://img.shields.io/badge/node-%3E%3D24.0.0-brightgreen.svg" alt="Node 24+" /></a>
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

需要 macOS 或 Linux、Node.js 24+、Git，以及至少一个本机 CLI Agent（默认 Codex CLI）。

把下面**一句话**发给你的 AI Agent（Antigravity、Claude Code、Codex 或 Cursor）：

> 从最新 GitHub Release 或仓库 `https://github.com/linziyanleo/agy-orch.git` 安装 `agy-orch` 到 `~/.gemini/antigravity/agy-orch-repo`，执行 `node ~/.gemini/antigravity/agy-orch-repo/scripts/install.mjs install` 与 `npx -y skills add linziyanleo/agy-orch --skill agy-orch -g -y`，再运行 `node ~/.gemini/antigravity/agy-orch-repo/scripts/install.mjs doctor` 汇报验收结果，不要重启 Antigravity。

<details>
<summary>或者在终端一行命令安装 / 热更新</summary>

```bash
# 一行命令安装并执行 doctor 验收
(git -C ~/.gemini/antigravity/agy-orch-repo pull --ff-only 2>/dev/null || git clone https://github.com/linziyanleo/agy-orch.git ~/.gemini/antigravity/agy-orch-repo) && node ~/.gemini/antigravity/agy-orch-repo/scripts/install.mjs install && npx -y skills add linziyanleo/agy-orch --skill agy-orch -g -y && node ~/.gemini/antigravity/agy-orch-repo/scripts/install.mjs doctor

# 后续基于 GitHub Release（SHA-256 校验）检测并零重启热更新
node ~/.gemini/antigravity/agy-orch-repo/scripts/install.mjs upgrade --check
node ~/.gemini/antigravity/agy-orch-repo/scripts/install.mjs upgrade
```

</details>

## 它是怎么工作的

`agy-orch` 由 Antigravity Skill 和原生 Sidecar 控制台（Orch 控制台）组成。Skill 负责任务分流、交接包约束和审阅裁决，控制台负责集中查看多 Agent 任务队列、逐条处理阻塞项以及直接发起交互对话。

- 默认支持 Codex（原生 `app-server` 或 `codex-acp`），通过 ACP v1 内置接入 Antigravity CLI、Claude Code、OpenCode、Qoder CLI 和 Pi，也支持在设置面板里自定义其他 CLI 或 ACP 后端。
- 审阅意见由主 Agent 走 `dispose` 逐条采纳或驳回，真实缺陷在 2 轮内没解决不会自动放行。
- 无第三方 npm 运行依赖，直接跑在 Node 24 上，不改动 `~/.codex/config.toml` 等原有配置；后续在设置面板里一键热更新，无需重启客户端。

---

详细参考：[交接包与 Schema](skills/agy-orch/references/handoff-and-schemas.md) · [分流与裁决规则](skills/agy-orch/references/triage-and-disposition.md) · [自定义后端与配置](skills/agy-orch/references/backends-and-config.md) · [版本号与发版规范](docs/RELEASE-VERSIONING.md) · [完整使用示例](docs/2026-11-25-14-37%20agy-orch接入配置与使用说明.md) · [MIT License](LICENSE)
