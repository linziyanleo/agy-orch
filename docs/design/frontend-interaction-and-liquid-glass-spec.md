# agy-orch 前端开发与液态玻璃动态交互规范

> **状态**：现行规范（适用于 `web-src/` 前端工程与 `sidecars/agy_orch_panel/web/` 宿主产物）  
> **关联文档**：[Phase 1 + Phase 2 产品信息架构规格](./phase1-2-ux-ui-spec.md) · [贡献指南](../../CONTRIBUTING.md)

---

## 1. 架构与构建边界

1. **前端源码与编译产物分层**：
   - 前端源码位于 `web-src/`，基于 **React 19 + TypeScript + Tailwind CSS v4 + `@ui-sdk/react` + `@hugeicons/react` + `gsap`** 开发。
   - 执行 `npm run build:web` 后，Vite 将样式与脚本打包输出至 `sidecars/agy_orch_panel/web/styles.css` 与 `sidecars/agy_orch_panel/web/app.js`。
2. **静态脚本与零运行依赖约束**：
   - `gsap` 与所有 UI 依赖**仅允许**安装于 `web-src/package.json`（构建期打入浏览器 Bundle）；严禁向根目录 `package.json` 或 `skills/agy-orch/` 引入任何第三方运行时依赖。
   - 禁止移除或破坏 `sidecars/agy_orch_panel/web/index.html` 中供 Sidecar 面板表单与测试校验的 `/model-picker.js` 与 `/role-form.js` 脚本标签。
   - 前端接口调用统一使用 `window.sidecar.fetch`（或封装后的 `apiJson`）并走同源 API，不直接硬编码宿主私有 IPC。

---

## 2. 液态玻璃双渲染层体系与语义令牌

| 层级 | 负责组件 | 渲染机制 | 适用场景 |
| --- | --- | --- | --- |
| **WebGL2 光学折射层** | `GlassLayer`、`GlassPopup`、`GlassLens`、`GlassBadge`、`GlassSlideToConfirm`、`controls/{Checkbox,Switch,RangeSlider}` | 共享 WebGL2 着色器 + 弹簧物理（`engine.ts` / `controls/glass/physics.ts`）实时绘制折射、色散、边缘高光与流体溶合 | 按钮、输入框、分段控制器、下拉弹层、开关/滑块、滑动确认条、流动徽章 |
| **CSS 玻璃容器层** | `GlassCard`、`SwipeArchiveCard`、`GlassToast`、`GlassDialog`、`PopoverContent` | CSS 背景半透明填充 + `backdrop-filter` 模糊 + CSS 自定义属性 `--glass-elev` 驱动外阴影与内高光 | 内容卡片、侧栏任务/会话列表行、悬浮通知、模态窗 |

- **语义色令牌**：所有业务面板必须使用 `--lg-*` 语义 CSS 变量（如 `--lg-bg`、`--lg-surface`、`--lg-surface-translucent`、`--lg-border`、`--lg-border-strong`、`--lg-fg`、`--lg-muted-fg`、`--lg-primary`、`--lg-selection`），确保同时适配 Antigravity 明暗主题。
- **WebGL2 降级兜底**：所有 WebGL2 组件保留无 `data-glass-ready` 时的轻量化 CSS fallback（`clear` fallback 默认使用轻触底边阴影 `shadow-[0_1px_2px_rgb(0_0_0/0.03)]`，仅在 `focus-within` 时抬升）。

---

## 3. 焦点驱动阴影升降与 GSAP 平滑过渡规范（强制）

为避免高密度工具栏、侧栏列表与输入控件在默认状态下出现过重、脏污的深色外阴影，所有液态玻璃组件（WebGL2 光学层与 CSS 玻璃容器）**必须**遵守「静默极轻、聚焦抬升、GSAP 平滑过渡」规范。

### 3.1 状态定义

| 状态 | 归一化高度 (`--glass-elev` / `elev`) | WebGL2 阴影乘数 (`GLASS_ELEVATION`) | CSS 玻璃外阴影预算 | 触发条件 |
| --- | --- | --- | --- | --- |
| **默认失焦态（Rest / Unfocused）** | `0` | `opacityFactor: 0.16`<br>`softnessFactor: 0.38`<br>`offsetFactor: 0.28` | 贴边微弱接触影：亮色背景外阴影不透明度 `<= 0.03`，暗色背景 `<= 0.06`（禁止大范围常驻重投影） | 组件未聚焦、未按压/拖拽、弹层关闭且非选中状态 |
| **聚焦/激活态（Focused / Active）** | `1` | `opacityFactor: 1`<br>`softnessFactor: 1`<br>`offsetFactor: 1` | 完整浮动景深（如选中卡片/聚焦输入框/键盘焦点高亮/打开的弹层） | `focusin`（`:focus-within`）、指针按压或拖拽（`press`）、弹层展开（`open`）、当前选中状态（`selected` / `elevated`） |

> 注：非交互展示型模态框遮罩层（`GlassDialog` backdrop 上的弹窗本体）或打开悬浮中的 `PopoverContent` 本身属于活跃前景浮层，保持层级阴影以区分背景。

### 3.2 GSAP 统一驱动契约

所有阴影聚焦升降动画统一通过 `web-src/src/components/liquid-glass/glass-elevation.ts` 驱动，禁止在业务组件中零散手写不一致的阴影过渡：

- **统一参数 (`GLASS_ELEVATION`)**：
  - `focusIn`：`duration: 0.28`，`ease: "power3.out"`（聚焦抬升果断利落）
  - `focusOut`：`duration: 0.36`，`ease: "power2.out"`（失焦回落柔和自然）
  - 统一配置 `overwrite: "auto"`，打断快速连击或 Tab 连续切换时无缝衔接当前中间值。
- **WebGL2 组件接入**：
  - 使用 `bindGlassFocusElevation(target, { isDisabled, onUpdate })` 维护焦点电平 `focusLevel`（`0..1`），渲染阴影取 `glassShadowScale(Math.max(pressOrOpen, focusLevel))`（其中 `Checkbox` / `Switch` / `RangeSlider` 等控制件在 `pressedLens` 中取 `Math.max(pc, saturate(focus) * 0.9)`），并在每帧触发引擎重绘。
- **CSS 玻璃容器接入**：
  - 使用 `useGlassFocusElevation(ref, { active, disabled, resolveHost })` 将 GSAP 补间出的 `0..1` 数值持续写入宿主 CSS 变量 `--glass-elev`，再由 `calc(... * var(--glass-elev, 0))` 驱动 `box-shadow` 偏移、模糊半径与透明度。

### 3.3 四条性能与防抖红线

1. **禁止 CSS `transition: box-shadow` 与 GSAP 双重插值**：同一元素使用 `--glass-elev` 驱动 `box-shadow` 时，必须从 Tailwind/CSS `transition-[...]` 类中移除 `box-shadow`（例如使用 `transition-[border-color,background-color]`），否则浏览器过渡会与 GSAP 逐帧更新叠加导致滞后或卡顿。
2. **禁止逐帧调整 WebGL `<canvas>` 尺寸**：`<canvas>` 周围预留的阴影扩散空间（`glass-layer.tsx` 中的 `padBottom` / `beside` 等）必须在布局测算时按峰值阴影一次性分配，聚焦/失焦补间仅更新着色器 uniform（`uShadow` / `uShadowSoft` / `uShadowOffset`），严禁引发帧间纹理重建与重快照。
3. **复合控件内部焦点切换防闪烁**：对包含内部子控件的宿主（如带清除液滴按钮的 `GlassInput`、`GlassButtonGroup`、`GlassTabs`、`RangeSlider` 轨道），`focusout` 监听必须校验 `target.contains(event.relatedTarget)`；若焦点仍在宿主内部迁移，**严禁**触发阴影回落动画。
4. **尊重减弱动态效果与资源清理**：必须在 `prefers-reduced-motion: reduce` 生效时跳过补间直接同步跳转至目标态（`0` 或 `1`），并在组件卸载 / `useEffect` 清理阶段调用 `ctrl.destroy()`（销毁监听并 `gsap.killTweensOf`），防止游离定时器或内存泄漏。

---

## 4. 渐进披露、轮询性能与开发验证工作流

1. **轻量列表与可读标题优先**：
   - 侧栏保持「搜索框 + 单一 Popover 筛选」结构；任务卡片与组头优先显示可读标题与范围描述，技术 ID（如短 `taskId`）仅在悬停时呈现。
   - 多任务父会话组（`groupProgress.total > 1`）将共享元信息上提至组头并置顶汇总报告入口，报告全文与代码引用片段在主区按需渲染。
2. **空闲增量轮询短路**：
   - 后端 `/api/summary` 提供 `runsStateCursor` 与线程 `cursor`；当无新状态变更时，前端 `pollTick()` 自动跳过全量 `/api/runs`、`/api/codex/threads` 及详情轮询请求；主动写操作或用户显式刷新传 `pollTick(true)` 强制同步。
3. **顶栏语言切换与前台自动检查更新**：
   - 顶栏中/英语言切换在宽屏与窄栏（`AUX_PANE`）下统一使用 `GlassTabs` 液态玻璃分段控件。
   - Orch 控制台开启时以及位于前台期间默认每 `30 min` 静默检查一次上游更新（仅 `!document.hidden` 时发起周期探测）；检测到更新后于语言切换左侧展示悬停展开式液态玻璃下载按钮，点击同步最新 `agy-orch` Skill 与插件并原地重载面板。
4. **开发、测试与热重载检查清单**：
   - **类型检查与构建**：`npm --prefix web-src run typecheck && npm run build:web`（要求 0 TS 错误并同步更新 `sidecars/agy_orch_panel/web/{app.js,styles.css}`）。
   - **全量单元与回归测试**：`npm test`（含 `tests/liquid-glass-elevation.test.ts` 与 `tests/sidecar-panel.test.ts`）。
   - **本地热重载验证**：通过 `node scripts/install.mjs status` 获取运行中 Sidecar 实例端口与凭证，确认 `!hasActiveWork` 后请求 `POST /api/system/hot-reload`，验证同端口 `bootId` 就地刷新、`/pane` 注入最新 `?v=<assetVersion>` 且新版 `app.js` 正常返回。
