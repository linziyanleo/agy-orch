/**
 * Codex Workbench (agy-orch Native Sidecar Panel Frontend · Phase 1 + Phase 2 + Settings/Hot-Update)
 * Classic IIFE script (compatible with Antigravity plugin:// & SafeContentFrame webviews).
 */
(() => {
  const i18n = globalThis.agyOrchI18n || {
    normalizeLang: (v) => (typeof v === "string" && v.trim().toLowerCase().startsWith("zh") ? "zh-CN" : "en"),
    detectInitialLang: () => "en",
    t: (_lang, key) => key,
    formatRelTime: () => "",
  };

  let currentLang = i18n.detectInitialLang();
  const tr = (key, vars) => i18n.t(currentLang, key, vars);

  function syncDocumentLang() {
    document.documentElement.lang = currentLang;
    document.title = tr("appTitle");
  }
  syncDocumentLang();

  // Compact inline SVG icon set
  const ICONS = {
    settings: '<svg class="ic sm" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
    refresh: '<svg class="ic sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36L21 8"/><path d="M21 3v5h-5"/></svg>',
    close: '<svg class="ic sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>',
    plus: '<svg class="ic xs" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    back: '<svg class="ic xs" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>',
    chevronDown: '<svg class="ic xs" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
    chevronUp: '<svg class="ic xs" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 15l-6-6-6 6"/></svg>',
    cube: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z"/><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5"/></svg>',
    chat: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
  };

  const showFatalError = (label, err) => {
    const root = document.getElementById("app");
    if (!root) return;
    const msg = err?.stack || err?.message || String(err || "Unknown error");
    root.innerHTML = `
      <div style="padding:16px;font-family:var(--ao-font,sans-serif)">
        <div class="banner error">
          <div class="banner-body">
            <strong>${esc(tr("loadErrorTitle"))} (${esc(label)})</strong>
            <pre class="code-pre" style="margin-top:8px">${esc(msg)}</pre>
            <div class="banner-actions">
              <button type="button" class="btn sm primary" onclick="location.reload()">${esc(tr("reloadPage"))}</button>
            </div>
          </div>
        </div>
      </div>
    `;
  };

  window.addEventListener("error", (ev) => {
    if (!document.querySelector(".topbar, .workspace-grid")) {
      showFatalError(tr("scriptError"), ev.error || ev.message);
    }
  });
  window.addEventListener("unhandledrejection", (ev) => {
    console.warn("[Codex Workbench] unhandledrejection:", ev.reason);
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
      setTabTitle: (t) => { document.title = t || tr("appTitle"); },
    },
  };

  // =========================================================================
  // Theme & Language Sync with Antigravity Host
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

  let roleForm = null;
  let roleFormCtrl = null;

  function applyHostLang(nextRaw) {
    const next = i18n.normalizeLang(nextRaw);
    if (!next || next === currentLang) return false;
    currentLang = next;
    syncDocumentLang();
    roleFormCtrl?.setLang?.(currentLang);
    state.lastTabTitle = undefined;
    syncHostTabTitle();
    return true;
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
      const langCandidate = body.uiLang || body.lang || body.locale || msg.uiLang || msg.lang;
      if (langCandidate && applyHostLang(langCandidate)) {
        render();
      }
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
    return i18n.formatRelTime(currentLang, iso);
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
        const encoded = encodeURIComponent(code);
        out.push(
          `<div class="code-block-wrap"><div class="code-block-bar"><span>${esc(lang || "code")}</span><button type="button" class="btn xs ghost" data-copy-code="${esc(encoded)}">${esc(tr("copyCode"))}</button></div><pre><code class="lang-${esc(lang)}">${esc(code)}</code></pre></div>`
        );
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
      return `<div class="diff-line meta">${esc(tr("noDiffContent"))}</div>`;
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

    // Top domain: 'runs' (Phase 1) | 'codex' (Phase 2) | 'settings'
    domain: "runs",
    settingsTab: "roles", // 'roles' | 'system'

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
      if (state.capabilities.uiLang) applyHostLang(state.capabilities.uiLang);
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
        showToast(tr("modelsRefreshed", { n: state.capabilities.models.length }), "success");
      }
    } catch (err) {
      if (forceRefresh) showToast(tr("modelsRefreshFailed", { msg: err.message }), "error");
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
      if (state.updateStatus?.uiLang) applyHostLang(state.updateStatus.uiLang);
      if (fetchRemote) {
        const g = state.updateStatus?.git;
        if (g?.fetchError) showToast(tr("checkFailed", { msg: g.fetchError }), "error");
        else if (!g?.remoteName) showToast(tr("msgNoUpstream"), "info");
        else if (g.hasRemoteUpdate) showToast(tr("msgUpdateAvailable"), "success");
        else showToast(tr("msgUpToDate"), "success");
      }
    } catch (err) {
      showToast(tr("checkFailed", { msg: err.message }), "error");
    } finally {
      state.checkingUpdate = false;
      render();
    }
  }

  async function waitForBackendRespawnAndReload(previousBootId) {
    state.hotUpdateMsg = tr("msgWaitingRespawn");
    render();
    const deadline = Date.now() + 18_000;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 450));
      try {
        const health = await fetch("/api/health", { cache: "no-store" }).then((response) => response.json());
        if (health?.ok && (!previousBootId || health.bootId !== previousBootId)) {
          state.hotUpdateMsg = tr("msgReloadReady");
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
    showToast(tr("msgReloadTimeout"), "error");
    render();
  }

  async function handleHotReload({ force = false } = {}) {
    if (state.hotUpdating) return;
    state.hotUpdating = true;
    state.hotUpdateMsg = tr("msgReloading");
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
    state.hotUpdateMsg = tr("msgPullingUpdate");
    render();
    try {
      const out = await apiJson("/api/system/hot-update", {
        method: "POST",
        body: JSON.stringify({ force }),
      });
      showToast(out.pulled ? tr("msgPulled") : tr("msgSynced"), "success");
      if (out.restarting) {
        await waitForBackendRespawnAndReload(out.previousBootId || state.initialBootId);
      } else if (out.reloadDeferred) {
        state.hotUpdating = false;
        state.hotUpdateMsg = "";
        showToast(tr("msgReloadDeferred"), "info");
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
    const brand = tr("appTitle");
    let next = brand;
    if (s.pendingApprovalsCount > 0) {
      next = tr("tabApprovals", { brand, n: s.pendingApprovalsCount });
    } else if (s.runningSkillRunsCount + s.runningCodexTurnsCount > 0) {
      next = tr("tabRunning", { brand, n: s.runningSkillRunsCount + s.runningCodexTurnsCount });
    } else if (s.unresolvedBlockingFindingsCount > 0) {
      next = tr("tabBlocking", { brand, n: s.unresolvedBlockingFindingsCount });
    } else if (s.staleReviewsCount > 0 && state.domain === "runs") {
      next = tr("tabStale", { brand });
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
      const langChanged = state.summary.uiLang ? applyHostLang(state.summary.uiLang) : false;
      if (state.initialBootId && state.summary.bootId && state.summary.bootId !== state.initialBootId) {
        location.reload();
        return;
      }
      if (state.initialAssetVersion && state.summary.assetVersion && state.summary.assetVersion !== state.initialAssetVersion) {
        state.assetChanged = true;
      }
      syncHostTabTitle();

      await Promise.all([refreshRunsList(), refreshThreadsList()]);
      if (state.domain === "settings" && !state.assetChanged && !langChanged) return;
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
    if (!confirm(tr("confirmCancelRun"))) return;
    try {
      const out = await apiJson(`/api/runs/${encodeURIComponent(runId)}/cancel`, { method: "POST", body: "{}" });
      state.selectedRunDetail = out.run;
      showToast(tr("runCancelled"), "success");
      await pollTick();
    } catch (err) {
      showToast(tr("cancelFailed", { msg: err.message }), "error");
    }
  }

  async function handleCheckFreshness(runId) {
    try {
      const out = await apiJson(`/api/runs/${encodeURIComponent(runId)}/check-freshness`, { method: "POST", body: "{}" });
      state.selectedRunDetail = out.run;
      showToast(tr("freshnessUpdated", { status: out.run?.freshnessStatus }), "success");
      await pollTick();
    } catch (err) {
      showToast(tr("freshnessFailed", { msg: err.message }), "error");
    }
  }

  async function handleSaveDisposition(runId, findingId) {
    const draft = state.disposeDrafts.get(findingId);
    if (!draft?.action) {
      showToast(tr("chooseDispositionFirst"), "error");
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
      showToast(tr("dispositionSaved", { id: findingId, action: draft.action }), "success");
      await pollTick();
    } catch (err) {
      showToast(tr("dispositionSaveFailed", { msg: err.message }), "error");
    }
  }

  async function handleTakeoverRun(runId) {
    try {
      showToast(tr("takingOver"));
      const out = await apiJson("/api/codex/threads/resume-from-run", {
        method: "POST",
        body: JSON.stringify({ runId }),
      });
      state.selectedThreadId = out.thread.threadId;
      state.selectedThreadDetail = out.thread;
      state.domain = "codex";
      showToast(tr("takeoverSuccess"), "success");
      await pollTick();
    } catch (err) {
      showToast(tr("takeoverFailed", { msg: err.message }), "error");
    }
  }

  async function handleCreateThread() {
    const cwd = state.draftConfig.cwd || uriToFsPath(state.workspaceUris[0]) || "";
    if (!cwd) {
      showToast(tr("cwdRequired"), "error");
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
      showToast(tr("threadCreated"), "success");
      await pollTick();
    } catch (err) {
      showToast(tr("threadCreateFailed", { msg: err.message }), "error");
    }
  }

  async function handleSendOrSteer() {
    const text = state.composerText.trim();
    if (!text || state.submittingTurn) return;
    const th = state.selectedThreadDetail;
    if (!th) {
      showToast(tr("selectThreadFirst"), "error");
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
        showToast(tr("steerSent"), "success");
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
      showToast(tr("interruptSent"), "success");
      await pollTick();
    } catch (err) {
      showToast(tr("interruptFailed", { msg: err.message }), "error");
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
      showToast(decision === "deny" ? tr("approvalDeniedToast") : tr("approvalSubmittedToast"), "success");
      await pollTick();
    } catch (err) {
      showToast(tr("approvalFailedToast", { msg: err.message }), "error");
      await pollTick();
    }
  }

  async function openShareModalForRun(runId) {
    try {
      const out = await apiJson(`/api/runs/${encodeURIComponent(runId)}/share-preview`);
      state.shareModal = { title: tr("shareRunTitle"), markdown: out.markdown, sending: false };
      render();
    } catch (err) {
      showToast(tr("sharePreviewFailed", { msg: err.message }), "error");
    }
  }

  async function openShareModalForThread(threadId, turnId) {
    try {
      const out = await apiJson(`/api/codex/threads/${encodeURIComponent(threadId)}/export-summary`, {
        method: "POST",
        body: JSON.stringify({ turnId, includeDiffStats: true }),
      });
      state.shareModal = { title: tr("shareThreadTitle"), markdown: out.markdown, sending: false };
      render();
    } catch (err) {
      showToast(tr("exportSummaryFailed", { msg: err.message }), "error");
    }
  }

  async function confirmShareToHost() {
    if (!state.shareModal || state.shareModal.sending) return;
    state.shareModal.sending = true;
    render();
    try {
      const res = await sidecar.agent.sendMessage(state.shareModal.markdown, state.conversationId || undefined);
      state.shareModal = null;
      showToast(res?.copied ? tr("shareCopiedStandalone") : tr("shareSentMain"), "success");
      render();
    } catch (err) {
      state.shareModal.sending = false;
      showToast(tr("shareFailed", { msg: err.message }), "error");
      render();
    }
  }

  async function handleRetryCodex() {
    try {
      showToast(tr("connectingCodex"));
      await apiJson("/api/codex/retry", { method: "POST", body: "{}" });
      await loadCapabilities();
      await pollTick();
      showToast(tr("codexReady"), "success");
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
    const tab = state.settingsTab === "system" ? "system" : "roles";
    const updateBadge = g?.hasRemoteUpdate
      ? `<span class="badge warning pill">${esc(tr("statusUpdateAvailable"))}</span>`
      : g?.dirty
        ? `<span class="badge warning pill">${esc(tr("statusLocalDirty"))}</span>`
        : g?.localHead
          ? `<span class="badge success pill">${esc(tr("statusUpToDate"))}</span>`
          : "";

    const tabBody =
      tab === "system"
        ? `
          ${
            state.hotUpdating
              ? `<div class="banner primary"><div class="banner-body"><strong class="shimmer-text">${esc(state.hotUpdateMsg || tr("msgPullingUpdate"))}</strong></div></div>`
              : ""
          }
          <section class="panel-card">
            <div class="panel-card-head">
              <span class="panel-card-title">${esc(tr("hotUpdateTitle"))}</span>
              ${updateBadge}
            </div>
            <div class="panel-card-desc">${esc(tr("hotUpdateDesc"))}</div>
            <div class="dispose-row">
              <button type="button" class="btn sm" data-check-update="1" ${state.checkingUpdate || state.hotUpdating ? "disabled" : ""}>${esc(state.checkingUpdate ? tr("btnChecking") : tr("btnCheckUpdate"))}</button>
              <button type="button" class="btn sm primary" data-hot-update="1" ${state.hotUpdating ? "disabled" : ""}>${esc(tr("btnHotUpdate"))}</button>
              <button type="button" class="btn sm" data-hot-reload="1" ${state.hotUpdating ? "disabled" : ""}>${esc(tr("btnHotReload"))}</button>
            </div>
            ${
              g
                ? `<div class="finding-kv">
                    <div class="finding-k">${esc(tr("kvBranchCommit"))}</div>
                    <div class="finding-v mono">${esc(g.branch || "-")} @ ${esc(g.localHead?.slice(0, 12) || "-")}${g.remoteHead ? ` (${esc(g.upstreamRef)} · ${esc(g.remoteHead.slice(0, 12))})` : ""}${g.dirty ? ` · ${esc(tr("statusLocalDirty"))}` : ""}</div>
                    <div class="finding-k">${esc(tr("kvPluginRoot"))}</div><div class="finding-v mono">${esc(g.pluginRoot || "-")}</div>
                    <div class="finding-k">${esc(tr("kvLastChecked"))}</div><div class="finding-v mono">${esc(relTime(g.checkedAt))}</div>
                  </div>`
                : ""
            }
          </section>

          <section class="panel-card">
            <div class="panel-card-head">
              <span class="panel-card-title">${esc(tr("runtimeEnvTitle"))}</span>
            </div>
            <div class="finding-kv">
              <div class="finding-k">${esc(tr("kvSidecarPid"))}</div><div class="finding-v mono">${esc(u?.pid || "-")} · ${esc(u?.bootId || cap?.bootId || "-")}</div>
              <div class="finding-k">${esc(tr("kvStateDir"))}</div><div class="finding-v mono">${esc(u?.stateDir || "~/.local/state/agy-orch")}</div>
              <div class="finding-k">${esc(tr("kvCodexCli"))}</div><div class="finding-v mono">${esc(cap?.codexAppServer?.version || tr("notDetected"))} (${esc(cap?.codexAppServer?.binaryPath || tr("notFound"))})</div>
              <div class="finding-k">${esc(tr("kvAssetVersion"))}</div><div class="finding-v mono">${esc(u?.assetVersion || cap?.assetVersion || "-")}</div>
            </div>
            <div class="dispose-row">
              <button type="button" class="btn sm" data-retry-codex="1">${esc(tr("btnReconnectCodex"))}</button>
              <button type="button" class="btn sm ghost" onclick="location.reload()">${esc(tr("btnReloadUi"))}</button>
            </div>
          </section>
        `
        : `<div id="role-form-slot"></div>`;

    return `
      <div class="detail-head">
        <div class="detail-head-row">
          <span class="detail-title">${esc(tr("settingsTitle"))}</span>
          <span class="badge mono pill">v${esc(u?.sidecarVersion || cap?.sidecarVersion || "0.1.0")}</span>
        </div>
      </div>
      <div class="subtabs" role="tablist">
        <button type="button" class="subtab ${tab === "roles" ? "active" : ""}" role="tab" aria-selected="${tab === "roles" ? "true" : "false"}" data-settings-tab="roles">${esc(tr("settingsTabRoles"))}</button>
        <button type="button" class="subtab ${tab === "system" ? "active" : ""}" role="tab" aria-selected="${tab === "system" ? "true" : "false"}" data-settings-tab="system">
          ${esc(tr("settingsTabSystem"))}
          ${g?.hasRemoteUpdate ? `<span class="dot warning"></span>` : ""}
        </button>
      </div>
      <div class="scroll-body">
        ${tabBody}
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
          ${r.findingCounts?.unresolvedBlocking ? `<span class="badge error">${esc(tr("badgeBlocking", { n: r.findingCounts.unresolvedBlocking }))}</span>` : ""}
          ${r.changedFilesCount ? `<span class="badge mono">${esc(tr("badgeFiles", { n: r.changedFilesCount }))}</span>` : ""}
          ${r.worktreePath ? `<span class="badge">Worktree</span>` : ""}
          ${r.freshnessStatus === "stale_by_code_change" ? `<span class="badge warning">${esc(tr("badgeStale"))}</span>` : ""}
          ${r.boundaryViolation ? `<span class="badge error">${esc(tr("badgeOutOfScope"))}</span>` : ""}
          ${r.linkedThreadId ? `<span class="badge success">${esc(tr("badgeTakenOver"))}</span>` : ""}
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
          ${th.pendingApprovalsCount > 0 ? `<span class="badge warning">${esc(tr("badgePendingApprovals", { n: th.pendingApprovalsCount }))}</span>` : ""}
          ${th.originRun ? `<span class="badge primary">${esc(tr("badgeTakeoverFrom", { cmd: th.originRun.command }))}</span>` : ""}
        </div>
      </button>
    `;
  }

  function renderRunDetailPane(run) {
    if (!run) {
      return `
        <div class="empty-state">
          <div class="empty-icon-ring">${ICONS.cube}</div>
          <div class="empty-title">${esc(tr("noSelectedRunTitle"))}</div>
          <div class="empty-desc">${esc(tr("noSelectedRunDesc"))}</div>
          <button type="button" class="btn sm primary" data-domain="codex">${esc(tr("switchToCodex"))}</button>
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
            <strong>${esc(tr("boundaryViolationTitle"))}</strong>: ${esc(tr("boundaryViolationDesc"))}${run.boundaryViolations.map((p) => `<code>${esc(p)}</code>`).join(", ")}
          </div>
        </div>
      `);
    }
    if (run.freshnessStatus === "stale_by_code_change" || run.freshnessStatus === "invalid_boundary") {
      banners.push(`
        <div class="banner warning">
          <div class="banner-body">
            <strong>${esc(tr("staleReviewTitle", { status: run.freshnessStatus }))}</strong>
            <div style="margin-top:2px;color:var(--ao-fg-2)">${esc(tr("staleReviewDesc"))}</div>
            <div class="banner-actions">
              <button type="button" class="btn xs" data-check-freshness="${esc(run.runId)}">${esc(tr("recheckFreshness"))}</button>
              <button type="button" class="btn xs" data-share-run="${esc(run.runId)}">${esc(tr("shareForRereview"))}</button>
            </div>
          </div>
        </div>
      `);
    }
    if (run.failureKind) {
      banners.push(`
        <div class="banner error">
          <div class="banner-body">
            <strong>${esc(tr("execFailureTitle", { kind: run.failureKind }))}</strong>: ${esc(run.failureMessage || tr("seeStderr"))}
          </div>
        </div>
      `);
    }

    let tabBody = "";
    if (state.runSubtab === "stream") {
      const items = run.events?.items || [];
      if (items.length === 0) {
        tabBody = `<div class="empty-state"><div>${esc(run.executionStatus === "running" ? tr("waitingEvents") : tr("noEvents"))}</div></div>`;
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
            <summary><span class="badge warning mono">stderr</span><span>${esc(tr("stderrLines", { n: run.stderrTail.lineCount }))}</span></summary>
            <div class="exec-block-body"><pre class="code-pre">${esc(run.stderrTail.lines.join("\n"))}</pre></div>
          </details>
        `;
      }
    } else if (state.runSubtab === "findings") {
      if (findings.length === 0) {
        tabBody = `<div class="empty-state"><div>${esc(tr("noFindings"))}</div></div>`;
      } else {
        tabBody = `
          <div class="seg-row" style="justify-content:space-between">
            <span class="badge">${esc(tr("findingsSummary", { total: findings.length, blocking: run.findingCounts?.blocking || 0, unresolved: run.findingCounts?.unresolvedBlocking || 0 }))}</span>
            <label style="display:inline-flex;align-items:center;gap:5px;font-size:11.5px;cursor:pointer">
              <input type="checkbox" id="chk-blocking-only" ${state.blockingOnly ? "checked" : ""} /> ${esc(tr("onlyBlocking"))}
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
                : `<span class="badge warning">${esc(tr("pendingDisposition"))}</span>`;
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
                    <div class="finding-k">${esc(tr("labelEvidence"))}</div>
                    <div class="finding-v">
                      ${esc(f.evidence)}
                      ${f.files?.length ? `<div class="row-card-meta" style="margin-top:4px">${f.files.map((fp) => `<button type="button" class="chip mono" data-open-file="${esc(fp)}" data-open-cwd="${esc(run.effectiveCwd)}">${esc(fp)}</button>`).join("")}</div>` : ""}
                    </div>
                    <div class="finding-k">${esc(tr("labelTrigger"))}</div><div class="finding-v">${esc(f.trigger)}</div>
                    <div class="finding-k">${esc(tr("labelImpact"))}</div><div class="finding-v">${esc(f.impact)}</div>
                    <div class="finding-k">${esc(tr("labelMinimalFix"))}</div><div class="finding-v">${esc(f.minimalFix)}</div>
                  </div>
                  <div class="dispose-bar">
                    <div class="dispose-row">
                      <select class="field-select" style="max-width:200px" data-dispose-action="${esc(f.id)}">
                        <option value="">${esc(tr("chooseDisposition"))}</option>
                        <option value="accept" ${draft.action === "accept" ? "selected" : ""}>${esc(tr("dispAccept"))}</option>
                        <option value="minimal_fix" ${draft.action === "minimal_fix" ? "selected" : ""}>${esc(tr("dispMinimalFix"))}</option>
                        <option value="reject_overdesign" ${draft.action === "reject_overdesign" ? "selected" : ""}>${esc(tr("dispRejectOverdesign"))}</option>
                        <option value="defer" ${draft.action === "defer" ? "selected" : ""}>${esc(tr("dispDefer"))}</option>
                        <option value="request_evidence" ${draft.action === "request_evidence" ? "selected" : ""}>${esc(tr("dispRequestEvidence"))}</option>
                        <option value="dispute_false_positive" ${draft.action === "dispute_false_positive" ? "selected" : ""}>${esc(tr("dispDisputeFp"))}</option>
                      </select>
                      <input type="text" class="field-input" style="flex:1;min-width:140px" placeholder="${esc(tr("dispositionReasonPlaceholder"))}" value="${esc(draft.reason)}" data-dispose-reason="${esc(f.id)}" />
                      <button type="button" class="btn sm primary" data-save-dispose="${esc(f.id)}" data-run-id="${esc(run.runId)}">${esc(tr("saveDisposition"))}</button>
                    </div>
                    ${
                      draft.action === "dispute_false_positive"
                        ? `<input type="text" class="field-input" placeholder="${esc(tr("counterEvidencePlaceholder"))}" value="${esc(draft.counterEvidence)}" data-dispose-counter="${esc(f.id)}" />`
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
        tabBody = `<div class="empty-state"><div>${esc(tr("noChangedFiles"))}</div></div>`;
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
                    ${!f.inScope ? `<span class="badge error">${esc(tr("badgeOutOfScope"))}</span>` : ""}
                  </button>
                  <button type="button" class="btn xs" data-open-file="${esc(f.path)}" data-open-cwd="${esc(run.effectiveCwd)}">${esc(tr("openFile"))}</button>
                </div>
                ${
                  isOpen
                    ? `<div class="exec-block-body">
                        ${
                          diffObj?.loading
                            ? `<div class="shimmer-text">${esc(tr("loadingDiff"))}</div>`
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
      const customJson =
        run.parsedOutput?.kind === "custom"
          ? JSON.stringify(run.parsedOutput.data, null, 2)
          : "";
      tabBody = `
        <div class="panel-card">
          <div class="finding-kv">
            <div class="finding-k">${esc(tr("kvRunId"))}</div><div class="finding-v mono">${esc(run.runId)}</div>
            <div class="finding-k">${esc(tr("kvTaskId"))}</div><div class="finding-v mono">${esc(run.taskId)}</div>
            <div class="finding-k">${esc(tr("kvAttribution"))}</div><div class="finding-v mono">${esc(run.conversationId || tr("matchedByWorkspace"))} · ${esc(run.matchSource)}</div>
            <div class="finding-k">${esc(tr("kvBackend"))}</div><div class="finding-v mono">${esc(run.backend)} / ${esc(run.model || "default")} / ${esc(run.effort || "default")} / ${esc(run.sandbox)}</div>
            <div class="finding-k">${esc(tr("kvCwd"))}</div><div class="finding-v mono">${esc(run.effectiveCwd)}</div>
            ${run.worktreePath ? `<div class="finding-k">${esc(tr("kvWorktree"))}</div><div class="finding-v mono">${esc(run.worktreePath)}</div>` : ""}
            <div class="finding-k">${esc(tr("kvSession"))}</div><div class="finding-v mono">${esc(run.backendSessionId || tr("none"))}</div>
            <div class="finding-k">${esc(tr("kvStatus"))}</div><div class="finding-v mono">${esc(run.executionStatus)} / ${esc(run.acceptanceStatus)} / ${esc(run.freshnessStatus)}</div>
          </div>
        </div>
        ${outSummary ? `<div class="panel-card"><div class="md-body">${renderMarkdown(outSummary)}</div></div>` : ""}
        ${customJson ? `<div class="panel-card"><pre class="code-pre">${esc(customJson)}</pre></div>` : ""}
      `;
    }

    return `
      <div class="detail-head">
        <div class="detail-head-row">
          ${state.layout === "aux_pane" ? `<button type="button" class="btn sm ghost" data-back-runs="1">${ICONS.back}${esc(tr("backToList"))}</button>` : ""}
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
              ? `<button type="button" class="btn sm danger" data-cancel-run="${esc(run.runId)}">${esc(tr("cancelRun"))}</button>`
              : run.linkedThreadId
                ? `<button type="button" class="btn sm primary" data-select-thread="${esc(run.linkedThreadId)}">${esc(tr("openTakenOver"))}</button>`
                : `<button type="button" class="btn sm primary" data-takeover-run="${esc(run.runId)}" ${run.canTakeover ? "" : "disabled"} title="${esc(run.canTakeover ? tr("takeoverHintReady") : tr("takeoverHintDisabled"))}">${esc(tr("takeoverRun"))}</button>`
          }
          <button type="button" class="btn sm" data-share-run="${esc(run.runId)}">${esc(tr("shareToMain"))}</button>
        </div>
      </div>
      <div class="subtabs" role="tablist">
        <button type="button" class="subtab ${state.runSubtab === "stream" ? "active" : ""}" data-run-subtab="stream">${esc(tr("subtabStream"))} <span class="badge mono">${run.events?.totalCount || 0}</span></button>
        <button type="button" class="subtab ${state.runSubtab === "findings" ? "active" : ""}" data-run-subtab="findings">${esc(tr("subtabFindings"))} ${findings.length ? `<span class="badge ${run.findingCounts?.unresolvedBlocking ? "error" : ""} mono">${findings.length}</span>` : ""}</button>
        <button type="button" class="subtab ${state.runSubtab === "diff" ? "active" : ""}" data-run-subtab="diff">${esc(tr("subtabDiff"))} ${run.changedFiles?.length ? `<span class="badge mono">${run.changedFiles.length}</span>` : ""}</button>
        <button type="button" class="subtab ${state.runSubtab === "overview" ? "active" : ""}" data-run-subtab="overview">${esc(tr("subtabOverview"))}</button>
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
                <input type="${appr.userInputPayload.isSecret ? "password" : "text"}" class="field-input" style="flex:1" placeholder="${esc(tr("approvalInputPlaceholder"))}" value="${esc(draftVal)}" data-user-input-box="${esc(appr.approvalId)}" />
                <button type="button" class="btn sm primary" data-submit-user-input="${esc(appr.approvalId)}" data-thread-id="${esc(appr.threadId)}">${esc(tr("approvalSubmit"))}</button>
              </div>`
            : ""
        }
      `;
    }

    const isDenying = state.denyDraftApprovalId === appr.approvalId;
    const actionsHtml =
      appr.kind === "requestUserInput"
        ? `<div class="dispose-row"><button type="button" class="btn sm danger" data-appr-act="deny" data-appr-id="${esc(appr.approvalId)}" data-thread-id="${esc(appr.threadId)}">${esc(tr("approvalCancelAbort"))}</button></div>`
        : `
          <div class="dispose-row">
            <button type="button" class="btn sm primary" data-appr-act="allow" data-appr-id="${esc(appr.approvalId)}" data-thread-id="${esc(appr.threadId)}">${esc(tr("approvalAllow"))}</button>
            ${appr.kind !== "permissions" ? `<button type="button" class="btn sm" data-appr-act="allow_session" data-appr-id="${esc(appr.approvalId)}" data-thread-id="${esc(appr.threadId)}">${esc(tr("approvalAllowSession"))}</button>` : ""}
            <button type="button" class="btn sm danger" data-appr-act="deny" data-appr-id="${esc(appr.approvalId)}" data-thread-id="${esc(appr.threadId)}">${esc(tr("approvalDeny"))}</button>
            <button type="button" class="btn xs ghost" data-toggle-deny-reason="${esc(appr.approvalId)}">${esc(tr("approvalDenyWithReason"))}</button>
          </div>
          ${
            isDenying
              ? `<div class="dispose-row">
                  <input type="text" class="field-input" style="flex:1" placeholder="${esc(tr("approvalDenyPlaceholder"))}" value="${esc(state.denyReasonText)}" data-deny-reason-input="1" />
                  <button type="button" class="btn sm danger" data-appr-act="deny_with_reason" data-appr-id="${esc(appr.approvalId)}" data-thread-id="${esc(appr.threadId)}">${esc(tr("approvalConfirmDeny"))}</button>
                </div>`
              : ""
          }
        `;

    return `
      <div class="approval-card ${appr.riskLevel === "high" ? "high" : ""}" id="appr-${esc(appr.approvalId)}">
        <div class="row-card-top">
          <span class="badge ${appr.riskLevel === "high" ? "error" : "warning"}">${esc(tr("approvalBadge", { kind: appr.kind }))}</span>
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
          <div class="empty-icon-ring">${ICONS.chat}</div>
          <div class="empty-title">${esc(tr("codexMissingTitle"))}</div>
          <div class="empty-desc">${esc(cap.errorMessage || tr("codexMissingDesc"))}</div>
          <button type="button" class="btn primary" data-retry-codex="1">${esc(tr("retryDetect"))}</button>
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
            <span>${esc(tr("labelModel"))} (${models.length})</span>
            <button type="button" class="btn xs ghost" style="height:18px;padding:0 4px;font-size:10.5px" data-refresh-models="1" ${state.loadingModels ? "disabled" : ""}>${esc(state.loadingModels ? tr("loading") : tr("refresh"))}</button>
          </label>
          <select class="field-select mono" data-cfg-field="model">
            ${
              models.length
                ? models.map((m) => `<option value="${esc(m.id)}" ${m.id === activeModel ? "selected" : ""}>${esc(m.label || m.id)}</option>`).join("")
                : `<option value="">${esc(state.loadingModels ? tr("fetchingModels") : tr("clickRefreshModels"))}</option>`
            }
          </select>
        </div>
        <div class="field-group">
          <label class="field-label">${esc(tr("labelEffort"))}</label>
          <select class="field-select mono" data-cfg-field="effort">
            ${availableEfforts.map((e) => `<option value="${esc(e)}" ${e === activeEffort ? "selected" : ""}>${esc(e)}</option>`).join("")}
          </select>
        </div>
        ${
          availableTiers.length > 0
            ? `<div class="field-group">
                <label class="field-label">${esc(tr("labelServiceTier"))}</label>
                <select class="field-select mono" data-cfg-field="serviceTier">
                  ${availableTiers.map((t) => `<option value="${esc(t.id)}" ${t.id === activeTier ? "selected" : ""}>${esc(t.label)}</option>`).join("")}
                </select>
              </div>`
            : ""
        }
        <div class="field-group">
          <label class="field-label">${esc(tr("labelSandbox"))}</label>
          <select class="field-select mono" data-cfg-field="sandbox">
            ${sandboxes.map((s) => `<option value="${esc(s.id)}" ${s.id === activeSandbox ? "selected" : ""}>${esc(s.label)}</option>`).join("")}
          </select>
        </div>
        <div class="field-group">
          <label class="field-label">${esc(tr("labelApprovalPolicy"))}</label>
          <select class="field-select mono" data-cfg-field="approvalPolicy">
            ${approvalPolicies.map((p) => `<option value="${esc(p.id)}" ${p.id === activePolicy ? "selected" : ""}>${esc(p.label)}</option>`).join("")}
          </select>
        </div>
        ${state.capabilities?.computerUse?.enabled ? `<div class="field-group" id="slot-config-cu"><label class="field-label">${esc(tr("labelComputerUse"))}</label><span class="badge primary">${esc(tr("enabled"))}</span></div>` : ""}
      </div>
    `;

    const threadSelectorRow =
      state.layout === "aux_pane"
        ? `
          <div class="detail-head-row">
            <select class="field-select" style="flex:1;min-width:0" data-switch-thread="1">
              <option value="">${esc(tr("selectThreadPlaceholder", { n: state.threads.length }))}</option>
              ${state.threads.map((t) => `<option value="${esc(t.threadId)}" ${t.threadId === state.selectedThreadId ? "selected" : ""}>${esc(t.title)} (${esc(t.status)})</option>`).join("")}
            </select>
            <button type="button" class="btn sm primary" data-open-new-thread="1">${ICONS.plus}${esc(tr("newChatShort"))}</button>
          </div>
        `
        : `
          <div class="detail-head-row">
            <span class="dot ${esc(th?.status || "idle")}"></span>
            <span class="detail-title">${esc(th ? th.title : tr("appTitle"))}</span>
            ${th ? `<span class="badge mono">${esc(shortPath(th.cwd))}</span>` : ""}
            <button type="button" class="btn sm primary" data-open-new-thread="1">${ICONS.plus}${esc(tr("newChatShort"))}</button>
          </div>
        `;

    const configSection =
      state.layout === "aux_pane"
        ? `
          <div class="config-bar">
            ${threadSelectorRow}
            <button type="button" class="config-pill-btn" data-toggle-cfg="1">
              <span class="mono truncate" style="flex:1">${esc(shortPath(th?.cwd || state.draftConfig.cwd || tr("noDirSelected")))} · ${esc(activeModel || "-")} · ${esc(activeEffort || "-")} · ${esc(activeSandbox)}</span>
              ${state.configExpanded ? ICONS.chevronUp : ICONS.chevronDown}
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
          <div class="empty-icon-ring">${ICONS.chat}</div>
          <div class="empty-title">${esc(tr("emptyCodexTitle"))}</div>
          <div class="empty-desc">${esc(tr("emptyCodexDesc"))}</div>
          <button type="button" class="btn primary" data-open-new-thread="1">${ICONS.plus}${esc(tr("newChat"))}</button>
        </div>
      `;
    }

    const stickyApproval =
      th.pendingApprovals?.length > 0
        ? `
          <div class="sticky-approval-bar">
            <span><strong>${esc(tr("stickyApprovalTitle"))}</strong> · ${esc(tr("stickyApprovalDesc", { n: th.pendingApprovals.length }))}</span>
            <button type="button" class="btn xs primary" data-jump-approval="${esc(th.pendingApprovals[0].approvalId)}">${esc(tr("jumpToApproval"))}</button>
          </div>
        `
        : "";

    const originBanner = th.originRun
      ? `
        <div class="banner primary">
          <div class="banner-body">
            <strong>${esc(tr("originRunBanner"))}</strong>: <span class="mono">${esc(th.originRun.command)}</span> · <span class="mono">${esc(th.originRun.runId)}</span>
            ${th.originRun.summary ? `<div style="margin-top:3px;color:var(--ao-fg-2)">${esc(th.originRun.summary)}</div>` : ""}
          </div>
          <button type="button" class="btn xs" data-select-run="${esc(th.originRun.runId)}">${esc(tr("viewOriginRun"))}</button>
        </div>
      `
      : "";

    const turnsHtml = (th.turns || [])
      .map((turn) => {
        if (turn.role === "user") {
          return `
            <div class="user-msg">
              ${turn.isSteer ? `<div style="margin-bottom:4px"><span class="badge primary">${esc(tr("steerBadge"))}</span></div>` : ""}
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
                    <span class="badge">${esc(tr("reasoningLabel"))}</span>
                    <span class="${b.status === "streaming" ? "shimmer-text" : ""} truncate" style="flex:1">${esc(b.summary || tr("thinking"))}</span>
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
                    <span class="mono truncate" style="flex:1">$ ${esc(b.command || "command")}</span>
                    ${b.exitCode !== null && b.exitCode !== undefined ? `<span class="badge mono ${b.exitCode === 0 ? "success" : "error"}">exit ${b.exitCode}</span>` : ""}
                  </summary>
                  <div class="exec-block-body"><pre class="code-pre">${esc(b.output || tr("noOutput"))}</pre></div>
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
            ${blocksHtml || (turn.status === "streaming" ? `<div class="shimmer-text">${esc(tr("codexWorking"))}</div>` : "")}
            ${
              turn.status !== "streaming"
                ? `<div class="turn-footer">
                    <span class="badge mono">${esc(turn.status)}</span>
                    ${turn.durationMs ? `<span class="mono">${(turn.durationMs / 1000).toFixed(1)}s</span>` : ""}
                    <span class="spacer"></span>
                    <button type="button" class="btn xs ghost" data-share-thread="${esc(th.threadId)}" data-turn-id="${esc(turn.turnId)}">${esc(tr("shareToMain"))}</button>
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
          ${turnsHtml || `<div class="empty-state"><div>${esc(tr("threadReadyHint"))}</div></div>`}
          ${approvalsHtml}
        </div>
      </div>
      <div class="composer-wrap">
        <div class="composer-box ${isStreaming ? "streaming" : ""}">
          <textarea id="composer-input" class="composer-input" rows="2" placeholder="${esc(
            isStreaming ? tr("composerPlaceholderStreaming") : tr("composerPlaceholderIdle")
          )}">${esc(state.composerText)}</textarea>
          <div class="composer-foot">
            <span class="badge mono">${esc(shortPath(th.cwd))}${th.worktreePath ? " · WT" : ""}</span>
            <span class="spacer"></span>
            ${
              isStreaming
                ? `<button type="button" class="btn sm danger" data-interrupt="1">${esc(tr("btnStop"))}</button>
                   <button type="button" class="btn sm primary" data-send-turn="1" ${state.composerText.trim() && !state.submittingTurn ? "" : "disabled"}>${esc(tr("btnSteer"))}</button>`
                : `<button type="button" class="btn sm primary" data-send-turn="1" ${state.composerText.trim() && !state.submittingTurn ? "" : "disabled"}>${esc(tr("btnSend"))}</button>`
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
          <div class="nav-section-head"><span>${esc(tr("inspectorContext"))}</span></div>
          <div class="panel-card">
            <div class="finding-kv">
              <div class="finding-k">${esc(tr("inspectorDir"))}</div><div class="finding-v mono">${esc(th.cwd)}</div>
              <div class="finding-k">${esc(tr("inspectorSandbox"))}</div><div class="finding-v mono">${esc(th.sandbox)}</div>
              <div class="finding-k">${esc(tr("inspectorApproval"))}</div><div class="finding-v mono">${esc(th.approvalPolicy)}</div>
            </div>
          </div>
          <div class="nav-section-head"><span>${esc(tr("inspectorTouchedFiles"))} (${th.touchedFiles?.length || 0})</span></div>
          ${
            th.touchedFiles?.length
              ? th.touchedFiles
                  .map(
                    (f) =>
                      `<div class="row-card-meta"><span class="badge mono">${esc(f.status)}</span><button type="button" class="chip mono" data-open-file="${esc(f.path)}" data-open-cwd="${esc(th.cwd)}">${esc(f.path)}</button></div>`
                  )
                  .join("")
              : `<div style="font-size:12px;color:var(--ao-fg-muted)">${esc(tr("inspectorNoFiles"))}</div>`
          }
          <div class="nav-section-head"><span>${esc(tr("inspectorAudit"))} (${th.approvalHistory?.length || 0})</span></div>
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
              : `<div style="font-size:12px;color:var(--ao-fg-muted)">${esc(tr("inspectorNoAudit"))}</div>`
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
              <span>${esc(tr("newThreadModalTitle"))}</span>
              <button type="button" class="icon-btn" data-close-modal="1" aria-label="${esc(tr("closeModalAria"))}">${ICONS.close}</button>
            </div>
            <div class="modal-body">
              <div class="field-group">
                <label class="field-label">${esc(tr("labelCwd"))}</label>
                <input type="text" class="field-input mono" id="new-th-cwd" list="workspace-uri-list" value="${esc(defaultCwd)}" placeholder="/abs/path/to/repo" />
                ${
                  workspacePaths.length > 0
                    ? `<datalist id="workspace-uri-list">${workspacePaths.map((p) => `<option value="${esc(p)}"></option>`).join("")}</datalist>`
                    : ""
                }
              </div>
              <label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;cursor:pointer">
                <input type="checkbox" id="new-th-wt" ${state.draftConfig.useWorktree ? "checked" : ""} />
                ${esc(tr("useWorktreeLabel"))}
              </label>
              <div class="config-grid">
                <div class="field-group">
                  <label class="field-label" style="display:flex;align-items:center;justify-content:space-between">
                    <span>${esc(tr("labelModel"))} (${models.length})</span>
                    <button type="button" class="btn xs ghost" style="height:18px;padding:0 4px;font-size:10.5px" data-refresh-models="1" ${state.loadingModels ? "disabled" : ""}>${esc(state.loadingModels ? tr("loading") : tr("refresh"))}</button>
                  </label>
                  <select class="field-select mono" id="new-th-model">
                    ${
                      models.length
                        ? models.map((m) => `<option value="${esc(m.id)}" ${m.id === selectedModel ? "selected" : ""}>${esc(m.label || m.id)}</option>`).join("")
                        : `<option value="">${esc(state.loadingModels ? tr("fetchingModels") : tr("noModelsAvailable"))}</option>`
                    }
                  </select>
                </div>
                <div class="field-group">
                  <label class="field-label">${esc(tr("labelEffort"))}</label>
                  <select class="field-select mono" id="new-th-effort">
                    ${efforts.map((e) => `<option value="${esc(e)}" ${e === selectedEffort ? "selected" : ""}>${esc(e)}</option>`).join("")}
                  </select>
                </div>
                ${
                  tiers.length > 0
                    ? `<div class="field-group">
                        <label class="field-label">${esc(tr("labelServiceTier"))}</label>
                        <select class="field-select mono" id="new-th-tier">
                          ${tiers.map((t) => `<option value="${esc(t.id)}" ${t.id === selectedTier ? "selected" : ""}>${esc(t.label)}</option>`).join("")}
                        </select>
                      </div>`
                    : ""
                }
                <div class="field-group">
                  <label class="field-label">${esc(tr("labelSandbox"))}</label>
                  <select class="field-select mono" id="new-th-sandbox">
                    ${sandboxes.map((s) => `<option value="${esc(s.id)}" ${s.id === selectedSandbox ? "selected" : ""}>${esc(s.label)}</option>`).join("")}
                  </select>
                </div>
                <div class="field-group">
                  <label class="field-label">${esc(tr("labelApprovalPolicy"))}</label>
                  <select class="field-select mono" id="new-th-policy">
                    ${approvalPolicies.map((p) => `<option value="${esc(p.id)}" ${p.id === selectedPolicy ? "selected" : ""}>${esc(p.label)}</option>`).join("")}
                  </select>
                </div>
              </div>
            </div>
            <div class="modal-foot">
              <button type="button" class="btn" data-close-modal="1">${esc(tr("btnCancel"))}</button>
              <button type="button" class="btn primary" data-confirm-new-thread="1">${esc(tr("btnCreateThread"))}</button>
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
              <button type="button" class="icon-btn" data-close-modal="1" aria-label="${esc(tr("closeModalAria"))}">${ICONS.close}</button>
            </div>
            <div class="modal-body">
              <div style="font-size:12px;color:var(--ao-fg-muted)">${esc(tr("shareModalDesc"))}</div>
              <textarea id="share-md-input" class="field-input mono" rows="10" style="resize:vertical">${esc(state.shareModal.markdown)}</textarea>
            </div>
            <div class="modal-foot">
              <button type="button" class="btn" data-close-modal="1">${esc(tr("btnCancel"))}</button>
              <button type="button" class="btn primary" data-confirm-share="1" ${state.shareModal.sending ? "disabled" : ""}>${esc(state.shareModal.sending ? tr("btnSending") : tr("btnSendToMain"))}</button>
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
        ? `<div class="sticky-approval-bar"><span>${esc(tr("assetUpdatedBanner"))}</span><button type="button" class="btn xs primary" onclick="location.reload()">${esc(tr("clickHotRefresh"))}</button></div>`
        : "";

      const runFiltersHtml = `
        <div class="filter-bar">
          <div class="seg-row">
            <button type="button" class="chip ${state.runScope === "conversation" ? "active" : ""}" data-run-scope="conversation">${esc(tr("scopeConversation"))}</button>
            <button type="button" class="chip ${state.runScope === "workspace" ? "active" : ""}" data-run-scope="workspace">${esc(tr("scopeWorkspace"))}</button>
            <button type="button" class="chip ${state.runScope === "all" ? "active" : ""}" data-run-scope="all">${esc(tr("scopeAll"))}</button>
          </div>
          <div class="seg-row">
            ${["all", "review-changes", "review-plan", "delegate", "dispatch"]
              .map(
                (cmd) =>
                  `<button type="button" class="chip ${state.runCommandFilter === cmd ? "active" : ""}" data-run-cmd="${cmd}">${esc(cmd === "all" ? tr("cmdAll") : cmd)}</button>`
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
                <span class="brand-title">${esc(tr("appTitle"))}</span>
                <span class="spacer"></span>
                <button type="button" class="btn xs primary" data-open-new-thread="1">${ICONS.plus}${esc(tr("newChatShort"))}</button>
                <button type="button" class="icon-btn ${state.domain === "settings" ? "active" : ""}" data-open-settings="1" title="${esc(tr("settingsTooltip"))}" aria-label="${esc(tr("settingsTooltip"))}">${ICONS.settings}</button>
                <button type="button" class="icon-btn" data-manual-refresh="1" title="${esc(tr("refreshTooltip"))}" aria-label="${esc(tr("refreshTooltip"))}">${ICONS.refresh}</button>
              </div>
              ${runFiltersHtml}
              <div class="side-nav-scroll">
                <div class="nav-section-head">
                  <span>${esc(tr("sectionRuns"))} (${state.runs.length})</span>
                </div>
                ${
                  state.runs.length
                    ? state.runs.map((r) => renderRunCard(r, state.domain === "runs" && state.selectedRunId === r.runId)).join("")
                    : `<div style="font-size:12px;color:var(--ao-fg-muted);padding:6px">${esc(tr("emptyRunsSidebar"))}</div>`
                }
                <div class="nav-section-head" style="margin-top:6px">
                  <span>${esc(tr("sectionThreads"))} (${state.threads.length})</span>
                </div>
                ${
                  state.threads.length
                    ? state.threads.map((t) => renderThreadCard(t, state.domain === "codex" && state.selectedThreadId === t.threadId)).join("")
                    : `<div style="font-size:12px;color:var(--ao-fg-muted);padding:6px">${esc(tr("emptyThreadsSidebar"))}</div>`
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
                        : `<div class="empty-state">
                            <div class="empty-icon-ring">${ICONS.cube}</div>
                            <div class="empty-title">${esc(tr("emptyRunsListTitle"))}</div>
                            <div class="empty-desc">${esc(tr("emptyRunsListDesc"))}</div>
                            <button type="button" class="btn sm primary" data-domain="codex">${esc(tr("switchToCodex"))}</button>
                          </div>`
                    }
                  </div>
                `;

        root.innerHTML = `
          ${assetBanner}
          <header class="topbar">
            <div class="domain-seg" role="tablist">
              <button type="button" class="domain-btn ${state.domain === "runs" ? "active" : ""}" data-domain="runs">
                ${esc(tr("domainRuns"))}
                ${state.summary.runningSkillRunsCount > 0 ? `<span class="badge success mono">${state.summary.runningSkillRunsCount}</span>` : ""}
              </button>
              <button type="button" class="domain-btn ${state.domain === "codex" ? "active" : ""}" data-domain="codex">
                ${esc(tr("domainCodex"))}
                ${state.summary.pendingApprovalsCount > 0 ? `<span class="badge warning mono">${state.summary.pendingApprovalsCount}</span>` : ""}
              </button>
            </div>
            <button type="button" class="icon-btn ${state.domain === "settings" ? "active" : ""}" data-open-settings="1" title="${esc(tr("settingsTooltip"))}" aria-label="${esc(tr("settingsTooltip"))}">${ICONS.settings}</button>
            <button type="button" class="icon-btn" data-manual-refresh="1" title="${esc(tr("refreshTooltip"))}" aria-label="${esc(tr("refreshTooltip"))}">${ICONS.refresh}</button>
          </header>
          <main class="main-stage">${bodyHtml}</main>
          ${renderModals()}
        `;
      }

      const roleSlot = root.querySelector("#role-form-slot");
      if (state.domain !== "settings") {
        roleForm = null;
        roleFormCtrl = null;
      } else if (roleSlot) {
        if (!roleForm) {
          roleForm = document.createElement("div");
          roleFormCtrl = globalThis.agyOrchRoleForm.mountRoleForm(roleForm, apiJson, {
            showLimits: true,
            lang: currentLang,
          });
        } else {
          roleFormCtrl?.setLang?.(currentLang);
        }
        roleSlot.append(roleForm);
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
      showFatalError(tr("renderError"), err);
    }
  }

  // =========================================================================
  // Event Delegation
  // =========================================================================
  document.addEventListener("click", (e) => {
    if (e.target && e.target.dataset && e.target.dataset.modalBackdrop) {
      state.newThreadModalOpen = false;
      state.shareModal = null;
      render();
      return;
    }

    const target = e.target.closest("[data-copy-code],[data-domain],[data-open-settings],[data-settings-tab],[data-check-update],[data-hot-update],[data-hot-reload],[data-refresh-models],[data-manual-refresh],[data-run-scope],[data-run-cmd],[data-select-run],[data-back-runs],[data-run-subtab],[data-cancel-run],[data-check-freshness],[data-save-dispose],[data-takeover-run],[data-share-run],[data-toggle-diff],[data-open-file],[data-select-thread],[data-open-new-thread],[data-confirm-new-thread],[data-close-modal],[data-toggle-cfg],[data-send-turn],[data-interrupt],[data-appr-act],[data-toggle-deny-reason],[data-approve-option],[data-submit-user-input],[data-jump-approval],[data-share-thread],[data-confirm-share],[data-retry-codex]");
    if (!target) return;

    if (target.dataset.copyCode) {
      try {
        const text = decodeURIComponent(target.dataset.copyCode);
        if (navigator.clipboard?.writeText) {
          navigator.clipboard.writeText(text).then(() => showToast(tr("copied"), "success")).catch(() => {});
        }
      } catch {
        // ignore
      }
      return;
    }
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
    if (target.dataset.settingsTab) {
      state.settingsTab = target.dataset.settingsTab;
      if (state.settingsTab === "system" && !state.updateStatus) {
        loadUpdateStatus({ fetchRemote: false });
      }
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
      showFatalError("boot", err);
    }
  })();
})();
