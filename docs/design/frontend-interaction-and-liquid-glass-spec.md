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

## 4. 平面单色模式（液态玻璃关闭态）与单色彩线条 Logo 规范

为兼顾偏好简洁平面界面、低 GPU 负载或与宿主单色线性侧栏保持视觉一致的用户，Orch 控制台提供可 0ms 无刷新热切的 **液态玻璃 / 平面单色** 双视觉模式。

### 4.1 持久化与首屏无闪烁契约

- **状态存储**：`web-src/src/lib/visual-mode.ts` 统一管理全局状态，持久化键为 `localStorage["agy-orch.liquid-glass.v1"]`（取值为 `"on"` | `"off"`，默认 `"on"`），并同步写入 `<html data-liquid-glass="on" | "off">`。
- **响应式订阅**：导出 `getLiquidGlassEnabled()`、`setLiquidGlassEnabled(enabled)`、`subscribeLiquidGlass(cb)` 及基于 `useSyncExternalStore` 的 React Hook `useLiquidGlass()`，确保所有 UI 组件与 WebGL2 渲染层 0ms 即时响应且支持跨标签页 `storage` 同步。
- **首屏防闪烁**：`sidecars/agy_orch_panel/web/index.html` 在 `<head>` 中于样式表加载前执行轻量同步内联脚本，提前设置 `document.documentElement.dataset.liquidGlass`，并配合 `styles.css` 让预挂载 `.boot-mark` 在 `data-liquid-glass="off"` 下直接显示 `/logo-mono.svg` 单色线条 Logo，杜绝彩色 3D 球体首帧闪烁。
- **设置入口**：「设置 → 系统（System）」顶部提供「外观与渲染（Appearance & rendering）」卡片与热切开关，明确提示关闭后禁用 WebGL2 光学折射与玻璃模糊并切换为平面单色线条风格。

### 4.2 关闭液态玻璃后的零 GPU 静音与平面表面规范

当 `html[data-liquid-glass="off"]` 生效时：

| 维度 | 强制行为 |
| --- | --- |
| **WebGL2 与 Canvas 引擎静音** | `GlassLayer`、`GlassLens`、`GlassPopupAnchor`、`GlassPopupSurface`、`GlassBadge`、`GlassSlideToConfirm`、`controls/{Switch,Checkbox,RangeSlider}` 与 `useGlassCanvas` 全部订阅 `useLiquidGlass()`；关闭时卸载 `<canvas>`、释放视图句柄、清理 `data-glass-ready` / `data-glass-tone` 并短路 `followGlass` / `canGather` / `canSweep`，做到零 WebGL2 渲染与零 GPU 占用。 |
| **弹层平滑降级** | `GlassPopupSurface` 关闭时自动在宿主写入 `data-glass-off=""`，使下拉菜单、气泡与选择面板直接以 `1px solid var(--lg-border-strong)` + `var(--lg-surface)` 纯色平面面板显示，无需等待 60s 离场动画。 |
| **基础平面表单控件** | `Switch`、`Checkbox`、`RangeSlider` 在关闭态渲染纯 CSS 平面控件（不挂载 `<canvas>`），完整保留原有 `@ui-sdk/react` ARIA 语义、键盘操作与拖拽交互。 |
| **平面视觉表面** | 移除 `.lg-optical-canvas` 彩色径向光斑与 `.lg-grid-overlay` 网格，全面移除 `backdrop-filter`、多层次重投影（`[data-glass-shadow]` / `[data-glass-card-shadow]`）与文字渐变/阴影（`.orch-brand-title` 回归纯色 `var(--lg-fg)`），统一采用 `1px solid var(--lg-border)` / `var(--lg-border-strong)` 与清晰的单色线条/边框反馈。 |

### 4.3 CSS `mask-image` 按透明度染色契约

在平面单色模式下，项目主 Logo 与全部后端品牌图标统一通过 CSS 透明度遮罩染色（`.mono-mask-icon`）：

```css
.mono-mask-icon {
  display: inline-block;
  flex-shrink: 0;
  background-color: currentColor;
  -webkit-mask-repeat: no-repeat;
  mask-repeat: no-repeat;
  -webkit-mask-position: center;
  mask-position: center;
  -webkit-mask-size: contain;
  mask-size: contain;
}
```

- **主 Logo（`OrchLogo` 与 `.boot-mark`）**：在 `data-liquid-glass="off"` 下不渲染 3D 球体图片与轨道光晕粒子，改为对 `/logo-mono.svg` 应用 `mask-image` + `-webkit-mask-image` + `background-color: currentColor`，自动跟随明暗主题与悬停反馈染色。
- **后端品牌图标（`web-src/src/lib/brand-icons.tsx` / `BackendLogo`）**：Codex、Antigravity、Claude Code、Qoder、OpenCode、Pi 及默认终端图标在关闭态统一渲染为 `24×24` 透明底/透明内部单色线条 SVG data-URI，并通过 `mask-image` + `-webkit-mask-image` + `background-color: currentColor` 染色，消除彩虹渐变色块，与全界面线条视觉保持一致。

### 4.4 `assets/logo.png` 在 `chuanban-antigravity-theme-patch`「原味图标」模式下的调研与 `logo-mono.svg` 规格

1. **宿主调研结论（已核实）**：
   - **现状一（未覆写导致视觉割裂）**：`Anarcadia/chuanban-antigravity-theme-patch`（v6.3.7–v6.3.14，`core/theme.css` & `core/runtime.js`，Issue #76）的 `html[data-ag-token-icon="monochrome"]` 仅针对 `chuanban-token-analytics` 与 `amark` 显式覆写了单色 `mask-image` SVG 图标（隐藏原 `<img>`，通过 `::after` + `background-color: currentColor` + `mask-image` 渲染 `16×16`、`viewBox="0 0 24 24"`、`1.85px` 圆角描边线条）。因此 `agy-orch` 的彩色 `assets/logo.png` 在船板「原味图标」模式下仍呈现高饱和度 3D 拟物玻璃球，与原生线性侧栏风格突兀。
   - **现状二（直接施加 `mask-image` 会糊成实心剪影）**：`assets/logo.png`（512×512 RGBA PNG）与 `sidecars/agy_orch_panel/web/logo.png`（256×256 RGBA PNG）中心蓝球区域不透明度 `alpha === 255` 占比达 100%（白色 `>_` 叠在实心蓝球上而未镂空）。直接对其使用 CSS `mask-image` 按 alpha 染色会导致整颗球与环带糊成实心黑/白剪影，`>_` 与环带层次完全丧失。
   - **架构决策**：保留 `assets/logo.png`（方形 RGBA PNG）供彩色/液态玻璃模式与 `plugin.json` 清单使用（保证插件打包兼容）；新增完全一致的透明底纯线条 SVG 资产 `assets/logo-mono.svg` 与 `sidecars/agy_orch_panel/web/logo-mono.svg`（并通过 Sidecar `STATIC_ASSETS` 以 `image/svg+xml; charset=utf-8` 提供 `/logo-mono.svg`），用于面板平面单色模式染色及后续适配船板「原味图标」。
2. **`logo-mono.svg` 设计规格**：
   - 画布与描边：`viewBox="0 0 24 24"`、`fill="none"`、`stroke="#000"`、`stroke-width="1.85"`、`stroke-linecap="round"`、`stroke-linejoin="round"`，完全对齐 Antigravity 原生 Lucide 图标与船板「原味图标」规范。
   - 透明镂空约束：100% 透明底与透明球体内部（禁止任何不透明背景矩形或实心球体填充），仅描边线条与右下前景轨道节点具有不透明度，保证 CSS `mask-image` 按透明度染色后清晰锐利。
   - 造型要素：保留 `agy-orch` 核心辨识特征——球体主轮廓（在前景轨道穿行处留出干净断口形成前后遮挡空间感）+ `-16deg` 倾斜轨道环 + 右下前景小实心轨道节点（`fill="#000" stroke="none"`）+ 球体中上部清晰的 `>_` 终端提示符，在 `16×16`、`24×24`、`36×36`、`44×44` 明暗背景下均保持锐利不糊连。

---

## 5. 渐进披露、轮询性能与开发验证工作流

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
