---
title: "Antigravity 最低兼容版本与 Node.js 运行门槛实证评估"
date created: "2026-12-11"
creator: "agy-orch 维护者与 Coding Agent 协作审计"
background: "明确 agy-orch 在完整插件 + Sidecar UI 模式与仅 Skill + CLI 模式下的 Antigravity 最低兼容版本，并对原 Node.js >= 24.0.0 运行门槛做全仓 API 与语法实证审计，确定是否可下调至 Node.js >= 22.18.0（推荐 24 LTS）。"
references:
  - ../../package.json
  - ../../plugin.json
  - ../../sidecars/agy_orch_panel/sidecar.json
  - ../../sidecars/agy_orch_panel/worker.mjs
  - ../../sidecars/agy_orch_panel/run-store.mjs
  - ../../scripts/install.mjs
  - ../../tests/promo-packaging.test.ts
  - ../../web-src/package.json
  - ../../.github/workflows/ci.yml
---

# Antigravity 最低兼容版本与 Node.js 运行门槛实证评估

## 结论摘要

1. **Antigravity 最低兼容版本**：
   - **完整插件 + Sidecar UI**（`plugin.json` + `sidecars/agy_orch_panel/sidecar.json` 双视图入口 + `sidecar_sdk/preload.js`）：
     - **Antigravity Stable**：最低兼容 **`>= 2.34.0`**，推荐 **`>= 2.37.0`**（`2.37.0+` 具备完整的原生侧栏/副栏 Sidecar UI 宿主主题令牌与双视图支持）。
     - **Antigravity Insiders**：最低兼容构建号 **`20261101000000`**（即 `1.0.20261101+`；已于 `1.0.20261210+` 与 `agy` CLI `1.5.28+` 实测验证）。
   - **仅 Skill + CLI 模式**（`skills/agy-orch/`）：兼容任意支持原生 Skills 发现（`~/.gemini/config/skills/` 或 `~/.agents/skills/`）的 Antigravity App / CLI 版本。
   - **清单约束**：遵循 `tests/promo-packaging.test.ts` 对 `plugin.json` 官方字段白名单的严格校验，**不向 `plugin.json` 写入非标准字段**；最低兼容版本通过 `scripts/install.mjs doctor` 的 `compatibility` 输出、README 徽章与本文档统一维护。
2. **Node.js 门槛评估**：
   - 经全仓扫描 58 个运行时/脚本/测试源码文件（`bin/`、`scripts/`、`skills/agy-orch/`、`sidecars/agy_orch_panel/`、`tests/`）以及 `web-src/` 构建依赖，**未发现任何 Node 24 独占 API**。
   - 决定最低版本底线的核心能力为 Node.js 原生 TypeScript 类型擦除（`v22.18.0` 起默认无 flag 启用且移除 `ExperimentalWarning`）与内置 `node:sqlite`（`v22.13.0` 起默认无 flag 可用）。
   - **调整决策**：将 `package.json` 的 `engines.node` 从 `>=24.0.0` 下调为 **`>=22.18.0`**，文档标注「最低 `Node >= 22.18.0`，推荐 `Node 24 LTS`」，并将 GitHub Actions CI 升级为 `["22", "24"]` 双版本矩阵。

---

## 一、Antigravity 最低兼容版本矩阵

| 使用模式 | 包含组件 | Antigravity Stable | Antigravity Insiders | 宿主能力依赖 |
| --- | --- | --- | --- | --- |
| **完整插件 + Sidecar UI** | `plugin.json` + `sidecars/agy_orch_panel/` + `skills/agy-orch/` | 最低 **`>= 2.34.0`**<br>推荐 **`>= 2.37.0`** | 构建号 **`>= 20261101000000`**<br>（即 `1.0.20261101+`） | 插件加载、`sidecar.json` 双入口（`AUX_PANE` + `SIDEBAR`）、`sidecar_sdk/preload.js`、宿主主题令牌 |
| **仅 Skill + CLI** | `skills/agy-orch/`（零第三方运行依赖） | 任意支持原生 Skills 发现的版本 | 任意支持原生 Skills 发现的版本 | `~/.gemini/config/skills/` 或 `~/.agents/skills/` 自动发现与终端命令执行 |

### 宿主协议依赖核查明细

- **插件清单白名单（`plugin.json`）**：
  - `tests/promo-packaging.test.ts` 强制限制 `plugin.json` 仅允许官方字段集合：`name`、`displayName`、`version`、`description`、`logo`、`author`、`homepage`、`repository`、`suggestedPrompts`、`disabled`。
  - 因此严禁向 `plugin.json` 添加 `minAntigravityVersion` 等非官方字段；运行期版本要求通过 `scripts/install.mjs doctor` 返回的 `compatibility` 对象对外暴露。
- **Sidecar 双视图清单（`sidecars/agy_orch_panel/sidecar.json`）**：
  - 声明 `has_web_ui: true`、`agent_permissions.allows_user_interactions: false` 及 `ui_config.views` 两个视图入口：`/pane`（`SIDECAR_UI_ENTRYPOINT_AUX_PANE`）与 `/global`（`SIDECAR_UI_ENTRYPOINT_SIDEBAR`）。
  - Antigravity Stable `2.34.0+` 提供上述 Sidecar UI 基础挂载能力，`2.37.0+` 提供完整的原生侧栏/副栏宿主主题令牌与双视图体验。
- **宿主 SDK 桥接（`sidecars/agy_orch_panel/worker.mjs`）**：
  - 通过 `import.meta.resolve("sidecar_sdk")` 解析宿主注入的 `sidecar_sdk/preload.js`，同源提供 `/preload.js` 与 `X-Sidecar-Token` 鉴权桥接。
- **会话范围恢复（`sidecars/agy_orch_panel/run-store.mjs`）**：
  - 可选只读读取宿主 `ANTIGRAVITY_APP_DATA_DIR/conversation_summaries.db`，在外部 worktree 无 `project_id` 时恢复兄弟会话归属；文件缺失时自动降级，不影响基础功能。
- **实测版本记录**：
  - Insiders 通道已于本机 `1.0.20261210+` 与 `agy` CLI `1.5.28+` 完成插件发现、Sidecar 面板加载、热更新与 CLI 端到端验证。

---

## 二、Node.js `>=24.0.0` vs `>=22.18.0` 代码实证审计

### 1. 审计范围

- 运行时、脚本与测试源码（共 58 个 `.mjs` / `.js` / `.ts` 文件，排除前端编译产物 `sidecars/agy_orch_panel/web/assets/`）：
  - `bin/`（1 个文件）
  - `scripts/`（1 个文件）
  - `skills/agy-orch/scripts/`（18 个文件，含 `runtime/*.ts` 共 17 个 TypeScript 文件）
  - `sidecars/agy_orch_panel/`（21 个源码文件）
  - `tests/`（17 个现有 `.test.ts` 文件）
- 前端构建期工具链：`web-src/package.json` 及 `web-src/package-lock.json`（仅在开发者执行 `npm run build:web` 时使用，终端用户安装运行无需安装 `web-src` 依赖）。

### 2. Node 24 独占 API 核查

对全部 58 个文件执行静态扫描，**零命中**任何 Node 24 独占 API 或语法特性，包括但不限于：

- `RegExp.escape`（V8 13.6 / Node 24+）—— 未使用
- 全局 `URLPattern`（Node 24+ 默认全局暴露）—— 未使用
- `Error.isError` / `Float16Array` / `Promise.try` —— 未使用
- 显式资源管理 `using` / `await using` —— 未使用
- `fs.glob` / `fs.globSync` / `module.registerHooks` / `process.getBuiltinModule` —— 未使用

### 3. 版本敏感能力逐项审计表

| 能力 / API | 涉及源码位置 | 最低 Node 版本 | 实证说明 |
| --- | --- | --- | --- |
| **原生 TypeScript 执行（Type Stripping）** | `skills/agy-orch/scripts/runtime/*.ts`（17 个）、`tests/*.test.ts` | **`22.18.0`** | 全仓 `.ts` 文件仅使用可擦除类型语法（**零 `enum`、零 `namespace`、零构造函数参数属性、零装饰器**）。Node.js 自 **`v22.18.0`**（LTS 回移）起默认无 flag 启用 `--experimental-strip-types` 且移除 `ExperimentalWarning`（Node `24.12.0+` 标记为 Stable）。这是 `>=22.18.0` 底线的决定性原因——`tests/promo-packaging.test.ts` 严格断言子进程 `stderr === ""`，低于 `22.18.0` 无法无 flag 静默执行。 |
| **`node:sqlite`（`DatabaseSync`）** | `sidecars/agy_orch_panel/run-store.mjs`、`tests/run-scope.test.ts` | **`22.13.0`** | 自 **`v22.13.0`** 起默认无 flag 可用。仅 Sidecar 面板用于读取宿主 `conversation_summaries.db`，`skills/agy-orch/` CLI 自身零依赖。在 Node 22.x 仍属实验特性（首次加载可能向 stderr 输出实验警告，现有测试均不因该警告失败）；Node 24 LTS 中持续完善（本机 `v24.23.0` 导入无 warning）。 |
| **全局 `WebSocket`** | `sidecars/agy_orch_panel/settings-bridge.mjs` | **`22.4.0`** | Node 22.4+ 默认内置可用（注：该宿主设置桥接模块计划在并行重构分支中移除）。 |
| **`import.meta.dirname`** | `tests/installer-and-settings.test.ts` | **`20.11.0`** | 仅用于测试定位仓库根目录。 |
| **`import.meta.resolve`** | `sidecars/agy_orch_panel/worker.mjs` | **`20.6.0`** | 同步解析 `sidecar_sdk` 路径，自 Node 20.6 起默认无 flag 可用。 |
| **`AbortSignal.any`** | `scripts/install.mjs`、`sidecars/agy_orch_panel/settings-inject.js` | **`20.3.0`** | 组合超时与外部取消信号。 |
| **`util.parseArgs`** | `scripts/install.mjs`、`skills/agy-orch/scripts/runtime/cli.ts`、`tests/unit.test.ts` | **`18.3.0`** | CLI 参数解析（Node 20+ Stable）。 |
| **全局 `fetch`** | `scripts/install.mjs`、`sidecars/agy_orch_panel/*`、`tests/*` | **`18.0.0`** | 内置 HTTP 客户端（Node 21+ Stable）。 |
| **`AbortSignal.timeout`** | `scripts/install.mjs`、`sidecars/agy_orch_panel/main.mjs`、`settings-inject.js` | **`17.3.0`** | 请求超时控制。 |
| **`Object.hasOwn`** | `scripts/install.mjs`、`skills/agy-orch/scripts/runtime/*`、`sidecars/agy_orch_panel/*` | **`16.9.0`** | 安全属性存在性检查。 |
| **`fs.cpSync`** | `scripts/install.mjs`、`tests/*` | **`16.7.0`** | 目录与符号链接复制（Node 22.3+ Stable）。 |
| **其他标准 `node:*` 模块** | `node:assert/strict`、`node:child_process`、`node:crypto`、`node:events`、`node:fs`、`node:http`、`node:os`、`node:path`、`node:readline`、`node:string_decoder`、`node:test`、`node:timers/promises`、`node:url`、`node:util`、`node:vm` | **`<= 20.0.0`** | 全部为 Node 20+ 稳定内置模块。 |
| **`web-src/` 前端构建依赖**（仅开发期） | `web-src/package.json` & `package-lock.json`（Vite `^8.2.1` / 锁定 `8.4.2` + React 19 + Tailwind CSS v4 + TypeScript 5.9） | **`^20.19.0 \|\| >=22.12.0`** | 核查 `web-src/package-lock.json` 全部包声明的 `engines.node`，最高为 `^20.19.0 \|\| >=22.12.0`（可选 WASM 绑定为 `^20.19.0 \|\| ^22.13.0 \|\| >=23.5.0`），完全满足 `>=22.18.0`。 |

### 4. 工程权衡与最终结论

- 维持 `>=24.0.0` 并无对应代码级强依赖，却会无必要地阻断大量使用 Node 22 LTS（特别是 `22.18+`，亦是 `chuanban-antigravity-theme-patch` 等 Antigravity 生态插件的主流运行版本）的开发者与终端用户。
- 下调至 **`>=22.18.0`** 同时推荐 **`Node 24 LTS`**（原生 type stripping 已达 Stable、SQLite 模块更成熟、维护周期更长）是兼顾生态覆盖面与零依赖体验的工程最优解。
- 通过 `scripts/install.mjs` 的 `isNodeVersionSupported()` 与 `doctor` 返回的 `compatibility` 字段，安装诊断可即时给出清晰的机器可读兼容状态，避免用户在 `22.17.x` 或更低版本遇到隐晦的 TypeScript 语法错误。

### 5. 验证边界说明

- **本机验证环境**：当前工作区本地实测运行环境为 **Node.js `v24.23.0`**，已完整通过全量 `npm test`（含新增的 `tests/compatibility.test.ts`）以及 `node scripts/install.mjs doctor` 输出校验。
- **Node 22.18+ 端到端验证**：本机未安装 Node 22.x 二进制，**本文不虚构本地 Node 22 实测结果**；Node `22.18+`（当前最新 `22.x` LTS）的端到端 `npm test`、CLI 入口校验与 `SKILL.md` 校验将由 `.github/workflows/ci.yml` 的 `strategy.matrix.node-version: ["22", "24"]` 矩阵在 GitHub Actions 上实际执行验证。
