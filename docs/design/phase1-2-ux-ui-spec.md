# agy-orch 原生 Sidecar UI 插件（Phase 1 + Phase 2）交互与 UI 设计规格书

> **版本**：v1.0 Draft  
> **适用仓库**：`agy-orch`（升级为 Antigravity 原生 UI 插件：Skill + Sidecar Web UI）  
> **覆盖范围**：
> - **Phase 1**：右侧观测与轻量控制 Skill 派出的外部 CLI Agent 会话（`review-plan` / `review-changes` / `delegate` / `dispatch`）
> - **Phase 2**：面板内直接交互的 Codex CLI Agent GUI（底层对接 `codex app-server`）
> - **Phase 3 预留**：Computer Use 开关、macOS 系统权限状态条、截图帧预览与坐标标注扩展槽位
> **配套高保真可交互原型**：[codex-pane-demo.html](./codex-pane-demo.html)  
> **现行前端工程与液态玻璃动效规范**：[frontend-interaction-and-liquid-glass-spec.md](./frontend-interaction-and-liquid-glass-spec.md)（React 19 + Vite `web-src/` 工程、液态玻璃双渲染层、失焦轻阴影与聚焦 GSAP 平滑升降规范）

---

## 1. 设计定位与 Antigravity 宿主适配总览

### 1.1 产品核心价值

`agy-orch` 升级为 Antigravity 原生 Sidecar UI 插件后，将原本散落在终端日志与 JSON 输出里的外部 Agent 协作过程，收敛为**原生嵌入式双视图工作台**：

1. **看得见（Phase 1 观测与裁决）**：当 Antigravity 主会话通过 `agy-orch` Skill 派出 Codex（或其他已配置后端）执行只读审阅、隔离 Worktree 委派或直通排查时，用户无需翻找 `~/.local/state/agy-orch/` 或等待终态返回，即可在右侧面板实时查看 JSONL 活动流、改动文件/Diff、结构化 Findings 并在界面内直接完成 `dispose` 裁决、过期复查与中止。
2. **接得住（Phase 1 → Phase 2 接管闭环）**：任意携带有效 `backend_session_id` 的 Skill 派出任务，均支持一键**「接管续聊」**（基于 `codex app-server` 的 `thread/resume`），将一次性的编排任务无缝转化为带完整上下文的交互式 Codex 会话。
3. **聊得深（Phase 2 原生 Codex GUI）**：无需切出 Antigravity 或打开外部终端，在面板内直接启动/切换 Codex 会话、调整 Model / Reasoning Effort / Sandbox / Worktree 配置、处理工具执行与文件改动审批、在运行中随时 **Steer（插话）** 或 **Interrupt（急停）**，并一键将最终结论回传到 Antigravity 主会话。

### 1.2 宿主插件清单与双入口配置（`sidecar.json`）

遵循 Antigravity Sidecar 规范（参考 `chuanban-token-analytics` 与内置 `swarm_board`），同一份零构建原生 Web UI 同时注册两个入口：

```json
{
  "command": "node",
  "args": ["main.mjs"],
  "restart_policy": "always",
  "display_name": "Codex Orch",
  "description": "实时观测与裁决 agy-orch 编排任务，并在面板内直接与 Codex CLI Agent 交互。",
  "has_web_ui": true,
  "agent_permissions": {
    "allows_user_interactions": true
  },
  "ui_config": {
    "display_name": "Codex Orch",
    "views": [
      {
        "path": "/pane",
        "entrypoint": "SIDECAR_UI_ENTRYPOINT_AUX_PANE",
        "title": "Codex"
      },
      {
        "path": "/global",
        "entrypoint": "SIDECAR_UI_ENTRYPOINT_SIDEBAR",
        "title": "Codex 工作台"
      }
    ]
  }
}
```

- `/pane`（`SIDECAR_UI_ENTRYPOINT_AUX_PANE`）：绑定当前 Antigravity 对话右侧辅栏（典型宽度 `320px–480px`），默认聚焦当前对话/当前工作区的活动任务与交互聊天。
- `/global`（`SIDECAR_UI_ENTRYPOINT_SIDEBAR`）：绑定左侧主导航栏全页工作台（典型宽度 `900px–1600px+`），提供跨工作区全局任务监控、多会话切换与三栏对比审阅体验。

### 1.3 Antigravity `window.sidecar` 宿主桥接映射

前端严格通过 `preload.js` 注入的 `window.sidecar` 与宿主交互，不在前端硬编码内部私有 IPC：

| 宿主能力 | 调用签名 | 使用场景 | 降级策略（独立浏览器打开时） |
| --- | --- | --- | --- |
| 当前对话 ID | `window.sidecar.conversationId` | Phase 1 默认按当前对话筛选；Phase 2 回传主会话目标 | 回落到 URL `?conversationId=` 或全局视图 |
| 安全请求 | `window.sidecar.fetch(url, init)` | 自动附带 `X-Sidecar-Token` 访问 Sidecar 后端 API | 回落到原生 `fetch` |
| 工作区监听 | `window.sidecar.getWorkspaceUris()` / `onWorkspaceChange(cb)` | 自动筛选当前工作区 Runs；新建 Codex 会话默认 `cwd` 绑定当前工作区 | 允许用户手工选择/输入 `cwd` |
| 回传主会话 | `window.sidecar.agent.sendMessage(msg, convId)` | 一键将 Codex 结论、改动摘要或 Findings 裁决结果发回 Antigravity 主对话 | 复制 Markdown 到剪贴板并 Toast 提示 |
| 动态 Tab 标题 | `window.sidecar.ui.setTabTitle(title)` | 实时展示待审批数、运行中任务数、阻塞 Findings 数 | 同步更新 `document.title` |
| 打开文件预览 | `window.sidecar.ui.toggleAuxPane({ tabType: 'fileView', uri })` | 点击 Finding 证据 `file:line` 或 Diff 文件路径，在宿主中打开源码 | 在面板内展开内联 Diff / 复制路径 |
| 关联评论（可选） | `window.sidecar.ui.addArtifactComment(...)` | 将单条 Finding 或代码审阅片段作为待发评论挂入主对话输入框 | 回落到 `sendMessage` 或复制 |
| 凭证刷新（预留） | `window.sidecar.auth.requestCredentialRefresh()` | 宿主认证异常时触发刷新引导 | 提示用户在终端检查 `codex login` |

### 1.4 零构建技术栈与通信传输约束

> **演进说明**：当前实际前端已升级为 `web-src/`（React 19 + Tailwind CSS v4 + 液态玻璃双渲染层 + GSAP 焦点阴影过渡）编译至 `sidecars/agy_orch_panel/web/` 运行产物；前端工程边界、动效与轮询规范以 [frontend-interaction-and-liquid-glass-spec.md](./frontend-interaction-and-liquid-glass-spec.md) 为准。

- **零构建前端**：采用原生 HTML5 + CSS3（CSS Variables、`color-mix()`、Grid/Flex）+ 原生 ES Modules，无需 Vite/Webpack/React/Tailwind 编译，插件目录即运行产物，支持热更新与离线零 CDN 加载（不强依赖 Google Fonts 外部请求，优先继承宿主 `--font-family` 与 `--editor-font-family`）。
- **兼容 `SidecarApp` 的实时同步策略**：经核查 `sidecar_sdk/index.mjs`，官方 `SidecarApp` 的 `app.api(path, handler, method)` 为标准缓冲响应模型（支持返回 JSON 或 `Response`），且远程主机访问经由宿主 per-sidecar loopback gateway 转发。因此前端实时流**不强依赖长连接 SSE**，而采用**游标增量拉取 + 自适应短/长轮询（Cursor Delta Polling / Long-Poll）**：
  - 存在运行中任务或活跃 Codex Turn 时：`300ms–500ms` 游标增量拉取（或后端支持 `waitMs=15000` 的 HTTP Long-Poll，有新事件立即返回 JSON 批次，无事件超时返回空 delta，天然穿透代理与 `SidecarApp`）。
  - 空闲态：`2500ms` 轻量 ETag 轮询（标签页隐藏 `document.hidden` 时降频至 `30s–60s`，遵循 `swarm_board` 规范）。

---

## 2. 信息架构（IA）与核心用户流程

### 2.1 双域统一信息架构

产品围绕两个并行但可无缝衔接的工作域组织：

```mermaid
flowchart TD
    Entry["Antigravity Sidecar 入口\n(/pane 右侧窄栏 | /global 左侧宽屏)"]
    Entry --> TopSwitch{"顶层工作域切换"}

    TopSwitch -->|"Phase 1"| P1["Skill 编排任务\n(agy-orch Runs)"]
    TopSwitch -->|"Phase 2"| P2["Codex 交互会话\n(codex app-server)"]

    P1 --> P1List["任务列表与筛选\nScope: 当前对话 / 当前工作区 / 全部\nCmd: review-plan / review-changes / delegate / dispatch"]
    P1List --> P1Detail["任务详情视图"]
    P1Detail --> P1Stream["实时 JSONL 事件流\n(推理/命令/文件/MCP/搜索/警告)"]
    P1Detail --> P1Findings["Findings 列表与处置\n(6种 dispose + freshness 过期校验)"]
    P1Detail --> P1Diff["Worktree 与改动文件 / Diff\n(boundary_violation 越界警示)"]
    P1Detail --> P1Act["操作: Cancel 中止 / 回传主对话"]
    P1Detail -->|"一键接管续聊\n(backend_session_id -> thread/resume)"| P2Chat

    P2 --> P2List["会话列表\n(+ 新建 / 历史恢复 / 来源标注)"]
    P2List --> P2Chat["Codex 流式对话区"]
    P2Chat --> P2Cfg["顶部精简配置条\n(目录/Worktree · Model · Effort · Sandbox · [Phase3 CU])"]
    P2Chat --> P2Timeline["消息与执行时间线\n(Markdown / 折叠推理 / 命令输出 / Diff / [Phase3 截图帧])"]
    P2Chat --> P2Approve["交互式审批卡片\n(command / fileChange / permissions / userInput)"]
    P2Chat --> P2Composer["双态输入框\n空闲: 发送 | 运行中: Steer 插话 + Interrupt 急停"]
    P2Chat --> P2SendBack["一键发回 Antigravity 主会话\n(window.sidecar.agent.sendMessage)"]
```

### 2.2 核心端到端流程

#### 流程 A：观测 Skill 派出的审阅/委派任务并完成裁决（Phase 1）
1. 用户在 Antigravity 主对话触发 `/agy-orch`（例如 `review-changes` 或 `start delegate --worktree`）。
2. 面板通过轮询感知到新的 `execution_status: "running"` Run，动态更新 Tab 标题为 `Codex · 1 运行中`，并在「Skill 编排任务」顶部置顶展示呼吸灯状态卡。
3. 用户实时观察 JSONL 事件流（命令执行、文件读取、推理阶段）；若发现方向跑偏或卡死，可点击**「中止运行」**触发 `cancel`（二次确认后按进程组 `-pgid` 清理，展示 `kill_result`）。
4. 运行结束后（`completed`），若为 `review-plan` / `review-changes`：
   - 视图自动高亮 **Findings 裁决区**，标注阻塞项计数（如 `2 项阻塞待裁决`）。
   - 若工作区代码已变动导致 `freshness_status === "stale_by_code_change"` 或 `invalid_boundary`，顶部显示琥珀色/红色警告条，提示旧结论已失效并提供「复检新鲜度」与「发回主对话请求复审」。
   - 用户可逐条展开 Finding 查看 `evidence`（`file:line` 可点击跳转）、`trigger`、`impact`、`minimal_fix`，并直接在卡片上选择 `DispositionAction`（`accept` / `minimal_fix` / `defer` / `request_evidence` / `reject_overdesign` / `dispute_false_positive`）+ 填写理由，实时持久化调用后端 `dispose`。
   - 裁决完成后可点击**「将裁决发回主对话」**，让 Antigravity 主 Agent 按裁决落地修复。

#### 流程 B：从 Skill 任务一键「接管续聊」（Phase 1 → Phase 2 桥接）
1. 在任意拥有 `backend_session_id` 且后端支持 `resume` 的 Skill Run（无论是 `completed`、`partial` 还是 `failed`/`timed_out` 后希望追问现场）详情页中，工具栏显示显著按钮**「接管续聊」**（若无 `backend_session_id` 或后端为非 Codex，则按钮置灰并附 tooltip 说明原因）。
2. 用户点击「接管续聊」：
   - 前端向后端提交 `POST /api/codex/threads/resume-from-run`，传入 `{ runId, backendSessionId, cwd: run.effective_cwd, sandbox: run.sandbox }`。
   - 后端调用 `codex app-server` 的 `thread/resume` 挂载该底层会话，并返回一个已关联 `originRun` 元数据的 Phase 2 `CodexThread`。
   - 界面平滑切换至「Codex 交互会话」并打开该线程，会话顶部渲染一张紧凑的**「接管上下文交接卡（Handoff Banner）」**，概括原任务指令（如 `review-changes · Round 1/2`）、原工作目录/Worktree、原结论/未解 Findings 数量，下方直接聚焦输入框（带预设提示占位符，如 `"继续追问 F1 的最小修复方案，或直接让 Codex 补充测试…"`）。
   - 用户发出第一条续聊消息后，Codex 在完整历史记忆上继续流式工作。

#### 流程 C：面板内直接交互、审批与运行中 Steer / Interrupt（Phase 2）
1. 用户点击「+ 新建会话」，在顶部精简配置条确认工作目录（默认继承当前 Antigravity `workspaceUris[0]`，可一键勾选 `独立 Worktree`）、Model、Reasoning Effort、Sandbox 模式。
2. 发送问题后进入流式 Turn：
   - 时间线实时追加折叠推理块（运行态带 shimmer 扫光动画，结束后自动折叠为一行耗时摘要）、命令执行块、Diff 改动块与 Markdown 回复。
   - 当 `codex app-server` 触发审批请求（`commandExecution` / `fileChange` / `permissions` / `requestUserInput`）时：
     - 时间线末尾渲染高辨识度**交互式审批卡片**，同时若用户滚离底部，顶部会出现**粘性待审批提示条（点击滚动定位）**，且 Tab 标题立刻切为最高优先级 `Codex · 1 待审批`。
     - 用户点击 **允许（Allow）** / **本会话均允许（Allow for session）** / **拒绝（Deny，可附简短替代指示）**，卡片转为紧凑已决记录行，流式输出无缝续行。
   - 在 Codex 思考或跑测试过程中，用户无需中断即可在底部输入框键入补充要求并点击**「插话（Steer）」**，触发 `turn/steer`，时间线立刻插入带角标的 `Steer` 用户指令泡；若需立即止损，点击红色/描边**「急停（Interrupt）」**按钮触发 `turn/interrupt`。
3. 对话得出关键结论或代码改动后，点击单轮底部的**「发回主对话」**或顶部操作按钮，弹出轻确认浮层（可勾选附带「核心结论」「改动文件列表」「命令验证结果」），确认后调用 `window.sidecar.agent.sendMessage` 注入 Antigravity 主会话。

---

## 3. 模块级详细交互规范

### 3.1 Phase 1：Skill 编排任务模块

#### 3.1.1 列表筛选与分组
- **范围筛选（Scope Segmented Control）**：
  - `当前对话`：优先匹配 `run.conversation_id === window.sidecar.conversationId`；若后端尚未记录 `conversation_id`（历史 CLI Run），按当前 `workspaceUris` 做弱关联提示并显示「按工作区匹配」。
  - `当前工作区`：匹配 `run.cwd` 位于当前 `workspaceUris` 下。
  - `全部`：展示 `~/.local/state/agy-orch/runs` 全量最近任务（默认分页 50 条）。
- **指令类型筛选 Chips**：`全部` / `review-changes` / `review-plan` / `delegate` / `dispatch`（可点击切换，支持显示各类型数量）。
- **任务列表项（Run Row Card）信息密度**：
  - 第 1 行：状态指示点（运行中呼吸绿点 / 阻塞待裁决琥珀点 / 完成实心绿 / 失败红 / 取消灰）+ 任务标题（取 `packet.goal` 或 `task_id`，单行省略）+ 相对时间（tabular-nums）。
  - 第 2 行：指令徽章（`review-changes`）+ 后端与模型（`codex · gpt-5.4 · high`）+ 轮次（`R1/2`）+ 关键状态胶囊（如 `2 阻塞`、`3 文件`、`已过期`、`Worktree`、`越界`）。
  - 运行中的卡片额外展示第 3 行：一行实况摘要（来自 `live_activity.summary`，带 `animate-shimmer-text` 微弱扫光 + 事件计数）。

#### 3.1.2 任务详情头部与关键状态条
- **面包屑 / 头部操作栏**：
  - 窄栏（`AUX_PANE`）：`← 任务列表` 返回按钮 + 当前任务标题/下拉快速切换器 + 右侧主动作（运行中为「中止」，已完成且可续聊为「接管续聊」主按钮 + 「发回主对话」图标按钮）。
  - 宽屏（`SIDEBAR`）：不显示返回按钮（左侧列表常驻），头部完整平铺任务标题、元信息标签组（`task_id`、`command`、`backend/model/effort`、`sandbox`、`round/max_rounds`、耗时、`worktree_path` 芯片）与完整文字动作按钮组。
- **高优先级警示横幅（条件渲染，按严重度排序）**：
  1. **越界违规（`boundary_violation === true`）**：红色描边横幅，列出 `boundary_violations[]` 路径，明确标明 `verdict_valid: false`。
  2. **结论过期（`freshness_status === "stale_by_code_change"` 或 `"invalid_boundary"`）**：琥珀色横幅，提示「工作区代码在审阅后已变更，当前审阅结论已标记为 `stale`」，附操作按钮「重新校验（check-freshness）」「发回主对话复审」。
  3. **执行异常（`failure_kind !== null`）**：展示规范化 `FailureKind`（如 `writer_lock_held`、`timed_out`、`resume_error`）与 `failure_message`，并提供查看 `stderr` 尾部折叠块。

#### 3.1.3 实时 JSONL 事件流（Live Event Stream）
精确映射 `skills/agy-orch/scripts/runtime/swarm.ts` 的 7 类事件：

| `item.type` | 图标语义 | 视觉样式 | 折叠与展开规则 |
| --- | --- | --- | --- |
| `reasoning` | 思考波纹/星点 | 低对比斜体/柔和底纹行 | 运行中单行 shimmer；完成后默认折叠，点击展开完整推理摘要 |
| `command_execution` | 终端 `>_` | 等宽命令行头 + 状态徽章（运行中 / exit 0 / exit 非 0） | 默认显示命令头与末 3 行输出；点击展开完整 stdout/stderr（限高滚动 + 一键复制） |
| `file_change` | 文件加减号 | 变更文件列表芯片（`+M` / `+A` / `-D`） | 点击单文件跳转 Diff 面板或触发 `toggleAuxPane(fileView)` |
| `mcp_tool_call` | 插件连接符 | `server/tool` 等宽标签 + 耗时 | 默认折叠参数与返回值，点击展开 JSON 预览 |
| `agent_message` | 对话气泡 | 正常前景正文 Markdown | 超过 6 行自动渐变截断并显示「展开全文」 |
| `web_search` | 搜索放大镜 | 查询词单行胶囊 | 点击展开命中来源摘要 |
| `error` | 警告三角 | 琥珀/红色描边提示行 | 始终展开，不自动折叠 |

- **Follow 自动跟随**：滚动在底部时自动吸底；用户向上回看时解除吸底并浮出右下角 `↓ 最新动态` 胶囊按钮（沿用 `swarm_board` 的 `.jump` 交互）。
- **日志截断提示**：当后端返回 `events_tail.truncated === true` 时，流顶部展示淡灰提示行「已展示最新 N 条事件（早期事件已折叠）」+「加载更早事件」按钮。

#### 3.1.4 Worktree 与改动文件 / Diff 摘要
- **Worktree 信息卡**：当 `worktree_path` 非空时展示独立 Worktree 路径（带复制按钮）、基准 Commit（`pre_fingerprint.head` 短哈希）、与主工作区隔离状态、以及建议合入/清理命令提示（只读提示或受控动作）。
- **改动文件清单**：展示 `changed_files[]`（及 `delegate` 的 `modified_files`、`tests_run`、`open_issues`），每行显示变更状态、增删行数（`+18 -4`）、越界标记（若不在 `scope.allowed_paths` 内标红），以及两个操作：
  - 点击行：展开内联 Unified Diff（经典红绿淡底行级对比，遵循宿主主题对比度）。
  - 行尾「打开」图标：调用 `window.sidecar.ui.toggleAuxPane({ tabType: 'fileView', uri })`。

#### 3.1.5 Findings 列表与处置工作流（`dispose`）
- **顶部统计与筛选条**：显示 `总计 / 阻塞 / 待裁决阻塞` 计数（来自 `FindingCounts`），提供开关「仅看阻塞项」与分类筛选（`real_defect` / `requirement_gap` / `engineering_tradeoff` / `optional_polish`）。
- **单条 Finding 卡片结构**：
  - **头行**：Finding ID（等宽 `F1`）+ 分类徽章 + `BLOCKING` 红色小标（若 `blocking` 为真且未解）+ 标题 + 右侧当前处置态徽章（未裁决显示「待裁决」，已裁决显示对应动作名及绿色/中性色标）。
  - **不足证据警示**：若 `insufficient_evidence === true`，在标题下显示琥珀色小条，列出 `missing_fields[]`，引导优先选用 `request_evidence` 或 `dispute_false_positive`。
  - **结构化四要素（紧凑键值对，默认展开阻塞项、折叠非阻塞项）**：
    - **证据 (`evidence`)** + **涉及文件 (`files[]`)**：可点击文件芯片直达源码。
    - **触发条件 (`trigger`)**
    - **影响 (`impact`)**
    - **最小修复 (`minimal_fix`)**
  - **底部内联处置条（Inline Disposition Bar）**：
    - 快捷操作组（6 项分组为「采纳类」与「驳回/搁置类」，窄栏用主按钮 + 下拉选择器防止折行拥挤，宽屏支持快捷胶囊直点）：
      - 采纳类：`accept`（采纳）、`minimal_fix`（最小修复）
      - 评估/驳回类：`reject_overdesign`（驳回过度设计）、`defer`（延后）、`request_evidence`（要求补证）、`dispute_false_positive`（误报异议）
    - 选中任意动作（尤其是驳回/异议类）后，卡片底部展开轻量单行/双行原因输入框（`reason`，及 `dispute_false_positive` 可选 `counter_evidence`），点击「保存裁决」即调用后端 `POST /api/runs/:runId/dispose`，成功后卡片即时刷新 `acceptance_status` 与剩余阻塞计数。

---

### 3.2 Phase 2：面板内 Codex Agent 交互 GUI

#### 3.2.1 会话切换与生命周期
- **会话栏**：
  - 窄栏（`AUX_PANE`）：单行会话切换下拉按钮（显示当前会话标题 + 状态点 + 模型简标）+ 右侧 `+ 新建` 按钮。
  - 宽屏（`SIDEBAR`）：左侧导航栏下半区展示「Codex 交互会话」列表，支持搜索、按时间倒序排列、区分「新建对话」与「接管自 Skill（带 `from review-changes` 微标）」、置顶正在运行或有待审批的会话。

#### 3.2.2 顶部精简配置条（Compact Config Bar）
承载与 `codex app-server` 对齐的 4 个核心运行时参数 + 1 个 Phase 3 扩展槽位：

| 配置项 | 控件形式 | 选项示例 | 变更生效规则 |
| --- | --- | --- | --- |
| 工作目录 / Worktree | 路径胶囊 + Worktree 开关 | 默认当前 `workspaceUris[0]`，可切多工作区或勾选「独立 Worktree」 | 新会话可自由切换；已有历史 Turn 后显示为只读路径徽章（防中途切目录串上下文） |
| Model | 紧凑 Select | 由 `model/list` 下发（如 `gpt-5.4`、`gpt-5.3-codex`、`o3`） | 下一 Turn 生效（透传 `turn/start`） |
| Reasoning Effort | 紧凑 Select / 分段 | `low` / `medium` / `high` / `xhigh` | 下一 Turn 生效 |
| Sandbox 模式 | 带图标 Select | `read-only`（只读锁）/ `workspace-write`（工作区可写）/ `danger-full-access`（完全访问，选定时给琥珀警戒描边） | 下一 Turn 生效；并关联审批策略（`on-request` / `untrusted` / `never`） |
| **[Phase 3 预留] Computer Use** | 条件开关芯片 | 默认隐藏（仅当 `capabilities.computerUse.enabled` 为真显示） | 开启后下挂权限状态条 |

- **窄栏自适应压缩**：在 `AUX_PANE`（`< 480px`）中，配置条默认收折为**单行 30px 胶囊条**（示例：`📁 agy-orch · gpt-5.4 · high · workspace-write ▾`），点击后向下平滑展开紧凑 2×2 配置面板，绝不长期占用宝贵的对话垂直空间。

#### 3.2.3 流式对话区与结构化消息块
- **用户消息**：右对齐或低调浅底全宽条（参考 Antigravity 原生对话风格，避免厚重彩色聊天气泡）；若是通过 **Steer** 注入的插话，左上角带微型 `Steer · 运行中插话` 胶囊标识。
- **来源交接卡（仅从 Phase 1 接管续聊时显示在顶部）**：折叠卡片展示原始 `run_id`、`command`、`freshness_status`、`verdict` 与「查看原任务详情」回跳链接。
- **Assistant 流式 Turn 结构**：一个 Turn 按时间顺序渲染以下异构块：
  1. **折叠推理块（Reasoning Block）**：
     - 进行中：`animate-shimmer-text`「思考中…」+ 实时计时 + 可点击展开观察推理增量。
     - 完成后：自动折叠为单行 `▸ 已思考 4.2s · 排查事务边界与重入锁逻辑`，点击展开全文。
  2. **命令行执行块（Command Execution Block）**：
     - 顶栏：状态图标（旋转中 / 绿勾 / 红叉）+ 等宽命令文本 + 耗时 + `exit 0` 徽章 + 复制按钮。
     - 输出体：默认显示最后 8 行（运行中自动滚底），完成后超过 6 行自动折叠并标注总行数，点击展开等宽终端视图。
  3. **文件改动块（File Diff Block）**：
     - 顶栏：变更类型标（`M` / `A` / `D`）+ 文件相对路径 + `+24 -6` 统计 + 「在宿主打开」按钮。
     - 内容体：紧凑 Unified Diff 代码块（新增行柔和绿底、删除行柔和红底、行号等宽右对齐），默认展开前 16 行，支持完整展开/折叠。
  4. **MCP 工具 / Web 搜索块**：轻量单行可展开时间线节点。
  5. **Markdown 回复正文**：支持标题、列表、表格、行内代码、带语言标签和一键复制按钮的围栏代码块、以及可点击的工作区路径引用芯片。
  6. **Turn 底部轻量动作栏**（hover 或完成后常驻显示）：`复制 Markdown`、`发回主对话（Send to Antigravity）`、`Token/耗时微标`。

#### 3.2.4 交互式审批卡片（Interactive Approval Card）
审批卡片是 Phase 2 最关键的安全边界控件，必须做到**一眼识别风险、零误操作、决策后留痕**：

- **视觉定位**：
  - 正常渲染在触发该审批的 Turn 流末尾，使用 **2px 左侧强调条（琥珀色，高危/完全权限为红色）+ `var(--card)` 抬升卡片 + 清晰圆角边框**，与普通日志块形成明显层次区分。
  - 当存在未决审批且审批卡片滚出可视区时，对话区顶部浮现**粘性审批提醒条**（`等待审批：1 项命令执行 · 点击定位`）。
- **4 类审批负载呈现规范**：
  1. `commandExecution`：高亮展示完整待执行命令（等宽多行不截断）、执行 `cwd`、沙箱/提权原因（`reason`）、以及风险提示标签（如检测含 `rm`、`git push`、提权或网络命令时给琥珀提示）。
  2. `fileChange`：展示拟修改的文件清单、增删统计及可直接审阅的预览 Diff（支持按文件折叠）。
  3. `permissions`：结构化列出请求的新增权限项（例如新增可写目录 `writable_roots`、出站网络访问、或 Phase 3 桌面控制权限），明确标注生效范围。
  4. `requestUserInput`：展示 Codex 的澄清问题正文，渲染预设选项快捷按钮（若协议提供 `options`），并内嵌单行/多行文本输入框与「提交回复」按钮。
- **操作按钮组（前 3 类审批统一布局）**：
  - 主操作（高对比）：**允许（Allow）**（`accept`）
  - 次操作（中性描边）：**本会话允许（Allow for session）**（`acceptForSession`）
  - 拒绝操作（红字幽灵/描边）：**拒绝（Deny）**（`decline`）——支持点击旁侧「附理由拒绝」展开微型单行输入框，把替代指示一并传回 Codex，避免死循环重试。
- **已决状态折叠**：用户点击后卡片立即锁定防重复提交，后端确认后平滑收缩为紧凑的 1 行审计记录（例：`✓ 已允许（本次） · npm test -- tests/checkout.test.ts · 14:22:08`），可点击再展开查看详情。

#### 3.2.5 双态底部输入框（Send / Steer / Interrupt）
- **空闲态（Idle）**：
  - 多行自适应 `<textarea>`（1–6 行自动增高），占位符：`向 Codex 提问或下达改动任务…（Enter 发送，Shift+Enter 换行）`。
  - 左下轻辅助：上下文徽章（显示当前目录/Worktree）+ Phase 3 槽位按钮（条件显示）+「回传最近结论」快捷入口。
  - 右下主按钮：发送箭头按钮（`--primary` 填充）。
- **运行态（Streaming / Running）**：
  - 输入框**保持可用**（不禁用！），边框呈现柔和脉冲/主色细框提示，占位符自动切换为：`Codex 执行中… 输入内容可实时插话（Steer），无需中断当前轮次`。
  - 右下出现**双控按钮组**：
    - **插话（Steer）**：当输入框非空时高亮可点，发送 `turn/steer` 请求，立即清空输入框并在对话流中追加 `Steer` 提示泡。
    - **急停（Interrupt）**：常驻红色微底/方框图标按钮（支持点击或提示快捷键），立即发送 `turn/interrupt`，将当前 Turn 标为 `interrupted` 并恢复空闲态。
- **键盘快捷键宿主兼容**：遵循 `preload.js` 的 `shouldForwardKeyDown` 行为——在 `<textarea>` 内正常编辑、粘贴、撤销由浏览器原生处理；宿主全局组合键（如 `Cmd/Ctrl+B`）自动透传给宿主不被拦截。

#### 3.2.6 一键发回 Antigravity 主会话（Send to Main Conversation）
- **入口**：
  1. Phase 1 任务详情页工具栏「发回主对话」（将审阅摘要 + Findings 裁决结果 + 改动文件结构化发回）。
  2. Phase 2 任意已完成 Turn 底部「发回主对话」按钮（将当前轮结论与改动文件发回）。
- **交互细节**：
  - 点击后弹出紧凑轻量预览抽屉/模态框（避免误触直接向主 Agent 发消息触发意外推理），默认预填格式化 Markdown 模板（带来源标记 `[Codex / agy-orch 回传]`、工作目录/Worktree、核心摘要、改动文件与验证结果），用户可勾选裁剪区块或微调文案，点击「发送到主对话」调用 `window.sidecar.agent.sendMessage(markdown)`，成功后顶部/底部 Toast 提示「已发送至当前 Antigravity 主对话」。

---

## 4. 双入口响应式布局规范与动态 Tab 标题

### 4.1 布局模式与断点定义

页面同时感知两个信号：**宿主入口路由**（`/pane` -> `data-entrypoint="aux_pane"`，`/global` -> `data-entrypoint="sidebar"`）与**实际视口宽度**（`ResizeObserver` / `@media`），保证即使窄栏被用户拉宽或宽屏窗口缩窄，都能自然过渡不崩坏：

| 宽度区间 | 典型场景 | 布局形态 | 导航结构 | Phase 1 详情布局 | Phase 2 对话布局 |
| --- | --- | --- | --- | --- | --- |
| `320px–479px` | `AUX_PANE` 右侧默认窄栏 | **单栏栈式（Stack）** | 顶部分段切换（`任务观测` \| `Codex 对话`）+ 列表/详情二层钻取 | 顶部紧凑元信息 + 内部 4 子页签（`动态流` \| `意见` \| `Diff` \| `概览`） | 顶部会话下拉 + 单行折叠配置胶囊 + 全高聊天流 + 底部双态输入框 |
| `480px–899px` | 拉宽的 `AUX_PANE` 或半屏 `SIDEBAR` | **宽单栏（Spacious Single）** | 同上，顶部可完整显示工作区徽章与文字按钮 | 子页签保持，但元信息网格 2 列平铺、Findings 处置按钮组展开 | 配置条默认单行完整展开，无需折叠抽屉 |
| `900px–1279px` | `SIDEBAR` 标准宽屏 | **双栏主从（Master-Detail）** | 左侧固定导航栏（`280px`）同时分组列出「Skill 任务」与「Codex 会话」+ 搜索与新建按钮 | 右主区直接展示所选 Run 详情（不再需要返回按钮），内部子页签横向铺开 | 右主区展示完整配置条 + 居中限宽流式聊天区（`max-width: 820px`） |
| `≥ 1280px` | `SIDEBAR` 宽屏工作台 | **三栏工作台（Nav + Stage + Inspector）** | 左导航栏（`272px`）+ 中主舞台（`minmax(460px, 1fr)`）+ 右上下文检查器（`340px–380px`，可一键折叠） | **中栏**实时 JSONL 流与执行摘要；**右栏**同步平铺 Findings 裁决面板 + 改动文件/Diff + Freshness 校验（免切 Tab 对照审阅） | **中栏**流式聊天 + 审批卡片 + 输入框；**右栏**会话上下文（Worktree/Git 改动、审批审计记录、来源 Run 交接卡、Phase 3 CU 检视槽） |

### 4.2 信息密度取舍矩阵（AUX_PANE vs SIDEBAR）

| UI 元素 | `AUX_PANE` 窄栏（320–480px） | `SIDEBAR` 宽屏（900px+） |
| --- | --- | --- |
| 品牌副标题与说明文案 | 隐藏，仅保留精简标题/切换器 | 左侧导航顶部显示轻量副标与连接状态 |
| 会话/任务列表 | 与详情互斥切换（或顶部快速下拉切换），把 85%+ 高度留给内容流 | 左侧常驻 272–280px 列表，支持即时切换与多任务状态总览 |
| Phase 2 配置条 | 默认收折为 1 行摘要胶囊（`目录 · Model · Effort · Sandbox ▾`），点击展开浮层 | 常驻单行完整控件条，直接切换 Model / Effort / Sandbox / Worktree |
| Phase 1 Findings 与事件流 | 通过子页签切换（`动态流` / `审阅意见` / `改动 Diff`） | 1280px+ 三栏模式左右并排展示，边看执行流边裁决 Findings |
| Finding 处置按钮组 | 主推荐按钮（`采纳`/`最小修复`）+ 更多动作下拉菜单，避免换行挤压 | 常用 4 项胶囊平铺 + 折叠次要项，一键直点 |
| Diff 行号与代码展示 | 单栏紧凑 Unified Diff，水平滚动，隐藏次要路径前缀（仅突出文件名） | 展示完整相对路径与清晰双列行号（旧/新行号） |

### 4.3 动态 Tab 标题规范（`window.sidecar.ui.setTabTitle`）

仅在 `AUX_PANE` 入口激活时（或在任一视图同步 `document.title`），前端根据全局状态按**严格优先级**计算标题，并通过 `window.sidecar.ui.setTabTitle(nextTitle)` 通知宿主（做相同值去重，防止高频 postMessage 抖动）：

| 优先级 | 触发条件 | 标题格式（中文 / 英文） | 说明 |
| --- | --- | --- | --- |
| **P0（最高）** | 存在任意未决交互审批（`pendingApprovals > 0`） | `Codex · {n} 待审批` | 最高提醒级，即使用户正在看主对话也能立刻发现 Codex 卡在审批 |
| **P1** | 存在运行中的 Skill Run 或流式中的 Codex Turn（`runningCount > 0`） | `Codex · {n} 运行中` | 实时反映后台执行活跃度 |
| **P2** | 无运行中，但当前对话/工作区存在未裁决阻塞 Findings（`unresolvedBlocking > 0`） | `Codex · {n} 阻塞待裁` | 提醒用户审阅结果有未处理的阻塞缺陷 |
| **P3** | 存在过期审阅结论（`staleCount > 0`）且当前停留在 Phase 1 | `Codex · 审阅已过期` | 提醒代码已变，需要复审 |
| **P4（默认）** | 全部空闲且无待办 | 传 `null`（恢复 `sidecar.json` 默认标题 `Codex`） | 保持宿主标签栏干净安静 |

---

## 5. 设计系统与 Antigravity 宿主深度融合

### 5.1 视觉语言原则

对齐 Antigravity 内置 `swarm_board` 与 `token_analytics` 的设计哲学：
- **克制、静谧的原生 IDE 质感**：主视觉以中性灰阶与宿主背景融为一体，不引入高饱和装饰渐变或厚重阴影；色彩仅用于**语义信号**（主交互聚焦、状态点、Diff 增删、审批警示）。
- **100% 宿主 CSS 变量继承**：所有基础表面、文字、边框、强调色均消费 `preload.js` 同步到 `:root` 的宿主变量，仅提供 standalone 浏览器打开时的安全回退值。
- **数据等宽对齐**：所有 `run_id`、文件路径、行号、耗时、增删统计（`+18 -4`）、轮次（`R1/2`）一律启用等宽字体与 `font-variant-numeric: tabular-nums`。

### 5.2 宿主 CSS 令牌映射表

| 插件内部语义变量 | 映射宿主 CSS 变量 | Light 回退值 | Dark 回退值 | 用途 |
| --- | --- | --- | --- | --- |
| `--ao-bg` | `var(--background)` | `#f7f7f8` | `#15191c` | 页面主底色 |
| `--ao-card` | `var(--card)` | `#ffffff` | `#1c2125` | 卡片、输入框、审批卡、浮层背景 |
| `--ao-muted` | `var(--muted)` | `#eff0f1` | `rgba(255,255,255,0.06)` | 次级底板、分段控件槽位、代码块底 |
| `--ao-secondary` | `var(--secondary)` | `#e6e7e9` | `rgba(255,255,255,0.09)` | Hover/次级按钮底色 |
| `--ao-fg` | `var(--foreground)` | `#1d1f21` | `#e4e8e9` | 主文本、标题 |
| `--ao-fg-2` | `var(--secondary-foreground)` | `#3d4348` | `#c5cdd2` | 正文次级文本 |
| `--ao-fg-muted` | `var(--muted-foreground)` | `#5d676f` | `#9aa0a6` | 元数据、时间戳、次要标签 |
| `--ao-fg-faint` | `var(--placeholder)` | `#9da5ab` | `#6c747c` | 占位符、禁用图标 |
| `--ao-border` | `var(--card-border, var(--border))` | `rgba(0,0,0,0.09)` | `rgba(255,255,255,0.11)` | 分割线、卡片描边 |
| `--ao-primary` | `var(--primary)` | `#007acc` | `#5ea3d8` | 主 CTA（接管续聊/发送/允许）、聚焦环 |
| `--ao-primary-fg` | `var(--primary-foreground)` | `#ffffff` | `#101417` | 主 CTA 前景文字 |
| `--ao-success` | `var(--success)` | `#2a7a4b` | `#5bb27e` | 运行呼吸灯、通过、采纳、Diff 新增 |
| `--ao-warning` | `var(--warning)` | `#b57614` | `#e09b4a` | 待审批、过期 `stale`、警告 |
| `--ao-error` | `var(--error)` | `#c9423d` | `#e06c65` | 阻塞缺陷、拒绝、越界违规、急停、Diff 删除 |
| `--ao-font` | `var(--font-family)` | `-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", sans-serif` | 同左 | 界面正文字体 |
| `--ao-mono` | `var(--editor-font-family)` | `ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace` | 同左 | 代码、终端、Diff、ID、时间戳 |

### 5.3 宿主主题自动同步规范
1. 启动时立即清理 `preload.js` 写入 `document.body.style` 的内联 `background`/`color` 回退属性，由 CSS 变量接管。
2. 监听两路变化：
   - `window.addEventListener('message')` 捕获 `event.data?.type === 'theme-change'`。
   - `MutationObserver` 监听 `document.documentElement` 的 `style` 属性变更（因 `preload.js` 直接通过 `document.documentElement.style.setProperty` 写入变量）。
3. 通过计算 `getComputedStyle` 解析后的 `--background` 相对亮度（`lum < 0.5 ? 'dark' : 'light'`），自动维护 `:root[data-theme="dark" | "light"]` 与 `color-scheme`，保证原生滚动条、`<select>` 下拉框、Diff 底色与状态语义色在明暗主题下均具高可读性。

### 5.4 间距、排版与动效规范
- **间距体系**：严格 4px 栅格（`4 / 6 / 8 / 12 / 16`），窄栏页边距 `12px`，卡片内边距 `10px 12px`，宽屏卡片内边距 `12px 14px`。
- **字号阶梯**：`10.5px`（微标/徽章）、`11.5px`（元数据/时间戳/配置项）、`12.5px`（列表标题/按钮/代码块）、`13px`（主体正文）、`14px`（页面/会话标题）。
- **圆角体系**：徽章/代码行内 `4px`、按钮/输入框 `6px`、卡片/审批卡 `8–10px`、状态胶囊 `999px`。
- **动效克制与无障碍**：
  - 仅在「运行中呼吸点 (`ping`)」「实时思考/活动摘要 (`animate-shimmer-text`)」「新审批入场微位移 (`140ms ease-out`)」处使用动画。
  - 完整支持 `@media (prefers-reduced-motion: reduce)` 关闭非必要动画；所有可交互元素配备 `:focus-visible` 焦点环（`2px solid color-mix(in srgb, var(--ao-primary) 70%, transparent)`）与完整 `aria-expanded` / `role="tablist"` / `aria-live="polite"` 语义。

### 5.5 Phase 3（Computer Use）UI 扩展槽位预留

为避免未来引入 Computer Use（桌面视觉操作与截图回传）时破坏现有布局，Phase 1–2 的 DOM 与 CSS 架构提前预留 3 个声明式扩展槽位（由后端 `/api/capabilities` 的 `computerUse.available` 控制显隐，Phase 1–2 默认不渲染）：

1. **槽位 A · 配置条扩展位（`#slot-config-cu`）**：
   - 位置：Phase 2 顶部配置条最右侧（Sandbox 选择器之后）。
   - 形态：紧凑开关胶囊 `[🖥 CU 关/开]`；开启时提示「Codex 可请求截屏与桌面键鼠操作，需经审批或授权」。
2. **槽位 B · 系统权限状态条（`#slot-permission-banner`）**：
   - 位置：配置条与流式对话区之间的粘性细条（高度 `28px`）。
   - 形态：仅当 CU 开启且检测到缺失 macOS 权限时展示：展示 `屏幕录制 (Screen Recording)` 与 `辅助功能 (Accessibility)` 两枚状态点（绿勾/琥珀缺失），附「打开系统设置」「重新检测」按钮。
3. **槽位 C · 截图帧预览与坐标标注卡片（`item.type === "computer_use_action"`）**：
   - 位置：Phase 2 流式对话时间线（以及宽屏右侧检查器的「视觉帧回放」分区）。
   - 形态：紧凑 16:10 缩略图卡片 + 底部动作胶囊（如 `click(640, 382) · Chrome`、`type("npm test")`）+ 红/主色点击十字准星叠加层；点击缩略图呼出居中灯箱查看高清原图与序列前后帧切换。

---

## 6. 给后端的前端 ViewModel 与接口需求清单

> 本节直接面向并行推进的后端架构与协议调研线程，明确前端渲染每个模块所需的精确数据结构、增量更新契约、操作接口以及对现有 `agy-orch` 状态模型的最小扩展建议。

### 6.1 对现有 `agy-orch` 存储结构的最小建议（关键对齐项）

经核查 `skills/agy-orch/scripts/runtime/types.ts` 与 `store.ts`：
1. **增加可选 `conversation_id?: string | null` 字段到 `RunRecord`（或建立 Sidecar 索引映射）**：当前 `RunRecord` 仅保存 `cwd`、`task_id`、`run_id`，不含 Antigravity 的 `conversationId`。建议 Skill 启动命令（如通过环境变量 `ANTIGRAVITY_CONVERSATION_ID` 自动读取）将其写入 `RunRecord.conversation_id`，使 Phase 1「当前对话」筛选能精确命中；历史无该字段的 Run 由后端自动按 `cwd` 命中 `workspaceUris` 做降级归属，并在 ViewModel 中标注 `matchSource: "conversation" | "workspace" | "global"`。
2. **文件 Diff 提取**：当前 `RunRecord` 仅存 `changed_files: string[]` 与 `pre_fingerprint`/`post_fingerprint`。前端 Diff 视图需要后端提供按 `runId`（基于 `effective_cwd` 或 `worktree_path` 的 `git diff`）以及按 JSONL `file_change` 事件提取的 unified diff 片段。
3. **跨阶段关联字段**：当通过「接管续聊」调用 `codex app-server` 的 `thread/resume` 时，后端在 Sidecar 轻索引中持久化 `{ threadId, originRunId, originTaskId, originCommand }`，以便 Phase 2 渲染来源交接卡、Phase 1 在对应 Run 卡片上显示「已接管 · 打开对话」反向跳转。

### 6.2 前端核心 ViewModel 定义（TypeScript 契约）

```ts
// 1. 宿主与后端能力探测（用于控制按钮可用性与 Phase 3 槽位）
export interface CapabilitiesVM {
  sidecarVersion: string;
  codexAppServer: {
    available: boolean;
    status: "ready" | "starting" | "unavailable" | "error";
    binaryPath: string | null;
    version: string | null;
    errorMessage?: string;
  };
  models: Array<{
    id: string;
    label: string;
    efforts: Array<"low" | "medium" | "high" | "xhigh">;
    isDefault?: boolean;
  }>;
  backends: Array<{
    name: string;
    displayName: string;
    available: boolean;
    canResume: boolean;
  }>;
  computerUse: {
    enabled: boolean; // Phase 1-2 固定 false，Phase 3 开启
    permissions?: {
      screenRecording: "granted" | "denied" | "unknown";
      accessibility: "granted" | "denied" | "unknown";
    };
  };
}

// 2. 全局状态摘要（用于顶部 Badge 与动态 Tab 标题 setTabTitle）
export interface GlobalBadgeSummaryVM {
  pendingApprovalsCount: number;
  runningSkillRunsCount: number;
  runningCodexTurnsCount: number;
  unresolvedBlockingFindingsCount: number;
  staleReviewsCount: number;
  cursor: string; // 单调递增版本游标 / ETag
}

// 3. Phase 1：Skill Run 列表项
export interface SkillRunListItemVM {
  runId: string;
  taskId: string;
  conversationId: string | null;
  matchSource: "conversation" | "workspace" | "global";
  command: "review-plan" | "review-changes" | "delegate" | "dispatch";
  role: string;
  backend: string;
  model: string | null;
  effort: string | null;
  sandbox: "read-only" | "workspace-write" | "danger-full-access";
  round: number;
  maxRounds: number;
  goalTitle: string; // 来自 packet.goal 或 dispatch prompt 首行
  cwd: string;
  effectiveCwd: string;
  worktreePath: string | null;
  executionStatus: "running" | "completed" | "failed" | "cancelled" | "timed_out" | "partial";
  acceptanceStatus: "pending_triage" | "approved" | "changes_requested" | "blocked" | "stale";
  freshnessStatus: "fresh" | "stale_by_code_change" | "invalid_boundary" | "not_applicable";
  boundaryViolation: boolean;
  verdictValid: boolean;
  backendSessionId: string | null;
  canTakeover: boolean; // backendSessionId != null && backend 支持 app-server resume
  linkedThreadId: string | null; // 若已被接管续聊，指向对应 Phase 2 threadId
  changedFilesCount: number;
  findingCounts?: {
    total: number;
    blocking: number;
    unresolvedBlocking: number;
  };
  liveActivity?: {
    eventCount: number;
    lastItemType: string | null;
    summary: string;
    updatedAt: string;
  } | null;
  startedAt: string;
  endedAt: string | null;
}

// 4. Phase 1：标准化 JSONL 事件节点（后端解析 raw_events_path 输出）
export interface NormalizedEventItemVM {
  seq: number;
  timestamp: string | null;
  eventType: string;
  itemType:
    | "reasoning"
    | "command_execution"
    | "file_change"
    | "mcp_tool_call"
    | "agent_message"
    | "web_search"
    | "error"
    | "system";
  status: "running" | "completed" | "failed";
  title: string;
  summary: string;
  durationMs?: number | null;
  // 按 itemType 附带的结构化载荷
  command?: { cmd: string; exitCode: number | null; outputTail: string; outputLineCount: number };
  fileChanges?: Array<{ path: string; kind: "added" | "modified" | "deleted"; additions?: number; deletions?: number }>;
  mcpCall?: { server: string; tool: string; argsPreview?: string; resultPreview?: string };
  text?: string;
}

// 5. Phase 1：Run 详情（按需加载）
export interface SkillRunDetailVM extends SkillRunListItemVM {
  failureKind: string | null;
  failureMessage: string | null;
  resumedFromSessionId: string | null;
  preFingerprint: { digest: string; head: string; isGit: boolean; computedAt: string };
  postFingerprint: { digest: string; head: string; isGit: boolean; computedAt: string } | null;
  boundaryViolations: string[];
  changedFiles: Array<{
    path: string;
    status: string; // M / A / D / ??
    additions: number | null;
    deletions: number | null;
    inScope: boolean;
    diffPreview?: string; // 可按需惰性拉取
  }>;
  parsedOutput:
    | { kind: "review"; verdict: "approve" | "changes_requested" | "blocked"; summary: string; findings: FindingItemVM[] }
    | { kind: "delegate"; status: "completed" | "blocked"; summary: string; modifiedFiles: string[]; testsRun: string[]; openIssues: string[] }
    | { kind: "dispatch"; text: string }
    | null;
  events: {
    cursor: number;
    truncated: boolean;
    totalCount: number;
    items: NormalizedEventItemVM[];
  };
  stderrTail?: { lineCount: number; lines: string[]; truncated: boolean };
}

export interface FindingItemVM {
  id: string;
  category: "requirement_gap" | "real_defect" | "engineering_tradeoff" | "optional_polish";
  blocking: boolean;
  unresolvedBlocking: boolean;
  title: string;
  evidence: string;
  trigger: string;
  impact: string;
  minimalFix: string;
  files: string[];
  insufficientEvidence?: boolean;
  missingFields?: string[];
  disposition?: {
    action: "accept" | "minimal_fix" | "defer" | "request_evidence" | "reject_overdesign" | "dispute_false_positive";
    reason?: string;
    counterEvidence?: string;
    accepted: boolean;
    blockingAfter: boolean;
    note?: string;
  } | null;
}

// 6. Phase 2：Codex 交互会话与 Turn
export interface CodexThreadSummaryVM {
  threadId: string;
  title: string;
  cwd: string;
  worktreePath: string | null;
  model: string;
  effort: "low" | "medium" | "high" | "xhigh";
  sandbox: "read-only" | "workspace-write" | "danger-full-access";
  approvalPolicy: "on-request" | "untrusted" | "never";
  status: "idle" | "running" | "waiting_approval" | "error";
  pendingApprovalsCount: number;
  originRun?: {
    runId: string;
    taskId: string;
    command: string;
    verdict?: string;
    summary?: string;
  } | null;
  updatedAt: string;
}

export interface CodexThreadDetailVM extends CodexThreadSummaryVM {
  cursor: number;
  turns: CodexTurnVM[];
  pendingApprovals: ApprovalRequestVM[];
  approvalHistory: Array<{
    approvalId: string;
    kind: ApprovalRequestVM["kind"];
    title: string;
    decision: "allow" | "allow_session" | "deny" | "answered";
    decidedAt: string;
  }>;
  touchedFiles: Array<{ path: string; status: "M" | "A" | "D"; additions: number; deletions: number }>;
}

export interface CodexTurnVM {
  turnId: string;
  role: "user" | "assistant";
  isSteer?: boolean; // 是否为运行中插话
  status: "streaming" | "completed" | "interrupted" | "failed";
  createdAt: string;
  durationMs?: number | null;
  userText?: string;
  blocks: Array<
    | { id: string; kind: "reasoning"; status: "streaming" | "done"; durationMs?: number; summary: string; fullText: string }
    | { id: string; kind: "command"; status: "running" | "done" | "failed"; command: string; cwd: string; exitCode: number | null; durationMs?: number; output: string }
    | { id: string; kind: "file_diff"; path: string; changeKind: "M" | "A" | "D"; additions: number; deletions: number; unifiedDiff: string }
    | { id: string; kind: "mcp_tool"; server: string; tool: string; status: "running" | "done" | "failed"; summary: string }
    | { id: string; kind: "markdown"; text: string }
    | { id: string; kind: "computer_use_frame"; actionLabel: string; screenshotUrl: string; coord?: { x: number; y: number } } // Phase 3 槽位
  >;
}

// 7. Phase 2：交互式审批请求
export interface ApprovalRequestVM {
  approvalId: string;
  threadId: string;
  turnId: string;
  kind: "commandExecution" | "fileChange" | "permissions" | "requestUserInput";
  status: "pending" | "resolved";
  createdAt: string;
  title: string;
  reason?: string;
  riskLevel?: "normal" | "elevated" | "high";
  // 按 kind 携带详情
  commandPayload?: { command: string; cwd: string; sandbox: string };
  fileChangePayload?: { files: Array<{ path: string; kind: "M" | "A" | "D"; additions: number; deletions: number; unifiedDiff: string }> };
  permissionsPayload?: { scopes: Array<{ key: string; label: string; detail: string }> };
  userInputPayload?: { question: string; options?: Array<{ id: string; label: string; description?: string }>; allowFreeText: boolean };
}
```

### 6.3 HTTP API 与增量同步接口清单

所有 `POST` 请求由 `window.sidecar.fetch` 自动携带 `X-Sidecar-Token`；`GET` 请求支持 `cursor` / `etag` 增量参数与可选 `waitMs` 长轮询参数（兼容 `SidecarApp` 缓冲响应与远程网关）。

#### A. 系统与全局摘要
| Method & Path | Query / Body | 返回体 | 用途与轮询策略 |
| --- | --- | --- | --- |
| `GET /api/capabilities` | — | `CapabilitiesVM` | 页面启动调用一次；后端状态变化时刷新 |
| `GET /api/summary` | `?conversationId=&workspaceUris=&sinceCursor=&waitMs=` | `GlobalBadgeSummaryVM` | 驱动顶层 Badge 与 `setTabTitle`；活跃态 1s / 空闲态 3s / 隐藏态 60s |

#### B. Phase 1：Skill 编排任务观测与控制
| Method & Path | Query / Body | 返回体 | 说明 |
| --- | --- | --- | --- |
| `GET /api/runs` | `?scope=conversation\|workspace\|all&conversationId=&workspaceUris=&command=&status=&limit=50` | `{ runs: SkillRunListItemVM[], cursor: string }` | 列表视图与增量刷新 |
| `GET /api/runs/:runId` | `?afterEventSeq=0&eventsLimit=200&includeStderr=1` | `SkillRunDetailVM` | 任务详情；运行中支持传 `afterEventSeq` 增量追加 JSONL 事件 |
| `GET /api/runs/:runId/diff` | `?file=path/to/file` | `{ file: string, unifiedDiff: string, truncated: boolean }` | 按需加载单文件 Unified Diff（避免列表载荷膨胀） |
| `POST /api/runs/:runId/dispose` | `{ decisions: FindingDispositionInput[] }` | `{ run: SkillRunDetailVM }` | 对 Findings 执行 `accept` / `minimal_fix` / `reject_overdesign` 等处置，复用 runtime `disposeRun` |
| `POST /api/runs/:runId/check-freshness` | `{}` | `{ run: SkillRunDetailVM }` | 触发工作区指纹重算，更新 `freshness_status` 与 `verdict_valid` |
| `POST /api/runs/:runId/cancel` | `{}` | `{ run: SkillRunDetailVM, killResult: { dead: boolean, escalatedToSigkill: boolean } }` | 按进程组 `-pgid` 终止运行中任务，复用 runtime `cancelRun` |

#### C. Phase 2：Codex Agent 交互 GUI（对接 `codex app-server`）
| Method & Path | Query / Body | 返回体 | 说明 |
| --- | --- | --- | --- |
| `GET /api/codex/threads` | `?workspaceUris=&limit=30` | `{ threads: CodexThreadSummaryVM[], cursor: string }` | 会话列表（合并 app-server `thread/list` 与本地接管关联索引） |
| `POST /api/codex/threads` | `{ cwd, useWorktree?, model, effort, sandbox, approvalPolicy }` | `{ thread: CodexThreadDetailVM }` | 新建会话（底层 `thread/start`，勾选 `useWorktree` 时创建隔离 worktree） |
| `POST /api/codex/threads/resume-from-run` | `{ runId }` | `{ thread: CodexThreadDetailVM }` | **一键接管续聊**：校验 `run.backend_session_id`，底层 `thread/resume` 并写入 `originRun` 交接卡 |
| `GET /api/codex/threads/:threadId` | `?afterCursor=0&waitMs=0` | `{ thread: CodexThreadDetailVM, delta?: { cursor, patches } }` | 获取会话详情与流式增量（运行中支持 `waitMs=12000` 长轮询或 `350ms` 增量拉取） |
| `POST /api/codex/threads/:threadId/turns` | `{ text, model?, effort?, sandbox?, approvalPolicy? }` | `{ turnId: string, thread: CodexThreadDetailVM }` | 空闲态发起新 Turn（底层 `turn/start`） |
| `POST /api/codex/threads/:threadId/steer` | `{ text }` | `{ ok: true, turnId: string }` | 运行中插话（底层 `turn/steer`） |
| `POST /api/codex/threads/:threadId/interrupt` | `{}` | `{ ok: true }` | 运行中急停（底层 `turn/interrupt`） |
| `POST /api/codex/threads/:threadId/approvals/:approvalId` | `{ decision: "allow"\|"allow_session"\|"deny"\|"answer", reason?, answerText?, selectedOptionId? }` | `{ ok: true, approvalHistoryItem }` | 响应 `commandExecution` / `fileChange` / `permissions` / `requestUserInput` 审批请求 |
| `POST /api/codex/threads/:threadId/export-summary` | `{ turnId?, includeDiffStats?: boolean }` | `{ markdown: string }` | 可选：由后端格式化标准回传 Markdown，供前端展示确认后调用 `window.sidecar.agent.sendMessage` |

#### D. 错误处理与降级体验规范
- **`codex app-server` 未安装或启动失败**：Phase 1（Skill 观测）完全不受影响、继续正常使用；Phase 2 页面展示清晰的原生引导空态卡片（显示缺失原因、检测路径、一键「重试连接」按钮与终端安装/登录检查命令）。
- **审批超时或断开重连**：若网络/进程瞬断导致审批 ID 失效，后端返回 `409 Conflict`（`code: "APPROVAL_EXPIRED"`），前端将卡片标为「已过期 / 已取消」并自动刷新线程最新快照。
- **并发写锁冲突**：当 Phase 1 的 `delegate` 撞写锁（`writer_lock_held`）时，在任务详情警示横幅直接展示持锁的 `run_id` 与「建议以 Worktree 模式重试」提示。

---

## 7. 验收清单与演示对照

配套的高保真单文件可交互原型 [codex-pane-demo.html](./codex-pane-demo.html) 已实现本规格书的核心交互，可直接用于评审与前端开发基准：

- [x] **双入口响应式切换**：演示顶栏支持一键切换 `AUX_PANE` 窄栏（380px 模拟框）与 `SIDEBAR` 宽屏（双栏/三栏工作台）。
- [x] **宿主主题融合**：演示顶栏支持一键切换 Antigravity `Dark` / `Light` 主题，完整验证 CSS 变量继承与对比度。
- [x] **Phase 1 完整流程**：包含 `review-changes`（含 Findings + `stale_by_code_change` 过期提醒）、运行中 `delegate`（实时模拟新增 JSONL 事件流 + 可点击「中止运行」）、`review-plan`、`dispatch`；支持按 Scope / Command 筛选、折叠/展开命令与 Diff、对 Findings 实时做 `dispose` 处置并动态更新阻塞计数与 Tab 标题。
- [x] **Phase 1 → Phase 2 一键接管续聊**：点击任意带 `backend_session_id` 的任务上的「接管续聊」，自动转入 Phase 2 交互会话并生成「接管上下文交接卡」，可直接继续发送消息。
- [x] **Phase 2 完整流程**：顶部精简配置条（窄栏折叠胶囊 / 宽屏平铺）、流式对话（折叠推理、命令输出、Unified Diff）、4 类审批卡片演示（可真实点击 `允许` / `本会话允许` / `拒绝` 并触发后续流式输出）、运行中 `Steer` 插话与 `Interrupt` 急停、一键「发回主对话」预览确认弹窗、以及可切换预览的 Phase 3 Computer Use 扩展槽位。
