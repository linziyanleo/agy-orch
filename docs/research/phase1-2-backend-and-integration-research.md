---
title: "agy-orch 原生面板与 Codex 交互后端调研"
"date created": "2026-12-10 17:23"
creator: "agy-orch 项目协作者与 Coding Agent（Codex）协作生成"
background: "为 agy-orch 增加 Antigravity 原生 Sidecar 面板。本报告核查 Skill 任务观测与控制、面板内 Codex 交互及未来 Computer Use 所需的宿主能力、协议和并发边界，供 UI 设计与实施对齐。"
references:
  - "file:///Users/fanghu/Documents/Work/agy-orch/plugin.json"
  - "file:///Users/fanghu/Documents/Work/agy-orch/skills/agy-orch/scripts/runtime/"
  - "file:///Users/fanghu/Documents/Work/agy-orch/skills/agy-orch/backends/codex.json"
  - "file:///Users/fanghu/.gemini/antigravity-insiders/lib/node_modules/sidecar_sdk/index.mjs"
  - "file:///Users/fanghu/.gemini/antigravity-insiders/lib/node_modules/sidecar_sdk/preload.js"
  - "file:///Users/fanghu/.gemini/antigravity-insiders/builtin/plugins/swarm/sidecars/swarm_board/"
  - "file:///Users/fanghu/.gemini/antigravity-insiders/builtin/skills/conversations/SKILL.md"
  - "file:///Users/fanghu/.gemini/config/plugins/chuanban-token-analytics/sidecars/token_analytics/"
  - "https://antigravity.google/docs/sidecars/"
  - "https://antigravity.google/docs/build-plugins/"
  - "https://antigravity.google/docs/hooks/"
  - "https://github.com/openai/codex/blob/rust-v0.175.0/codex-rs/app-server/README.md"
---

# agy-orch 原生面板与 Codex 交互后端调研

## 实施判断

- Phase 1 在同一个插件里保留现有 Skill，新增 Sidecar 读现有 Run、Task 和事件文件。面板控制走共享运行时。接入写操作前要补上 Run 记录的并发保护和取消后的进程确认，现有工作树写锁覆盖的是另一类资源。
- Phase 2 让一个 Sidecar 按需启动一个 Codex app-server，经 stdio 收发 RPC。GUI 继续使用有鉴权的 HTTP 增量轮询。允许从已经停止的 Codex Skill Run 显式接续，前提是同一会话库中有可读的持久化 rollout，且路径和会话所有权均通过检查。
- 本机真实二进制跑通了初始化、线程和 Turn 操作、四类服务端交互请求，以及实际 Skill dispatch 的跨入口续聊。模型端使用 loopback Responses API 夹具，以固定输出触发 Codex 的真实执行路径。真实账号、模型质量、桌面 UI、远程网关和跨机文件共享属于后续宿主验收。

证据范围为仓库 HEAD `6644d225`、macOS arm64、Node 24.22.1、Antigravity Insiders App `1.0.20261210054637`、本机 `agy` CLI `1.5.28`，以及 PATH 上 Codex 启动器所对应的官方二进制 `codex-cli 0.175.0`。ChatGPT Desktop 内嵌二进制报告 `0.176.0-alpha.10`，本报告的 wire 证据来自 0.175.0。下文用「实测」「本机源码」「建议」标明各项出处。

## Antigravity 插件与 Sidecar

### 打包、发现与启用

宿主从全局 `~/.gemini/config/sidecars/<name>/` 和记名插件的 `~/.gemini/config/plugins/<plugin>/sidecars/<name>/` 发现 Sidecar。插件 Sidecar ID 用 `<plugin>/<name>`，进程 cwd 是 Sidecar 自己的目录。现有 Skill 路径及包内资产可以共存。

```text
agy-orch/
  plugin.json
  assets/
  skills/agy-orch/SKILL.md
  skills/agy-orch/{scripts,backends,schemas,config}/
  sidecars/agy_orch_panel/
    sidecar.json
    main.mjs
    web/
```

在临时 HOME 实测本地目录安装。带一个 Skill 和一个 Sidecar 的夹具经 `agy plugin validate <目录> --json` 报出 `skills: 1, sidecars: 1`。执行 `agy plugin install <目录>` 后，安装位置是临时 HOME 下的 `.gemini/config/plugins/<manifest.name>`，其中已复制两个组件和入口文件，安装摘要只显示 Skill。再把另一份插件根目录 symlink 到同一插件目录，`agy plugin list --json` 列出了复制版和链接版，两者的 Skill 均可见。这证明 CLI 接受整体插件链接和打包文件，桌面加载链接版面板仍需在真实宿主验收。仓库 README 的 `config/skills/agy-orch` 单 Skill 链接只适用于 Skill。开发安装整包时应避免同名 Skill 被两处发现。 [Antigravity 插件开发](https://antigravity.google/docs/build-plugins/) · [仓库安装说明](/Users/fanghu/Documents/Work/agy-orch/README.md:54)

建议清单如下。第一个版本可先发布 `/pane`，`/global` 复用同一套静态资产并让用户选择项目。以下字段组合经 CLI 校验，宿主布局语义来自本机样例。

```json
{
  "command": "node",
  "args": ["main.mjs"],
  "restart_policy": "always",
  "display_name": "agy-orch",
  "has_web_ui": true,
  "agent_permissions": {"allows_user_interactions": false},
  "ui_config": {
    "display_name": "agy-orch",
    "views": [
      {"path": "/pane", "entrypoint": "SIDECAR_UI_ENTRYPOINT_AUX_PANE", "title": "agy-orch"},
      {"path": "/global", "entrypoint": "SIDECAR_UI_ENTRYPOINT_SIDEBAR", "title": "agy-orch"}
    ]
  }
}
```

- `command` 与 `builtin` 互斥，`args` 逐项传递。生产建议解析宿主受信任 PATH 上的 Node 24 与 Codex 绝对路径，探测版本后再启动。GUI PATH 可能和交互 shell 不同。 `env` 是传给 Sidecar 的环境变量映射。Swarm 使用 `${flag:...}` 引用自己的宿主开关，第三方插件应只依赖已验证的环境值。需要状态目录覆盖时，由用户配置绝对路径并让 Skill 与 Sidecar 使用同一个 `AGY_ORCH_STATE_DIR`。
- `has_web_ui` 标记 Web UI。Token Analytics 为 `/pane` 注册 AUX_PANE，为 `/global` 注册 SIDEBAR，返回同一个页面。Swarm 只有 AUX_PANE。视图 URL 仅负责入口，授权由服务端计算。
- 两个本机样例都设置 `allows_user_interactions: false`。这是宿主为 Sidecar 启动的 Agent 使用的权限字段。官方文档还列出自动化 Agent 的 `workspace_uris` 和 `access_grants`。这些字段无法约束 Node 子进程或 Codex 的工具审批，后两者需独立设置。
- `restart_policy` 可取 `always`、`on-failure`、`never`，默认 `always`。Token Analytics 每 3 秒比较三个后端文件的 mtime/size，文件都存在且稳定至少 250 ms 后 `exit(0)`，由宿主拉起新代码。Phase 1 可复用稳定窗口；Phase 2 若存在活跃 Turn 或审批要先停止接收新写入并清理子进程，不能在检测到源码变化时直接退出。记录宿主的重启和应用自己的子进程重启是两个动作。
- 官方启用入口为 `~/.gemini/config/config.json` 的 `sidecars["agy-orch/agy_orch_panel"].enabled: true`，可选 `projectId`。本机两个样例则表现为对应 `plugins[plugin].enabled: true`，`sidecars[plugin/name]` 有 `projectId`、`schemaVersion`、`resolvedPermissions`，未显式存储 `enabled`。建议从 Customizations 启用整包和对应面板，再读回有效配置和运行日志，勿从 CLI 列表的 `enabled` 推断桌面 Sidecar 正在运行。宿主提供 `ANTIGRAVITY_EXECUTABLE_DATA_DIR` 用于 Sidecar 私有持久化。现有 Run 状态仍在 agy-orch 自己的状态目录。

来源。 [Sidecar 配置与运行目录](https://antigravity.google/docs/sidecars/) · [Swarm 清单](/Users/fanghu/.gemini/antigravity-insiders/builtin/plugins/swarm/sidecars/swarm_board/sidecar.json) · [Token Analytics 清单](/Users/fanghu/.gemini/config/plugins/chuanban-token-analytics/sidecars/token_analytics/sidecar.json) · [Token Analytics 启动代码](/Users/fanghu/.gemini/config/plugins/chuanban-token-analytics/sidecars/token_analytics/main.mjs:89)

### HTTP、宿主代理与 standalone

- 本机 `SidecarApp` 要求 `ANTIGRAVITY_LS_ADDRESS`、`ANTIGRAVITY_CSRF_TOKEN`、`ANTIGRAVITY_SIDECAR_WEB_PORT`，从 `ANTIGRAVITY_SIDECAR_UI_TOKEN` 取 UI Token，只绑 `127.0.0.1`。路由按精确 path 和 method 注册，handler 拿到合并的 query/JSON 对象。SDK 先累积 body，再 `await handler`，最后一次 `res.end`。支持有限的 header、状态码和 Buffer 响应。该入口没有原生 SSE flush、WebSocket upgrade、动态路径匹配或通用请求 header 参数。Codex 自己另有传输选项，这里使用 stdio。
- 本机 SDK 实测有 Token 时，无 Token 的 POST 返回 401，正确 header 或 URL query 的 POST 返回 200。无 Token 的 GET 仍返回 200，附带 `If-None-Match` 也不会自动返回 304。SDK 的 Token 缺失时校验放行。由 agy-orch 加一层请求级授权，所有业务 GET 和写入都要求 `X-Sidecar-Token`，拒绝使用 query Token 作为 API 鉴权。页面、preload 和白名单静态资产只返回无私有数据的壳。
- 建议用小型 Node HTTP 适配器实现这层边界。读取宿主安装的 SDK preload，保留同源路径和桥接契约，由同一个 listener 处理鉴权、限流、动态路由和有界 body。独立验证 host 注入与代理转发后再开放写入。使用原版 `SidecarApp` 做宿主发现验证或静态原型时，业务数据可临时走由 SDK 校验的固定 POST 且启动时强制 Token 存在。直接复用 stock GET 或默认 Agent API 路由无法落实本文的 REST 授权约束。
- preload 优先读取宿主 bootstrap 全局对象，兼容 query 里的旧值，`window.sidecar.fetch()` 注入 `X-Sidecar-Token`。使用同源相对 URL，避免前端自行访问 `localhost:<port>`。SDK 注释说明远程请求经宿主每个 Sidecar 的认证网关转发到执行主机的 loopback。preload 在 remote 时延迟查询 project 元数据。前后端都需验证网关能传请求头和 Buffer，测试切换会话、gateway 401/重连、可见态轮询、多个标签页；网络入口无需额外暴露端口。若 Skill 与 Sidecar 在不同主机或用户下，`getWorkspaceUris` 不会同步 Run 文件或 Codex 会话。
- Token Analytics 的 `--standalone --port 0` 用独立 Node HTTP listener，`/pane`、`/global`、`/preload.js` 和 `/api/health` 在隔离 HOME 实测均返回 200。它用空 preload 代替宿主桥。agy-orch 的 standalone 建议复用业务路由，默认读取测试夹具，mock 宿主与回推接口。显式提供临时 Token，环回监听；是否开启真实 Codex 和真实状态目录由开发参数决定。独立模式只能证明页面与本地后端，宿主发现、Native View 和远程代理需单测。

来源。 [SDK 服务端](/Users/fanghu/.gemini/antigravity-insiders/lib/node_modules/sidecar_sdk/index.mjs:121) · [SDK 浏览器桥](/Users/fanghu/.gemini/antigravity-insiders/lib/node_modules/sidecar_sdk/preload.js:627) · [Token Analytics standalone](/Users/fanghu/.gemini/config/plugins/chuanban-token-analytics/sidecars/token_analytics/main.mjs:143)

### 从 Swarm Board 复用的方法

Swarm 把 roster、消息、transcript、视图数据和当前成员带入 SHA-256 短 ETag。前端用 `etag`、`since`、`known`、`rosterKey` 拉取。ETag 命中返回 `200 + unchanged:true`。前缀长度和序号匹配、roster 世代一致、追加尾部没有控制消息时才返回 delta，否则回到快照。普通轮询设置 `omitRaw=1`，Raw 和历史页按需读。一轮请求在途时不发下一轮，当前本机配置为活跃 1.5 秒、远端 5 秒、空闲至少 3 秒，隐藏状态降频或停止。

`board_cache.mjs` 用 mtime、size、inode 做快路径。追加时打开文件再 fstat，对照开头、上次换行位置前的字节和上次未换行的余量，之后只读追加区间。截断、替换或前缀变化时重新构建、换 epoch。缓存设 LRU，较长 transcript 从 EOF 有界加载。Board 还校验 ID 形状和真实路径根目录，歧义 ID 单独处理。图片需出现在当前看板允许的清单中，且位于真实 brain 根目录内，限制文件类型和大小。该路径属于只读投影。agy-orch 沿用有界增量读取和 epoch，换成自己的资源 ID、授权根和缓存容量。 [Swarm 路由](/Users/fanghu/.gemini/antigravity-insiders/builtin/plugins/swarm/sidecars/swarm_board/main.mjs:1718) · [Swarm 缓存](/Users/fanghu/.gemini/antigravity-insiders/builtin/plugins/swarm/sidecars/swarm_board/board_cache.mjs:75) · [Swarm 轮询](/Users/fanghu/.gemini/antigravity-insiders/builtin/plugins/swarm/sidecars/swarm_board/app.js:433) · [Swarm 图片路径](/Users/fanghu/.gemini/antigravity-insiders/builtin/plugins/swarm/sidecars/swarm_board/main.mjs:1666)

## Phase 1 · Skill 任务

### 现有数据和归属链路

`paths.ts` 把 Run、Task、工作树和写锁放在 `AGY_ORCH_STATE_DIR`，缺省是 `~/.local/state/agy-orch`。Run 和 Task JSON 用临时文件加 rename 更新，首次 Task 用 hard link 排他创建。Task 连接多轮 Run，持有 `latest_run_id` 和后端会话 ID。Run 持有请求目录 `cwd`、实际执行目录 `effective_cwd`、可选工作树、执行状态、验收状态、freshness、进程标识和输出路径。当前没有 Antigravity 会话 ID。Codex profile 用 `exec --json --skip-git-repo-check`；`backend-runner.ts` 监控 `thread.started.thread_id` 并从 stdout 写 raw 日志，`runner.ts` 将捕获的 ID 写进 Run/Task。结构化任务与 raw dispatch 仍由现有 role、profile 和 schema 规则决定。 [Run/Task 类型](/Users/fanghu/Documents/Work/agy-orch/skills/agy-orch/scripts/runtime/types.ts:242) · [状态路径](/Users/fanghu/Documents/Work/agy-orch/skills/agy-orch/scripts/runtime/paths.ts:32) · [记录写入](/Users/fanghu/Documents/Work/agy-orch/skills/agy-orch/scripts/runtime/store.ts:8) · [Codex profile](/Users/fanghu/Documents/Work/agy-orch/skills/agy-orch/backends/codex.json)

- 本机内置 `conversations` Skill 明确说明 Agent 执行 shell 命令拿到 `ANTIGRAVITY_CONVERSATION_ID`，项目会话还有 `ANTIGRAVITY_PROJECT_ID`，`ANTIGRAVITY_LS_ADDRESS` 与 `ANTIGRAVITY_CSRF_TOKEN` 用于本机 ConversationService。该证据来自当前宿主附带契约，本次未向活跃 Antigravity 对话投递探针。普通 zsh、非 Agent 终端、SSH 或旧宿主仍应容许变量缺失。官方 hook 的 stdin 另有 `conversationId`、`workspacePaths`、`transcriptPath`、`cwd`，属于 hook 进程的输入。Phase 1 无需增加通用 hook。宿主试点只需在真实 Agent `run_command` 输出预定义变量的存在与否，再比较一次 Run ID、记录的归属和面板会话，不输出地址或 Token。
- 在 Skill 分发入口统一取显式 `--conversation-id` 或 `ANTIGRAVITY_CONVERSATION_ID`，两者存在且矛盾时拒绝。校验长度与宿主支持的 ID 形状，第一版接受宿主 UUID，若要接入 Swarm 的复合 ID 先单列版本与样本。将可选 `conversation_id?: string | null`、`conversation_id_source?: "host_env" | "explicit"`、宿主可空 `project_id` 一起存入新 Run，保留 provenance 方便检查。旧记录读取时视为未知。采集应发生在父进程 `prepareRun` 保存初始 Run 时，后台 worker 只读取已存归属；resume/steer 默认继承原归属，跨会话接续先显式选定来源，不覆盖旧记录。Task 面板从可见 Run 聚合，不能拿 Task 最新 Run 的归属反写整条历史。凭据字段不落盘或回传。
- `window.sidecar.conversationId` 来自本次页面 bootstrap。`getWorkspaceUris()` 等待宿主首个 workspace 消息，返回当前项目的所有根；原生外部页面返回空数组。用 `onWorkspaceChange` 订阅，先撤销旧请求、丢弃旧游标、重取当前快照。初次消息迟到显示「等待工作区」，不展开全部历史。
- 归属算法先验证服务端 scope。当前会话有 ID 时，已写入相同 ID 的 Run 优先显示；已绑定其他会话的 Run 留在其原会话。缺失 ID 时，使用该宿主上 `file:` URI 的 `fileURLToPath` + realpath，逐个与 `run.cwd` 比较，再用 `effective_cwd` 匹配实际打开的工作树。目录包含用 `relative(root, target)` 判断边界，拒绝 `..` 或绝对结果。候选先取目录精确匹配，再取最深包含根；同一 Run 两端出现不同归属时以项目的原始 `cwd` 为主，同时保留实际执行根。孤立工作树路径在状态目录下时，只有经记录验证的工作树可借 `cwd` 与工程的关系归属。非同主机 URI、无可用根或多个同项目会话只能产生「未关联」或「同工作区」候选，禁止自动绑定或回推。工作区相同说明路径相关，不能证明历史 Run 由当前会话派出。

来源。 [本机 conversations Skill](/Users/fanghu/.gemini/antigravity-insiders/builtin/skills/conversations/SKILL.md:25) · [Antigravity Hook 输入契约](https://antigravity.google/docs/hooks/) · [Sidecar workspace 桥](/Users/fanghu/.gemini/antigravity-insiders/lib/node_modules/sidecar_sdk/preload.js:681) · [Run 准备与存档](/Users/fanghu/Documents/Work/agy-orch/skills/agy-orch/scripts/runtime/runner.ts:272)

### 状态读取与事件增量

- 枚举合法的 Run / Task 主记录，跳过 `.last.json`、`.worker.json`、`.packet.json`、临时文件与软链。用路径和 `dev, ino, mtimeNs, size` 缓存解析结果，对照 ID 和基本字段。原子 rename 引发 inode 变化，解析失败记录健康告警并保留有标识的上次有效快照。目录 watch 只标记 dirty，兜底周期重扫修复漏通知。所有前端共用一次扫描和尾读，索引按 Run ID、Task ID、归属及时间维护。列表直接复用 disclosure 的计算与限额思路，投影剔除原始 prompt、路径、PID、PGID，详情另外按需授权。现有 CLI `status/result` 会在部分终态检查并写回 freshness，轮询使用只读投影。
- 以 `run_id` 和明确的文件后缀从受信任根构造事件路径，与记录的 `raw_events_path` 交叉检查。用 `O_NOFOLLOW`（平台可用时）打开，检查同一文件描述符的真实边界、常规文件类型和大小。每个活跃或订阅中的日志保留 `dev/ino`、mtime、size、已扫描偏移、最后完整换行偏移、有限的首尾校验字节和未完成行 Buffer。校验后按字节追加读取，直到 LF 才解码 UTF-8 和解析 JSON。半行留到下轮，单行过大时跳到下一 LF 并记一条截断提示。读到快照大小后若文件继续增长，下轮再读。缺失、替换、截断重建和同大小改写要区分，重建时发 Run 级 reset。
- 正常增量只读新增区域；若旧大文件冷启动，仅从末尾有界读取最近完整事件。独立按页向前读历史，带 generation 与 offset 锚点。若增长或历史超出内存预算，不阻塞轮询，返回 `hasMore` 或 `truncated`。终态 EOF 无 LF 时，仅在写入已停止且该行可解析时作为最终行处理。无有效日志或格式未知仍显示 Run 级状态。
- 适配器按 profile 的 `output_protocol` 工作。Codex 映射 `thread.started`、`turn.*`、`item.*` 与错误为 timeline，命令和大段输出限长。Claude Code、Antigravity、Pi 和 Qoder 按各自 profile 解析，generic JSONL 与纯文本保留有界摘要，未知事件不会把整轮标成失败。现有 `inspectRunActivity` 从末尾最多 64 KiB 取近况，`readEventsTail` 和 `readStderrTail` 提供有界详情代码参考。runner 按 stdout chunk 写原始文件，轮询命中写入过程中时可能读到半行。Reader 的正常吞吐由每轮实际新增字节决定。

来源。 [Backend 输出采集](/Users/fanghu/Documents/Work/agy-orch/skills/agy-orch/scripts/runtime/backend-runner.ts:267) · [现有活动摘要](/Users/fanghu/Documents/Work/agy-orch/skills/agy-orch/scripts/runtime/swarm.ts:83) · [披露与 tail](/Users/fanghu/Documents/Work/agy-orch/skills/agy-orch/scripts/runtime/disclosure.ts:99) · [CLI freshness 保存](/Users/fanghu/Documents/Work/agy-orch/skills/agy-orch/scripts/runtime/cli.ts:569)

### 写入、停止与回推

- `cancel` 定位固定 `run_id`。现有 `cancelRun` 先标记 cancelled，再对后端 `-pgid` 发 TERM，等待 2 秒后必要时发 KILL，再查存活；单独清理 worker 进程组。执行从磁盘或事件头补会话 ID，重算 fingerprint，并释放同一 run_id 的写锁。现有实现可能在 killResult.dead 为 false 时仍写结束并释放锁，也可能在正常完成与取消交错时出现两次 load/save 争用。进 UI 前需证明同时取消、刚启动取消和执行完毕边界的一致性，保留「清理中」和「未确认停止」两种 UI 结果，只有确认后端和 worker 组都退出才允许 Phase 2 接管或相关写入。
- `dispose` 是审查 finding 的裁决，使用现有校验与处置逻辑。请求绑定 `run_id`、finding IDs 及预期 revision。仅对符合结果类型、状态和 freshness 的记录计算、保存裁决。 `check-freshness` 对终结的审查重算 workspace fingerprint，复用现有边界与 freshness 逻辑；对 running 返回当前信息。时间较长的 fingerprint 在 CLI 子进程或 worker 运行，避免阻塞轮询。
- 现有 `lock.ts` 对每个 canonical `effective_cwd` 提供写者排他，通过 hard link、PID/PGID、inode 与 owner run_id 保护锁文件，`.guard` 只串行化锁文件操作。Run/Task 的原子 rename 没有保护跨进程读改写。建议为同一 Run 的取消开始、PID/session 更新、finalize、dispose/freshness 提交增加共享记录事务，Task 的 latest/session 更新也按对象串行。昂贵操作在短锁外执行，提交前按 revision/操作状态复核。进程组信号仅发送给可信 spawn 的已校验正整数 PGID，核对进程身份和启动时刻，排除 Sidecar 自己；`ESRCH`、`EPERM`、已回收、身份不明各自报告。旧记录无法证实进程身份时禁用面板取消，提供状态和实际错误。CLI 与面板共用入口，面板内 JS mutex 只能避免 UI 自己的重复提交。
- 复用 `swarm.ts`、disclosure 或 `swarm-post --raw` 的有限摘要生成逻辑，提供可编辑预览。用户确认后通过 `window.sidecar.agent.sendMessage(message, convId)` 对明确的当前会话发送，一次点击对应一次投递。preload 会解析 project 并调用 `POST /_sidecar/send-message`。SDK 通过注入的 `ANTIGRAVITY_AGENTAPI_EXE agentapi send-message ...` 或 PATH shim 执行，SDK 默认实现使用同步 exec。生产建议用异步 `execFile`、独立超时和受限环境，按绑定上下文检查目标，复核返回 JSON 中的业务错误。接收不明时保留预览和「投递待确认」，不要重发。工作区推断不足以指定目标。

来源。 [取消流程](/Users/fanghu/Documents/Work/agy-orch/skills/agy-orch/scripts/runtime/runner.ts:977) · [裁决流程](/Users/fanghu/Documents/Work/agy-orch/skills/agy-orch/scripts/runtime/runner.ts:1182) · [进程组及写锁](/Users/fanghu/Documents/Work/agy-orch/skills/agy-orch/scripts/runtime/lock.ts:32) · [Agent API 默认路由](/Users/fanghu/.gemini/antigravity-insiders/lib/node_modules/sidecar_sdk/index.mjs:122) · [preload 消息发送](/Users/fanghu/.gemini/antigravity-insiders/lib/node_modules/sidecar_sdk/preload.js:720)

## Phase 2 · Codex app-server

### 协议实测方法

直接运行解析得到的 `0.175.0` 二进制。在临时 HOME、CODEX_HOME、AGY_ORCH_STATE_DIR 与工作目录下分别执行以下命令。生成器输出了稳定版与带实验字段两组绑定。带 `--experimental` 的生成结果分别有 983 份 TS 文件和 488 份 schema 文件。用户常用的 `codex` 路径是依赖真实 HOME 的启动器，隔离探针用同版本已安装二进制，避免读取该启动器的用户目录。模型端是 Python 标准库实现的 loopback Responses SSE 夹具，使用占位 API key，配置文件只存在于临时 CODEX_HOME。探针记录 stdin、stdout 和模型端输入，单独消费 stderr。

```sh
codex app-server generate-ts --experimental --out "$scratch/ts"
codex app-server generate-json-schema --experimental --out "$scratch/schemas"
codex app-server --listen stdio://
```

每行一个 UTF-8 JSON 对象，帧无 `"jsonrpc":"2.0"`。请求 `{id,method,params}`，成功 `{id,result}`，失败 `{id,error:{code,message,data?}}`，通知 `{method,params,emittedAtMs?}`。App-server 发给客户端的请求同样有 `id+method`。接收方要先按有无 method 和 id 分型，不能把服务端请求当客户端 RPC 回执。两个方向的 ID 空间独立。文内帧用 `T`、`U`、`I`、`R`、`C` 分别代替 threadId、turnId、itemId、请求 ID 对应语境和临时目录，时间戳也已缩写。响应有大对象时用实际生成类型说明完整结构，再给观察到的字段或代表性帧。

### 握手、线程与 Turn

```jsonl
{"id":1,"method":"initialize","params":{"clientInfo":{"name":"agy_orch_probe","title":"AGY Orch Probe","version":"0.0.1"},"capabilities":{"experimentalApi":true}}}
{"id":1,"result":{"userAgent":"agy_orch_probe/0.175.0 (Mac OS 27.2.1; arm64) unknown (agy_orch_probe; 0.0.1)","codexHome":"/private/tmp/C/codex","platformFamily":"unix","platformOs":"macos"}}
{"method":"initialized"}
{"id":2,"method":"thread/start","params":{"cwd":"/private/tmp/C/ws","sandbox":"read-only","approvalPolicy":"never"}}
{"id":3,"method":"thread/list","params":{"cwd":"/private/tmp/C/ws","limit":3}}
{"id":4,"method":"thread/read","params":{"threadId":"T","includeTurns":true}}
{"id":5,"method":"turn/start","params":{"threadId":"T","input":[{"type":"text","text":"AGY protocol fixture one","text_elements":[]}]}}
{"id":5,"result":{"turn":{"id":"U","rootTurnId":"U","items":[],"itemsView":"notLoaded","status":"inProgress","error":null,"startedAt":null,"completedAt":null,"durationMs":null}}}
{"id":6,"method":"turn/steer","params":{"threadId":"T","expectedTurnId":"U","input":[{"type":"text","text":"AGY steering fixture","text_elements":[]}]}}
{"id":6,"result":{"turnId":"U"}}
{"id":7,"method":"turn/interrupt","params":{"threadId":"T","turnId":"U"}}
{"id":7,"result":{}}
```

- `initialize` 回执提供规范化 `codexHome` 和平台。收到回执后发 `initialized` 通知。实测提前发 `thread/list` 得 `-32600 Not initialized`。`experimentalApi` 应与本客户端实现的实验能力一起启用。生成 bindings 中能力还有 `optOutNotificationMethods` 等，本次只发送 `experimentalApi`。
- `thread/start` 的 `ThreadStartResponse` 包含 `thread, model, modelProvider, serviceTier, disabledPluginIds, cwd, runtimeWorkspaceRoots, instructionSources, approvalPolicy, approvalsReviewer, sandbox, activePermissionProfile, reasoningEffort, multiAgentMode`。实测返回 `thread.id` 和持久化路径，`sandbox:{type:"readOnly",networkAccess:false}`。线程未开始首轮时不要假设路径已可读。实测 `thread/read(includeTurns:true)` 在新线程无 Turn 时返回 `-32601 list_turns is not supported yet`，同一状态下 `includeTurns:false` 可读取元数据；第一轮完成后 `includeTurns:true` 返回 `userMessage` 与 `agentMessage`。
- `thread/list` 回 `{data:Thread[],readStates,nextCursor,backwardsCursor}`，用服务端返回的 cursor 翻页。在同一 fixture 中无过滤调用没列出 `exec` 会话，传 `sourceKinds:["exec"]` 即能找到。新 app-server 线程在本次回执中 `source:"vscode"`，因此不能凭 source 名称断言某个 GUI 创建或拥有该会话。 `thread/read` 回 `{thread,readState}`，已完成 Turn 用 `thread.turns[].items`。长历史用 `thread/turns/list({threadId,limit,itemsView:"full",cursor?})`。实测首个用户消息前返回 `-32600` 并说明 thread 尚未 materialize，完成首轮后返回 `{data,nextCursor,backwardsCursor}` 和完整 items。GUI 可用此方法和独立的 item 详情限制返回体。
- `turn/start` 回执中的 `inProgress` 表示已接收。运行状态由通知推动。 `turn/steer` 以 `expectedTurnId` 防止指到已替换的回合；验证错误 ID 返回 `-32600` 并指出当前活动 ID。正确 steering 返回同一个 Turn ID，模拟模型第 2 次请求看到原提示与新输入。 `turn/interrupt` 在 HTTP 夹具进入等待和持有审批时分别验证了 `{}` 和终态 `interrupted`。pending 审批中传错 `turnId` 返回 `-32600 expected active turn id … but found …`。另一次紧接 `turn/start` 发送 interrupt 遇到 `no active turn to interrupt`，该 Turn 随后正常完成。GUI 应等待活跃通知、处理这一竞态并读回终态，不能仅凭 ACK 释放 lease。

代表性 `ServerNotification` 如下，响应可和通知交错。活跃状态及完成事件按 `threadId/turnId` 收敛。 `item/started`、`item/completed` 用 `params.item`（带 `type` 与 `id`）、`threadId`、`turnId`，完成项还可带 `contentTokenCount` 和 `completedAtMs`。命令输出、文件变更进度、计划、diff、usage 各有独立通知，首版只投影需要的事件。需要时以本版本的 `ServerNotification.ts` 判别，保留未知 method 的计数。

```jsonl
{"method":"thread/status/changed","params":{"threadId":"T","status":{"type":"active","activeFlags":["waitingOnApproval"]}},"emittedAtMs":123}
{"method":"turn/started","params":{"threadId":"T","turn":{"id":"U","rootTurnId":"U","items":[],"itemsView":"notLoaded","status":"inProgress","error":null,"startedAt":123,"completedAt":null,"durationMs":null}},"emittedAtMs":123000}
{"method":"item/agentMessage/delta","params":{"threadId":"T","turnId":"U","itemId":"I","delta":"fixture:resumed"},"emittedAtMs":123001}
{"method":"item/completed","params":{"item":{"type":"agentMessage","moderation":null,"id":"I","text":"fixture:resumed","phase":null,"memoryCitation":null,"delivery":null,"questions":null,"startedAtMs":123001,"completedAtMs":123001},"threadId":"T","turnId":"U","contentTokenCount":null,"completedAtMs":123001},"emittedAtMs":123002}
{"method":"turn/completed","params":{"threadId":"T","turn":{"id":"U","rootTurnId":"U","items":[],"itemsView":"notLoaded","status":"interrupted","error":null,"startedAt":123,"completedAt":123,"durationMs":94}},"emittedAtMs":123094}
```

`thread/started` 的 params 为 `{thread}`。 `turn/completed` 的 `status` 也可为 `completed` 或 `failed`，`items` 在实测中可能含摘要项。收敛时按 itemId 合并，最终项覆盖对应文本增量，不能把快照当作新的 delta。 `startedAt`、`completedAt` 为秒，`*Ms` 为毫秒。后端以自有序号排序和去重，时间只用于展示。

### 服务端审批请求

以下均观察到真实 app-server 发帧以及客户端回执。单条场景使用各自的 requestId。 `ServerRequest` 的四个方法也存在于同版本未带 `--experimental` 的生成结果。schema 中存在表示可解析，工具是否开启仍受模型工具配置、审批策略和运行时 feature 约束。

```jsonl
{"method":"item/commandExecution/requestApproval","id":0,"params":{"kind":"command","threadId":"T","turnId":"U","itemId":"I","startedAtMs":123,"environmentId":"local","reason":"Fixture confirmation for harmless printf","command":"/bin/zsh -lc 'printf agy_fixture'","cwd":"/private/tmp/C/ws","commandActions":[{"type":"unknown","command":"printf agy_fixture"}],"proposedExecpolicyAmendment":["printf","agy_fixture"],"availableDecisions":["accept",{"acceptWithExecpolicyAmendment":{"execpolicy_amendment":["printf","agy_fixture"]}},"cancel"]}}
{"id":0,"result":{"decision":"cancel"}}
{"method":"item/fileChange/requestApproval","id":0,"params":{"threadId":"T","turnId":"U","itemId":"I","startedAtMs":123,"reason":null,"grantRoot":null}}
{"id":0,"result":{"decision":"cancel"}}
{"method":"item/permissions/requestApproval","id":1,"params":{"threadId":"T","turnId":"U","itemId":"I","environmentId":"local","startedAtMs":123,"cwd":"/private/tmp/C/ws","reason":"Fixture permission","permissions":{"network":null,"fileSystem":{"read":null,"write":["/private/tmp/C/ws"],"entries":[{"path":{"type":"path","path":"/private/tmp/C/ws"},"access":"write"}]}}}}
{"id":1,"result":{"permissions":{},"scope":"turn"}}
{"method":"item/tool/requestUserInput","id":1,"params":{"threadId":"T","turnId":"U","itemId":"I","questions":[{"id":"choice","header":"Fixture","question":"Select a fixture option","isOther":true,"isSecret":false,"options":[{"label":"One","description":"First"},{"label":"Two","description":"Second"}]}],"isBlocking":true,"autoResolutionMs":null}}
{"id":1,"result":{"answers":{"choice":{"answers":["One"]}}}}
{"method":"serverRequest/resolved","params":{"threadId":"T","requestId":1},"emittedAtMs":124}
```

- Command 用无副作用 `printf` 显式请求提升，服务端发出 `kind:"command"` 和可选决策。生成类型还允许 network 上下文、附加权限、session accept、policy amendment 及 `decline`。本例服务端未在 `availableDecisions` 中列出 `decline`，首轮探针测试它得到 tool rejected，正式 UI 仍应以本请求允许的选项为准，仅展示一次允许和取消等已实现的安全子集。 `cancel` 已验证会令本次 Turn 结束为 `interrupted`。收到受管 `kind:"humanCommand"` 时需按版本验证 `requiredHumanApproval` 能力再处理。第一版避免宣称已经支持该受管流程。
- File change 使用 read-only 线程和 `on-request`，通过 `exec_command` 提交独立 `apply_patch` heredoc。Codex 将它识别为文件变更并产生 `item/fileChange/requestApproval`。请求只带关联 ID 等元数据，面板从相关 item/diff 补展示。以 `cancel` 回复后 Turn 被中止，夹具文件未创建。
- Permissions 使用夹具配置 `features.request_permissions_tool=true`、`features.exec_permission_approvals=true`，在 read-only、`on-request` 下由模型调用 `request_permissions`。只请求临时目录写权限。返回空 profile 与 `scope:"turn"`，真实请求关闭，Turn 随后完成。初次只配置 `request_permissions` 未让模型看到该工具。Phase 2 先支持拒绝和显示可核验的受限权限。若后续允许授予，必须是服务端原请求的交集、被 lease 覆盖、仅限本 Turn。
- User input 用 `turn/start.collaborationMode:{mode:"plan",settings:{model:"gpt-5.4",reasoning_effort:null,developer_instructions:null}}` 触发。回复以 question ID 为 key，每项为 `{answers:string[]}`。该答案进入下一次模型请求。需要支持 isOther 和 isSecret，后者不得持久化、记录或进入 timeline。因为此类问题可以来自多种模式，不能将这次 plan 夹具归纳成 plan 专有能力。
- `serverRequest/resolved` 以原 RPC requestId 关闭待处理审批。审批还会因 interrupt 或进程退出而关闭。本机确实在 pending Command 时发 `turn/interrupt`，得到 `{}`、`resolved` 和 `interrupted`。业务列表应根据事件收敛并向迟到的用户决策返回 409。

来源。 [Codex 0.175.0 App Server 文档](https://github.com/openai/codex/blob/rust-v0.175.0/codex-rs/app-server/README.md) · [Codex App Server 在线文档](https://learn.chatgpt.com/docs/app-server)

### 从现有 Skill Run 接续

本机使用仓库入口 `node skills/agy-orch/scripts/agy-orch.mjs dispatch --backend codex --sandbox read-only --cwd <scratch>/ws --prompt <fixture>`。CLI exit 0，Run 为 completed，其 `backend_session_id` 与 `codex exec --json` 的 `thread.started.thread_id` 相同，测试 CODEX_HOME 中有一个 ID 对应的 rollout。另起进程握手后执行下列请求，恢复的 Thread 保持同一 ID、`source:"exec"`、请求目录及历史的两条 item。随后 `turn/start` 完成，模拟模型侧检查到原来的用户输入与新输入均在同一请求上下文内。

```jsonl
{"id":2,"method":"thread/resume","params":{"threadId":"T","cwd":"/private/tmp/C/ws","sandbox":"read-only","approvalPolicy":"on-request"}}
```

`ThreadResumeResponse` 返回与 start 同类的线程、模型和策略字段，另外可带 `collaborationMode`、`initialTurnsPage`、`turnsBackwardsCursor`、`itemsBackwardsCursor`。本次以 `threadId` 恢复，生成 schema 还有 path/history 等入口，产品 API 禁止浏览器传这些字段。

- `codex exec --ephemeral` 仍发出 thread ID，但新进程按 ID resume 返回 `-32600 no rollout found for thread id …`。对持久会话改用另一个 CODEX_HOME 得到相同错误。即便 Run record 和 raw JSONL 在，raw 事件也不等于 Codex rollout。UI 应给出「会话记录不可接续」及可定位的原因，不用 `--last` 静默切到另一会话。
- 同一会话在确认冷启动后可不传 override，实测返回原 `cwd` 与有效配置。另起进程为同 ID 显式传另一临时 cwd 与 `workspace-write`，服务端接受并回显新路径和 `workspaceWrite`，没有运行写入工具。因此 UI 请求的路径和权限需由自己的策略限定。对接管一律从 Run 导出 canonical `effective_cwd`，默认保留或收紧原 sandbox；用明确的 `approvalPolicy` 和 `approvalsReviewer`，检查响应中的有效根、权限和 cwd 后再开放 Turn。原工作树已删或信任要求不满足时，标为不可接管。
- 同机、同用户、同有效会话库是首版产品约束。还需支持带后台工作者的停止与 rollout 刷写确认。建议以独立会话 lease 按 Codex home identity + thread ID 排他，Skill 的 resume、steer 和面板接管都要认该 lease。原 Skill Run 保留自己的历史与验收状态，接管仅新建引用 `originRunId` 的面板 Thread。实测在夹具配置 `thread_unload_delay_secs=1` 时，空闲 Thread 的 `thread/unsubscribe({threadId})` 回 `{status:"unsubscribed"}`，随后收到 `thread/closed`，`thread/loaded/list({})` 回空数据。应等确认卸载后交还 Skill，后续再接管要重读持久历史。lease 只约束 agy-orch 的入口，外部 TUI、其他项目版本或另一 Codex 客户端可能无视它，应告知用户先结束它们的写入。

### 托管、重连和写锁

Sidecar 自身跟随宿主启动。Phase 1 只读时无需 Codex 子进程。首次进入可交互功能或做接管预检时 lazy spawn 一次，`ready` 后为所有获准视图复用它。相比每个标签页启动 app-server，一个进程能集中管理会话、RPC 和审批。空闲关闭可在健康稳定后加入。启动失败要有退避和状态，连续失败停止自动尝试，Phase 1 继续服务。

- supervisor 使用绝对二进制、参数数组、受限环境和独立进程组。Codex 读取用户已配置的登录与 home；第一次启动应回读 `codexHome`，供会话归属检查。API 禁止用户传任意 argv、shell、profile、模型 provider 地址或认证参数。启动、帧、队列均设上限，stdin 尊重 backpressure，stdout 按字节行分帧，stderr 分流并脱敏。用 ping 等专用 RPC 之前先验证所支持的版本。进程监测和请求超时本身可供健康检测。
- 使用每次 spawn 唯一的 `backendGeneration`。RPC pending map、服务端审批 ID、共享活动 Turn 都附带 generation。退出时关闭 pending，保留已完成的 rollout，更新前端视图并换 cursor epoch。未知结果的 `turn/start` 和审批不自动重发，重读 thread 与加载的 active 状态获取最终结果。记录 `backend_lost` / `outcome_unknown` 来源，已知完成的 Turn 继续保持完成。新进程只有握手成功才接收写入，已持久化线程在用户回到面板时按 ID 重挂，环形缓冲无事件时用快照和持久历史做恢复。
- 写能力由服务器配置的 workspace policy 决定。Phase 2 默认 read-only；如允许 workspace-write，先按授权后的实际 canonical root 获得现有 `lock.ts` 的写锁，再发 `turn/start`。初版限制每个写 Turn 只有一个独立工作根，拒绝任意 `runtimeWorkspaceRoots`、cwd 或 sandbox 覆盖，附加权限不可扩大出锁的范围。已有锁按准确 `effective_cwd` 键入，无法协调父子路径重叠。接入前 Skill 与面板应统一成一致的执行根，或拒绝重叠写根。已持锁的 Turn 在 steering 和审批期间继续持有，`turn/completed` 加必要清理证明后只释放同一 owner ID。跨会话 lease 与 workspace lease 分开，若同一操作要取两者，固定先 session 再 workspace，失败即释放已取得项。
- 应用关闭先拒绝新写入、取消待审批和中断活跃 Turn，等短宽限，再关闭 stdio 并在需要时对已验证的子进程组清理。不能在 Sidecar 进程被 SIGKILL 时依赖它的 finally。写锁应记录 supervisor PID 与 app-server PGID/身份，现有 stale 判定会检查进程组；宿主重启后先对账，不直接回收未知存活进程。若 app-server 的工具带独立进程组，一个 `kill(-appServerPgid)` 未必覆盖。切换前验收真实 Codex 工具进程、stdio EOF、Sidecar 意外退出和重启后的孤儿检查。若验证发现脱离组的进程，增加由独立守护者或宿主持有的进程回收边界，或在该宿主限制写能力。单个 Turn 的 interrupt 用 RPC，不拿整个共享进程组作为普通取消手段。

### 审批队列与统一事件投影

审批外部 ID 是不可猜测的短 token，服务端映射到 `generation + rpcId + threadId + turnId + itemId`。队列保存方法判别、原请求可展示字段、允许选项、截止时间和 revision，按有效 scope 查读。多标签页可展示同一 pending，首个成功提交通过 CAS 进入 `responding`；成功写回 app-server 后继续等待 `resolved` 或 Turn 终态。关闭页不会自动批准。建议默认最多等 120 秒，以宿主给出的更短期限为准。用户输入到期不编造答案，向 app-server 请求 interrupt。Command / File 到期发送允许范围内的 cancel（必要时 interrupt），Permissions 发送空 scope。连接失败后的审批 ID 立即失效，保留结果状态但不存请求里的敏感值。

Run 文件和 app-server 通知共用一种前端同步格式，服务器内各自维护权威来源。按 scope 维护有界事件 ring 与快照，审批 pending 独立于 ring 持有。衍生 UI 事件使用自有严格递增序号。大文本 delta 可在一轮内按 itemId 合并，终态、审批、删除和重置优先保留。建议每个 scope ring 先取 2,048 条和 4 MiB 双限，另设全局上限及 LRU，过载时补快照。前端提交的 HTTP 游标与磁盘字节偏移保持独立，不能用一个 Cursor 直接 seek 文件。所有数值为实施起点，测试中的写入量和响应大小用来定最终值。

## HTTP API 草案

以下接口属于 Sidecar JSON API，基址为同源 `/api/v1`。HTTP 路由与版本固定，所有资源按已验证的 scope 查询。在宿主页面调用 `window.sidecar.fetch`。请求必须附 `X-Sidecar-Token`，scope 创建后再用 `X-Agy-Orch-Scope: <scopeId>`。scopeId 表示服务端解析的范围，本身只是选择器，随宿主会话切换失效或由短 TTL 回收。所有写请求使用 `Content-Type: application/json` 和 `Idempotency-Key`，键绑定 scope、路由和请求摘要。相同键和请求返回原操作或结果，复用键且内容不同返回 409。含敏感答案的审批只在内存用进程级密钥计算请求摘要，持久化时只保留审批已尝试响应的元数据。跨服务实例对其他不可安全重复的操作存储有限的请求元数据和结果标识，未知结局查询后再由用户决定。请求 JSON、消息长度、分页、并发均有边界，浏览器只拿 UI DTO。

### Scope、状态和轮询

| 方法与路径 | 请求 | 响应 |
| --- | --- | --- |
| `GET /health` | Token | 200 `{apiVersion:1, runtime:{state, detailCode?}, capabilities:{runs,interactive,computerUse}}`。Phase 1 可以 ready，同时 interactive 为 false 或未启动。 |
| `POST /scopes` | `{view:"pane"|"global",conversationId?:string,workspaceUris:string[]}` | 201 `{scopeId,conversationId,workspaces:[{id,label}],capabilities,expiresAt}`。后端以宿主可验证的项目信息和本地授权根求交集。无可验证绑定时，仅对用户已授予的根开放工作区读权限。 |
| `GET /sync` | `cursor?`、`etag?`、`limit?`。过滤参数只影响已授权集合。 | 200 snapshot / delta / unchanged 三种结果，见下文。 |
| `GET /operations/{operationId}` | scope、ID | 200 `{id,state:"pending"|"succeeded"|"failed"|"unknown",resourceId?,result?,error?}`。 |

浏览器提供的 `conversationId` 和 URI 集合是查询提示。需经宿主元数据或部署时批准的根列表确认。能证明某个会话属于某项目，尚不足以证明当前视图有权对它投递。回推要求可信当前会话绑定与用户操作，真实宿主无法提供该绑定时降级为复制草稿。全局入口只打开用户选择并已授权的 scope。无 scope 时只暴露启动和错误信息。

初次查询返回 bounded snapshot。事件请求示例如下。cursor 和 ETag 都是短不透明字符串，绑定 boot epoch、scope/过滤版本及流位置。ETag 由当前投影及 pending 审批状态派生。在 query 回传 ETag 以适配现有桥接，先校验 cursor 有效期与 scope，再判断 unchanged。

```json
{"mode":"snapshot","resetReason":"initial","cursor":"c42","etag":"e42","snapshot":{"runs":[],"tasks":[],"threads":[],"pendingApprovals":[],"selectedItems":[],"runtime":{"state":"ready"}}}
```

```json
{"mode":"delta","cursor":"c43","etag":"e43","events":[{"seq":43,"kind":"thread.item.delta","ref":{"threadId":"th_1","turnId":"turn_1","itemId":"i1"},"at":"2026-12-10T09:23:24Z","data":{"text":"hello"}}],"hasMore":false}
```

```json
{"mode":"unchanged","cursor":"c43","etag":"e43"}
```

snapshot 与其 high-watermark 在同一逻辑时刻取得，请求期间的新增事件由下一次 delta 消费。事件序列含 `run.upsert/remove/activity/reset`、`task.upsert/remove`、`thread.upsert/remove`、`thread.turn.upsert`、`thread.item.upsert/delta`、`approval.upsert/resolved`、`runtime.state`、`operation.upsert`。事件的 `ref` 是当前 scope 内的资源标识，`data` 随 kind 校验。Phase 3 增加事件种类，无需改变同步协议。cursor 过期、被 ring 淘汰、重启或过滤语义改变时返回新的 snapshot 与 `resetReason`。投影分页结果不会因快照重置重复拼接；客户端按资源 ID 替换。失效或越权的 scope 返回 403，不通过快照泄露其他 scope 的变更。

前端最多一个在途请求。建议可见且活动时本地 0.75–1.5 秒，远端 3–5 秒，空闲 3–8 秒。隐藏页停止或降频，恢复可见立即同步。网络失败使用带抖动的指数退避，发现 `hasMore` 立即有界补拉，看到审批后保持活跃刷新。后端按每个采样窗口合并文件扫描，不因轮询标签页数量倍增。

### Phase 1 资源

| 方法与路径 | 请求 | 响应 |
| --- | --- | --- |
| `GET /runs` | `taskId?, executionStatus?, backend?, limit?, pageCursor?` | 200 `{data:RunSummary[],nextPageCursor}`。 |
| `GET /runs/{runId}` | 可选 `findingId`、`blockingOnly` 等详情过滤 | 200 `{run,findings,allowedActions,revision}`。 |
| `GET /runs/{runId}/events` | `before?` 或 `after?`，另有 `limit?` | 200 `{data:RunEvent[],before,after,truncated,generation}`，游标只对该 Run 日志有效。 |
| `GET /tasks` | `limit?,pageCursor?` | 200 `{data:TaskSummary[],nextPageCursor}`。 |
| `GET /tasks/{taskId}` | Task ID | 200 `{task,runs:RunSummary[],nextPageCursor}`。只聚合当前可见 Run。 |
| `POST /runs/{runId}/cancel` | `{expectedRevision}` | 202 `{operationId,runId}`，已完成或已稳定取消可回 200 和当前结果。 |
| `POST /runs/{runId}/dispose` | `{expectedRevision,decisions:FindingDispositionInput[]}` | 200 `{run,unresolvedBlockingIds,revision}`，耗时重算可走 202。decisions 复用现有 finding ID、action、note/反证约束。 |
| `POST /runs/{runId}/check-freshness` | `{expectedRevision}` | 202 `{operationId,runId}`。结果包含 freshness、验收状态和 revision。 |
| `GET /runs/{runId}/share-preview` | Run ID | 200 `{message,conversationId,shareAllowed,revision}`。preview 无副作用。 |
| `POST /runs/{runId}/share` | `{expectedRevision,message}`，目标取可信 scope | 202 `{operationId,runId}`，由受控 Agent API 适配器投递。使用 preload 的发送接口时走同一授权和去重策略。 |

`RunSummary` 至少含 `runId,taskId,command,role,backend,model,executionStatus,acceptanceStatus,freshnessStatus,startedAt,endedAt,association,allowedActions,revision`。association 给 `kind:"conversation"|"workspace"|"unassigned"`、当前 scope 可见的 conversationId / workspaceId。 `TaskSummary` 含 `taskId,backend,latestVisibleRunId,visibleRunCount,updatedAt`。 `RunEvent` 含 `id,kind,summary,at?` 与可选有界详情。 `allowedActions` 为服务端当前判断，每个写请求仍重检。事件和 finding 详情绝对路径默认仅在授权范围按需投影。

### Phase 2 资源

以下 `threadId` 属于面板自身 registry 的 opaque handle。它映射到已授权的 Codex threadId 和 originRunId。GUI 无法提交其他 Codex session ID。Thread DTO 含 `threadId,originRunId,workspaceId,title,model,sandbox,approvalPolicy,status,activeTurnId,revision`，Turn DTO 含 `turnId,status,startedAt,completedAt,error?,items?`。错误信息用稳定的域错误和经过清理的说明。

| 方法与路径 | 请求 | 响应 |
| --- | --- | --- |
| `GET /threads` | `limit?,pageCursor?` | 200 `{data:Thread[],nextPageCursor}`。只列 registry 对当前 scope 可见的记录。 |
| `POST /threads` | `{workspaceId,mode:"read-only"|"workspace-write",modelId?,title?}` | 201 `{thread}`，启动慢时 202 `{operationId}`。有效模式从回执读回。 |
| `POST /threads/resume` | 从 Skill 导入 `{originRunId,expectedRunRevision}`，或重挂已知面板线程 `{threadId,expectedRevision}` | 200/201 `{thread}` 或 202 `{operationId}`。两种请求字段互斥。 |
| `GET /threads/{threadId}` | Thread ID | 200 `{thread,activeTurn?,pendingApprovals}`。 |
| `GET /threads/{threadId}/turns` | `before?,limit?` | 200 `{data:Turn[],before,hasMore}`。翻页时不得改变当前 Turn 状态。 |
| `GET /threads/{threadId}/turns/{turnId}` | Thread 和 Turn ID | 200 `{turn}`，用于异常重连与状态读回。 |
| `POST /threads/{threadId}/turns` | `{expectedRevision,clientMessageId,input:[{type:"text",text}]}` | 202 `{operationId,turnId?}`，有活动 Turn 时 409。 |
| `POST /threads/{threadId}/turns/{turnId}/steer` | `{clientMessageId,input:[{type:"text",text}]}` | 202 `{operationId,turnId}`。RPC 的 expectedTurnId 取校验过的路径值。 |
| `POST /threads/{threadId}/turns/{turnId}/interrupt` | `{}`，路径固定目标 Turn | 202 `{operationId,turnId}`。待核实终态，已经中止且属于同一操作时可回 200。 |
| `POST /threads/{threadId}/detach` | `{expectedRevision}` | 202 `{operationId}` 等待 `thread/closed`，已确认卸载可回 200 `{thread}`。检查空闲和待决审批后再开始，确认卸载后交还 Skill lease。 |
| `GET /approvals` | `threadId?` | 200 `{data:Approval[]}`。 |
| `POST /approvals/{approvalId}/respond` | `{expectedRevision,response}` | 202 `{operationId,approvalId}`；已失效或互斥决定为 409。 |

`Approval` 含 `approvalId,kind,threadId,turnId,itemId,display,options,expiresAt,state,revision`。 `response` 在服务器按 kind 分型。command/file 用 `{kind:"command"|"file",decision:"accept"|"decline"|"cancel"}`，权限初始用 `{kind:"permissions",decision:"deny"}`，问题用 `{kind:"userInput",answers:{[questionId]:{answers:string[]}}}`。用户主动放弃问题可发送 `{kind:"userInput",cancel:true}` 并映射 interrupt。浏览器选项必须符合本请求下发的 allowed options，服务端也要按位置与写权限再次校验。敏感答案可通过同一鉴权通道暂存发送，HTTP 重试表不得保留密文或明文。

错误回执统一为 `{error:{code,message,retryable,requestId,details?}}`。400 参数错误，401 Token 不匹配，403 路径或操作不在权限范围，404 当前 scope 下资源不见，409 revision/Turn/审批状态变更或写锁占用，413 请求超限，429 请求限流，503 app-server 未启动或恢复中，504 RPC 超时。常见域原因有 `writer_lock_held`、`cleanup_unconfirmed`、`session_not_persisted`、`rollout_unavailable`、`thread_in_use`、`turn_already_finished`、`approval_expired`、`outcome_unknown`。对后两种生命周期类错误，UI 应刷新状态。会造成真实重复操作的 504 不标为可重试。

## 安全边界与 Computer Use 预留

- Host/Origin 只接受经实测的本机宿主或 gateway 来源，浏览器业务请求带自定义 Token header，服务端做固定长度比较并限流。业务响应 `Cache-Control: no-store`。Token 不出现在 API URL、日志或 DOM，宿主 bootstrap 兼容旧 URL 注入时清理引用链。输入和工具输出只作文本渲染，CSP 限制静态脚本来源。stdout、diff、用户输入、文件元数据与错误均按 scope 和类别最小披露。
- cwd 必须是存在的授权目录，使用 canonical 路径并拒绝越界 URI 或任意输入路径。对新文件检查最近已存在的父目录，实际打开时检查最终 inode，避免信任一次字符串检查。状态目录和内部操作日志用户私有，运行子进程继承的环境仅传必要值。现有 `backend-runner.ts` 通过 `...process.env` 传给后端，新增场景需同步切断不必要的宿主 LS、CSRF、UI Token、认证及审计环境泄露，保留受支持的模型、代理和 CODEX_HOME 行为。App-server 的 read-only sandbox 在实测回执中对文件系统读范围较宽，因此它不能替代宿主对私有目录和遥测的边界。
- 进程与信号按已知所有权执行。出错时保留租约或待核记录，独立清理测试覆盖进程已退出、Permission denied、PID 复用和 app-server 工具自建组。Codex 审批禁止用 Any 或持久 grant 作默认；`accept` 仅当该命令或文件变更能够遵守当前 scope 和 lease 时显示。Phase 2 若采用只读模式仍允许普通确认问题，工具提升按策略取消。

Phase 1/2 响应的 `capabilities.computerUse` 固定 false。Phase 3 预留显式启用的服务器端配置、审批种类 `computerUse` 和帧事件 `frame.available/removed`，不开启捕获或输入。

```ts
interface ComputerUseConfig {
  enabled: boolean
  provider: "macos-native"
  capture: "window" | "display"
  allowInput: boolean
  frameTtlSeconds: number
  maxFrameBytes: number
}
```

将 capability 绑定获准 Thread/Turn、目标窗口或应用及短有效期。截图与键鼠输入单列权限，面板的确认仅授予本次能力，OS 授权由操作系统管理。保留 `GET /api/frame?id=<opaqueId>`，用 Token 和 scope 查服务器生成的帧 ID、thread、mime、size、expiresAt。图片字节存于专用根，白名单类型、大小及保留期，直接返回 Buffer；JSON event 仅传引用、宽高和时间，不塞 base64、路径或屏幕像素。当前阶段 Frame 返回 404；后续只对活跃且明确获准的本地设备开放，远程控制须单独验收设备与用户同意。能力撤销清除捕获任务及对应帧。

macOS 由实际执行捕获和输入的签名 helper 探测自身权限。Screen Recording 用 `CGPreflightScreenCaptureAccess()`，Accessibility 用 `AXIsProcessTrusted()`。分别报告 `granted / notGranted / unavailable`，只在用户点击启用后走系统提示入口。不要直接读写 TCC.db。屏幕录制和输入进程身份、重启行为与权限撤销待 Phase 3 做真机测试。 [Apple Screen Capture 预检](https://developer.apple.com/documentation/coregraphics/cgpreflightscreencaptureaccess%28%29) · [Apple Accessibility 信任检查](https://developer.apple.com/documentation/applicationservices/1460720-axisprocesstrusted)

## 实施顺序和验收

- 先加 `sidecars/agy_orch_panel/{sidecar.json,main.mjs,web/}` 和一个最小 host adapter。用现有 CLI validate 加整包与单 Skill 安装回归。验收 Native AUX_PANE 和 SIDEBAR、复制和 symlink 两种安装、Customizations 重启、宿主注入、Agent 终端变量、多个 workspace、切换会话、远程请求转发及 unauthorized 响应。真实宿主验收先用夹具状态目录。
- 实现 `sidecars/agy_orch_panel/{http.mjs,run-index.mjs,sync.mjs}`，在共享 runtime 中扩展 `types.ts`、`cli.ts`、`runner.ts` 的归属类型。单测旧记录、UUID 合法性、同工作区不同会话、外部 worktree、多根、URI 编码、跨主机和软链。对 JSONL 覆盖分段 UTF-8、半行、append、rewrite、rename、截断、无权限、巨行、空文件、未知 profile、慢 reader、ring 淘汰与重连。测冷启动读量、无变化响应量和 10 个标签页的共享读量。验收目标是稳态每活跃日志只读新增字节及短锚点，空闲时无大文件 reread。
- 给共享 `store.ts/runner.ts/lock.ts` 增加实际需要的记录事务与身份验证，让 Sidecar 写入保留 CLI 语义。用临时目录和受控父/子进程覆盖 cancel/finalize、双 cancel、EPERM/ESRCH、旧 PID、工作锁仍占用、重复 dispose/freshness、不同 scope 引用 ID，以及回推拥塞和结果不确定。不向活跃用户会话自动发送。
- 加 `sidecars/agy_orch_panel/{codex-rpc.mjs,codex-supervisor.mjs,approvals.mjs}` 与私有 Thread registry。单测 JSONL framing、乱序与双向 ID、unknown method、RPC 超时、已解决审批拒绝、重复操作、失效 scope 和环缓快照。集成用固定 Codex 0.175.0 真二进制配 loopback Responses fixture 复跑本文所有流程，并覆盖工具进程真实存活、中断、宿主被杀恢复，以及 app-server 启用其他版本时的降级。把真实账号登录和至少一轮真实模型的 sandbox/审批回归作为环境验收，在明确授权的账号和测试工作区执行。
- 最后开放终态 Skill Run 接续和可选 workspace-write。验证两次接管、取消尚未收尾、active external session guard 可探测范围、不同 Codex home、ephemeral、rollout 缺失、工作树已删、同根写锁互斥、独立工作树并行、交还 Skill 后的历史读回。Computer Use 在此阶段只测 capability 关闭、帧路由无内容和 phase 预留事件解析。

## 本轮验证的边界

本轮新增此报告。Codex 的协议结果来自真实进程和受控模型服务，真实模型的工具选择、账号和供应商行为留待环境验收。Antigravity 的打包、SDK HTTP 和 standalone 已在本机验证，Native View、Agent 终端的运行态变量和远程 gateway 仍需宿主验收。所有探针使用隔离 HOME 和 CODEX_HOME。收尾核对了 12 个 app-server PID 及其进程组均已退出，并删除了包含测试插件、会话、生成协议和日志的临时目录。
