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

在 Antigravity 里按需调用任意本机 CLI Agent 审方案、查 Bug、改局部代码，并提供原生的 **Orch 控制台**（Liquid Glass 液态玻璃主题）Sidecar 面板与 **系统设置 → 模型配置** 热更新面板（默认接入 Codex）。

Antigravity 擅长界面、需求梳理和与你对齐方向，引入一个干净上下文的外部 Agent 更擅长抓并发竞态、鉴权漏洞和复杂逻辑缺陷。`agy-orch` 既是 Antigravity Skill，也是原生 Sidecar UI 插件：
- 原生「Orch 控制台」可以在对话右侧或侧边栏打开，采用 Liquid Glass 液态玻璃界面，标题栏支持独立的 `中 / En` 语言切换与浅色/深色主题。集中显示 Skill 任务、审阅意见和待审批的 Codex 请求；打开任务即可查看执行动态和改动 Diff，有可恢复会话的 Codex 任务可以接管续聊。
- **系统设置 → 模型配置内嵌卡片**：支持在 Antigravity「系统设置 → 模型配置」及控制台设置页直接配置 `reviewer` / `implementer` / `dispatcher` 及自定义角色（模型路由、提示词与输出 Schema），并一键**检查更新与零重启热更新**（无需关闭客户端）。

<p align="center">
  <img src="assets/architecture.zh-CN.png" alt="agy-orch 多代理协同架构图" width="840" />
</p>

## 一句话安装（推荐）

直接复制下面这段话发给你的 AI Agent（Antigravity / Claude Code / Codex / Cursor 等），它会自动从本仓库拉取最新实现并通过自安装脚本完成部署与体检：

> **💬 复制发给 Agent（一键安装 / 升级 `agy-orch`）**：
> 请帮我从 `https://github.com/linziyanleo/agy-orch.git` 拉取最新代码到 `~/.gemini/antigravity/agy-orch-repo`（若已存在则先 `git pull --ff-only`），然后执行：
> 1. `node ~/.gemini/antigravity/agy-orch-repo/scripts/install.mjs install`（自动软链安装 Antigravity 插件与 `Orch 控制台` Sidecar、启用插件并初始化用户配置）；
> 2. `node ~/.gemini/antigravity/agy-orch-repo/scripts/install.mjs doctor` 检查 `plugin.enabled`、`codex.available`、`sidecar.running` 和 `cdp.available`；
> 3. 如果当前正在 Antigravity 内对话，请勿强杀客户端；向我汇报体检结果，并提示我可以随时在 **「系统设置 → 模型配置」** 或 **「Orch 控制台 → 设置」** 中点击「检查更新 / 立即热更新」完成零重启升级。

## Orch 控制台怎么用

「需要处理」把未解阻塞和待审批请求放在最前面。点一条就能进入对应的审阅或对话。标题栏可直接独立切换 `中 / En` 语言（不跟随宿主主题设置）；查历史任务时，按 `/` 搜索任务名或运行编号，也可以按范围和指令筛选。

![宽屏 Orch 控制台（Liquid Glass 液态玻璃主题），左侧为任务队列，中间为执行动态，右侧为审阅意见、证据和裁决选项](assets/screenshots/workbench-review.png)

上图为正式插件使用测试数据的画面。在窄侧栏里点开任务会进入详情页。面板宽度达到 900 像素时，列表和详情并排。达到 1240 像素时，审阅意见在右侧独立显示。可以筛选「未解阻塞」或「原始阻塞」，打开证据文件，再逐条保存裁决。每条意见都有自己的裁决记录。

新建 Codex 对话会读取本机 app-server 的默认配置。运行中可以插话补充要求，也可以中止当前轮次。在面板内切换对话，各自的输入草稿会保留。把任务摘要或回复发回主对话前，可以勾选要分享的段落、编辑内容，并预览最终发送的文本。

### 选择模型和运行参数

在 Codex 对话或「新建会话」里，点击显示模型名和推理强度的按钮。弹窗可以按名称或 ID 搜索本机 Codex 目录，点击星标收藏模型。用方向键和 Enter 选中模型后，可以直接点选推理强度、服务档位、沙箱和审批策略。

- 新建会话时，点「应用」返回创建窗口，确认目录和工作树后再创建。
- 在已有对话里，「应用」会为当前对话的下一轮保存选择。Esc 或「取消」放弃这次编辑。
- 在工作台的角色设置或宿主「系统设置 → 模型配置」里，可以用图标切换后端，选择跟随默认值或输入自定义模型 ID。点「应用到角色」后，还可以继续编辑提示词和运行参数，最后点「保存」写入角色配置。

<a href="assets/screenshots/model-picker-chat.png"><img src="assets/screenshots/model-picker-chat.png" alt="正式插件的深色对话模型弹窗，展示已选模型、推理强度、沙箱和审批策略" width="48%" /></a>
<a href="assets/screenshots/model-picker-role.png"><img src="assets/screenshots/model-picker-role.png" alt="正式插件的浅色角色模型弹窗，展示后端图标、跟随默认和自定义模型入口" width="48%" /></a>

上图截自使用测试目录的正式插件。后端标志随插件打包，来自 [LobeHub Icons](https://icons.lobehub.com/)。也可以下载[交互样稿](docs/design/model-config-picker.html)，在浏览器里用示例模型体验选择流程。

## 为什么比直接写脚本调外部 Agent 好用

- 小改动不拖节奏，中等任务支持极简直通。显式唤起 `/agy-orch` 后，Antigravity 会先按问题类型和难度分流：简单问答、文案样式或单文件小改直接留在 Antigravity 本地处理；需要原生 Codex 排查或轻量执行时走 `dispatch` 直通模式（不注入角色身份、不锁 JSON Schema，默认只读，加 `--write` 显式允许改文件）；高风险或跨模块改动再走完整交接包、审阅和 `dispose` 流程。
- 拦住审阅器的过度设计。干净上下文的外部 Agent 很喜欢顺手建议加一套重试队列、插件抽象或大重构。`agy-orch` 要求每条意见必须给出具体 `file:line`、触发条件、影响和最小修复，再由主 Agent 走 `dispose` 逐条筛掉过度设计；同时对有实锤的缺陷卡死 2 轮上限，没修完绝不放行。
- 多任务并行不串会话。直接用 `--last` 续接（例如 `codex exec resume --last`）一旦开两个任务就会续到别的线程里。`agy-orch` 按 `task_id` 绑定独立的 `backend_session_id`，跨仓库复用同一 ID 会直接报错拦住。
- 改完代码不会拿旧 LGTM 充数。`review-changes` 通过后只要工作区文件变了，`check-freshness` 立刻把旧审阅标成 `stale`，逼着拿最新代码复审。
- 多路委派可以并行写代码不打架。同一目录并发委派会撞写锁，加上 `--worktree` 就会各开独立 Git worktree 同时推进；中途取消或超时直接按进程组（`-pgid`）杀干净，不留孤儿进程。
- 零第三方 npm 运行依赖。Node 24 直接跑，也不改动你的本机后端配置（例如 `~/.codex/config.toml`）。

## 一次真实协作长什么样

比如你修完结账页的重复提交 Bug，让 Antigravity 叫外部 Agent 查一遍（这里以默认 `codex` 后端为例）：

1. 审阅 Agent 在只读沙箱里看完 diff，返回两条结构化意见：
   - `F1`（`real_defect`）：`src/checkout/submit.ts:24` 在参数校验之前就把 `inFlight` 置为 `true`，校验抛错后按钮会永久锁死。
   - `F2`（`engineering_tradeoff`）：建议抽一个通用的请求重试中间件。
2. Antigravity 执行 `dispose`：对 `F1` 采纳最小修复，对 `F2` 填理由驳回（`reject_overdesign`，单表单不需要引入重试层）。
3. 改完这 3 行代码后，`check-freshness` 自动把第 1 轮审阅标为失效（`stale_by_code_change`）。
4. Antigravity 带 `--resume` 续接刚才同一个后端会话跑第 2 轮复审，确认问题已清干净后交付给你。

## 安装与零重启热更新

环境要求：macOS 或 Linux、Node.js 24+、Git，以及至少一个本机已就绪的 CLI Agent（默认使用 [Codex CLI](https://github.com/openai/codex)，也支持其他已配置的后端）。

### 方式 1：自安装与热更新脚本（推荐，完整启用 Skill + `Orch 控制台` + 系统设置面板）

```bash
git clone https://github.com/linziyanleo/agy-orch.git ~/.gemini/antigravity/agy-orch-repo
node ~/.gemini/antigravity/agy-orch-repo/scripts/install.mjs install
node ~/.gemini/antigravity/agy-orch-repo/scripts/install.mjs doctor
```

后续更新无需重启 Antigravity 客户端，直接执行或点击「系统设置 → 模型配置」/「Orch 控制台 → 设置」内的 **「立即热更新」**：

```bash
# 只读检查上游是否有新提交
node ~/.gemini/antigravity/agy-orch-repo/scripts/install.mjs upgrade --check

# 拉取最新实现并零重启热重载 Sidecar
node ~/.gemini/antigravity/agy-orch-repo/scripts/install.mjs upgrade

# 无损卸载插件（保留 ~/.config/agy-orch 与 ~/.local/state/agy-orch）
node ~/.gemini/antigravity/agy-orch-repo/scripts/install.mjs uninstall
```

### 方式 2：Antigravity CLI 插件安装

```bash
agy plugin install https://github.com/linziyanleo/agy-orch
```

### 方式 3：Agent Skills CLI（仅安装 Skill）

```bash
npx skills add linziyanleo/agy-orch --skill agy-orch
```

<details>
<summary>本地开发：克隆仓库并从当前目录软链安装</summary>

```bash
git clone https://github.com/linziyanleo/agy-orch.git
cd agy-orch
node scripts/install.mjs install
```

`scripts/install.mjs install` 会自动识别当前仓库并将插件软链到 `~/.gemini/config/plugins/agy-orch`（如需复制安装可加 `--copy`）。`skills/agy-orch/` 自带运行层、本地 ESM 声明、Schema 和后端配置，也可以单独复制到项目的 `.agents/skills/agy-orch` 里使用。

</details>

手动检查配置与后端（安装脚本已自动执行 `config init`）：

```bash
node ~/.gemini/config/plugins/agy-orch/skills/agy-orch/scripts/agy-orch.mjs config init
node ~/.gemini/config/plugins/agy-orch/skills/agy-orch/scripts/agy-orch.mjs backends
```

## 在 Antigravity 里直接怎么说

装完直接说人话就行：

- “把 `src/styles/button.css` 里提交按钮的内边距调成 12px。”
  分流直接留在 Antigravity 本地改完，不调外部 CLI。
- “`/agy-orch` 帮我把这段鉴权并发排查直通给 Codex，只读看看问题在哪。”
  走 `dispatch` 直通模式（默认只读、不注入角色设定和 Schema），直接返回 Codex 原生分析；需要改文件时显式加 `--write`。
- “我改了 `src/checkout/submit.ts` 防重复下单，叫外部 Agent 查一下有没有异步竞态或状态锁死。”
  用默认 `codex` 后端跑只读 `review-changes`，按 `file:line` 证据列出真实缺陷并过滤多余建议。
- “先写退款状态机的改动方案，用 `claude-code` 过一遍，需求外的抽象直接驳回。”
  跑 `review-plan --backend claude-code`，通过 `dispose` 保留真实缺口、驳回过度设计。
- “把 `src/rate-limit/` 的限流修复派出去在独立 worktree 里改，别动我当前工作区。”
  后台起 `start delegate --worktree`，跑完对照 `src/rate-limit/` 检查改动范围。

## 命令行直接调用

所有命令都输出结构化 JSON，也可以在终端或脚本里直接用。

直通派发给原生 Codex（默认只读，不注入角色身份与输出 Schema；需要写入时显式加 `--write`）：

```bash
node "$SKILL_DIR/scripts/agy-orch.mjs" dispatch --cwd "$(pwd)" --task-id demo-diag-1 \
  --prompt "排查 src/auth/session.ts 并发刷新 token 时的竞态路径，只分析不改文件。"
node "$SKILL_DIR/scripts/agy-orch.mjs" dispatch --cwd "$(pwd)" --task-id demo-edit-1 --write --worktree \
  --prompt "修复 scripts/export.mjs 的参数解析问题并补一条单测。"
```

跑轻量分流：

```bash
node "$SKILL_DIR/scripts/agy-orch.mjs" triage \
  --summary "把首页按钮内边距改成 12px 并调整文案" \
  --files "src/styles/button.css" \
  --kind style
```

在当前仓库跑一次最小只读方案审阅：

```bash
cat <<'EOF' | node "$SKILL_DIR/scripts/agy-orch.mjs" review-plan --cwd "$(pwd)" --task-id demo-plan-1 --packet -
{
  "original_request": "给 POST /api/orders 增加幂等键校验，避免重复下单。",
  "goal": "检查方案是否存在并发竞态或不必要的复杂度。",
  "acceptance_criteria": [
    "相同幂等键重复请求时返回原订单，不创建重复记录。"
  ],
  "constraints": ["复用现有 SQLite 事务封装。"],
  "non_goals": ["引入 Redis 或独立异步队列。"],
  "relevant_files": ["README.zh-CN.md"],
  "plan": "1. 为 orders.idempotency_key 添加唯一索引。2. 在事务内捕获唯一键冲突并返回已有订单。"
}
EOF
```

裁决审阅结果、校验失效、续接复审或开隔离 worktree 并行委派：

```bash
node "$SKILL_DIR/scripts/agy-orch.mjs" dispose --run-id "$RUN_ID" --decisions '[{"finding_id":"F1","action":"minimal_fix","reason":"在事务内处理唯一键冲突并返回原记录"}]'
node "$SKILL_DIR/scripts/agy-orch.mjs" check-freshness --run-id "$REVIEW_RUN_ID"
node "$SKILL_DIR/scripts/agy-orch.mjs" review-changes --cwd "$(pwd)" --task-id demo-review-1 --resume --packet /path/to/packet.json
node "$SKILL_DIR/scripts/agy-orch.mjs" start delegate --cwd "$(pwd)" --task-id demo-worker-1 --worktree --packet /path/to/delegate.json
node "$SKILL_DIR/scripts/agy-orch.mjs" status --task-id demo-worker-1
node "$SKILL_DIR/scripts/agy-orch.mjs" cancel --run-id "$RUN_ID"
```

CLI 默认采用渐进披露输出，避免把完整文件指纹明细和全部审阅字段一次塞进上下文：`start`、`status`、`cancel` 返回精简 `status` 视图（`output_summary` 与 `FingerprintSummary`），`result` 与同步执行命令默认返回 `summary` 视图（`finding_counts`、索引级 `findings`、`details_omitted` 与 `next_actions`）。需要时再按需下钻：

```bash
node "$SKILL_DIR/scripts/agy-orch.mjs" result --run-id "$RUN_ID" --blocking-only
node "$SKILL_DIR/scripts/agy-orch.mjs" result --run-id "$RUN_ID" --finding F1,F2 --category real_defect
node "$SKILL_DIR/scripts/agy-orch.mjs" result --run-id "$RUN_ID" --events-tail 20 --stderr-tail 40
node "$SKILL_DIR/scripts/agy-orch.mjs" result --run-id "$RUN_ID" --full
```

隔离 worktree 放在 `${AGY_ORCH_STATE_DIR:-~/.local/state/agy-orch}/worktrees/<run_id>`，跑完可以用 `git -C "$WORKTREE_PATH" diff` 检查并合入，最后用 `git worktree remove "$WORKTREE_PATH"` 清理。

## 配置与扩展后端

在 [config/model.json](skills/agy-orch/config/model.json) 为每个角色选择 harness、模型、可选的推理强度和 Markdown 提示词文件。调整角色的工作方式时，编辑它引用的 Markdown。运行 `config resolve --role reviewer` 可查看实际生效的配置、各字段来源及提示词路径。

命令行参数优先于环境变量，其次依次取项目 `.agy-orch/config.json`、用户 `~/.config/agy-orch/config.json`、Skill 角色默认值、后端默认值。切换后端时清除从原后端继承的模型和推理强度。提示词跟随角色，透传命令 `dispatch` 始终发送调用方原文。

默认后端为 `codex`，已完成完整端到端实测。仓库里也附带了 `claude-code`、`qodercli`、`pi`、`agy` 的实验性 JSON Profile（`skills/agy-orch/backends/`），可以用 `--backend` 或角色配置随时切换，也可以直接在 `~/.config/agy-orch/backends/<name>.json` 接入任意本机 CLI Agent。

更多参考：
- 交接包与输出 Schema：[handoff-and-schemas.md](skills/agy-orch/references/handoff-and-schemas.md)
- 分流与 2 轮裁决细则：[triage-and-disposition.md](skills/agy-orch/references/triage-and-disposition.md)
- 后端与配置参考：[backends-and-config.md](skills/agy-orch/references/backends-and-config.md)
- 完整端到端示例：[agy-orch接入配置与使用说明](docs/2026-11-25-14-37%20agy-orch接入配置与使用说明.md)

## 贡献与协议

提 PR 前请先跑通 `npm test`，详见 [CONTRIBUTING.md](CONTRIBUTING.md) 与 [SECURITY.md](SECURITY.md)。基于 [MIT License](LICENSE) 开源。
