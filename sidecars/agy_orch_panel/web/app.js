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

  // Keep the view in the existing script entry point so running sidecars can load updated assets.
  const paths = {
    tasks: "M3 4.5h1M6.5 4.5H13M3 8h1M6.5 8H13M3 11.5h1M6.5 11.5H13",
    chat: "M2.5 3.5h11v7.5H7.5L4.5 13.5V11h-2z",
    sliders: "M2.5 5h6.5M12 5h1.5M2.5 11h1.5M7 11h6.5M10.5 3.5v3M5.5 9.5v3",
    refresh: "M13 3v3.2H9.8M12.7 6A5 5 0 1 0 13 9.5",
    search: "M7 3a4 4 0 1 0 0 8 4 4 0 1 0 0-8zM10 10l3.5 3.5",
    down: "M4.5 6.5 8 10l3.5-3.5",
    right: "M6.5 4.5 10 8l-3.5 3.5",
    left: "M9.5 3.5 5 8l4.5 4.5",
    check: "M3.5 8.5 6.5 11.5 12.5 4.5",
    x: "M4.5 4.5l7 7M11.5 4.5l-7 7",
    plus: "M8 3.5v9M3.5 8h9",
    up: "M8 12.5V3.5M4.5 7 8 3.5 11.5 7",
    stop: "M5 5h6v6H5z",
    layers: "M8 2.5 2.5 5.5 8 8.5l5.5-3zM2.5 8.5 8 11.5l5.5-3M2.5 11 8 14l5.5-3",
    term: "M2.5 3.5h11v9h-11zM5 7l1.5 1.5L5 10M8.5 10h2.5",
    review: "M9 2.5H3.5v11H8M5.5 6h3M5.5 8.5h2M11 8.5a2 2 0 1 0 0 4 2 2 0 1 0 0-4zM12.5 12l1.5 1.5",
    plan: "M6 2.5h4v2H6zM5 3.5H3.5v10h9v-10H11M5.5 9l1.5 1.5 3-3",
    delegate: "M4 2.5v11M4 6.5a3 3 0 0 0 3 3h5.5M10.5 7.5l2 2-2 2",
    dispatch: "M2.5 8h10M9.5 4.5 13 8l-3.5 3.5",
    files: "M5.5 2.5H10l3 3v8H5.5zM10 2.5v3h3M3 5v9h7",
    branch:
      "M4.5 5.5v5M11.5 5.5v.5a3 3 0 0 1-3 3h-4M4.5 2.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 1 0 0-3zM4.5 10.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 1 0 0-3zM11.5 2.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 1 0 0-3z",
    warn: "M8 2.5 14 13H2zM8 6.5v3M8 11.25v.01",
    stale: "M2.7 9.5A5.5 5.5 0 1 0 4 4.2M2.5 2.5v2.7h2.7M8 5.5V8l2 1.3",
    shield: "M8 2 3 4v4c0 3 2.2 5 5 6 2.8-1 5-3 5-6V4z",
    shieldx: "M8 2 3 4v4c0 3 2.2 5 5 6 2.8-1 5-3 5-6V4zM6.3 6.3l3.4 3.4M9.7 6.3 6.3 9.7",
    done: "M8 2a6 6 0 1 0 0 12A6 6 0 1 0 8 2zM5.5 8.2l1.8 1.8 3.2-3.6",
    fail: "M5.5 2h5L14 5.5v5L10.5 14h-5L2 10.5v-5zM6 6l4 4M10 6l-4 4",
    cancel: "M8 2a6 6 0 1 0 0 12A6 6 0 1 0 8 2zM6 6h4v4H6z",
    running: "M8 2a6 6 0 1 1-6 6",
    pending: "M8 2a6 6 0 1 0 0 12A6 6 0 1 0 8 2zM8 5v3.5M8 10.75v.01",
    copy: "M6 6h7v7.5H6zM3.5 10V2.5H10",
    open: "M9 2.5h4.5V7M13.5 2.5 7.5 8.5M11 9.5v4H2.5V5h4",
    sendmain: "M13.5 2.5 7 9M13.5 2.5l-4 11L7 9 2.5 6.5z",
    takeover: "M2.5 3.5h11v7.5H7.5L4.5 13.5V11h-2zM6 7.25h4M8 5.25v4",
    spark: "M8 2.5v3M8 10.5v3M2.5 8h3M10.5 8h3M4.5 4.5l1.3 1.3M10.2 10.2l1.3 1.3M11.5 4.5l-1.3 1.3M5.8 10.2l-1.3 1.3",
    plug: "M6 2.5v3M10 2.5v3M4.5 5.5h7v2a3.5 3.5 0 0 1-7 0zM8 11v2.5",
    msg: "M2.5 3.5h11v7.5H7.5L4.5 13.5V11h-2zM5.5 6.5h5M5.5 8.5h3",
    fdiff: "M4 2.5h5.5l3 3v8H4zM6.5 8h3M8 6.5v3M6.5 11.5h3",
    folder: "M2.5 4.5h4l1.5 1.5h5.5v7h-11z",
    server: "M3 3h10v4H3zM3 9h10v4H3zM5.5 5h.01M5.5 11h.01",
    clock: "M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 1 0 0-11zM8 5v3l2 1.3",
    power: "M8 2.5v4.5M4.6 4.6a5 5 0 1 0 6.8 0",
    download: "M8 2.5v7.5M5 7l3 3 3-3M3 13h10",
    link: "M6.5 9.5l3-3M7 4.5l1-1a2.5 2.5 0 0 1 3.5 3.5l-1 1M9 11.5l-1 1A2.5 2.5 0 0 1 4.5 9l1-1",
    edit: "M10.5 3 13 5.5 6 12.5H3.5V10z",
    trash: "M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.7 9h5.6l.7-9",
    steer: "M2.5 8h7M7 5.5 9.5 8 7 10.5M12.5 3.5v9",
    history: "M3.5 4h9M3.5 8h9M3.5 12h5.5",
  };
  const icon = (n, c = "") =>
    `<svg class="ic ${c}" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="${paths[n]}"/></svg>`;

  function workbenchViews({ esc, tr, icon, state }) {
    const commands = {
      "review-changes": ["review", "commandReview"],
      "review-plan": ["plan", "commandPlan"],
      delegate: ["delegate", "commandDelegate"],
      dispatch: ["dispatch", "commandDispatch"],
    };
    function commandName(value) {
      return commands[value] ? tr(commands[value][1]) : value;
    }
    function scopeName(scope) {
      return tr({ conversation: "scopeConversation", workspace: "scopeWorkspace", all: "scopeEverywhere" }[scope]);
    }
    function iconButton(attr, glyph, label, pressed) {
      return `<button type="button" class="icon-btn" ${attr} title="${esc(label)}" aria-label="${esc(label)}"${pressed == null ? "" : ` aria-pressed="${pressed}"`}>${icon(glyph)}</button>`;
    }
    function nav(domain, glyph, label, count, hint) {
      return `<button type="button" data-domain="${domain}" ${state.domain === domain ? 'aria-current="page"' : ""}>${icon(glyph)}${esc(tr(label))}${count ? `<span class="wb-count" aria-label="${esc(tr(hint, { n: count }))}">${count}</span>` : ""}</button>`;
    }
    function toolbar() {
      const blockers = new Map(
        [...state.scopeRuns, ...state.runs].map((r) => [r.runId, r.findingCounts?.unresolvedBlocking || 0]),
      );
      const unresolved = [...blockers.values()].reduce((sum, count) => sum + count, 0);
      const approvals = state.threads.reduce((sum, t) => sum + (t.pendingApprovalsCount || 0), 0);
      return `<header class="wb-top"><nav aria-label="${esc(tr("appTitle"))}">${nav("runs", "tasks", "tasksShort", unresolved, "badgeBlocking")}${nav("codex", "chat", "domainCodex", approvals, "badgePendingApprovals")}</nav>
        <span class="wb-sync">${esc(state.syncError ? tr("syncFailed") : state.lastSync ? tr("lastSync", { time: state.lastSync }) : "")}</span>
        ${iconButton('data-manual-refresh="1"', "refresh", tr("refreshTooltip"))}${iconButton('data-open-settings="1"', "sliders", tr("settingsTooltip"), state.domain === "settings")}</header>`;
    }
    function picker(id, label, glyph, selected, options) {
      const current = options.find((o) => o.value === selected) || options[0];
      const name = `wb-${id}`;
      return `<div class="wb-picker"><button type="button" id="${name}" aria-label="${esc(label + " · " + current.label)}" data-picker="${id}" aria-haspopup="listbox" aria-expanded="false" aria-controls="${name}-list">${icon(glyph)}<span>${esc(current.label)}</span>${icon("down", "chev")}</button>
        <div id="${name}-list" role="listbox" aria-label="${esc(label)}" hidden>${options.map((o) => `<button type="button" tabindex="-1" role="option" data-choice="${id}" ${o.disabled ? "disabled" : ""} data-value="${esc(o.value)}" aria-selected="${o.value === selected}">${icon(o.icon || glyph)}<span>${esc(o.label)}</span>${o.count == null ? "" : `<small>${o.count}</small>`}${icon("check", "tick")}</button>`).join("")}</div></div>`;
    }
    function runRow(run, duplicates) {
      const glyph =
        { completed: "done", succeeded: "done", running: "running", cancelled: "cancel", failed: "fail" }[
          run.executionStatus
        ] || "pending";
      const meta = (glyph, value) => `<span>${icon(glyph)}${esc(value)}</span>`;
      const timestamp = new Date(run.startedAt);
      const time = Number.isFinite(+timestamp)
        ? timestamp.toLocaleTimeString(document.documentElement.lang, { hour: "2-digit", minute: "2-digit" })
        : "";
      const title = run.goalTitle || run.taskId;
      return `<button type="button" class="wb-run" data-select-run="${esc(run.runId)}" aria-current="${state.selectedRunId === run.runId}" title="${esc(title)} · ${esc(run.runId)}">
        <span class="wb-status ${esc(glyph)}" role="img" aria-label="${esc(run.executionStatus)}" title="${esc(run.executionStatus)}">${icon(glyph)}</span><span class="wb-run-body"><strong>${esc(title)}</strong><span class="wb-meta">
        ${meta(commands[run.command]?.[0] || "term", commandName(run.command))}${run.round ? meta("layers", `R${run.round}/${run.maxRounds}`) : ""}
        ${run.changedFilesCount ? meta("files", tr("badgeFiles", { n: run.changedFilesCount })) : ""}${run.worktreePath ? meta("branch", "Worktree") : ""}
        ${run.freshnessStatus === "stale_by_code_change" ? meta("stale", tr("badgeStale")) : ""}${run.boundaryViolation ? meta("shieldx", tr("badgeOutOfScope")) : ""}${run.linkedThreadId ? meta("chat", tr("badgeTakenOver")) : ""}
        ${duplicates.get(title) > 1 ? `<code>${esc(run.runId)}</code>` : ""}</span>
        ${run.executionStatus === "running" && run.liveActivity?.summary ? `<span class="wb-live">${esc(run.liveActivity.summary)}</span>` : ""}</span><time datetime="${esc(run.startedAt)}">${esc(time)}</time></button>`;
    }
    function heading(title, count) {
      return `<h3 class="wb-heading">${esc(title)}<small>${count}</small></h3>`;
    }
    function list() {
      const all = state.scopeRuns;
      const query = state.runQuery.trim().toLocaleLowerCase();
      const hits = state.runs.filter((r) =>
        [r.goalTitle, r.taskId, r.runId, r.command, commandName(r.command)].some((v) =>
          String(v || "")
            .toLocaleLowerCase()
            .includes(query),
        ),
      );
      const matches = new Set(hits.map((r) => r.runId));
      const hidden = all.reduce((n, r) => n + (matches.has(r.runId) ? 0 : r.findingCounts?.unresolvedBlocking || 0), 0);
      const filtered = Boolean(query || state.runCommandFilter !== "all");
      const entries = new Set([...Object.keys(commands), ...all.map((r) => r.command), state.runCommandFilter]);
      entries.delete("all");
      const cmdOptions = [
        { value: "all", label: tr("cmdAll"), count: all.length },
        ...Array.from(entries, (v) => ({
          value: v,
          label: commandName(v),
          icon: commands[v]?.[0],
          count: v === state.runCommandFilter ? state.runs.length : all.filter((r) => r.command === v).length,
        })),
      ];
      let html = `<div class="wb-list-head"><label class="wb-search">${icon("search")}<input type="search" id="run-search" aria-label="${esc(tr("runSearch"))}" placeholder="${esc(tr("runSearch"))}" value="${esc(state.runQuery)}"><kbd>/</kbd></label>
        <div class="wb-filters">${picker(
          "scope",
          tr("scopeLabel"),
          "layers",
          state.runScope,
          ["conversation", "workspace", "all"].map((v) => ({ value: v, label: scopeName(v) })),
        )}${picker("command", tr("commandLabel"), "term", state.runCommandFilter, cmdOptions)}</div></div>`;
      html += '<div class="side-nav-scroll wb-list">';
      if (state.syncError)
        html += `<div class="banner error" role="alert">${esc(tr("syncFailed"))} · ${esc(state.syncError)}</div>`;
      if (filtered)
        html += `<div class="wb-filter-note">${esc(tr("resultCount", { n: hits.length }))}<button data-clear-filters>${esc(tr("clearFilters"))}</button></div>`;
      if (hidden && filtered)
        html += `<div class="wb-hidden">${icon("warn")}<span>${esc(tr("hiddenBlocking", { n: hidden }))}</span></div>`;
      const blocked = hits.filter((r) => r.findingCounts?.unresolvedBlocking);
      const approvals = state.threads.filter((t) => t.pendingApprovalsCount > 0);
      const queueItem = (attr, glyph, title, detail) =>
        `<button type="button" ${attr}>${icon(glyph)}<span><strong>${esc(title)}</strong><small>${esc(detail)}</small></span>${icon("right")}</button>`;
      if (blocked.length || approvals.length) {
        html += heading(
          tr("needsAttention"),
          blocked.reduce((n, r) => n + r.findingCounts.unresolvedBlocking, 0) +
            approvals.reduce((n, t) => n + t.pendingApprovalsCount, 0),
        );
        html +=
          '<div class="wb-queue">' +
          blocked
            .map((r) =>
              queueItem(
                `data-review-run="${esc(r.runId)}"`,
                "warn",
                r.goalTitle || r.taskId,
                [
                  tr("badgeBlocking", { n: r.findingCounts.unresolvedBlocking }),
                  commandName(r.command),
                  r.freshnessStatus === "stale_by_code_change" ? tr("badgeStale") : "",
                ]
                  .filter(Boolean)
                  .join(" · "),
              ),
            )
            .join("") +
          approvals
            .map((t) =>
              queueItem(
                `data-review-thread="${esc(t.threadId)}"`,
                "pending",
                t.title,
                tr("badgePendingApprovals", { n: t.pendingApprovalsCount }),
              ),
            )
            .join("") +
          "</div>";
      }
      const groups = new Map(),
        duplicates = new Map();
      for (const run of hits) {
        const title = run.goalTitle || run.taskId;
        duplicates.set(title, (duplicates.get(title) || 0) + 1);
        if (run.findingCounts?.unresolvedBlocking) continue;
        const date = new Date(run.startedAt);
        const key =
          run.executionStatus === "running"
            ? "running"
            : Number.isFinite(+date)
              ? date.toLocaleDateString(document.documentElement.lang, {
                  year: "numeric",
                  month: "short",
                  day: "numeric",
                })
              : "—";
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(run);
      }
      const group = (label, rows) =>
        heading(label, rows.length) + `<div class="wb-rows">${rows.map((r) => runRow(r, duplicates)).join("")}</div>`;
      if (groups.has("running")) {
        html += group(tr("runningNow"), groups.get("running"));
        groups.delete("running");
      }
      for (const [date, rows] of groups) html += group(date, rows);
      if (!hits.length)
        html += `<div class="wb-empty">${icon("search")}<h3>${esc(tr(filtered ? "noMatches" : "emptyRunsListTitle"))}</h3><p>${esc(scopeName(state.runScope))} · ${esc(state.runCommandFilter === "all" ? tr("cmdAll") : commandName(state.runCommandFilter))}</p>
        ${filtered ? `<button class="btn" data-clear-filters>${esc(tr("clearFilters"))}</button>` : ""} ${state.runScope !== "all" ? `<button class="btn" data-widen-scope>${esc(tr("widenScope"))}</button>` : ""}</div>`;
      return html + `<p class="wb-foot">${esc(tr("recentRunsLimit"))}</p></div>`;
    }
    return { toolbar, list, picker, commandName, iconButton };
  }

  const ICONS = {
    settings: icon("sliders"),
    refresh: icon("refresh"),
    close: icon("x"),
    plus: icon("plus"),
    back: icon("left"),
    chevronDown: icon("down"),
    chevronUp: icon("down", "wb-up"),
    cube: icon("layers"),
    chat: icon("chat"),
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
    isStandalone: true,
    fetch: (u, o) => fetch(u, o),
    getWorkspaceUris: async () => [],
    onWorkspaceChange: () => () => {},
    agent: {
      sendMessage: async (msg) => {
        await navigator.clipboard.writeText(msg);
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
    layout: window.innerWidth >= 900 ? "sidebar" : "aux_pane",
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
    findingFilter: "all",
    eventFilter: "all",
    runQuery: "",
    scopeRuns: [],
    lastSync: "",
    syncError: "",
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
    threadDrafts: new Map(),
    threadOverrides: new Map(),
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
  const views = workbenchViews({esc, tr, icon, state});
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

  function runsQuery(command) {
    return new URLSearchParams({
      scope: state.runScope,
      conversationId: state.conversationId,
      workspaceUris: state.workspaceUris.join(","),
      command,
      limit: "50",
    }).toString();
  }

  async function refreshRunsList() {
    const query = runsQuery(state.runCommandFilter),
      scope = runsQuery("all");
    const scoped = apiJson(`/api/runs?${scope}`);
    const [all, filtered] = await Promise.all([scoped, query === scope ? scoped : apiJson(`/api/runs?${query}`)]);
    if (query !== runsQuery(state.runCommandFilter)) return;
    state.scopeRuns = all.runs || [];
    state.runs = filtered.runs || [];
    if (state.layout === "sidebar" && !state.selectedRunId && state.runs.length)
      state.selectedRunId = state.runs[0].runId;
  }

  async function refreshSelectedRunDetail() {
    if (!state.selectedRunId) {
      state.selectedRunDetail = null;
      return;
    }
    const id = state.selectedRunId;
    const qs = new URLSearchParams({
      conversationId: state.conversationId,
      workspaceUris: state.workspaceUris.join(","),
      eventsLimit: "250",
    });
    const detail = await apiJson(`/api/runs/${encodeURIComponent(id)}?${qs}`);
    if(state.selectedRunId===id) state.selectedRunDetail=detail;
  }

  function activateThread(id, detail = null) {
    if (state.selectedThreadId !== id) {
      if (state.selectedThreadId) state.threadDrafts.set(state.selectedThreadId, state.composerText);
      state.composerText = state.threadDrafts.get(id) || "";
      state.selectedThreadDetail = null;
      state.denyDraftApprovalId = null;
      state.denyReasonText = "";
    }
    state.selectedThreadId = id;
    if (detail) state.selectedThreadDetail = detail;
  }

  async function showThread(id, approval = false) {
    activateThread(id);
    state.domain = "codex";
    render();
    try {
      await refreshSelectedThreadDetail();
      render();
      if (approval && state.selectedThreadId === id)
        document.querySelector(".approval-card")?.scrollIntoView({ block: "center" });
    } catch (err) {
      showToast(err.message, "error");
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
      activateThread(state.threads[0].threadId);
    }
  }

  async function refreshSelectedThreadDetail(waitMs = 0) {
    if (!state.selectedThreadId) {
      state.selectedThreadDetail = null;
      return;
    }
    const id = state.selectedThreadId;
    const cur = state.selectedThreadDetail?.cursor || 0;
    const qs = new URLSearchParams({
      afterCursor: String(cur),
      waitMs: String(waitMs),
    });
    const data = await apiJson(`/api/codex/threads/${encodeURIComponent(id)}?${qs}`);
    if(state.selectedThreadId===id) state.selectedThreadDetail=data.thread || null;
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
      state.lastSync = new Date().toLocaleTimeString(currentLang,{hour:"2-digit",minute:"2-digit"});
      state.syncError = "";
      if(canPollRender()) render();
    } catch (err) {
      state.syncError = err.message;
      if(canPollRender()) render();
    } finally {
      pollInFlight = false;
      scheduleNextPoll();
    }
  }

  function canPollRender() {
    return !composing && !state.shareModal && !state.newThreadModalOpen && !document.querySelector('.wb-picker [aria-expanded="true"]') && !document.activeElement?.matches("select:focus,[contenteditable=true]");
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
  async function selectRun(runId, review = false, sameRoundGroup = false) {
    if(state.selectedRunId !== runId) state.selectedRunDetail = null;
    state.selectedRunId = runId;
    if(!sameRoundGroup) {
      state.runSubtab = review ? "findings" : "stream";
      state.findingFilter = review ? "unresolved" : "all";
      state.eventFilter = "all";
    }
    state.domain = "runs";
    state.expandedDiffFile = null;
    render();
    try { await refreshSelectedRunDetail(); } catch(err) { state.syncError = err.message; showToast(err.message,"error"); }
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
      if(state.selectedRunId===runId) state.selectedRunDetail = out.run;
      showToast(tr("runCancelled"), "success");
      await pollTick();
    } catch (err) {
      showToast(tr("cancelFailed", { msg: err.message }), "error");
    }
  }

  async function handleCheckFreshness(runId) {
    try {
      const out = await apiJson(`/api/runs/${encodeURIComponent(runId)}/check-freshness`, { method: "POST", body: "{}" });
      if(state.selectedRunId===runId) state.selectedRunDetail = out.run;
      showToast(tr("freshnessUpdated", { status: out.run?.freshnessStatus }), "success");
      await pollTick();
    } catch (err) {
      showToast(tr("freshnessFailed", { msg: err.message }), "error");
    }
  }

  async function handleSaveDisposition(runId, findingId) {
    const key = JSON.stringify([runId,findingId]);
    const review = state.selectedRunDetail;
    const finding = review?.parsedOutput?.findings?.find(f=>f.id===findingId);
    const draft = finding && findingDraft(review,finding);
    if (!draft?.action) {
      showToast(tr("chooseDispositionFirst"), "error");
      return;
    }
    try {
      const payload = {
        mode: "update",
        decisions: [
          ...(finding.history ? [] : review.parsedOutput.findings.filter(f=>f.id!==findingId && f.disposition).map(f=>({
            finding_id:f.id, action:f.disposition.action, reason:f.disposition.reason, counter_evidence:f.disposition.counterEvidence,
          }))),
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
      if(state.selectedRunId===runId) state.selectedRunDetail = out.run;
      state.disposeDrafts.delete(key);
      const saved = out.run?.parsedOutput?.findings?.find(f=>f.id===findingId);
      const rejected = saved?.disposition?.accepted === false;
      const message = rejected ? tr("notAccepted") : saved?.unresolvedBlocking ? tr("decisionPending") : tr("dispositionSaved", {id: findingId, action: draft.action});
      showToast(message, rejected || saved?.unresolvedBlocking ? "info" : "success");
      render();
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
      activateThread(out.thread.threadId, out.thread);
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
      activateThread(out.thread.threadId, out.thread);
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
    const overrides = state.threadOverrides.get(th?.threadId) || {};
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
        showToast(tr("steerSent"), "success");
      } else {
        const out = await apiJson(`/api/codex/threads/${encodeURIComponent(th.threadId)}/turns`, {
          method: "POST",
          body: JSON.stringify({
            text,
            model: overrides.model || th.model,
            effort: overrides.effort || th.effort,
            sandbox: overrides.sandbox || th.sandbox,
            approvalPolicy: overrides.approvalPolicy || th.approvalPolicy,
            serviceTier: overrides.serviceTier || th.serviceTier || "default",
          }),
        });
        if(state.selectedThreadId===th.threadId) state.selectedThreadDetail = out.thread;
      }
      if(state.selectedThreadId===th.threadId && state.composerText.trim()===text) state.composerText="";
      if(state.threadDrafts.get(th.threadId)?.trim()===text) state.threadDrafts.delete(th.threadId);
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

  function createShare(title, preview) {
    const sections = preview.sections || [{ key: "shareIntro", markdown: preview.markdown }];
    return { title, sections: sections.map((s) => ({ ...s, enabled: true })), sending: false };
  }

  function shareText() {
    return (
      state.shareModal?.sections
        .filter((s) => s.enabled && s.markdown.trim())
        .map((s) => s.markdown)
        .join("\n\n") || ""
    );
  }

  function shareEditor() {
    return `<div class="wb-destination">${icon(sidecar.isStandalone ? "copy" : "chat")}${esc(tr("destination"))} · ${esc(sidecar.isStandalone ? tr("clipboardDestination") : state.conversationId || tr("hostChat"))}</div>
      ${state.shareModal.sections
        .map(
          (
            s,
            i,
          ) => `<div class="wb-share-section"><label><input type="checkbox" data-share-toggle="${i}" ${s.enabled ? "checked" : ""}>${esc(tr(s.key))}</label>
      <textarea class="field-input mono" aria-label="${esc(tr(s.key))}" data-share-text="${i}" ${s.enabled ? "" : "hidden"} rows="3">${esc(s.markdown)}</textarea></div>`,
        )
        .join("")}
      <details class="exec-block" data-item-key="share-preview"><summary>${esc(tr("sharePreview"))}</summary><pre id="share-preview" class="code-pre">${esc(shareText())}</pre></details>`;
  }

  async function openShareModalForRun(runId) {
    try {
      const out = await apiJson(`/api/runs/${encodeURIComponent(runId)}/share-preview`);
      state.shareModal = createShare(tr("shareRunTitle"),out);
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
      state.shareModal = createShare(tr("shareThreadTitle"),out);
      render();
    } catch (err) {
      showToast(tr("exportSummaryFailed", { msg: err.message }), "error");
    }
  }

  async function confirmShareToHost() {
    const message = shareText();
    if (!message || state.shareModal.sending) return;
    const modal = state.shareModal;
    state.shareModal.sending = true;
    render();
    try {
      const res = await sidecar.agent.sendMessage(message, state.conversationId || undefined);
      state.shareModal = null;
      showToast(res?.copied ? tr("shareCopiedStandalone") : tr("shareSentMain"), "success");
      render();
    } catch (err) {
      modal.sending = false;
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

          <section class="panel-card"><div class="panel-card-head">${icon("power")}<span class="panel-card-title">${esc(tr("reloadActions"))}</span></div><div class="dispose-row">
              <button type="button" class="btn sm primary" data-hot-update="1" ${state.hotUpdating ? "disabled" : ""}>${esc(tr("btnHotUpdate"))}</button>
              <button type="button" class="btn sm" data-hot-reload="1" ${state.hotUpdating ? "disabled" : ""}>${esc(tr("btnHotReload"))}</button>
          </div></section>
          <section class="panel-card">
            <div class="panel-card-head">
              ${icon("plug")}<span class="panel-card-title">${esc(tr("connectionActions"))}</span>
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

  function findingDraft(run, f) {
    return (
      state.disposeDrafts.get(JSON.stringify([run.runId, f.id])) || {
        action: f.disposition?.action || "",
        reason: f.disposition?.reason || "",
        counterEvidence: f.disposition?.counterEvidence || "",
      }
    );
  }

  function currentFindingDraft(id) {
    const run = state.selectedRunDetail;
    const finding = run.parsedOutput.findings.find((f) => f.id === id);
    return { key: JSON.stringify([run.runId, id]), draft: findingDraft(run, finding) };
  }

  function renderFindings(run) {
    const findings = run.parsedOutput?.findings || [];
    if (!findings.length) return `<div class="wb-empty">${esc(tr("noFindings"))}</div>`;
    const unresolved = findings.filter((f) => f.unresolvedBlocking);
    const blocking = findings.filter((f) => f.blocking);
    const groups = { unresolved, blocking, all: findings };
    const filters = Object.entries(groups)
      .map(
        ([value, items]) =>
          `<label><input type="radio" name="finding-filter" data-finding-filter="${value}" ${state.findingFilter === value ? "checked" : ""}>${esc(tr({ unresolved: "unresolved", blocking: "originalBlocking", all: "allFindings" }[value]))}<small>${items.length}</small></label>`,
      )
      .join("");
    return `<div class="wb-segments" role="radiogroup" aria-label="${esc(tr("subtabFindings"))}">${filters}</div><div class="wb-foot">${esc(tr("findingsSummary", { total: findings.length, blocking: blocking.length, unresolved: unresolved.length }))}</div>
      ${groups[state.findingFilter].map((f) => renderFinding(run, f)).join("") || `<p>${esc(tr("noFilteredFindings"))}</p>`}`;
  }

  function renderFinding(run, f) {
    const draft = findingDraft(run, f);
    const actions = {
      accept: "actionAccept",
      minimal_fix: "actionFix",
      reject_overdesign: "actionReject",
      defer: "actionDefer",
      request_evidence: "actionEvidence",
      dispute_false_positive: "actionDispute",
    };
    const label = (a) => (actions[a] ? tr(actions[a]) : a);
    const decision = f.disposition;
    const status = f.unresolvedBlocking
      ? "unresolved"
      : decision?.accepted === false
        ? "notAccepted"
        : decision
          ? "recorded"
          : "pendingDisposition";
    const choices = Object.keys(actions)
      .map(
        (a) =>
          `<label title="${a}"><input type="radio" name="action-${esc(f.id)}" value="${a}" data-dispose-action="${esc(f.id)}" ${draft.action === a ? "checked" : ""}>${esc(label(a))}</label>`,
      )
      .join("");
    const kv = (key, value) => `<dt>${esc(tr(key))}</dt><dd>${esc(value || "—")}</dd>`;
    const history = f.history || (decision ? [decision] : []);
    const editor = `<fieldset class="wb-actions"><legend>${esc(tr("chooseDisposition"))}</legend>${choices}</fieldset>
      <label class="wb-field">${esc(tr("reviewReason"))}<textarea rows="2" class="field-input" data-dispose-reason="${esc(f.id)}">${esc(draft.reason)}</textarea></label>
      ${draft.action === "dispute_false_positive" ? `<label class="wb-field">${esc(tr("reviewCounter"))}<textarea rows="2" class="field-input" data-dispose-counter="${esc(f.id)}" placeholder="${esc(tr("counterEvidencePlaceholder"))}">${esc(draft.counterEvidence)}</textarea></label>` : ""}
      <button class="btn sm primary" data-save-dispose="${esc(f.id)}" data-run-id="${esc(run.runId)}" ${draft.action ? "" : "disabled"}>${icon("check")}${esc(tr("saveDisposition"))}</button>`;
    return `<details class="finding-card wb-finding ${f.unresolvedBlocking ? "blocking" : ""}" data-item-key="finding-${esc(f.id)}" ${f.unresolvedBlocking ? "open" : ""}>
      <summary><code>${esc(f.id)}</code><strong>${esc(f.title)}</strong>${icon("down", "chev")}
        <span class="wb-meta"><b class="badge ${f.unresolvedBlocking ? "warning" : ""}">${esc(tr(status))}</b>${esc(f.category)}${f.blocking && !f.unresolvedBlocking ? ` · ${esc(tr("originalBlocking"))}` : ""}</span></summary>
      <dl class="wb-evidence">${kv("labelEvidence", f.evidence)}${kv("labelTrigger", f.trigger)}${kv("labelImpact", f.impact)}${kv("labelMinimalFix", f.minimalFix)}</dl>
      <div class="wb-file-chips">${(f.files || []).map((file) => `<button class="chip mono" data-open-file="${esc(file)}" data-open-cwd="${esc(run.effectiveCwd)}">${icon("open")}${esc(file)}</button>`).join("")}</div>
      ${decision ? `<div class="wb-decision">${esc(tr("latestDecision"))} · ${esc(label(decision.action))}<div>${esc(decision.note)}</div></div>` : ""}
      <details class="wb-history" data-item-key="history-${esc(f.id)}"><summary>${icon("history")}${esc(tr("decisionRecord"))} (${history.length})</summary>${history.map((h) => `<p><strong>${esc(label(h.action))}</strong> ${h.recordedAt ? `<time>${esc(new Date(h.recordedAt).toLocaleString(currentLang))}</time>` : ""}<br>${esc([h.reason, h.counterEvidence, h.note].filter(Boolean).join(" · "))}</p>`).join("")}</details>
      ${decision && !f.unresolvedBlocking ? `<details class="wb-editor" data-item-key="editor-${esc(f.id)}"><summary>${icon("edit")}${esc(tr("reviewEdits"))}</summary>${editor}</details>` : `<div class="wb-editor">${editor}</div>`}</details>`;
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
    const inspector = state.showInspector && run.parsedOutput?.kind === "review";
    const activeTab = inspector && state.runSubtab === "findings" ? "stream" : state.runSubtab;
    const rounds = state.scopeRuns.filter(r=>r.taskId===run.taskId && r.command===run.command && r.cwd===run.cwd && r.round>0).sort((a,b)=>a.round-b.round);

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
              <button type="button" class="btn xs" data-check-freshness="${esc(run.runId)}">${icon("refresh")}${esc(tr("recheckFreshness"))}</button>
              <button type="button" class="btn xs" data-share-run="${esc(run.runId)}">${icon("sendmain")}${esc(tr("shareForRereview"))}</button>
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
    if (activeTab === "stream") {
      const events = run.events?.items || [];
      const types = [...new Set(events.map(e=>e.itemType))];
      const eventTypes={reasoning:["spark","eventReason"],command_execution:["term","eventCmd"],mcp_tool_call:["plug","eventTool"],file_change:["fdiff","eventFiles"],agent_message:["msg","eventMsg"],error:["warn","eventError"],web_search:["search","eventSearch"],system:["server","eventSystem"]};
      const items = events.filter(e=>state.eventFilter==="all" || e.itemType===state.eventFilter);
      if (items.length === 0) {
        tabBody = `<div class="empty-state"><div>${esc(run.executionStatus === "running" ? tr("waitingEvents") : tr("noEvents"))}</div></div>`;
      } else {
        tabBody = items
          .map((ev) => {
            const badgeCls = ev.status === "failed" ? "error" : ev.status === "running" ? "warning" : "";
            let body = "";
            if (ev.command) {
              body = `<pre class="code-pre">${esc(ev.command.cmd)}\n${ev.command.outputTail ? `\n${esc(ev.command.outputTail)}` : ""}</pre>`;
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
              <details class="exec-block wb-event" data-item-key="event-${esc(ev.seq ?? ev.id ?? events.indexOf(ev))}" ${openAttr}>
                <summary>
                  <time>${esc(ev.timestamp ? new Date(ev.timestamp).toLocaleTimeString(currentLang) : "#"+ev.seq)}</time><span class="wb-event-type ${badgeCls}" title="${esc(tr(eventTypes[ev.itemType]?.[1] || "eventSystem"))}" role="img" aria-label="${esc(ev.itemType)}">${icon(eventTypes[ev.itemType]?.[0] || "server")}</span>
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
      if(events.length) tabBody = views.picker("events",tr("subtabStream"),"term",state.eventFilter,[{value:"all",label:tr("allEvents"),count:events.length},...types.map(value=>({value,label:tr(eventTypes[value]?.[1] || "eventSystem"),icon:eventTypes[value]?.[0],count:events.filter(e=>e.itemType===value).length}))])+tabBody;
    } else if (activeTab === "findings") {
      tabBody = renderFindings(run);
    } else if (activeTab === "diff") {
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
                  <button type="button" class="icon-btn" data-open-file="${esc(f.path)}" data-open-cwd="${esc(run.effectiveCwd)}" title="${esc(tr("openFile"))}" aria-label="${esc(tr("openFile"))}">${icon("open")}</button>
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
          ${icon("tasks")}
          <span class="detail-title" title="${esc(run.goalTitle)}">${esc(run.goalTitle)}</span>
        </div>
        <div class="detail-head-row" style="flex-wrap:wrap;gap:6px">
          <span class="badge primary" title="${esc(run.command)}">${esc(views.commandName(run.command))}</span>
          ${rounds.length>1 ? views.picker("round",tr("runRounds"),"layers",run.runId,rounds.map(r=>({value:r.runId,label:`R${r.round}/${r.maxRounds}`}))) : run.round ? `<span class="badge">R${run.round}/${run.maxRounds}</span>` : ""}
          <span class="badge mono">${esc(run.backend)}${run.model ? ` · ${esc(run.model)}` : ""}</span>
          <span class="wb-meta">${icon("shield")}${esc(run.sandbox)} · ${esc(new Date(run.startedAt).toLocaleString(currentLang))} · <code>${esc(run.runId)}</code></span>
        </div>
        <div class="detail-head-row wb-detail-actions">
          ${
            run.executionStatus === "running"
              ? `<button type="button" class="btn sm danger" data-cancel-run="${esc(run.runId)}">${icon("stop")}${esc(tr("cancelRun"))}</button>`
              : run.linkedThreadId
                ? `<button type="button" class="btn sm primary" data-select-thread="${esc(run.linkedThreadId)}">${icon("takeover")}${esc(tr("openTakenOver"))}</button>`
                : `<button type="button" class="btn sm primary" data-takeover-run="${esc(run.runId)}" ${run.canTakeover ? "" : "disabled"} title="${esc(run.canTakeover ? tr("takeoverHintReady") : tr("takeoverHintDisabled"))}">${icon("takeover")}${esc(tr("takeoverRun"))}</button>`
          }
          <button type="button" class="btn sm" data-share-run="${esc(run.runId)}">${icon("sendmain")}${esc(tr("shareToMain"))}</button>
        </div>
      </div>
      <div class="subtabs" role="tablist">
        <button type="button" class="subtab ${activeTab === "stream" ? "active" : ""}" role="tab" aria-selected="${activeTab==="stream"}" aria-controls="run-tabpanel" id="run-tab-stream" tabindex="${activeTab==="stream"?0:-1}" data-run-subtab="stream">${esc(tr("subtabStream"))} <span class="badge mono">${run.events?.totalCount || 0}</span></button>
        <button type="button" class="subtab ${state.runSubtab === "findings" ? "active" : ""}" role="tab" aria-selected="${activeTab==="findings"}" aria-controls="run-tabpanel" id="run-tab-findings" tabindex="${activeTab==="findings"?0:-1}" data-run-subtab="findings" ${inspector ? "hidden" : ""}>${esc(tr("subtabFindings"))} ${findings.length ? `<span class="badge ${run.findingCounts?.unresolvedBlocking ? "error" : ""} mono">${findings.length}</span>` : ""}</button>
        <button type="button" class="subtab ${state.runSubtab === "diff" ? "active" : ""}" role="tab" aria-selected="${activeTab==="diff"}" aria-controls="run-tabpanel" id="run-tab-diff" tabindex="${activeTab==="diff"?0:-1}" data-run-subtab="diff">${esc(tr("subtabDiff"))} ${run.changedFiles?.length ? `<span class="badge mono">${run.changedFiles.length}</span>` : ""}</button>
        <button type="button" class="subtab ${state.runSubtab === "overview" ? "active" : ""}" role="tab" aria-selected="${activeTab==="overview"}" aria-controls="run-tabpanel" id="run-tab-overview" tabindex="${activeTab==="overview"?0:-1}" data-run-subtab="overview">${esc(tr("subtabOverview"))}</button>
      </div>
      <div class="scroll-body" role="tabpanel" id="run-tabpanel" aria-labelledby="run-tab-${activeTab}">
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

    const th = state.selectedThreadDetail && {...state.selectedThreadDetail,...state.threadOverrides.get(state.selectedThreadId)};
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
            <select class="field-select" style="flex:1;min-width:0" aria-label="${esc(tr("domainCodex"))}" data-switch-thread="1">
              <option value="">${esc(tr("selectThreadPlaceholder", { n: state.threads.length }))}</option>
              ${state.threads.map((t) => `<option value="${esc(t.threadId)}" ${t.threadId === state.selectedThreadId ? "selected" : ""}>${esc(t.title)} (${esc(t.status)})</option>`).join("")}
            </select>
            ${views.iconButton('data-open-new-thread="1"',"plus",tr("newChatShort"))}
          </div>
        `
        : `
          <div class="detail-head-row">
            <span class="dot ${esc(th?.status || "idle")}"></span>
            <span class="detail-title">${esc(th ? th.title : tr("appTitle"))}</span>
            ${th ? `<span class="badge mono">${esc(shortPath(th.cwd))}</span>` : ""}
            ${views.iconButton('data-open-new-thread="1"',"plus",tr("newChatShort"))}
          </div>
        `;

    const configSection = `<div class="config-bar">${threadSelectorRow}
      <div class="wb-meta chat-context">${icon("folder")}<span title="${esc(th?.cwd || state.draftConfig.cwd)}">${esc(shortPath(th?.cwd || state.draftConfig.cwd || tr("noDirSelected")))}</span>${icon("shield")}<span>${esc(tr({"read-only":"ctxReadonly","workspace-write":"ctxWrite","danger-full-access":"fullAccess"}[activeSandbox] || activeSandbox))} · ${esc(activePolicy)}</span></div>
      <button class="config-pill-btn" aria-expanded="${state.configExpanded}" data-toggle-cfg="1">${icon("sliders")}<span>${esc(activeModel || tr("labelModel"))} · ${esc(activeEffort || "—")}</span>${icon("down")}</button>
      ${state.configExpanded ? configGrid : ""}</div>`;

    if (!th && state.selectedThreadId) return `${configSection}<div class="wb-empty">${esc(state.syncError || tr("threadLoading"))}</div>`;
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
                    <button type="button" class="btn xs ghost" data-share-thread="${esc(th.threadId)}" data-turn-id="${esc(turn.turnId)}">${icon("sendmain")}${esc(tr("shareToMain"))}</button>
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
            <span id="composer-hint" class="wb-foot">${esc(state.composerText ? tr("draftStored") : tr("draftHint"))}</span>
            <span class="spacer"></span>
            ${
              isStreaming
                ? `<button type="button" class="btn sm danger" data-interrupt="1">${icon("stop")}${esc(tr("btnStop"))}</button>
                   <button type="button" class="btn sm primary" data-send-turn="1" ${state.composerText.trim() && !state.submittingTurn ? "" : "disabled"}>${icon("steer")}${esc(tr("btnSteer"))}</button>`
                : `<button type="button" class="btn sm primary wb-send" title="${esc(tr("btnSend"))}" aria-label="${esc(tr("btnSend"))}" data-send-turn="1" ${state.composerText.trim() && !state.submittingTurn ? "" : "disabled"}>${icon("up")}</button>`
            }
          </div>
        </div>
      </div>
    `;
  }

  function renderInspector() {
    if (!state.showInspector || state.layout !== "sidebar") return "";
    if (state.domain === "runs" && state.selectedRunDetail?.parsedOutput?.kind === "review") {
      return `<aside class="inspector-pane"><h3 class="wb-heading">${icon("review")}${esc(tr("subtabFindings"))}</h3>${renderFindings(state.selectedRunDetail)}</aside>`;
    }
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
          <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="wb-dialog-title">
            <div class="modal-head">
              <span id="wb-dialog-title">${esc(tr("newThreadModalTitle"))}</span>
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
          <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="wb-dialog-title">
            <div class="modal-head">
              <span id="wb-dialog-title">${esc(state.shareModal.title)}</span>
              <button type="button" class="icon-btn" data-close-modal="1" aria-label="${esc(tr("closeModalAria"))}">${ICONS.close}</button>
            </div>
            <div class="modal-body">
              ${shareEditor()}
            </div>
            <div class="modal-foot">
              <button type="button" class="btn" data-close-modal="1">${esc(tr("btnCancel"))}</button>
              <button type="button" class="btn primary" data-confirm-share="1" ${state.shareModal.sending || !shareText() ? "disabled" : ""}>${esc(state.shareModal.sending ? tr("btnSending") : tr(sidecar.isStandalone ? "clipboardDestination" : "btnSendToMain"))}</button>
            </div>
          </div>
        </div>
      `;
    }
    return html;
  }

  const paneMemory = new Map();
  let modalOpener = "";
  let composing = false;
  document.addEventListener("compositionstart", () => {
    composing = true;
  });
  document.addEventListener("compositionend", (e) => {
    composing = false;
    if (e.target.id === "run-search") render();
  });

  function controlSelector(el) {
    if (!el || el === document.body) return "";
    if (el.id) return "#" + CSS.escape(el.id);
    const attrs = [...el.attributes].filter(
      (a) => a.name.startsWith("data-") || (el.type === "radio" && a.name === "value"),
    );
    if (attrs.length) return el.localName + attrs.map((a) => `[${a.name}="${CSS.escape(a.value)}"]`).join("");
    if (el.tagName === "SUMMARY" && el.parentElement.dataset.itemKey)
      return `details[data-item-key="${CSS.escape(el.parentElement.dataset.itemKey)}"] > summary`;
    return "";
  }

  function paneKey(node, root) {
    if (node.classList.contains("side-nav-scroll")) return `list:${root.dataset.listKey}`;
    if (node.classList.contains("modal-body")) return "modal:" + root.querySelector(".modal-head")?.textContent;
    return `${root.dataset.page}:${node.className}`;
  }

  function capturePaneState(root) {
    for (const node of root.querySelectorAll(
      ".side-nav-scroll,.scroll-body,.inspector-pane,.chat-scroll,.modal-body",
    )) {
      const expanded = new Map(
        [...node.querySelectorAll("details")].map((d, i) => [
          d.dataset.itemKey || `${i}:${d.querySelector("summary")?.textContent}`,
          d.open,
        ]),
      );
      paneMemory.set(paneKey(node, root), { scroll: node.scrollTop, expanded });
    }
    if (paneMemory.size > 160) paneMemory.delete(paneMemory.keys().next().value);
  }

  function restorePaneState(root) {
    for (const node of root.querySelectorAll(
      ".side-nav-scroll,.scroll-body,.inspector-pane,.chat-scroll,.modal-body",
    )) {
      const saved = paneMemory.get(paneKey(node, root));
      if (!saved) continue;
      node.querySelectorAll("details").forEach((d, i) => {
        const key = d.dataset.itemKey || `${i}:${d.querySelector("summary")?.textContent}`;
        if (saved.expanded.has(key)) d.open = saved.expanded.get(key);
      });
      node.scrollTop = saved.scroll;
    }
  }

  function closePicker(restore = false) {
    const trigger = document.querySelector('.wb-picker [aria-expanded="true"]');
    if (!trigger) return;
    trigger.setAttribute("aria-expanded", "false");
    trigger.nextElementSibling.hidden = true;
    if (restore) trigger.focus();
  }

  function openPicker(trigger) {
    closePicker();
    const menu = trigger.nextElementSibling;
    trigger.setAttribute("aria-expanded", "true");
    menu.hidden = false;
    // A popover shares the trigger width even inside a scrolling inspector.
    const rect = trigger.getBoundingClientRect();
    menu.style.width = `${rect.width}px`;
    menu.style.left = `${rect.left}px`;
    const below = innerHeight - rect.bottom - 8,
      above = rect.top - 8;
    const up = menu.scrollHeight > below && above > below;
    menu.style.maxHeight = `${Math.max(40, up ? above : below)}px`;
    menu.style.top = up ? "auto" : `${rect.bottom + 4}px`;
    menu.style.bottom = up ? `${innerHeight - rect.top + 4}px` : "auto";
    (
      menu.querySelector('[aria-selected="true"]:not(:disabled)') || menu.querySelector("[role=option]:not(:disabled)")
    )?.focus({ preventScroll: true });
  }

  async function changeRunFilter(scope, command) {
    const sameScope = scope === state.runScope;
    state.runScope = scope;
    state.runCommandFilter = command;
    state.selectedRunId = null;
    state.selectedRunDetail = null;
    state.eventFilter = "all";
    state.runSubtab = "stream";
    state.findingFilter = "all";
    if (!sameScope) state.scopeRuns = [];
    state.runs = state.scopeRuns.filter((r) => command === "all" || r.command === command);
    render();
    try {
      await refreshRunsList();
      if (state.selectedRunId) await refreshSelectedRunDetail();
      state.syncError = "";
    } catch (err) {
      state.syncError = err.message;
    }
    render();
  }

  function enhanceSelectors(root) {
    for (const select of root.querySelectorAll("select.field-select")) {
      if (!select.options.length) continue;
      const field = select.dataset.cfgField || select.id.replace(/^new-th-/, "");
      const glyph =
        {
          model: "server",
          effort: "spark",
          sandbox: "shield",
          approvalPolicy: "shield",
          policy: "shield",
          tier: "layers",
          serviceTier: "layers",
        }[field] || "chat";
      const name = select.id || (select.dataset.switchThread ? "session" : `cfg-${field}`);
      const label =
        select.getAttribute("aria-label") ||
        select.closest(".field-group")?.querySelector("label span,label")?.textContent.trim() ||
        field;
      const choices = [...select.options].map((o) => ({ value: o.value, label: o.textContent, disabled: o.disabled }));
      select.id = name;
      select.hidden = true;
      select.insertAdjacentHTML("afterend", views.picker(`select-${name}`, label, glyph, select.value, choices));
      select.nextElementSibling.querySelector("button").disabled = select.disabled;
    }
  }

  function choosePicker(kind, value) {
    closePicker(true);
    if (kind.startsWith("select-")) {
      const select = document.getElementById(kind.slice(7));
      select.value = value;
      select.dispatchEvent(new Event("change", { bubbles: true }));
      render();
      return;
    }
    if (kind === "scope") return changeRunFilter(value, state.runCommandFilter);
    if (kind === "command") return changeRunFilter(state.runScope, value);
    if (kind === "round") return selectRun(value, false, true);
    if (kind === "events") state.eventFilter = value;
    render();
  }

  function render() {
    try {
      const root = document.getElementById("app");
      if (!root) return;
      const activeEl = document.activeElement;
      const focusSelector = controlSelector(activeEl);
      const oldPage = root.dataset.page;
      const oldModal = !!root.querySelector(".modal-card");
      const page = JSON.stringify([state.domain, state.domain==="codex" ? state.selectedThreadId : state.domain==="runs" ? state.selectedRunId : state.settingsTab,state.domain==="runs" ? state.runSubtab : ""]);
      const editing = activeEl?.matches("input,textarea") && typeof activeEl.selectionStart==="number";
      const selection = editing ? [activeEl.selectionStart,activeEl.selectionEnd] : null;
      capturePaneState(root);
      root.dataset.page=page;
      root.dataset.listKey=JSON.stringify([state.domain,state.runScope,state.runCommandFilter]);
      root.setAttribute("data-layout", state.layout);

      const assetBanner = state.assetChanged
        ? `<div class="sticky-approval-bar"><span>${esc(tr("assetUpdatedBanner"))}</span><button type="button" class="btn xs primary" onclick="location.reload()">${esc(tr("clickHotRefresh"))}</button></div>`
        : "";

      const wide = state.layout === "sidebar";
      const list = state.domain === "runs" && (wide || !state.selectedRunId) ? views.list() : "";
      const threadList = wide && state.domain === "codex" ? `<div class="side-nav-scroll">${state.threads.map(t=>renderThreadCard(t,t.threadId===state.selectedThreadId)).join("")}</div>` : "";
      const stage = state.domain === "settings" ? renderSettingsPane() : state.domain === "codex" ? renderCodexPane() :
        !wide && list ? list : state.selectedRunId && !state.selectedRunDetail ? `<div class="empty-state"><button class="btn" data-back-runs="1">${esc(tr("backToList"))}</button>${esc(state.syncError || tr("runLoading"))}</div>` : renderRunDetailPane(state.selectedRunDetail);
      root.innerHTML = `${assetBanner}${views.toolbar()}<div class="workspace-grid">
        ${wide && (list || threadList) ? `<aside class="side-nav">${list || threadList}</aside>` : ""}
        <main class="main-stage">${stage}</main>${renderInspector()}</div>${renderModals()}`;

      enhanceSelectors(root);
      const roleSlot = root.querySelector("#role-form-slot");
      if (roleSlot) {
        if (!roleForm) {
          roleForm = document.createElement("div");
          roleFormCtrl = globalThis.agyOrchRoleForm.mountRoleForm(roleForm, apiJson, {
            showLimits: true,
            roleOverview: true,
            lang: currentLang,
          });
        } else {
          roleFormCtrl?.setLang?.(currentLang);
        }
        roleSlot.append(roleForm);
      }

      restorePaneState(root);
      const modal=root.querySelector(".modal-card");
      let next;
      if(modal && !oldModal) {modalOpener=focusSelector;next=modal.querySelector("input,textarea,button");}
      else if(!modal && oldModal) next=modalOpener && root.querySelector(modalOpener);
      else if(focusSelector && (oldPage===page || activeEl.closest(".wb-top,.wb-list-head"))) next=root.querySelector(focusSelector);
      if(next) {
        next.focus({preventScroll:true});
        if(selection && next.setSelectionRange) next.setSelectionRange(...selection);
      } else if(!modal && oldPage && oldPage!==page) {
        const target=root.querySelector(".main-stage .detail-title,.main-stage #run-search,.main-stage #wb-select-session");
        if(target) {if(!target.matches("input,select")) target.tabIndex=-1;target.focus({preventScroll:true});}
      }
    } catch (err) {
      showFatalError(tr("renderError"), err);
    }
  }

  // =========================================================================
  // Event Delegation
  // =========================================================================
  document.addEventListener("click", (e) => {
    const picked=e.target.closest("[data-picker],[data-choice]");
    if(picked?.dataset.choice) {choosePicker(picked.dataset.choice,picked.dataset.value);return;}
    if(picked) {if(picked.getAttribute("aria-expanded")==="true") closePicker(true);else openPicker(picked);return;}
    closePicker();
    if(e.target.closest("[data-clear-filters]")) {state.runQuery="";changeRunFilter(state.runScope,"all");return;}
    if(e.target.closest("[data-widen-scope]")) {changeRunFilter(state.runScope==="conversation"?"workspace":"all",state.runCommandFilter);return;}
    const review=e.target.closest("[data-review-run],[data-review-thread]");
    if(review) {if(review.dataset.reviewRun) selectRun(review.dataset.reviewRun,true);else showThread(review.dataset.reviewThread,true);return;}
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
      if (state.domain === "runs" && state.layout === "aux_pane") {
        state.selectedRunId = null;
        state.selectedRunDetail = null;
      }
      if (state.domain === "codex") {
        if (!state.capabilities?.modelsLoaded) refreshCodexModels({ forceRefresh: false });
        refreshThreadsList({ syncServer: true }).then(render).catch(() => {});
      }
      render();
      pollTick();
      return;
    }
    if (target.dataset.manualRefresh) {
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
      showThread(target.dataset.selectThread);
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
      confirmShareToHost();
      return;
    }
    if (target.dataset.retryCodex) {
      handleRetryCodex();
    }
  });

  document.addEventListener("change", (e) => {
    const el = e.target;
    if(el.hasAttribute("data-share-toggle") && state.shareModal) {
      state.shareModal.sections[Number(el.dataset.shareToggle)].enabled=el.checked;
      render(); return;
    }
    if(el.dataset?.findingFilter) { state.findingFilter=el.dataset.findingFilter; render(); return; }
    if (el.dataset?.disposeAction) {
      const {key:fid, draft:prev} = currentFindingDraft(el.dataset.disposeAction);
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
      const overrides = state.threadOverrides.get(state.selectedThreadId) || {};
      overrides[el.dataset.cfgField] = el.value;
      state.threadOverrides.set(state.selectedThreadId, overrides);
      if (el.dataset.cfgField === "model") {
        const efforts=getModelEfforts(el.value);
        if(!efforts.includes(overrides.effort || state.selectedThreadDetail?.effort)) overrides.effort=efforts[0];
      }
      render();
      return;
    }
    if (el.dataset?.switchThread) {
      showThread(el.value || null);
    }
  });

  document.addEventListener("input", (e) => {
    const el = e.target;
    if(el.hasAttribute("data-share-text") && state.shareModal) {
      state.shareModal.sections[Number(el.dataset.shareText)].markdown=el.value;
      document.getElementById("share-preview").textContent=shareText();
      document.querySelector("[data-confirm-share]").disabled=!shareText();
      return;
    }
    if(el.id==="new-th-cwd") state.draftConfig.cwd=el.value;
    if(el.id==="run-search") { state.runQuery=el.value; if(!e.isComposing) render(); return; }
    if (el.id === "composer-input") {
      state.composerText = el.value;
      document.getElementById("composer-hint").textContent = tr(el.value ? "draftStored" : "draftHint");
      const sendBtn = document.querySelector("[data-send-turn]");
      if (sendBtn) sendBtn.disabled = !state.composerText.trim() || state.submittingTurn;
      return;
    }
    if (el.dataset?.disposeReason) {
      const {key:fid, draft:prev} = currentFindingDraft(el.dataset.disposeReason);
      state.disposeDrafts.set(fid, { ...prev, reason: el.value });
      return;
    }
    if (el.dataset?.disposeCounter) {
      const {key:fid, draft:prev} = currentFindingDraft(el.dataset.disposeCounter);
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
    const picker=e.target.closest(".wb-picker");
    if(picker) {
      const trigger=picker.querySelector("[data-picker]"),menu=trigger.nextElementSibling;
      if(menu.hidden && ["ArrowDown","ArrowUp"].includes(e.key)) {e.preventDefault();openPicker(trigger);return;}
      if(!menu.hidden) {
        const opts=[...menu.querySelectorAll("[role=option]:not(:disabled)") ], i=opts.indexOf(e.target);
        if((e.key==="Enter" || e.key===" ") && i>=0) {e.preventDefault();choosePicker(trigger.dataset.picker,opts[i].dataset.value);return;}
        if(e.key==="Escape"){e.preventDefault();closePicker(true);return;}
        if(e.key==="Tab"){closePicker(true);return;}
        if(["ArrowUp","ArrowDown","Home","End"].includes(e.key)) {e.preventDefault();opts[e.key==="Home"?0:e.key==="End"?opts.length-1:(i+(e.key==="ArrowDown"?1:-1)+opts.length)%opts.length].focus();return;}
      }
    }
    const modal=document.querySelector(".modal-card");
    if(modal && e.key==="Tab") {
      const fields=[...modal.querySelectorAll("button,input,select,textarea,summary")].filter(el=>!el.disabled && el.getClientRects().length);
      const first=fields[0],last=fields.at(-1);
      if(e.shiftKey && e.target===first) {e.preventDefault();last?.focus();}
      if(!e.shiftKey && e.target===last) {e.preventDefault();first?.focus();}
    }
    if(e.key==="/" && !modal && !e.metaKey && !e.ctrlKey && !e.altKey && !e.target.matches("input,textarea,select,[contenteditable=true]") && document.getElementById("run-search")) {e.preventDefault();document.getElementById("run-search").focus();return;}
    if(e.target.matches("[data-run-subtab],[data-settings-tab]") && ["ArrowLeft","ArrowRight","Home","End"].includes(e.key)) {
      const tabs=[...e.target.parentElement.querySelectorAll("button:not([hidden])")],i=tabs.indexOf(e.target);
      const next=tabs[e.key==="Home"?0:e.key==="End"?tabs.length-1:(i+(e.key==="ArrowRight"?1:-1)+tabs.length)%tabs.length];
      e.preventDefault();const selector=controlSelector(next);next.click();document.querySelector(selector)?.focus();return;
    }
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

  window.addEventListener("resize",()=>closePicker());
  document.addEventListener("scroll",e=>{if(!e.target.closest?.("[role=listbox]")) closePicker();},true);
  if (typeof ResizeObserver === "function") {
    const ro = new ResizeObserver(() => {
      const w = window.innerWidth;
      const nextLayout = w >= 900 ? "sidebar" : "aux_pane";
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
