/**
 * Codex工作台 (agy-orch Native Sidecar Panel Frontend · Phase 1 + Phase 2 + Hot-Update)
 * Classic IIFE script (compatible with Antigravity plugin:// & SafeContentFrame webviews).
 */
(() => {
  const showFatalError = (label, err) => {
    const root = document.getElementById("app");
    if (!root) return;
    const msg = err?.stack || err?.message || String(err || "Unknown error");
    root.innerHTML = `
      <div style="padding:16px;font-family:var(--ao-font,sans-serif)">
        <div class="banner error">
          <div class="banner-body">
            <strong>Codex工作台 加载异常（${String(label)}）</strong>
            <pre class="code-pre" style="margin-top:8px">${String(msg).replace(/</g, "&lt;")}</pre>
            <div class="banner-actions">
              <button type="button" class="btn sm primary" onclick="location.reload()">重新加载</button>
            </div>
          </div>
        </div>
      </div>
    `;
  };

  window.addEventListener("error", (ev) => {
    if (!document.querySelector(".topbar, .workspace-grid")) {
      showFatalError("脚本错误", ev.error || ev.message);
    }
  });
  window.addEventListener("unhandledrejection", (ev) => {
    console.warn("[Codex工作台] unhandledrejection:", ev.reason);
  });

  const sidecar = window.sidecar || {
    conversationId: "",
    fetch: (u, o) => fetch(u, o),
    getWorkspaceUris: async () => [],
    onWorkspaceChange: () => () => {},
    agent: {
      sendMessage: async (msg) => {
        if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(msg).catch(() => {});
        return { ok: true, copied: true };
      },
    },
    ui: {
      toggleAuxPane: () => {},
      setTabTitle: (t) => { document.title = t || "Codex工作台"; },
    },
  };

  // =========================================================================
  // Theme Sync with Antigravity Host (official theme-change + Chuanban ag-sidecar-theme)
  // =========================================================================
  function clearPreloadInlineBody() {
    if (!document.body) return;
    document.body.style.removeProperty("background");
    document.body.style.removeProperty("color");
    document.body.style.removeProperty("font-family");
  }

  function parseColorRgb(str) {
    const s = String(str || "").trim();
    const m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(s);
    if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
    const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
    if (hex) {
      const h = hex[1];
      if (h.length === 3) {
        return [parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16)];
      }
      return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
    }
    return null;
  }

  let applyingTheme = false;
  function syncThemeLuminance(explicitPolarity = null) {
    clearPreloadInlineBody();
    if (explicitPolarity === "dark" || explicitPolarity === "light") {
      document.documentElement.setAttribute("data-theme", explicitPolarity);
      return;
    }
    const bg = getComputedStyle(document.documentElement).getPropertyValue("--background");
    const rgb = parseColorRgb(bg);
    if (rgb) {
      const lum = (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255;
      document.documentElement.setAttribute("data-theme", lum < 0.5 ? "dark" : "light");
    }
  }

  window.addEventListener("message", (ev) => {
    const msg = ev?.data;
    if (!msg || typeof msg !== "object") return;
    if (msg.type === "theme-change" || msg.type === "ag-sidecar-theme") {
      const body = msg.payload && typeof msg.payload === "object" ? msg.payload : msg;
      const vars = body.cssVariables && typeof body.cssVariables === "object" ? body.cssVariables : null;
      if (vars && document.documentElement?.style?.setProperty) {
        applyingTheme = true;
        try {
          for (const [k, v] of Object.entries(vars)) {
            if (!k.startsWith("--") || v == null) continue;
            const s = String(v).trim();
            if (s && !/url\s*\(|expression\s*\(|;/i.test(s)) {
              document.documentElement.style.setProperty(k, s);
            }
          }
        } finally {
          applyingTheme = false;
        }
      }
      const rawPol = String(body.themeType || body.theme || msg.themeType || "").toLowerCase();
      const explicit = rawPol.includes("dark") ? "dark" : rawPol.includes("light") ? "light" : null;
      requestAnimationFrame(() => syncThemeLuminance(explicit));
    }
  });

  try {
    if (window.parent && window.parent !== window && typeof window.parent.postMessage === "function") {
      window.parent.postMessage({ type: "ag-sidecar-theme-request" }, "*");
    }
  } catch {
    // ignore
  }

  new MutationObserver(() => {
    if (!applyingTheme) syncThemeLuminance();
  }).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["style"],
  });
  syncThemeLuminance();

  // =========================================================================
  // Helpers
  // =========================================================================
  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function relTime(iso) {
    if (!iso) return "";
    const ms = Date.now() - Date.parse(iso);
    if (!Number.isFinite(ms)) return "";
    const s = Math.max(0, Math.floor(ms / 1000));
    if (s < 5) return "刚刚";
    if (s < 60) return `${s}s 前`;
    const m = Math.floor(s / 60);
    if (m < 60) return `${m}m 前`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h}h 前`;
    return `${Math.floor(h / 24)}d 前`;
  }

  function shortPath(p) {
    if (!p) return "";
    const parts = String(p).replace(/^file:\/\//, "").split("/").filter(Boolean);
    return parts.length <= 2 ? parts.join("/") : parts.slice(-2).join("/");
  }

  function uriToFsPath(uri) {
    if (!uri) return "";
    if (uri.startsWith("file://")) {
      try {
        return decodeURIComponent(new URL(uri).pathname);
      } catch {
        return uri.replace(/^file:\/\//, "");
      }
    }
    return uri;
  }

  function inlineMd(text) {
    let s = esc(text);
    s = s.replace(/`([^`]+)`/g, "<code>$1</code>");
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/\*([^*]+)\*/g, "<em>$1</em>");
    return s;
  }

  function renderMarkdown(md) {
    const src = String(md || "");
    const codeBlocks = [];
    const withPlaceholders = src.replace(/```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g, (_, lang, code) => {
      const idx = codeBlocks.length;
      codeBlocks.push({ lang, code });
      return `\u0000CODEBLOCK_${idx}\u0000`;
    });

    const lines = withPlaceholders.split("\n");
    const out = [];
    let inList = false;

    for (const rawLine of lines) {
      const line = rawLine.trimEnd();
      const cbMatch = /^\u0000CODEBLOCK_(\d+)\u0000$/.exec(line.trim());
      if (cbMatch) {
        if (inList) { out.push("</ul>"); inList = false; }
        const { lang, code } = codeBlocks[Number(cbMatch[1])];
        out.push(`<pre><code class="lang-${esc(lang)}">${esc(code)}</code></pre>`);
        continue;
      }
      if (!line.trim()) {
        if (inList) { out.push("</ul>"); inList = false; }
        continue;
      }
      const hMatch = /^(#{1,3})\s+(.*)$/.exec(line);
      if (hMatch) {
        if (inList) { out.push("</ul>"); inList = false; }
        const lvl = hMatch[1].length;
        out.push(`<h${lvl}>${inlineMd(hMatch[2])}</h${lvl}>`);
        continue;
      }
      const liMatch = /^[-*]\s+(.*)$/.exec(line);
      if (liMatch) {
        if (!inList) { out.push("<ul>"); inList = true; }
        out.push(`<li>${inlineMd(liMatch[1])}</li>`);
        continue;
      }
      if (inList) { out.push("</ul>"); inList = false; }
      out.push(`<p>${inlineMd(line)}</p>`);
    }
    if (inList) out.push("</ul>");
    return out.join("");
  }

  function renderDiffHtml(unifiedDiff) {
    if (!unifiedDiff || !unifiedDiff.trim()) {
      return `<div class="diff-line meta">(无差异内容或当前工作区干净)</div>`;
    }
    return unifiedDiff
      .split("\n")
      .map((line) => {
        let cls = "";
        if (line.startsWith("+++") || line.startsWith("---") || line.startsWith("diff ") || line.startsWith("index ")) {
          cls = "meta";
        } else if (line.startsWith("@@")) {
          cls = "hunk";
        } else if (line.startsWith("+")) {
          cls = "add";
        } else if (line.startsWith("-")) {
          cls = "del";
        }
        return `<div class="diff-line ${cls}">${esc(line)}</div>`;
      })
      .join("");
  }

  function showToast(msg, kind = "info") {
    const root = document.getElementById("toast-root");
    if (!root) return;
    const el = document.createElement("div");
    el.className = `toast ${kind}`;
    el.textContent = msg;
    root.appendChild(el);
    setTimeout(() => el.remove(), 3400);
  }

  async function apiJson(url, options = {}) {
    const fetchFn = sidecar.fetch ? sidecar.fetch.bind(sidecar) : fetch;
    const res = await fetchFn(url, options);
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { error: text };
    }
    if (!res.ok) {
      throw new Error(data?.error || `HTTP ${res.status}`);
    }
    return data;
  }

  // =========================================================================
  // Application State
  // =========================================================================
  const state = {
    entrypoint: window.location.pathname === "/global" ? "sidebar" : "aux_pane",
    layout: window.innerWidth >= 860 ? "sidebar" : "aux_pane",
    showInspector: window.innerWidth >= 1240,
    conversationId: sidecar.conversationId || "",
    workspaceUris: [],

    // Top domain: 'runs' (Phase 1) | 'codex' (Phase 2) | 'settings' (设置与热更新)
    domain: "runs",

    // Capabilities, health & hot-update tracking
    capabilities: null,
    initialBootId: "",
    initialAssetVersion: "",
    assetChanged: false,
    updateStatus: null,
    checkingUpdate: false,
    hotUpdating: false,
    hotUpdateMsg: "",

    summary: {
      pendingApprovalsCount: 0,
      runningSkillRunsCount: 0,
      runningCodexTurnsCount: 0,
      unresolvedBlockingFindingsCount: 0,
      staleReviewsCount: 0,
      cursor: "",
    },
    lastTabTitle: undefined,

    // Phase 1: Skill runs
    runScope: sidecar.conversationId ? "conversation" : "workspace",
    runCommandFilter: "all",
    runs: [],
    selectedRunId: null,
    selectedRunDetail: null,
    runSubtab: "stream",
    blockingOnly: false,
    diffCache: new Map(),
    expandedDiffFile: null,
    disposeDrafts: new Map(),

    // Phase 2: Codex interactive threads
    threads: [],
    selectedThreadId: null,
    selectedThreadDetail: null,
    configExpanded: false,
    draftConfig: {
      cwd: "",
      useWorktree: false,
      model: "",
      effort: "",
      sandbox: "",
      approvalPolicy: "",
      serviceTier: "",
    },
    loadingModels: false,
    composerText: "",
    submittingTurn: false,
    denyDraftApprovalId: null,
    denyReasonText: "",
    userInputDrafts: new Map(),

    // Modals
    newThreadModalOpen: false,
    shareModal: null,
  };
  let roleForm = null;

  // =========================================================================
  // Data Fetching & Adaptive Polling
  // =========================================================================
  let pollTimer = null;
  let pollInFlight = false;

  function getSandboxOptions() {
    return (
      state.capabilities?.options?.sandboxes || [
        { id: "read-only", label: "read-only" },
        { id: "workspace-write", label: "workspace-write" },
        { id: "danger-full-access", label: "danger-full-access" },
      ]
    );
  }

  function getApprovalPolicyOptions() {
    return (
      state.capabilities?.options?.approvalPolicies || [
        { id: "on-request", label: "on-request" },
        { id: "untrusted", label: "untrusted" },
        { id: "never", label: "never" },
      ]
    );
  }

  function getModelEfforts(modelId) {
    const models = state.capabilities?.models || [];
    const found = models.find((m) => m.id === modelId);
    if (found?.efforts?.length) return found.efforts;
    return ["low", "medium", "high", "xhigh"];
  }

  function getModelServiceTiers(modelId) {
    const models = state.capabilities?.models || [];
    const found = models.find((m) => m.id === modelId);
    return Array.isArray(found?.serviceTiers) ? found.serviceTiers : [];
  }

  function syncDraftFromCapabilities(cap) {
    const models = cap?.models || [];
    const defs = cap?.defaults || {};
    if (models.length > 0) {
      const validCurrent = models.find((m) => m.id === state.draftConfig.model);
      const defaultFromCfg = defs.model ? models.find((m) => m.id === defs.model) : null;
      const chosen = validCurrent || defaultFromCfg || models.find((m) => m.isDefault) || models[0];
      state.draftConfig.model = chosen.id;

      const efforts = Array.isArray(chosen.efforts) && chosen.efforts.length ? chosen.efforts : ["low", "medium", "high", "xhigh"];
      if (!efforts.includes(state.draftConfig.effort)) {
        if (defs.effort && efforts.includes(defs.effort)) state.draftConfig.effort = defs.effort;
        else if (chosen.defaultEffort && efforts.includes(chosen.defaultEffort)) state.draftConfig.effort = chosen.defaultEffort;
        else state.draftConfig.effort = efforts[0];
      }

      const tiers = Array.isArray(chosen.serviceTiers) ? chosen.serviceTiers : [];
      if (tiers.length > 0) {
        const tierIds = tiers.map((t) => t.id);
        if (!tierIds.includes(state.draftConfig.serviceTier)) {
          state.draftConfig.serviceTier = defs.serviceTier && tierIds.includes(defs.serviceTier) ? defs.serviceTier : tierIds[0];
        }
      } else {
        state.draftConfig.serviceTier = "default";
      }
    }
    if (!state.draftConfig.sandbox && defs.sandbox) {
      state.draftConfig.sandbox = defs.sandbox;
    }
    if (!state.draftConfig.approvalPolicy && defs.approvalPolicy) {
      state.draftConfig.approvalPolicy = defs.approvalPolicy;
    }
  }

  async function loadCapabilities() {
    try {
      state.capabilities = await apiJson("/api/capabilities");
      if (!state.initialBootId && state.capabilities.bootId) {
        state.initialBootId = state.capabilities.bootId;
      }
      if (!state.initialAssetVersion && state.capabilities.assetVersion) {
        state.initialAssetVersion = state.capabilities.assetVersion;
      }
      syncDraftFromCapabilities(state.capabilities);
      render();
    } catch (err) {
      console.error("loadCapabilities failed:", err);
    }
  }

  async function refreshCodexModels({ forceRefresh = false } = {}) {
    if (state.loadingModels) return;
    state.loadingModels = true;
    render();
    try {
      const out = await apiJson(`/api/codex/models${forceRefresh ? "?refresh=1" : ""}`);
      if (!state.capabilities) state.capabilities = {};
      state.capabilities.models = out.models || [];
      state.capabilities.modelsLoaded = Boolean(out.modelsLoaded);
      if (out.defaults) state.capabilities.defaults = out.defaults;
      if (out.options) state.capabilities.options = out.options;
      if (out.codexAppServer) state.capabilities.codexAppServer = out.codexAppServer;
      syncDraftFromCapabilities(state.capabilities);
      if (forceRefresh) {
        showToast(`已刷新 ${state.capabilities.models.length} 个可用模型`, "success");
      }
    } catch (err) {
      if (forceRefresh) showToast(`刷新模型列表失败: ${err.message}`, "error");
    } finally {
      state.loadingModels = false;
      render();
    }
  }

  async function loadUpdateStatus({ fetchRemote = false } = {}) {
    state.checkingUpdate = true;
    render();
    try {
      state.updateStatus = await apiJson(`/api/system/update-status${fetchRemote ? "?fetch=1" : ""}`);
      if (fetchRemote) {
        const g = state.updateStatus?.git;
        if (g?.fetchError) showToast(`检查更新失败: ${g.fetchError}`, "error");
        else if (!g?.remoteName) showToast("当前安装没有 Git 上游", "info");
        else if (g.hasRemoteUpdate) showToast("检测到上游更新", "success");
        else showToast("当前已是最新版本", "success");
      }
    } catch (err) {
      showToast(`检查更新失败: ${err.message}`, "error");
    } finally {
      state.checkingUpdate = false;
      render();
    }
  }

  async function waitForBackendRespawnAndReload(previousBootId) {
    state.hotUpdateMsg = "Sidecar 正在零重启原地重载，等待新进程就绪…";
    render();
    const deadline = Date.now() + 18_000;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 450));
      try {
        const health = await fetch("/api/health", { cache: "no-store" }).then((response) => response.json());
        if (health?.ok && (!previousBootId || health.bootId !== previousBootId)) {
          state.hotUpdateMsg = "新版本后端已就绪，正在刷新界面…";
          render();
          setTimeout(() => location.reload(), 200);
          return;
        }
      } catch {
        // expected briefly while Antigravity respawns the sidecar
      }
    }
    state.hotUpdating = false;
    state.hotUpdateMsg = "";
    showToast("等待超时，请手动点击刷新或重新打开面板", "error");
    render();
  }

  async function handleHotReload({ force = false } = {}) {
    if (state.hotUpdating) return;
    state.hotUpdating = true;
    state.hotUpdateMsg = "正在触发热重载…";
    render();
    try {
      const out = await apiJson("/api/system/hot-reload", {
        method: "POST",
        body: JSON.stringify({ force }),
      });
      if (out.restarting) {
        await waitForBackendRespawnAndReload(out.previousBootId || state.initialBootId);
      } else {
        location.reload();
      }
    } catch (err) {
      state.hotUpdating = false;
      state.hotUpdateMsg = "";
      showToast(err.message, "error");
      render();
    }
  }

  async function handleHotUpdate({ force = false } = {}) {
    if (state.hotUpdating) return;
    state.hotUpdating = true;
    state.hotUpdateMsg = "正在检查并拉取最新代码…";
    render();
    try {
      const out = await apiJson("/api/system/hot-update", {
        method: "POST",
        body: JSON.stringify({ force }),
      });
      showToast(out.pulled ? "已拉取上游提交" : "当前提交已同步", "success");
      if (out.restarting) {
        await waitForBackendRespawnAndReload(out.previousBootId || state.initialBootId);
      } else if (out.reloadDeferred) {
        state.hotUpdating = false;
        state.hotUpdateMsg = "";
        showToast("当前有活跃操作，热重载已推迟", "info");
        await loadUpdateStatus();
      } else {
        location.reload();
      }
    } catch (err) {
      state.hotUpdating = false;
      state.hotUpdateMsg = "";
      showToast(err.message, "error");
      render();
    }
  }

  async function refreshRunsList() {
    const qs = new URLSearchParams({
      scope: state.runScope,
      conversationId: state.conversationId,
      workspaceUris: state.workspaceUris.join(","),
      command: state.runCommandFilter,
      limit: "50",
    });
    const data = await apiJson(`/api/runs?${qs.toString()}`);
    state.runs = data.runs || [];
    if (state.layout === "sidebar" && !state.selectedRunId && state.runs.length > 0) {
      state.selectedRunId = state.runs[0].runId;
    }
  }

  async function refreshSelectedRunDetail() {
    if (!state.selectedRunId) {
      state.selectedRunDetail = null;
      return;
    }
    const qs = new URLSearchParams({
      conversationId: state.conversationId,
      workspaceUris: state.workspaceUris.join(","),
      eventsLimit: "250",
    });
    try {
      state.selectedRunDetail = await apiJson(`/api/runs/${encodeURIComponent(state.selectedRunId)}?${qs.toString()}`);
    } catch {
      state.selectedRunDetail = null;
    }
  }

  async function refreshThreadsList({ syncServer = false } = {}) {
    const qs = new URLSearchParams({
      workspaceUris: state.workspaceUris.join(","),
      limit: "30",
      ...(syncServer ? { sync: "1" } : {}),
    });
    const data = await apiJson(`/api/codex/threads?${qs.toString()}`);
    state.threads = data.threads || [];
    if (!state.selectedThreadId && state.threads.length > 0) {
      state.selectedThreadId = state.threads[0].threadId;
    }
  }

  async function refreshSelectedThreadDetail(waitMs = 0) {
    if (!state.selectedThreadId) {
      state.selectedThreadDetail = null;
      return;
    }
    const cur = state.selectedThreadDetail?.cursor || 0;
    const qs = new URLSearchParams({
      afterCursor: String(cur),
      waitMs: String(waitMs),
    });
    try {
      const data = await apiJson(`/api/codex/threads/${encodeURIComponent(state.selectedThreadId)}?${qs.toString()}`);
      state.selectedThreadDetail = data.thread || null;
    } catch {
      state.selectedThreadDetail = null;
    }
  }

  function syncHostTabTitle() {
    const s = state.summary;
    let next = null;
    if (s.pendingApprovalsCount > 0) {
      next = `Codex工作台 · ${s.pendingApprovalsCount} 待审批`;
    } else if (s.runningSkillRunsCount + s.runningCodexTurnsCount > 0) {
      next = `Codex工作台 · ${s.runningSkillRunsCount + s.runningCodexTurnsCount} 运行中`;
    } else if (s.unresolvedBlockingFindingsCount > 0) {
      next = `Codex工作台 · ${s.unresolvedBlockingFindingsCount} 阻塞待裁`;
    } else if (s.staleReviewsCount > 0 && state.domain === "runs") {
      next = `Codex工作台 · 审阅已过期`;
    }
    if (next !== state.lastTabTitle) {
      state.lastTabTitle = next;
      sidecar.ui?.setTabTitle?.(next);
    }
  }

  async function pollTick() {
    if (pollInFlight || state.hotUpdating) return;
    pollInFlight = true;
    try {
      const summaryQs = new URLSearchParams({
        conversationId: state.conversationId,
        workspaceUris: state.workspaceUris.join(","),
      });
      state.summary = await apiJson(`/api/summary?${summaryQs.toString()}`);
      if (state.initialBootId && state.summary.bootId && state.summary.bootId !== state.initialBootId) {
        location.reload();
        return;
      }
      if (state.initialAssetVersion && state.summary.assetVersion && state.summary.assetVersion !== state.initialAssetVersion) {
        state.assetChanged = true;
      }
      syncHostTabTitle();

      await Promise.all([refreshRunsList(), refreshThreadsList()]);
      if (state.domain === "settings" && !state.assetChanged) return;
      if (state.domain === "runs" && state.selectedRunId) {
        await refreshSelectedRunDetail();
      } else if (state.domain === "codex" && state.selectedThreadId) {
        await refreshSelectedThreadDetail(0);
      }
      render();
    } catch (err) {
      console.warn("pollTick error:", err?.message || err);
    } finally {
      pollInFlight = false;
      scheduleNextPoll();
    }
  }

  function scheduleNextPoll() {
    if (pollTimer) clearTimeout(pollTimer);
    const active =
      state.summary.pendingApprovalsCount > 0 ||
      state.summary.runningSkillRunsCount > 0 ||
      state.summary.runningCodexTurnsCount > 0 ||
      state.selectedRunDetail?.executionStatus === "running" ||
      state.selectedThreadDetail?.status === "running" ||
      state.selectedThreadDetail?.status === "waiting_approval";

    const delay = document.hidden ? 15_000 : active ? 650 : 2800;
    pollTimer = setTimeout(pollTick, delay);
  }

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) pollTick();
  });

  // =========================================================================
  // Actions (Phase 1 & Phase 2)
  // =========================================================================
  async function selectRun(runId) {
    state.selectedRunId = runId;
    state.domain = "runs";
    state.expandedDiffFile = null;
    await refreshSelectedRunDetail();
    render();
  }

  async function loadRunDiff(runId, file) {
    const key = `${runId}:${file}`;
    if (state.expandedDiffFile === file) {
      state.expandedDiffFile = null;
      render();
      return;
    }
    state.expandedDiffFile = file;
    if (!state.diffCache.has(key)) {
      state.diffCache.set(key, { loading: true, unifiedDiff: "" });
      render();
      try {
        const data = await apiJson(`/api/runs/${encodeURIComponent(runId)}/diff?file=${encodeURIComponent(file)}`);
        state.diffCache.set(key, { loading: false, unifiedDiff: data.unifiedDiff, truncated: data.truncated });
      } catch (err) {
        state.diffCache.set(key, { loading: false, error: err.message });
      }
    }
    render();
  }

  async function handleCancelRun(runId) {
    if (!confirm("确认中止该运行中的外部 Agent 任务并清理进程组？")) return;
    try {
      const out = await apiJson(`/api/runs/${encodeURIComponent(runId)}/cancel`, { method: "POST", body: "{}" });
      state.selectedRunDetail = out.run;
      showToast("已中止任务", "success");
      await pollTick();
    } catch (err) {
      showToast(`中止失败: ${err.message}`, "error");
    }
  }

  async function handleCheckFreshness(runId) {
    try {
      const out = await apiJson(`/api/runs/${encodeURIComponent(runId)}/check-freshness`, { method: "POST", body: "{}" });
      state.selectedRunDetail = out.run;
      showToast(`新鲜度已更新: ${out.run?.freshnessStatus}`, "success");
      await pollTick();
    } catch (err) {
      showToast(`校验失败: ${err.message}`, "error");
    }
  }

  async function handleSaveDisposition(runId, findingId) {
    const draft = state.disposeDrafts.get(findingId);
    if (!draft?.action) {
      showToast("请先选择裁决动作", "error");
      return;
    }
    try {
      const payload = {
        decisions: [
          {
            finding_id: findingId,
            action: draft.action,
            ...(draft.reason?.trim() ? { reason: draft.reason.trim() } : {}),
            ...(draft.counterEvidence?.trim() ? { counter_evidence: draft.counterEvidence.trim() } : {}),
          },
        ],
      };
      const out = await apiJson(`/api/runs/${encodeURIComponent(runId)}/dispose`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
      state.selectedRunDetail = out.run;
      state.disposeDrafts.delete(findingId);
      showToast(`已保存 ${findingId} 裁决 (${draft.action})`, "success");
      await pollTick();
    } catch (err) {
      showToast(`保存裁决失败: ${err.message}`, "error");
    }
  }

  async function handleTakeoverRun(runId) {
    try {
      showToast("正在接管 Codex 会话…");
      const out = await apiJson("/api/codex/threads/resume-from-run", {
        method: "POST",
        body: JSON.stringify({ runId }),
      });
      state.selectedThreadId = out.thread.threadId;
      state.selectedThreadDetail = out.thread;
      state.domain = "codex";
      showToast("已接管续聊，可直接发送消息", "success");
      await pollTick();
    } catch (err) {
      showToast(`接管失败: ${err.message}`, "error");
    }
  }

  async function handleCreateThread() {
    const cwd = state.draftConfig.cwd || uriToFsPath(state.workspaceUris[0]) || "";
    if (!cwd) {
      showToast("请填写工作目录路径 (cwd)", "error");
      return;
    }
    try {
      const out = await apiJson("/api/codex/threads", {
        method: "POST",
        body: JSON.stringify({
          cwd,
          useWorktree: Boolean(state.draftConfig.useWorktree),
          model: state.draftConfig.model,
          effort: state.draftConfig.effort,
          sandbox: state.draftConfig.sandbox,
          approvalPolicy: state.draftConfig.approvalPolicy,
          serviceTier: state.draftConfig.serviceTier || "default",
        }),
      });
      state.newThreadModalOpen = false;
      state.selectedThreadId = out.thread.threadId;
      state.selectedThreadDetail = out.thread;
      state.domain = "codex";
      showToast("已创建 Codex 交互会话", "success");
      await pollTick();
    } catch (err) {
      showToast(`创建会话失败: ${err.message}`, "error");
    }
  }

  async function handleSendOrSteer() {
    const text = state.composerText.trim();
    if (!text || state.submittingTurn) return;
    const th = state.selectedThreadDetail;
    if (!th) {
      showToast("请先新建或选择一个 Codex 会话", "error");
      return;
    }
    state.submittingTurn = true;
    render();
    try {
      if (th.status === "running" || th.status === "waiting_approval") {
        await apiJson(`/api/codex/threads/${encodeURIComponent(th.threadId)}/steer`, {
          method: "POST",
          body: JSON.stringify({ text }),
        });
        state.composerText = "";
        showToast("已发送运行中插话 (Steer)", "success");
      } else {
        const out = await apiJson(`/api/codex/threads/${encodeURIComponent(th.threadId)}/turns`, {
          method: "POST",
          body: JSON.stringify({
            text,
            model: state.draftConfig.model || th.model,
            effort: state.draftConfig.effort || th.effort,
            sandbox: state.draftConfig.sandbox || th.sandbox,
            approvalPolicy: state.draftConfig.approvalPolicy || th.approvalPolicy,
            serviceTier: state.draftConfig.serviceTier || th.serviceTier || "default",
          }),
        });
        state.composerText = "";
        state.selectedThreadDetail = out.thread;
      }
      await pollTick();
      scrollChatToBottom();
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      state.submittingTurn = false;
      render();
    }
  }

  async function handleInterrupt() {
    const th = state.selectedThreadDetail;
    if (!th) return;
    try {
      await apiJson(`/api/codex/threads/${encodeURIComponent(th.threadId)}/interrupt`, {
        method: "POST",
        body: "{}",
      });
      showToast("已发送急停信号 (Interrupt)", "success");
      await pollTick();
    } catch (err) {
      showToast(`急停失败: ${err.message}`, "error");
    }
  }

  async function handleApprovalDecision(threadId, approvalId, decision, extra = {}) {
    try {
      await apiJson(
        `/api/codex/threads/${encodeURIComponent(threadId)}/approvals/${encodeURIComponent(approvalId)}`,
        {
          method: "POST",
          body: JSON.stringify({ decision, ...extra }),
        }
      );
      state.denyDraftApprovalId = null;
      state.denyReasonText = "";
      showToast(decision === "deny" ? "已拒绝操作" : "已提交审批决策", "success");
      await pollTick();
    } catch (err) {
      showToast(`审批提交失败: ${err.message}`, "error");
      await pollTick();
    }
  }

  async function openShareModalForRun(runId) {
    try {
      const out = await apiJson(`/api/runs/${encodeURIComponent(runId)}/share-preview`);
      state.shareModal = { title: "发回 Antigravity 主对话（Skill 任务摘要）", markdown: out.markdown, sending: false };
      render();
    } catch (err) {
      showToast(`生成回传摘要失败: ${err.message}`, "error");
    }
  }

  async function openShareModalForThread(threadId, turnId) {
    try {
      const out = await apiJson(`/api/codex/threads/${encodeURIComponent(threadId)}/export-summary`, {
        method: "POST",
        body: JSON.stringify({ turnId, includeDiffStats: true }),
      });
      state.shareModal = { title: "发回 Antigravity 主对话（Codex 结论）", markdown: out.markdown, sending: false };
      render();
    } catch (err) {
      showToast(`导出摘要失败: ${err.message}`, "error");
    }
  }

  async function confirmShareToHost() {
    if (!state.shareModal || state.shareModal.sending) return;
    state.shareModal.sending = true;
    render();
    try {
      const res = await sidecar.agent.sendMessage(state.shareModal.markdown, state.conversationId || undefined);
      state.shareModal = null;
      showToast(res?.copied ? "独立模式：已复制到剪贴板" : "已发送到当前 Antigravity 主对话", "success");
      render();
    } catch (err) {
      state.shareModal.sending = false;
      showToast(`发送失败: ${err.message}`, "error");
      render();
    }
  }

  async function handleRetryCodex() {
    try {
      showToast("正在连接 codex app-server…");
      await apiJson("/api/codex/retry", { method: "POST", body: "{}" });
      await loadCapabilities();
      await pollTick();
      showToast("codex app-server 已就绪", "success");
    } catch (err) {
      showToast(err.message, "error");
    }
  }

  function openFileInHost(baseCwd, relPath) {
    const full = relPath.startsWith("/") ? relPath : `${baseCwd.replace(/\/$/, "")}/${relPath}`;
    const uri = `file://${full}`;
    if (sidecar.ui?.toggleAuxPane) {
      sidecar.ui.toggleAuxPane({ tabType: "fileView", uri });
    }
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(full).catch(() => {});
    }
  }

  function scrollChatToBottom() {
    requestAnimationFrame(() => {
      const el = document.getElementById("chat-scroll");
      if (el) el.scrollTop = el.scrollHeight;
    });
  }

  // =========================================================================
  // Rendering
  // =========================================================================
  function renderSettingsPane() {
    const u = state.updateStatus;
    const cap = state.capabilities;
    const g = u?.git;
    return `
      <div class="detail-head">
        <div class="detail-head-row">
          <span class="detail-title">设置与零重启热更新</span>
          <span class="badge mono">v${esc(u?.sidecarVersion || cap?.sidecarVersion || "0.1.0")}</span>
        </div>
      </div>
      <div class="scroll-body">
        ${
          state.hotUpdating
            ? `<div class="banner primary"><div class="banner-body"><strong class="shimmer-text">${esc(state.hotUpdateMsg || "正在热更新…")}</strong></div></div>`
            : ""
        }
        <div class="finding-card">
          <div class="row-card-top"><span class="row-card-title">角色配置</span></div>
          <div id="role-form-slot"></div>
        </div>
        <div class="finding-card">
          <div class="row-card-top">
            <span class="row-card-title">原地热更新（免重启 Antigravity 客户端）</span>
            ${g?.hasRemoteUpdate ? `<span class="badge warning">检测到上游更新</span>` : ""}
          </div>
          <div style="font-size:12px;color:var(--ao-fg-muted)">
            热更新完成后，Antigravity 会重新启动 Sidecar。
          </div>
          <div class="dispose-row" style="margin-top:4px">
            <button type="button" class="btn sm" data-check-update="1" ${state.checkingUpdate || state.hotUpdating ? "disabled" : ""}>${state.checkingUpdate ? "检查中…" : "检查更新"}</button>
            <button type="button" class="btn sm primary" data-hot-update="1" ${state.hotUpdating ? "disabled" : ""}>立即热更新</button>
            <button type="button" class="btn sm" data-hot-reload="1" ${state.hotUpdating ? "disabled" : ""}>仅热重载后端与界面</button>
          </div>
          ${
            g
              ? `<div class="finding-kv" style="margin-top:4px">
                  <div class="finding-k">分支 / 提交</div><div class="finding-v mono">${esc(g.branch || "-")} @ ${esc(g.localHead?.slice(0, 12) || "-")}${g.remoteHead ? ` (${esc(g.upstreamRef)} · ${esc(g.remoteHead.slice(0, 12))})` : ""}${g.dirty ? " · 有本地未提交改动" : ""}</div>
                  <div class="finding-k">插件路径</div><div class="finding-v mono">${esc(g.pluginRoot || "-")}</div>
                  <div class="finding-k">上次检查</div><div class="finding-v mono">${esc(relTime(g.checkedAt))}</div>
                </div>`
              : ""
          }
        </div>

        <div class="finding-card">
          <div class="row-card-top"><span class="row-card-title">运行环境状态</span></div>
          <div class="finding-kv">
            <div class="finding-k">Sidecar PID</div><div class="finding-v mono">${esc(u?.pid || "-")} · bootId ${esc(u?.bootId || cap?.bootId || "-")}</div>
            <div class="finding-k">状态目录</div><div class="finding-v mono">${esc(u?.stateDir || "~/.local/state/agy-orch")}</div>
            <div class="finding-k">Codex CLI</div><div class="finding-v mono">${esc(cap?.codexAppServer?.version || "未检测")} (${esc(cap?.codexAppServer?.binaryPath || "未找到")})</div>
            <div class="finding-k">前端版本</div><div class="finding-v mono">${esc(u?.assetVersion || cap?.assetVersion || "-")}</div>
          </div>
          <div class="dispose-row" style="margin-top:4px">
            <button type="button" class="btn sm" data-retry-codex="1">重连 Codex App-Server</button>
            <button type="button" class="btn sm ghost" onclick="location.reload()">仅刷新前端界面</button>
          </div>
        </div>
      </div>
    `;
  }

  function renderRunCard(r, selected) {
    const statusDot =
      r.executionStatus === "running"
        ? "running"
        : r.findingCounts?.unresolvedBlocking > 0
          ? "warning"
          : r.executionStatus;
    return `
      <button type="button" class="row-card ${selected ? "selected" : ""}" data-select-run="${esc(r.runId)}">
        <div class="row-card-top">
          <span class="dot ${esc(statusDot)}"></span>
          <span class="row-card-title">${esc(r.goalTitle || r.taskId)}</span>
          <span class="row-card-time mono">${esc(relTime(r.startedAt))}</span>
        </div>
        <div class="row-card-meta">
          <span class="badge primary mono">${esc(r.command)}</span>
          <span class="badge mono">${esc(r.backend)}${r.model ? ` · ${esc(r.model)}` : ""}</span>
          ${r.round > 0 ? `<span class="badge mono">R${r.round}/${r.maxRounds}</span>` : ""}
          ${r.findingCounts?.unresolvedBlocking ? `<span class="badge error">${r.findingCounts.unresolvedBlocking} 阻塞</span>` : ""}
          ${r.changedFilesCount ? `<span class="badge mono">${r.changedFilesCount} 文件</span>` : ""}
          ${r.worktreePath ? `<span class="badge">Worktree</span>` : ""}
          ${r.freshnessStatus === "stale_by_code_change" ? `<span class="badge warning">已过期</span>` : ""}
          ${r.boundaryViolation ? `<span class="badge error">越界</span>` : ""}
          ${r.linkedThreadId ? `<span class="badge success">已接管</span>` : ""}
        </div>
        ${
          r.executionStatus === "running" && r.liveActivity?.summary
            ? `<div class="row-card-live shimmer-text">${esc(r.liveActivity.summary)} (${r.liveActivity.eventCount})</div>`
            : ""
        }
      </button>
    `;
  }

  function renderThreadCard(th, selected) {
    return `
      <button type="button" class="row-card ${selected ? "selected" : ""}" data-select-thread="${esc(th.threadId)}">
        <div class="row-card-top">
          <span class="dot ${esc(th.status)}"></span>
          <span class="row-card-title">${esc(th.title)}</span>
          <span class="row-card-time mono">${esc(relTime(th.updatedAt))}</span>
        </div>
        <div class="row-card-meta">
          <span class="badge mono">${esc(th.model)}</span>
          <span class="badge mono">${esc(th.sandbox)}</span>
          ${th.pendingApprovalsCount > 0 ? `<span class="badge warning">${th.pendingApprovalsCount} 待审批</span>` : ""}
          ${th.originRun ? `<span class="badge primary">接管 ${esc(th.originRun.command)}</span>` : ""}
        </div>
      </button>
    `;
  }

  function renderRunDetailPane(run) {
    if (!run) {
      return `
        <div class="empty-state">
          <div class="empty-title">暂无选中的 Skill 编排任务</div>
          <div>在 Antigravity 主对话使用 <code>/agy-orch</code> 派出 Codex 后，运行记录会实时出现在这里。</div>
        </div>
      `;
    }

    const findings = run.parsedOutput?.kind === "review" ? run.parsedOutput.findings : [];
    const shownFindings = state.blockingOnly ? findings.filter((f) => f.blocking || f.unresolvedBlocking) : findings;

    const banners = [];
    if (run.boundaryViolation) {
      banners.push(`
        <div class="banner error">
          <div class="banner-body">
            <strong>边界违规（verdict_valid = false）</strong>：检测到越界改动：${run.boundaryViolations.map((p) => `<code>${esc(p)}</code>`).join(", ")}
          </div>
        </div>
      `);
    }
    if (run.freshnessStatus === "stale_by_code_change" || run.freshnessStatus === "invalid_boundary") {
      banners.push(`
        <div class="banner warning">
          <div class="banner-body">
            <strong>审阅结论已过期（${esc(run.freshnessStatus)}）</strong>：审阅后工作区代码发生了变更。
            <div class="banner-actions">
              <button type="button" class="btn xs" data-check-freshness="${esc(run.runId)}">重新校验新鲜度</button>
              <button type="button" class="btn xs" data-share-run="${esc(run.runId)}">发回主对话复审</button>
            </div>
          </div>
        </div>
      `);
    }
    if (run.failureKind) {
      banners.push(`
        <div class="banner error">
          <div class="banner-body">
            <strong>执行异常（${esc(run.failureKind)}）</strong>：${esc(run.failureMessage || "详见 stderr")}
          </div>
        </div>
      `);
    }

    let tabBody = "";
    if (state.runSubtab === "stream") {
      const items = run.events?.items || [];
      if (items.length === 0) {
        tabBody = `<div class="empty-state"><div>${run.executionStatus === "running" ? "等待 JSONL 事件输出…" : "无原始事件记录"}</div></div>`;
      } else {
        tabBody = items
          .map((ev) => {
            const badgeCls = ev.status === "failed" ? "error" : ev.status === "running" ? "warning" : "";
            let body = "";
            if (ev.command) {
              body = `<pre class="code-pre">${esc(ev.command.cmd)}\n${ev.command.outputTail ? `\n${ev.command.outputTail}` : ""}</pre>`;
            } else if (ev.fileChanges?.length) {
              body = ev.fileChanges
                .map((c) => `<div><span class="badge mono">${esc(c.kind)}</span> <code>${esc(c.path)}</code></div>`)
                .join("");
            } else if (ev.text) {
              body = `<div class="md-body">${renderMarkdown(ev.text)}</div>`;
            } else if (ev.mcpCall) {
              body = `<pre class="code-pre">${esc(ev.mcpCall.server)}/${esc(ev.mcpCall.tool)}\n${esc(ev.mcpCall.argsPreview || "")}\n${esc(ev.mcpCall.resultPreview || "")}</pre>`;
            }
            const openAttr = ev.itemType === "error" ? "open" : "";
            return `
              <details class="exec-block" ${openAttr}>
                <summary>
                  <span class="badge ${badgeCls} mono">${esc(ev.itemType)}</span>
                  <span class="truncate" style="flex:1">${esc(ev.title)}</span>
                  ${ev.command?.exitCode !== null && ev.command?.exitCode !== undefined ? `<span class="badge mono ${ev.command.exitCode === 0 ? "success" : "error"}">exit ${ev.command.exitCode}</span>` : ""}
                </summary>
                ${body ? `<div class="exec-block-body">${body}</div>` : ""}
              </details>
            `;
          })
          .join("");
      }
      if (run.stderrTail?.lines?.length) {
        tabBody += `
          <details class="exec-block">
            <summary><span class="badge warning mono">stderr</span><span>${run.stderrTail.lineCount} 行</span></summary>
            <div class="exec-block-body"><pre class="code-pre">${esc(run.stderrTail.lines.join("\n"))}</pre></div>
          </details>
        `;
      }
    } else if (state.runSubtab === "findings") {
      if (findings.length === 0) {
        tabBody = `<div class="empty-state"><div>当前任务无结构化 Review Findings</div></div>`;
      } else {
        tabBody = `
          <div class="seg-row" style="justify-content:space-between">
            <span class="badge">总计 ${findings.length} · 阻塞 ${run.findingCounts?.blocking || 0} · 未解阻塞 ${run.findingCounts?.unresolvedBlocking || 0}</span>
            <label style="display:inline-flex;align-items:center;gap:4px;font-size:11.5px;cursor:pointer">
              <input type="checkbox" id="chk-blocking-only" ${state.blockingOnly ? "checked" : ""} /> 仅看阻塞
            </label>
          </div>
          ${shownFindings
            .map((f) => {
              const draft = state.disposeDrafts.get(f.id) || {
                action: f.disposition?.action || "",
                reason: f.disposition?.reason || "",
                counterEvidence: f.disposition?.counterEvidence || "",
              };
              const dispBadge = f.disposition
                ? `<span class="badge ${f.disposition.blockingAfter ? "warning" : "success"}">${esc(f.disposition.action)}</span>`
                : `<span class="badge warning">待裁决</span>`;
              return `
                <div class="finding-card ${f.unresolvedBlocking ? "blocking" : ""}">
                  <div class="row-card-top">
                    <span class="badge mono">${esc(f.id)}</span>
                    <span class="badge">${esc(f.category)}</span>
                    ${f.blocking ? `<span class="badge error">BLOCKING</span>` : ""}
                    <span class="row-card-title">${esc(f.title)}</span>
                    ${dispBadge}
                  </div>
                  <div class="finding-kv">
                    <div class="finding-k">证据</div>
                    <div class="finding-v">
                      ${esc(f.evidence)}
                      ${f.files?.length ? `<div class="row-card-meta" style="margin-top:4px">${f.files.map((fp) => `<button type="button" class="chip mono" data-open-file="${esc(fp)}" data-open-cwd="${esc(run.effectiveCwd)}">${esc(fp)}</button>`).join("")}</div>` : ""}
                    </div>
                    <div class="finding-k">触发</div><div class="finding-v">${esc(f.trigger)}</div>
                    <div class="finding-k">影响</div><div class="finding-v">${esc(f.impact)}</div>
                    <div class="finding-k">最小修复</div><div class="finding-v">${esc(f.minimalFix)}</div>
                  </div>
                  <div class="dispose-bar">
                    <div class="dispose-row">
                      <select class="field-select" style="max-width:190px" data-dispose-action="${esc(f.id)}">
                        <option value="">选择裁决动作…</option>
                        <option value="accept" ${draft.action === "accept" ? "selected" : ""}>accept (采纳)</option>
                        <option value="minimal_fix" ${draft.action === "minimal_fix" ? "selected" : ""}>minimal_fix (最小修复)</option>
                        <option value="reject_overdesign" ${draft.action === "reject_overdesign" ? "selected" : ""}>reject_overdesign (驳回过度设计)</option>
                        <option value="defer" ${draft.action === "defer" ? "selected" : ""}>defer (延后)</option>
                        <option value="request_evidence" ${draft.action === "request_evidence" ? "selected" : ""}>request_evidence (要求补证)</option>
                        <option value="dispute_false_positive" ${draft.action === "dispute_false_positive" ? "selected" : ""}>dispute_false_positive (误报异议)</option>
                      </select>
                      <input type="text" class="field-input" style="flex:1;min-width:140px" placeholder="填写裁决理由…" value="${esc(draft.reason)}" data-dispose-reason="${esc(f.id)}" />
                      <button type="button" class="btn sm primary" data-save-dispose="${esc(f.id)}" data-run-id="${esc(run.runId)}">保存裁决</button>
                    </div>
                    ${
                      draft.action === "dispute_false_positive"
                        ? `<input type="text" class="field-input" placeholder="反证（dispute_false_positive 必填）…" value="${esc(draft.counterEvidence)}" data-dispose-counter="${esc(f.id)}" />`
                        : ""
                    }
                  </div>
                </div>
              `;
            })
            .join("")}
        `;
      }
    } else if (state.runSubtab === "diff") {
      const files = run.changedFiles || [];
      if (files.length === 0) {
        tabBody = `<div class="empty-state"><div>当前任务未检测到工作区文件改动</div></div>`;
      } else {
        tabBody = files
          .map((f) => {
            const isOpen = state.expandedDiffFile === f.path;
            const diffObj = state.diffCache.get(`${run.runId}:${f.path}`);
            return `
              <div class="exec-block">
                <div style="display:flex;align-items:center;gap:6px;padding:7px 10px">
                  <button type="button" class="btn ghost sm" style="flex:1;justify-content:flex-start;min-width:0" data-toggle-diff="${esc(f.path)}" data-run-id="${esc(run.runId)}">
                    <span class="badge mono">${esc(f.status)}</span>
                    <span class="mono truncate">${esc(f.path)}</span>
                    ${f.additions !== null ? `<span class="badge success mono">+${f.additions}</span>` : ""}
                    ${f.deletions !== null ? `<span class="badge error mono">-${f.deletions}</span>` : ""}
                    ${!f.inScope ? `<span class="badge error">越界</span>` : ""}
                  </button>
                  <button type="button" class="btn xs" data-open-file="${esc(f.path)}" data-open-cwd="${esc(run.effectiveCwd)}">打开</button>
                </div>
                ${
                  isOpen
                    ? `<div class="exec-block-body">
                        ${
                          diffObj?.loading
                            ? `<div class="shimmer-text">正在加载 Diff…</div>`
                            : diffObj?.error
                              ? `<div class="banner error">${esc(diffObj.error)}</div>`
                              : `<div class="diff-box">${renderDiffHtml(diffObj?.unifiedDiff || "")}</div>`
                        }
                      </div>`
                    : ""
                }
              </div>
            `;
          })
          .join("");
      }
    } else {
      const outSummary =
        run.parsedOutput?.kind === "review"
          ? run.parsedOutput.summary
          : run.parsedOutput?.kind === "delegate"
            ? run.parsedOutput.summary
            : run.parsedOutput?.kind === "dispatch"
              ? run.parsedOutput.text
              : "";
      tabBody = `
        <div class="finding-card">
          <div class="finding-kv">
            <div class="finding-k">Run ID</div><div class="finding-v mono">${esc(run.runId)}</div>
            <div class="finding-k">Task ID</div><div class="finding-v mono">${esc(run.taskId)}</div>
            <div class="finding-k">会话归属</div><div class="finding-v mono">${esc(run.conversationId || "(按工作区匹配)")} · ${esc(run.matchSource)}</div>
            <div class="finding-k">后端配置</div><div class="finding-v mono">${esc(run.backend)} / ${esc(run.model || "default")} / ${esc(run.effort || "default")} / ${esc(run.sandbox)}</div>
            <div class="finding-k">执行目录</div><div class="finding-v mono">${esc(run.effectiveCwd)}</div>
            ${run.worktreePath ? `<div class="finding-k">Worktree</div><div class="finding-v mono">${esc(run.worktreePath)}</div>` : ""}
            <div class="finding-k">Session</div><div class="finding-v mono">${esc(run.backendSessionId || "无")}</div>
            <div class="finding-k">状态</div><div class="finding-v mono">${esc(run.executionStatus)} / ${esc(run.acceptanceStatus)} / ${esc(run.freshnessStatus)}</div>
          </div>
        </div>
        ${outSummary ? `<div class="finding-card"><div class="md-body">${renderMarkdown(outSummary)}</div></div>` : ""}
      `;
    }

    return `
      <div class="detail-head">
        <div class="detail-head-row">
          ${state.layout === "aux_pane" ? `<button type="button" class="btn sm ghost" data-back-runs="1">← 列表</button>` : ""}
          <span class="dot ${esc(run.executionStatus)}"></span>
          <span class="detail-title" title="${esc(run.goalTitle)}">${esc(run.goalTitle)}</span>
        </div>
        <div class="detail-head-row" style="flex-wrap:wrap;gap:6px">
          <span class="badge primary mono">${esc(run.command)}</span>
          <span class="badge mono">${esc(run.backend)}${run.model ? ` · ${esc(run.model)}` : ""}</span>
          <span class="badge mono">${esc(run.sandbox)}</span>
          <span class="spacer"></span>
          ${
            run.executionStatus === "running"
              ? `<button type="button" class="btn sm danger" data-cancel-run="${esc(run.runId)}">中止运行</button>`
              : run.linkedThreadId
                ? `<button type="button" class="btn sm primary" data-select-thread="${esc(run.linkedThreadId)}">打开已接管对话</button>`
                : `<button type="button" class="btn sm primary" data-takeover-run="${esc(run.runId)}" ${run.canTakeover ? "" : "disabled"} title="${run.canTakeover ? "使用 backend_session_id 在 Phase 2 GUI 中接管续聊" : "仅已结束且携带 session_id 的 Codex 任务可接管"}">接管续聊</button>`
          }
          <button type="button" class="btn sm" data-share-run="${esc(run.runId)}">发回主对话</button>
        </div>
      </div>
      <div class="subtabs" role="tablist">
        <button type="button" class="subtab ${state.runSubtab === "stream" ? "active" : ""}" data-run-subtab="stream">动态流 <span class="badge mono">${run.events?.totalCount || 0}</span></button>
        <button type="button" class="subtab ${state.runSubtab === "findings" ? "active" : ""}" data-run-subtab="findings">审阅意见 ${findings.length ? `<span class="badge ${run.findingCounts?.unresolvedBlocking ? "error" : ""} mono">${findings.length}</span>` : ""}</button>
        <button type="button" class="subtab ${state.runSubtab === "diff" ? "active" : ""}" data-run-subtab="diff">改动 Diff ${run.changedFiles?.length ? `<span class="badge mono">${run.changedFiles.length}</span>` : ""}</button>
        <button type="button" class="subtab ${state.runSubtab === "overview" ? "active" : ""}" data-run-subtab="overview">概览</button>
      </div>
      <div class="scroll-body">
        ${banners.join("")}
        ${tabBody}
      </div>
    `;
  }

  function renderApprovalCard(appr) {
    let payloadHtml = "";
    if (appr.kind === "commandExecution" && appr.commandPayload) {
      payloadHtml = `
        <pre class="code-pre">${esc(appr.commandPayload.command)}</pre>
        <div class="row-card-meta"><span class="badge mono">cwd: ${esc(shortPath(appr.commandPayload.cwd))}</span><span class="badge mono">${esc(appr.commandPayload.sandbox)}</span></div>
      `;
    } else if (appr.kind === "fileChange" && appr.fileChangePayload) {
      payloadHtml = appr.fileChangePayload.files
        .map(
          (f) => `
            <div><span class="badge mono">${esc(f.kind)}</span> <code>${esc(f.path)}</code></div>
            ${f.unifiedDiff ? `<div class="diff-box">${renderDiffHtml(f.unifiedDiff)}</div>` : ""}
          `
        )
        .join("");
    } else if (appr.kind === "permissions" && appr.permissionsPayload) {
      payloadHtml = appr.permissionsPayload.scopes
        .map((s) => `<div><strong>${esc(s.label)}</strong>: <code>${esc(s.detail)}</code></div>`)
        .join("");
    } else if (appr.kind === "requestUserInput" && appr.userInputPayload) {
      const draftVal = state.userInputDrafts.get(appr.approvalId) || "";
      payloadHtml = `
        <div>${esc(appr.userInputPayload.question)}</div>
        ${
          appr.userInputPayload.options?.length
            ? `<div class="seg-row">${appr.userInputPayload.options
                .map(
                  (o) =>
                    `<button type="button" class="btn sm" data-approve-option="${esc(o.id)}" data-appr-id="${esc(appr.approvalId)}" data-thread-id="${esc(appr.threadId)}">${esc(o.label)}</button>`
                )
                .join("")}</div>`
            : ""
        }
        ${
          appr.userInputPayload.allowFreeText
            ? `<div class="dispose-row">
                <input type="${appr.userInputPayload.isSecret ? "password" : "text"}" class="field-input" style="flex:1" placeholder="输入回复…" value="${esc(draftVal)}" data-user-input-box="${esc(appr.approvalId)}" />
                <button type="button" class="btn sm primary" data-submit-user-input="${esc(appr.approvalId)}" data-thread-id="${esc(appr.threadId)}">提交</button>
              </div>`
            : ""
        }
      `;
    }

    const isDenying = state.denyDraftApprovalId === appr.approvalId;
    const actionsHtml =
      appr.kind === "requestUserInput"
        ? `<div class="dispose-row"><button type="button" class="btn sm danger" data-appr-act="deny" data-appr-id="${esc(appr.approvalId)}" data-thread-id="${esc(appr.threadId)}">取消并中止</button></div>`
        : `
          <div class="dispose-row">
            <button type="button" class="btn sm primary" data-appr-act="allow" data-appr-id="${esc(appr.approvalId)}" data-thread-id="${esc(appr.threadId)}">允许 (Allow)</button>
            ${appr.kind !== "permissions" ? `<button type="button" class="btn sm" data-appr-act="allow_session" data-appr-id="${esc(appr.approvalId)}" data-thread-id="${esc(appr.threadId)}">本会话允许</button>` : ""}
            <button type="button" class="btn sm danger" data-appr-act="deny" data-appr-id="${esc(appr.approvalId)}" data-thread-id="${esc(appr.threadId)}">拒绝 (Deny)</button>
            <button type="button" class="btn xs ghost" data-toggle-deny-reason="${esc(appr.approvalId)}">附理由拒绝</button>
          </div>
          ${
            isDenying
              ? `<div class="dispose-row">
                  <input type="text" class="field-input" style="flex:1" placeholder="告诉 Codex 为什么拒绝或替代方案…" value="${esc(state.denyReasonText)}" data-deny-reason-input="1" />
                  <button type="button" class="btn sm danger" data-appr-act="deny_with_reason" data-appr-id="${esc(appr.approvalId)}" data-thread-id="${esc(appr.threadId)}">确认拒绝</button>
                </div>`
              : ""
          }
        `;

    return `
      <div class="approval-card ${appr.riskLevel === "high" ? "high" : ""}" id="appr-${esc(appr.approvalId)}">
        <div class="row-card-top">
          <span class="badge ${appr.riskLevel === "high" ? "error" : "warning"}">待审批 · ${esc(appr.kind)}</span>
          <span class="row-card-title">${esc(appr.title)}</span>
        </div>
        ${appr.reason ? `<div style="font-size:12px;color:var(--ao-fg-muted)">${esc(appr.reason)}</div>` : ""}
        ${payloadHtml}
        ${actionsHtml}
      </div>
    `;
  }

  function renderCodexPane() {
    const cap = state.capabilities?.codexAppServer;
    if (cap && !cap.available) {
      return `
        <div class="empty-state">
          <div class="empty-title">未检测到 Codex CLI</div>
          <div>${esc(cap.errorMessage || "请先安装并登录 Codex CLI，Phase 1 Skill 观测不受影响。")}</div>
          <button type="button" class="btn primary" data-retry-codex="1">重试检测</button>
        </div>
      `;
    }

    const th = state.selectedThreadDetail;
    const models = state.capabilities?.models || [];
    const sandboxes = getSandboxOptions();
    const approvalPolicies = getApprovalPolicyOptions();
    const activeModel = th?.model || state.draftConfig.model || models[0]?.id || "";
    const availableEfforts = getModelEfforts(activeModel);
    const activeEffort =
      (th?.effort && availableEfforts.includes(th.effort) ? th.effort : null) ||
      (state.draftConfig.effort && availableEfforts.includes(state.draftConfig.effort) ? state.draftConfig.effort : null) ||
      availableEfforts[0];
    const availableTiers = getModelServiceTiers(activeModel);
    const activeTier = th?.serviceTier || state.draftConfig.serviceTier || "default";
    const activeSandbox = th?.sandbox || state.draftConfig.sandbox || sandboxes[0]?.id || "read-only";
    const activePolicy = th?.approvalPolicy || state.draftConfig.approvalPolicy || approvalPolicies[0]?.id || "on-request";
    const isStreaming = th?.status === "running" || th?.status === "waiting_approval";

    const configGrid = `
      <div class="config-grid">
        <div class="field-group">
          <label class="field-label" style="display:flex;align-items:center;justify-content:space-between">
            <span>Model (${models.length})</span>
            <button type="button" class="btn xs ghost" style="padding:0 4px;font-size:10.5px" data-refresh-models="1" ${state.loadingModels ? "disabled" : ""}>${state.loadingModels ? "加载中…" : "↻ 刷新"}</button>
          </label>
          <select class="field-select" data-cfg-field="model">
            ${
              models.length
                ? models.map((m) => `<option value="${esc(m.id)}" ${m.id === activeModel ? "selected" : ""}>${esc(m.label || m.id)}</option>`).join("")
                : `<option value="">${state.loadingModels ? "正在获取最新模型列表…" : "点击上方刷新获取模型"}</option>`
            }
          </select>
        </div>
        <div class="field-group">
          <label class="field-label">Effort</label>
          <select class="field-select" data-cfg-field="effort">
            ${availableEfforts.map((e) => `<option value="${esc(e)}" ${e === activeEffort ? "selected" : ""}>${esc(e)}</option>`).join("")}
          </select>
        </div>
        ${
          availableTiers.length > 0
            ? `<div class="field-group">
                <label class="field-label">Service Tier</label>
                <select class="field-select" data-cfg-field="serviceTier">
                  ${availableTiers.map((t) => `<option value="${esc(t.id)}" ${t.id === activeTier ? "selected" : ""}>${esc(t.label)}</option>`).join("")}
                </select>
              </div>`
            : ""
        }
        <div class="field-group">
          <label class="field-label">Sandbox</label>
          <select class="field-select" data-cfg-field="sandbox">
            ${sandboxes.map((s) => `<option value="${esc(s.id)}" ${s.id === activeSandbox ? "selected" : ""}>${esc(s.label)}</option>`).join("")}
          </select>
        </div>
        <div class="field-group">
          <label class="field-label">审批策略</label>
          <select class="field-select" data-cfg-field="approvalPolicy">
            ${approvalPolicies.map((p) => `<option value="${esc(p.id)}" ${p.id === activePolicy ? "selected" : ""}>${esc(p.label)}</option>`).join("")}
          </select>
        </div>
        ${state.capabilities?.computerUse?.enabled ? `<div class="field-group" id="slot-config-cu"><label class="field-label">Computer Use</label><span class="badge primary">已启用</span></div>` : ""}
      </div>
    `;

    const threadSelectorRow =
      state.layout === "aux_pane"
        ? `
          <div class="detail-head-row">
            <select class="field-select" style="flex:1;min-width:0" data-switch-thread="1">
              <option value="">选择 Codex 会话 (${state.threads.length})…</option>
              ${state.threads.map((t) => `<option value="${esc(t.threadId)}" ${t.threadId === state.selectedThreadId ? "selected" : ""}>${esc(t.title)} (${esc(t.status)})</option>`).join("")}
            </select>
            <button type="button" class="btn sm primary" data-open-new-thread="1">+ 新建</button>
          </div>
        `
        : `
          <div class="detail-head-row">
            <span class="dot ${esc(th?.status || "idle")}"></span>
            <span class="detail-title">${esc(th ? th.title : "Codex工作台")}</span>
            ${th ? `<span class="badge mono">${esc(shortPath(th.cwd))}</span>` : ""}
            <button type="button" class="btn sm primary" data-open-new-thread="1">+ 新建会话</button>
          </div>
        `;

    const configSection =
      state.layout === "aux_pane"
        ? `
          <div class="config-bar">
            ${threadSelectorRow}
            <button type="button" class="config-pill-btn" data-toggle-cfg="1">
              <span class="mono truncate" style="flex:1">${esc(shortPath(th?.cwd || state.draftConfig.cwd || "未选目录"))} · ${esc(activeModel)} · ${esc(activeEffort)} · ${esc(activeSandbox)}</span>
              <span>${state.configExpanded ? "▴" : "▾"}</span>
            </button>
            ${state.configExpanded ? configGrid : ""}
          </div>
        `
        : `
          <div class="config-bar">
            ${threadSelectorRow}
            ${configGrid}
          </div>
        `;

    if (!th) {
      return `
        ${configSection}
        <div class="empty-state">
          <div class="empty-title">开始一个 Codex CLI 交互会话</div>
          <div>支持流式推理、命令/文件改动审批、运行中 Steer 插话、急停，或从 Phase 1 任务一键接管续聊。</div>
          <button type="button" class="btn primary" data-open-new-thread="1">+ 新建 Codex 会话</button>
        </div>
      `;
    }

    const stickyApproval =
      th.pendingApprovals?.length > 0
        ? `
          <div class="sticky-approval-bar">
            <span><strong>等待审批</strong>：${th.pendingApprovals.length} 项待确认</span>
            <button type="button" class="btn xs primary" data-jump-approval="${esc(th.pendingApprovals[0].approvalId)}">定位审批卡片</button>
          </div>
        `
        : "";

    const originBanner = th.originRun
      ? `
        <div class="banner primary">
          <div class="banner-body">
            <strong>接管自 Skill 任务</strong>：<span class="mono">${esc(th.originRun.command)}</span> · <span class="mono">${esc(th.originRun.runId)}</span>
            ${th.originRun.summary ? `<div style="margin-top:3px;color:var(--ao-fg-2)">${esc(th.originRun.summary)}</div>` : ""}
          </div>
          <button type="button" class="btn xs" data-select-run="${esc(th.originRun.runId)}">查看原任务</button>
        </div>
      `
      : "";

    const turnsHtml = (th.turns || [])
      .map((turn) => {
        if (turn.role === "user") {
          return `
            <div class="user-msg">
              ${turn.isSteer ? `<div style="margin-bottom:4px"><span class="badge primary">Steer · 运行中插话</span></div>` : ""}
              ${esc(turn.userText || "")}
            </div>
          `;
        }
        const blocksHtml = (turn.blocks || [])
          .map((b) => {
            if (b.kind === "reasoning") {
              return `
                <details class="exec-block" ${b.status === "streaming" ? "open" : ""}>
                  <summary>
                    <span class="badge">推理</span>
                    <span class="${b.status === "streaming" ? "shimmer-text" : ""} truncate" style="flex:1">${esc(b.summary || "思考中…")}</span>
                    ${b.durationMs ? `<span class="badge mono">${(b.durationMs / 1000).toFixed(1)}s</span>` : ""}
                  </summary>
                  <div class="exec-block-body"><pre class="code-pre">${esc(b.fullText || "")}</pre></div>
                </details>
              `;
            }
            if (b.kind === "command") {
              return `
                <details class="exec-block" ${b.status === "running" ? "open" : ""}>
                  <summary>
                    <span class="dot ${b.status === "running" ? "running" : b.status === "failed" ? "error" : "success"}"></span>
                    <span class="mono truncate" style="flex:1">${esc(b.command || "command")}</span>
                    ${b.exitCode !== null && b.exitCode !== undefined ? `<span class="badge mono ${b.exitCode === 0 ? "success" : "error"}">exit ${b.exitCode}</span>` : ""}
                  </summary>
                  <div class="exec-block-body"><pre class="code-pre">${esc(b.output || "(无输出)")}</pre></div>
                </details>
              `;
            }
            if (b.kind === "file_diff") {
              return `
                <details class="exec-block" open>
                  <summary>
                    <span class="badge mono">${esc(b.changeKind || "M")}</span>
                    <span class="mono truncate" style="flex:1">${esc(b.path)}</span>
                    <span class="badge success mono">+${b.additions || 0}</span>
                    <span class="badge error mono">-${b.deletions || 0}</span>
                  </summary>
                  <div class="exec-block-body"><div class="diff-box">${renderDiffHtml(b.unifiedDiff)}</div></div>
                </details>
              `;
            }
            if (b.kind === "mcp_tool") {
              return `
                <details class="exec-block">
                  <summary>
                    <span class="badge mono">${esc(b.server)}/${esc(b.tool)}</span>
                    <span class="truncate" style="flex:1">${esc(b.summary || "")}</span>
                  </summary>
                  <div class="exec-block-body"><pre class="code-pre">${esc(b.summary || "")}</pre></div>
                </details>
              `;
            }
            if (b.kind === "markdown") {
              return `<div class="md-body">${renderMarkdown(b.text)}</div>`;
            }
            return "";
          })
          .join("");

        return `
          <div class="assistant-turn">
            ${blocksHtml || (turn.status === "streaming" ? `<div class="shimmer-text">Codex 正在处理…</div>` : "")}
            ${
              turn.status !== "streaming"
                ? `<div class="turn-footer">
                    <span class="badge mono">${esc(turn.status)}</span>
                    ${turn.durationMs ? `<span class="mono">${(turn.durationMs / 1000).toFixed(1)}s</span>` : ""}
                    <span class="spacer"></span>
                    <button type="button" class="btn xs ghost" data-share-thread="${esc(th.threadId)}" data-turn-id="${esc(turn.turnId)}">发回主对话</button>
                  </div>`
                : ""
            }
          </div>
        `;
      })
      .join("");

    const approvalsHtml = (th.pendingApprovals || []).map(renderApprovalCard).join("");

    return `
      ${configSection}
      ${stickyApproval}
      <div id="slot-permission-banner"></div>
      <div class="chat-scroll" id="chat-scroll">
        <div class="chat-stage-inner">
          ${originBanner}
          ${turnsHtml || `<div class="empty-state"><div>会话已就绪，输入指令开始与 Codex 协作。</div></div>`}
          ${approvalsHtml}
        </div>
      </div>
      <div class="composer-wrap">
        <div class="composer-box ${isStreaming ? "streaming" : ""}">
          <textarea id="composer-input" class="composer-input" rows="2" placeholder="${
            isStreaming
              ? "Codex 执行中… 输入内容可实时插话（Steer），无需中断当前轮次"
              : "向 Codex 提问或下达改动任务…（Enter 发送，Shift+Enter 换行）"
          }">${esc(state.composerText)}</textarea>
          <div class="composer-foot">
            <span class="badge mono">${esc(shortPath(th.cwd))}${th.worktreePath ? " · WT" : ""}</span>
            <span class="spacer"></span>
            ${
              isStreaming
                ? `<button type="button" class="btn sm danger" data-interrupt="1">急停</button>
                   <button type="button" class="btn sm primary" data-send-turn="1" ${state.composerText.trim() && !state.submittingTurn ? "" : "disabled"}>插话 (Steer)</button>`
                : `<button type="button" class="btn sm primary" data-send-turn="1" ${state.composerText.trim() && !state.submittingTurn ? "" : "disabled"}>发送</button>`
            }
          </div>
        </div>
      </div>
    `;
  }

  function renderInspector() {
    if (!state.showInspector || state.layout !== "sidebar") return "";
    if (state.domain === "codex" && state.selectedThreadDetail) {
      const th = state.selectedThreadDetail;
      return `
        <aside class="inspector-pane">
          <div class="nav-section-head"><span>会话上下文</span></div>
          <div class="finding-card">
            <div class="finding-kv">
              <div class="finding-k">目录</div><div class="finding-v mono">${esc(th.cwd)}</div>
              <div class="finding-k">沙箱</div><div class="finding-v mono">${esc(th.sandbox)}</div>
              <div class="finding-k">审批</div><div class="finding-v mono">${esc(th.approvalPolicy)}</div>
            </div>
          </div>
          <div class="nav-section-head"><span>涉及文件 (${th.touchedFiles?.length || 0})</span></div>
          ${
            th.touchedFiles?.length
              ? th.touchedFiles
                  .map(
                    (f) =>
                      `<div class="row-card-meta"><span class="badge mono">${esc(f.status)}</span><button type="button" class="chip mono" data-open-file="${esc(f.path)}" data-open-cwd="${esc(th.cwd)}">${esc(f.path)}</button></div>`
                  )
                  .join("")
              : `<div style="font-size:12px;color:var(--ao-fg-muted)">暂无文件改动</div>`
          }
          <div class="nav-section-head"><span>审批审计 (${th.approvalHistory?.length || 0})</span></div>
          ${
            th.approvalHistory?.length
              ? th.approvalHistory
                  .slice(-10)
                  .reverse()
                  .map(
                    (h) =>
                      `<div class="finding-card" style="padding:7px 9px"><div class="row-card-meta"><span class="badge ${h.decision === "deny" ? "error" : "success"}">${esc(h.decision)}</span><span class="truncate" style="flex:1;font-size:11.5px">${esc(h.title)}</span></div></div>`
                  )
                  .join("")
              : `<div style="font-size:12px;color:var(--ao-fg-muted)">暂无审批记录</div>`
          }
        </aside>
      `;
    }
    return "";
  }

  function renderModals() {
    let html = "";
    if (state.newThreadModalOpen) {
      const workspacePaths = state.workspaceUris.map(uriToFsPath).filter(Boolean);
      const defaultCwd = state.draftConfig.cwd || workspacePaths[0] || "";
      const models = state.capabilities?.models || [];
      const sandboxes = getSandboxOptions();
      const approvalPolicies = getApprovalPolicyOptions();
      const selectedModel = state.draftConfig.model || models[0]?.id || "";
      const efforts = getModelEfforts(selectedModel);
      const selectedEffort = efforts.includes(state.draftConfig.effort) ? state.draftConfig.effort : efforts[0];
      const tiers = getModelServiceTiers(selectedModel);
      const selectedTier = state.draftConfig.serviceTier || "default";
      const selectedSandbox = state.draftConfig.sandbox || sandboxes[0]?.id || "read-only";
      const selectedPolicy = state.draftConfig.approvalPolicy || approvalPolicies[0]?.id || "on-request";
      html += `
        <div class="modal-backdrop" data-modal-backdrop="1">
          <div class="modal-card">
            <div class="modal-head">
              <span>新建 Codex 交互会话</span>
              <button type="button" class="icon-btn" data-close-modal="1" aria-label="关闭">✕</button>
            </div>
            <div class="modal-body">
              <div class="field-group">
                <label class="field-label">工作目录 (cwd)</label>
                <input type="text" class="field-input mono" id="new-th-cwd" list="workspace-uri-list" value="${esc(defaultCwd)}" placeholder="/abs/path/to/repo" />
                ${
                  workspacePaths.length > 0
                    ? `<datalist id="workspace-uri-list">${workspacePaths.map((p) => `<option value="${esc(p)}"></option>`).join("")}</datalist>`
                    : ""
                }
              </div>
              <label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;cursor:pointer">
                <input type="checkbox" id="new-th-wt" ${state.draftConfig.useWorktree ? "checked" : ""} />
                使用独立 Git Worktree 隔离改动
              </label>
              <div class="config-grid">
                <div class="field-group">
                  <label class="field-label" style="display:flex;align-items:center;justify-content:space-between">
                    <span>Model (${models.length})</span>
                    <button type="button" class="btn xs ghost" style="padding:0 4px;font-size:10.5px" data-refresh-models="1" ${state.loadingModels ? "disabled" : ""}>${state.loadingModels ? "加载中…" : "↻ 刷新"}</button>
                  </label>
                  <select class="field-select" id="new-th-model">
                    ${
                      models.length
                        ? models.map((m) => `<option value="${esc(m.id)}" ${m.id === selectedModel ? "selected" : ""}>${esc(m.label || m.id)}</option>`).join("")
                        : `<option value="">${state.loadingModels ? "正在拉取 Codex 模型列表…" : "暂无可用模型"}</option>`
                    }
                  </select>
                </div>
                <div class="field-group">
                  <label class="field-label">Effort</label>
                  <select class="field-select" id="new-th-effort">
                    ${efforts.map((e) => `<option value="${esc(e)}" ${e === selectedEffort ? "selected" : ""}>${esc(e)}</option>`).join("")}
                  </select>
                </div>
                ${
                  tiers.length > 0
                    ? `<div class="field-group">
                        <label class="field-label">Service Tier</label>
                        <select class="field-select" id="new-th-tier">
                          ${tiers.map((t) => `<option value="${esc(t.id)}" ${t.id === selectedTier ? "selected" : ""}>${esc(t.label)}</option>`).join("")}
                        </select>
                      </div>`
                    : ""
                }
                <div class="field-group">
                  <label class="field-label">Sandbox</label>
                  <select class="field-select" id="new-th-sandbox">
                    ${sandboxes.map((s) => `<option value="${esc(s.id)}" ${s.id === selectedSandbox ? "selected" : ""}>${esc(s.label)}</option>`).join("")}
                  </select>
                </div>
                <div class="field-group">
                  <label class="field-label">审批策略</label>
                  <select class="field-select" id="new-th-policy">
                    ${approvalPolicies.map((p) => `<option value="${esc(p.id)}" ${p.id === selectedPolicy ? "selected" : ""}>${esc(p.label)}</option>`).join("")}
                  </select>
                </div>
              </div>
            </div>
            <div class="modal-foot">
              <button type="button" class="btn" data-close-modal="1">取消</button>
              <button type="button" class="btn primary" data-confirm-new-thread="1">创建会话</button>
            </div>
          </div>
        </div>
      `;
    }

    if (state.shareModal) {
      html += `
        <div class="modal-backdrop" data-modal-backdrop="1">
          <div class="modal-card">
            <div class="modal-head">
              <span>${esc(state.shareModal.title)}</span>
              <button type="button" class="icon-btn" data-close-modal="1" aria-label="关闭">✕</button>
            </div>
            <div class="modal-body">
              <div style="font-size:12px;color:var(--ao-fg-muted)">确认或编辑后将通过宿主 Agent API 发回当前 Antigravity 主对话：</div>
              <textarea id="share-md-input" class="field-input mono" rows="10" style="resize:vertical">${esc(state.shareModal.markdown)}</textarea>
            </div>
            <div class="modal-foot">
              <button type="button" class="btn" data-close-modal="1">取消</button>
              <button type="button" class="btn primary" data-confirm-share="1" ${state.shareModal.sending ? "disabled" : ""}>${state.shareModal.sending ? "发送中…" : "发送到主对话"}</button>
            </div>
          </div>
        </div>
      `;
    }
    return html;
  }

  function render() {
    try {
      const root = document.getElementById("app");
      if (!root) return;
      const activeEl = document.activeElement;
      const preserveComposer = activeEl?.id === "composer-input";
      const selStart = preserveComposer ? activeEl.selectionStart : null;
      const selEnd = preserveComposer ? activeEl.selectionEnd : null;

      root.setAttribute("data-layout", state.layout);

      const assetBanner = state.assetChanged
        ? `<div class="sticky-approval-bar"><span>检测到界面代码已更新</span><button type="button" class="btn xs primary" onclick="location.reload()">点击热刷新</button></div>`
        : "";

      const runFiltersHtml = `
        <div class="filter-bar">
          <div class="seg-row">
            <button type="button" class="chip ${state.runScope === "conversation" ? "active" : ""}" data-run-scope="conversation">当前对话</button>
            <button type="button" class="chip ${state.runScope === "workspace" ? "active" : ""}" data-run-scope="workspace">当前工作区</button>
            <button type="button" class="chip ${state.runScope === "all" ? "active" : ""}" data-run-scope="all">全部</button>
          </div>
          <div class="seg-row">
            ${["all", "review-changes", "review-plan", "delegate", "dispatch"]
              .map(
                (cmd) =>
                  `<button type="button" class="chip ${state.runCommandFilter === cmd ? "active" : ""}" data-run-cmd="${cmd}">${cmd === "all" ? "全部指令" : cmd}</button>`
              )
              .join("")}
          </div>
        </div>
      `;

      if (state.layout === "sidebar") {
        const stageHtml =
          state.domain === "settings"
            ? renderSettingsPane()
            : state.domain === "runs"
              ? renderRunDetailPane(state.selectedRunDetail)
              : renderCodexPane();

        root.innerHTML = `
          ${assetBanner}
          <div class="workspace-grid">
            <aside class="side-nav">
              <div class="side-nav-head">
                <span class="brand-title">Codex工作台</span>
                <span class="spacer"></span>
                <button type="button" class="btn xs primary" data-open-new-thread="1">+ 新对话</button>
                <button type="button" class="icon-btn" data-open-settings="1" title="设置与热更新">⚙</button>
                <button type="button" class="icon-btn" data-manual-refresh="1" title="刷新">↻</button>
              </div>
              ${runFiltersHtml}
              <div class="side-nav-scroll">
                <div class="nav-section-head">
                  <span>Skill 编排任务 (${state.runs.length})</span>
                </div>
                ${
                  state.runs.length
                    ? state.runs.map((r) => renderRunCard(r, state.domain === "runs" && state.selectedRunId === r.runId)).join("")
                    : `<div style="font-size:12px;color:var(--ao-fg-muted);padding:6px">暂无匹配的任务记录</div>`
                }
                <div class="nav-section-head" style="margin-top:6px">
                  <span>Codex 交互会话 (${state.threads.length})</span>
                </div>
                ${
                  state.threads.length
                    ? state.threads.map((t) => renderThreadCard(t, state.domain === "codex" && state.selectedThreadId === t.threadId)).join("")
                    : `<div style="font-size:12px;color:var(--ao-fg-muted);padding:6px">点击「+ 新对话」或在任务详情中「接管续聊」</div>`
                }
              </div>
            </aside>
            <main class="main-stage">${stageHtml}</main>
            ${renderInspector()}
          </div>
          ${renderModals()}
        `;
      } else {
        const bodyHtml =
          state.domain === "settings"
            ? renderSettingsPane()
            : state.domain === "codex"
              ? renderCodexPane()
              : state.selectedRunId && state.selectedRunDetail
                ? renderRunDetailPane(state.selectedRunDetail)
                : `
                  ${runFiltersHtml}
                  <div class="scroll-body">
                    ${
                      state.runs.length
                        ? state.runs.map((r) => renderRunCard(r, false)).join("")
                        : `<div class="empty-state"><div class="empty-title">暂无 Skill 派出任务</div><div>在主对话调用 <code>/agy-orch</code> 后将自动在此展示，或切换到「Codex 对话」直接交互。</div></div>`
                    }
                  </div>
                `;

        root.innerHTML = `
          ${assetBanner}
          <header class="topbar">
            <div class="domain-seg" role="tablist">
              <button type="button" class="domain-btn ${state.domain === "runs" ? "active" : ""}" data-domain="runs">
                任务观测
                ${state.summary.runningSkillRunsCount > 0 ? `<span class="badge success mono">${state.summary.runningSkillRunsCount}</span>` : ""}
              </button>
              <button type="button" class="domain-btn ${state.domain === "codex" ? "active" : ""}" data-domain="codex">
                Codex 对话
                ${state.summary.pendingApprovalsCount > 0 ? `<span class="badge warning mono">${state.summary.pendingApprovalsCount}</span>` : ""}
              </button>
            </div>
            <button type="button" class="icon-btn ${state.domain === "settings" ? "active" : ""}" data-open-settings="1" title="设置与热更新">⚙</button>
            <button type="button" class="icon-btn" data-manual-refresh="1" title="刷新">↻</button>
          </header>
          <main class="main-stage">${bodyHtml}</main>
          ${renderModals()}
        `;
      }

      const roleSlot = root.querySelector("#role-form-slot");
      if (roleSlot) {
        if (!roleForm) {
          roleForm = document.createElement("div");
          globalThis.agyOrchRoleForm.mountRoleForm(roleForm, apiJson, { showLimits: true });
        }
        roleSlot.append(roleForm);
      } else {
        roleForm = null;
      }

      if (preserveComposer) {
        const el = document.getElementById("composer-input");
        if (el) {
          el.focus();
          if (selStart !== null && selEnd !== null) {
            el.setSelectionRange(selStart, selEnd);
          }
        }
      }
    } catch (err) {
      showFatalError("渲染异常", err);
    }
  }

  // =========================================================================
  // Event Delegation
  // =========================================================================
  document.addEventListener("click", (e) => {
    // Clicking directly on the dark backdrop outside .modal-card closes the modal
    if (e.target && e.target.dataset && e.target.dataset.modalBackdrop) {
      state.newThreadModalOpen = false;
      state.shareModal = null;
      render();
      return;
    }

    const target = e.target.closest("[data-domain],[data-open-settings],[data-check-update],[data-hot-update],[data-hot-reload],[data-refresh-models],[data-manual-refresh],[data-run-scope],[data-run-cmd],[data-select-run],[data-back-runs],[data-run-subtab],[data-cancel-run],[data-check-freshness],[data-save-dispose],[data-takeover-run],[data-share-run],[data-toggle-diff],[data-open-file],[data-select-thread],[data-open-new-thread],[data-confirm-new-thread],[data-close-modal],[data-toggle-cfg],[data-send-turn],[data-interrupt],[data-appr-act],[data-toggle-deny-reason],[data-approve-option],[data-submit-user-input],[data-jump-approval],[data-share-thread],[data-confirm-share],[data-retry-codex]");
    if (!target) return;

    if (target.dataset.refreshModels) {
      refreshCodexModels({ forceRefresh: true });
      return;
    }
    if (target.dataset.openSettings) {
      state.domain = state.domain === "settings" ? "runs" : "settings";
      if (state.domain === "settings") loadUpdateStatus({ fetchRemote: false });
      render();
      return;
    }
    if (target.dataset.checkUpdate) {
      loadUpdateStatus({ fetchRemote: true });
      return;
    }
    if (target.dataset.hotUpdate) {
      handleHotUpdate();
      return;
    }
    if (target.dataset.hotReload) {
      handleHotReload();
      return;
    }
    if (target.dataset.domain) {
      state.domain = target.dataset.domain;
      if (state.domain === "codex") {
        if (!state.capabilities?.modelsLoaded) refreshCodexModels({ forceRefresh: false });
        refreshThreadsList({ syncServer: true }).then(render).catch(() => {});
      }
      pollTick();
      return;
    }
    if (target.dataset.manualRefresh) {
      pollTick();
      return;
    }
    if (target.dataset.runScope) {
      state.runScope = target.dataset.runScope;
      pollTick();
      return;
    }
    if (target.dataset.runCmd) {
      state.runCommandFilter = target.dataset.runCmd;
      pollTick();
      return;
    }
    if (target.dataset.selectRun) {
      selectRun(target.dataset.selectRun);
      return;
    }
    if (target.dataset.backRuns) {
      state.selectedRunId = null;
      state.selectedRunDetail = null;
      render();
      return;
    }
    if (target.dataset.runSubtab) {
      state.runSubtab = target.dataset.runSubtab;
      render();
      return;
    }
    if (target.dataset.cancelRun) {
      handleCancelRun(target.dataset.cancelRun);
      return;
    }
    if (target.dataset.checkFreshness) {
      handleCheckFreshness(target.dataset.checkFreshness);
      return;
    }
    if (target.dataset.saveDispose) {
      handleSaveDisposition(target.dataset.runId, target.dataset.saveDispose);
      return;
    }
    if (target.dataset.takeoverRun) {
      handleTakeoverRun(target.dataset.takeoverRun);
      return;
    }
    if (target.dataset.shareRun) {
      openShareModalForRun(target.dataset.shareRun);
      return;
    }
    if (target.dataset.toggleDiff) {
      loadRunDiff(target.dataset.runId, target.dataset.toggleDiff);
      return;
    }
    if (target.dataset.openFile) {
      openFileInHost(target.dataset.openCwd || "", target.dataset.openFile);
      return;
    }
    if (target.dataset.selectThread) {
      state.selectedThreadId = target.dataset.selectThread;
      state.domain = "codex";
      refreshSelectedThreadDetail(0).then(render);
      return;
    }
    if (target.dataset.openNewThread) {
      if (!state.draftConfig.cwd && state.workspaceUris[0]) {
        state.draftConfig.cwd = uriToFsPath(state.workspaceUris[0]);
      }
      state.newThreadModalOpen = true;
      render();
      if (!state.capabilities?.modelsLoaded) {
        refreshCodexModels({ forceRefresh: false });
      }
      return;
    }
    if (target.dataset.confirmNewThread) {
      const cwdEl = document.getElementById("new-th-cwd");
      const wtEl = document.getElementById("new-th-wt");
      const modelEl = document.getElementById("new-th-model");
      const effortEl = document.getElementById("new-th-effort");
      const tierEl = document.getElementById("new-th-tier");
      const sbEl = document.getElementById("new-th-sandbox");
      const polEl = document.getElementById("new-th-policy");
      if (cwdEl) state.draftConfig.cwd = cwdEl.value.trim();
      if (wtEl) state.draftConfig.useWorktree = wtEl.checked;
      if (modelEl && modelEl.value) state.draftConfig.model = modelEl.value;
      if (effortEl && effortEl.value) state.draftConfig.effort = effortEl.value;
      if (tierEl && tierEl.value) state.draftConfig.serviceTier = tierEl.value;
      if (sbEl && sbEl.value) state.draftConfig.sandbox = sbEl.value;
      if (polEl && polEl.value) state.draftConfig.approvalPolicy = polEl.value;
      handleCreateThread();
      return;
    }
    if (target.dataset.closeModal) {
      state.newThreadModalOpen = false;
      state.shareModal = null;
      render();
      return;
    }
    if (target.dataset.toggleCfg) {
      state.configExpanded = !state.configExpanded;
      render();
      return;
    }
    if (target.dataset.sendTurn) {
      handleSendOrSteer();
      return;
    }
    if (target.dataset.interrupt) {
      handleInterrupt();
      return;
    }
    if (target.dataset.toggleDenyReason) {
      const id = target.dataset.toggleDenyReason;
      state.denyDraftApprovalId = state.denyDraftApprovalId === id ? null : id;
      render();
      return;
    }
    if (target.dataset.apprAct) {
      const act = target.dataset.apprAct;
      const threadId = target.dataset.threadId;
      const apprId = target.dataset.apprId;
      if (act === "deny_with_reason") {
        handleApprovalDecision(threadId, apprId, "deny", { reason: state.denyReasonText });
      } else {
        handleApprovalDecision(threadId, apprId, act);
      }
      return;
    }
    if (target.dataset.approveOption) {
      handleApprovalDecision(target.dataset.threadId, target.dataset.apprId, "answer", {
        selectedOptionId: target.dataset.approveOption,
      });
      return;
    }
    if (target.dataset.submitUserInput) {
      const apprId = target.dataset.submitUserInput;
      const answerText = state.userInputDrafts.get(apprId) || "";
      handleApprovalDecision(target.dataset.threadId, apprId, "answer", { answerText });
      return;
    }
    if (target.dataset.jumpApproval) {
      const el = document.getElementById(`appr-${target.dataset.jumpApproval}`);
      if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    if (target.dataset.shareThread) {
      openShareModalForThread(target.dataset.shareThread, target.dataset.turnId);
      return;
    }
    if (target.dataset.confirmShare) {
      const ta = document.getElementById("share-md-input");
      if (ta && state.shareModal) state.shareModal.markdown = ta.value;
      confirmShareToHost();
      return;
    }
    if (target.dataset.retryCodex) {
      handleRetryCodex();
    }
  });

  document.addEventListener("change", (e) => {
    const el = e.target;
    if (el.id === "chk-blocking-only") {
      state.blockingOnly = el.checked;
      render();
      return;
    }
    if (el.dataset?.disposeAction) {
      const fid = el.dataset.disposeAction;
      const prev = state.disposeDrafts.get(fid) || {};
      state.disposeDrafts.set(fid, { ...prev, action: el.value });
      render();
      return;
    }
    if (el.id === "new-th-model") {
      state.draftConfig.model = el.value;
      const efforts = getModelEfforts(el.value);
      if (!efforts.includes(state.draftConfig.effort)) {
        const m = (state.capabilities?.models || []).find((x) => x.id === el.value);
        state.draftConfig.effort = m?.defaultEffort && efforts.includes(m.defaultEffort) ? m.defaultEffort : efforts[0];
      }
      render();
      return;
    }
    if (el.id === "new-th-effort") {
      state.draftConfig.effort = el.value;
      return;
    }
    if (el.id === "new-th-tier") {
      state.draftConfig.serviceTier = el.value;
      return;
    }
    if (el.id === "new-th-sandbox") {
      state.draftConfig.sandbox = el.value;
      return;
    }
    if (el.id === "new-th-policy") {
      state.draftConfig.approvalPolicy = el.value;
      return;
    }
    if (el.id === "new-th-wt") {
      state.draftConfig.useWorktree = el.checked;
      return;
    }
    if (el.dataset?.cfgField) {
      state.draftConfig[el.dataset.cfgField] = el.value;
      if (state.selectedThreadDetail) {
        state.selectedThreadDetail[el.dataset.cfgField] = el.value;
      }
      if (el.dataset.cfgField === "model") {
        const efforts = getModelEfforts(el.value);
        if (!efforts.includes(state.draftConfig.effort)) {
          const m = (state.capabilities?.models || []).find((x) => x.id === el.value);
          state.draftConfig.effort = m?.defaultEffort && efforts.includes(m.defaultEffort) ? m.defaultEffort : efforts[0];
          if (state.selectedThreadDetail) state.selectedThreadDetail.effort = state.draftConfig.effort;
        }
        render();
      }
      return;
    }
    if (el.dataset?.switchThread) {
      state.selectedThreadId = el.value || null;
      refreshSelectedThreadDetail(0).then(render);
    }
  });

  document.addEventListener("input", (e) => {
    const el = e.target;
    if (el.id === "composer-input") {
      state.composerText = el.value;
      const sendBtn = document.querySelector("[data-send-turn]");
      if (sendBtn) sendBtn.disabled = !state.composerText.trim() || state.submittingTurn;
      return;
    }
    if (el.dataset?.disposeReason) {
      const fid = el.dataset.disposeReason;
      const prev = state.disposeDrafts.get(fid) || {};
      state.disposeDrafts.set(fid, { ...prev, reason: el.value });
      return;
    }
    if (el.dataset?.disposeCounter) {
      const fid = el.dataset.disposeCounter;
      const prev = state.disposeDrafts.get(fid) || {};
      state.disposeDrafts.set(fid, { ...prev, counterEvidence: el.value });
      return;
    }
    if (el.dataset?.denyReasonInput) {
      state.denyReasonText = el.value;
      return;
    }
    if (el.dataset?.userInputBox) {
      state.userInputDrafts.set(el.dataset.userInputBox, el.value);
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && (state.newThreadModalOpen || state.shareModal)) {
      state.newThreadModalOpen = false;
      state.shareModal = null;
      render();
      return;
    }
    if (e.target?.id === "composer-input" && e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      handleSendOrSteer();
    }
  });

  if (typeof ResizeObserver === "function") {
    const ro = new ResizeObserver(() => {
      const w = window.innerWidth;
      const nextLayout = w >= 860 ? "sidebar" : "aux_pane";
      const nextInspector = w >= 1240;
      if (nextLayout !== state.layout || nextInspector !== state.showInspector) {
        state.layout = nextLayout;
        state.showInspector = nextInspector;
        render();
      }
    });
    ro.observe(document.documentElement);
  }

  // =========================================================================
  // Boot
  // =========================================================================
  (async function boot() {
    try {
      render();
      sidecar.onWorkspaceChange((uris) => {
        state.workspaceUris = Array.isArray(uris) ? uris : [];
        if (!state.draftConfig.cwd && state.workspaceUris[0]) {
          state.draftConfig.cwd = uriToFsPath(state.workspaceUris[0]);
        }
        pollTick();
      });
      try {
        const uris = await sidecar.getWorkspaceUris();
        if (Array.isArray(uris)) {
          state.workspaceUris = uris;
          if (!state.draftConfig.cwd && uris[0]) {
            state.draftConfig.cwd = uriToFsPath(uris[0]);
          }
        }
      } catch {
        // ignore
      }
      await loadCapabilities();
      await pollTick();
    } catch (err) {
      showFatalError("初始化失败", err);
    }
  })();
})();
