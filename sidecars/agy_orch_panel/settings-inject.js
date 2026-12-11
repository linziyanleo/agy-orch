(({ baseUrl, token, bootId }) => {
  const cardId = "agy-orch-model-settings";
  const owner = document.documentElement.dataset;
  const previous = globalThis.agyOrchHostSettings;
  if (owner.agyOrchSettingsBoot === bootId) return true;
  owner.agyOrchSettingsBoot = bootId;
  const completedReload = document.getElementById(cardId)?.dataset.restarting === "true";
  previous?.dispose();
  document.getElementById(cardId)?.remove();
  const requests = new AbortController();
  let card = null;
  let pane = null;
  let reloaded = completedReload;
  let queued = false;
  let disposed = false;

  const i18n = globalThis.agyOrchI18n || {
    normalizeLang: (v) => (typeof v === "string" && v.trim().toLowerCase().startsWith("zh") ? "zh-CN" : "en"),
    detectInitialLang: () => "en",
    t: (_lang, key) => key,
    formatRelTime: () => "",
  };

  async function api(route, options = {}) {
    const response = await fetch(baseUrl + route, {
      ...options,
      signal: AbortSignal.any([requests.signal, AbortSignal.timeout(35_000)]),
      credentials: "omit",
      redirect: "error",
      headers: { "Content-Type": "application/json", "X-Sidecar-Token": token },
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return data;
  }

  function findModelsPane() {
    const closed = '[hidden], [inert], [aria-hidden="true"], [data-closed], [data-ending-style], .animate-modalFadeOut, .animate-modalScaleOut';
    const nav = '[data-testid="settings-nav-item-Models" i]';
    const zhLabels = /^(模型|模型设置|模型配置|模型[与和及]用量)$/;
    const enLabels = /^(Models?|Models & Usage|Model Configuration)$/i;
    for (const modal of document.querySelectorAll(".settings-modal-container, [role=dialog]")) {
      if (modal.closest(closed) || !modal.getClientRects().length) continue;
      const scroller = modal.querySelector('[data-testid="settings-main-scroller"]');
      if (!scroller && !modal.querySelector(nav)) continue;
      const heading = [...(scroller || modal).querySelectorAll("h1, h2, h3, [role=heading]")].find((item) => {
        const txt = item.textContent.trim();
        return (zhLabels.test(txt) || enLabels.test(txt)) && !item.closest(`${closed}, ${nav}`) && item.getClientRects().length;
      });
      if (heading) {
        const txt = heading.textContent.trim();
        const headingLang = zhLabels.test(txt) ? "zh-CN" : enLabels.test(txt) ? "en" : null;
        return { container: heading.closest(".max-w-2xl") || heading.parentElement, headingLang };
      }
      const labelledPanel = [...modal.querySelectorAll('[role="tabpanel"][aria-labelledby]')].find((panel) => {
        const label = document.getElementById(panel.getAttribute("aria-labelledby"));
        return label?.closest(nav) && !panel.closest(closed) && panel.getClientRects().length;
      });
      if (labelledPanel) {
        const labelEl = document.getElementById(labelledPanel.getAttribute("aria-labelledby"));
        const txt = labelEl?.textContent?.trim() || "";
        const headingLang = /[\u4e00-\u9fff]/.test(txt) ? "zh-CN" : txt ? "en" : null;
        return { container: labelledPanel, headingLang };
      }
    }
    return null;
  }

  function el(parent, tag, { text = "", className = "", attrs = {} } = {}) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    for (const [k, v] of Object.entries(attrs)) {
      if (v !== undefined && v !== null) node.setAttribute(k, String(v));
    }
    if (parent) parent.append(node);
    return node;
  }

  function mount(target, headingLang) {
    let currentLang = headingLang || i18n.detectInitialLang();
    const tr = (key, vars) => i18n.t(currentLang, key, vars);

    const section = document.createElement("section");
    section.id = cardId;
    const root = section.attachShadow({ mode: "closed" });
    el(root, "style", {
      text: `
        :host {
          display: block;
          margin: 12px 0 18px;
          min-width: 0;
          color: inherit;
          font-family: var(--font-family, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", sans-serif);
          font-size: 13px;
          line-height: 1.45;
          --ag-border: var(--card-border, var(--vscode-settings-dropdownBorder, var(--border, color-mix(in srgb, currentColor 14%, transparent))));
          --ag-line: color-mix(in srgb, currentColor 9%, transparent);
          --ag-card: var(--card, var(--vscode-editor-background, var(--background, color-mix(in srgb, currentColor 3%, transparent))));
          --ag-muted: var(--muted-foreground, color-mix(in srgb, currentColor 60%, transparent));
          --ag-hover: color-mix(in srgb, currentColor 6%, transparent);
          --ag-primary: var(--primary, var(--vscode-button-background, #007acc));
          --ag-primary-fg: var(--primary-foreground, var(--vscode-button-foreground, #ffffff));
          --ag-success: #2a7a4b;
          --ag-warning: #b57614;
          --ag-error: #c9423d;
          --ag-mono: var(--editor-font-family, ui-monospace, SFMono-Regular, Menlo, monospace);
        }
        * { box-sizing: border-box; }
        .card {
          border-radius: 10px;
          border: 1px solid var(--ag-border);
          background: var(--ag-card);
          overflow: hidden;
        }
        .header {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 12px;
          padding: 14px 16px 12px;
          border-bottom: 1px solid var(--ag-line);
          flex-wrap: wrap;
        }
        .header-left { display: flex; flex-direction: column; gap: 3px; min-width: 0; flex: 1; }
        .title-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
        .title { margin: 0; font-size: 14px; font-weight: 600; letter-spacing: -0.01em; }
        .subtitle { margin: 0; font-size: 12px; color: var(--ag-muted); }
        .version-pill {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 3px 9px;
          border-radius: 999px;
          border: 1px solid var(--ag-line);
          background: color-mix(in srgb, currentColor 4%, transparent);
          font-family: var(--ag-mono);
          font-size: 11px;
          color: var(--ag-muted);
          white-space: nowrap;
        }
        .version-pill.update {
          color: var(--ag-warning);
          border-color: color-mix(in srgb, var(--ag-warning) 35%, transparent);
          background: color-mix(in srgb, var(--ag-warning) 10%, transparent);
        }
        .version-pill.ok {
          color: var(--ag-success);
          border-color: color-mix(in srgb, var(--ag-success) 32%, transparent);
          background: color-mix(in srgb, var(--ag-success) 9%, transparent);
        }
        .dot {
          width: 6px;
          height: 6px;
          border-radius: 50%;
          background: currentColor;
          flex-shrink: 0;
        }
        .tabs {
          display: flex;
          align-items: center;
          gap: 2px;
          padding: 0 12px;
          border-bottom: 1px solid var(--ag-line);
          background: color-mix(in srgb, currentColor 2%, transparent);
          overflow-x: auto;
        }
        .tab-btn {
          height: auto;
          padding: 8px 10px;
          border: none;
          border-radius: 0;
          border-bottom: 2px solid transparent;
          background: transparent;
          color: var(--ag-muted);
          font-size: 12px;
          font-weight: 500;
          cursor: pointer;
          white-space: nowrap;
        }
        .tab-btn:hover:not(:disabled) {
          background: transparent;
          color: inherit;
        }
        .tab-btn.active {
          color: inherit;
          font-weight: 600;
          border-bottom-color: var(--ag-primary);
        }
        .hidden { display: none !important; }
        .body {
          padding: 14px 16px;
          display: flex;
          flex-direction: column;
          gap: 14px;
        }
        .section-label {
          font-size: 12px;
          font-weight: 600;
          margin: 0 0 8px;
          color: inherit;
        }
        .update-box {
          display: flex;
          flex-direction: column;
          gap: 10px;
        }
        .update-top {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          flex-wrap: wrap;
        }
        .update-desc {
          margin: 0;
          font-size: 12px;
          color: var(--ag-muted);
        }
        .meta-line {
          font-family: var(--ag-mono);
          font-size: 11px;
          color: var(--ag-muted);
          overflow-wrap: anywhere;
        }
        .actions {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 8px;
        }
        button {
          height: 30px;
          padding: 0 11px;
          border-radius: 6px;
          border: 1px solid var(--ag-border);
          background: transparent;
          color: inherit;
          font: inherit;
          font-size: 12px;
          font-weight: 500;
          cursor: pointer;
          white-space: nowrap;
          transition: background 120ms ease, border-color 120ms ease, opacity 120ms ease;
        }
        button:hover:not(:disabled) { background: var(--ag-hover); }
        button.primary {
          background: var(--ag-primary);
          border-color: var(--ag-primary);
          color: var(--ag-primary-fg);
        }
        button.primary:hover:not(:disabled) { filter: brightness(1.06); }
        button:disabled { opacity: 0.48; cursor: not-allowed; }
        .status {
          margin: 0;
          font-size: 12px;
          color: var(--ag-muted);
          overflow-wrap: anywhere;
        }
        .status:empty { display: none; }
        .status.ok { color: var(--ag-success); }
        .status.warn { color: var(--ag-warning); }
        .status.err { color: var(--ag-error); }
      `,
    });

    const cardEl = el(root, "div", { className: "card" });
    const header = el(cardEl, "div", { className: "header" });
    const headerLeft = el(header, "div", { className: "header-left" });
    const titleRow = el(headerLeft, "div", { className: "title-row" });
    const titleEl = el(titleRow, "h3", { className: "title", text: tr("hostCardTitle") });
    const subtitleEl = el(headerLeft, "p", { className: "subtitle", text: tr("hostCardSubtitle") });

    const versionPill = el(header, "span", { className: "version-pill" });
    el(versionPill, "span", { className: "dot" });
    const versionText = el(versionPill, "span", { text: "…" });

    let activeTab = "roles";
    const tabBar = el(cardEl, "div", { className: "tabs", attrs: { role: "tablist" } });
    const tabRoles = el(tabBar, "button", {
      className: "tab-btn active",
      text: tr("settingsTabRoles"),
      attrs: { type: "button", role: "tab", "aria-selected": "true" },
    });
    const tabSystem = el(tabBar, "button", {
      className: "tab-btn",
      text: tr("hostTabSystem"),
      attrs: { type: "button", role: "tab", "aria-selected": "false" },
    });

    const body = el(cardEl, "div", { className: "body" });
    const roleSection = el(body, "div");
    const editor = el(roleSection, "div");

    const updateBox = el(body, "div", { className: "update-box hidden" });
    const updateTop = el(updateBox, "div", { className: "update-top" });
    const updateHeading = el(updateTop, "div", { className: "section-label", text: tr("hotUpdateTitle") });
    updateHeading.style.margin = "0";
    const metaLine = el(updateTop, "span", { className: "meta-line" });
    const updateDesc = el(updateBox, "p", { className: "update-desc", text: tr("hotUpdateDesc") });

    const actions = el(updateBox, "div", { className: "actions" });
    const check = el(actions, "button", { text: tr("btnCheckUpdate"), attrs: { type: "button" } });
    const update = el(actions, "button", { text: tr("btnHotUpdate"), className: "primary", attrs: { type: "button" } });
    const reload = el(actions, "button", { text: tr("btnHotReload"), attrs: { type: "button" } });
    const status = el(updateBox, "p", {
      className: reloaded ? "status ok" : "status",
      text: reloaded ? tr("msgReloadDone") : "",
      attrs: { role: "status" },
    });
    const initiallyReloaded = reloaded;
    reloaded = false;
    const buttons = [check, update, reload];

    const roleFormCtrl = globalThis.agyOrchRoleForm.mountRoleForm(editor, api, { lang: currentLang });

    function selectTab(nextTab) {
      activeTab = nextTab === "system" ? "system" : "roles";
      const isSystem = activeTab === "system";
      tabRoles.classList.toggle("active", !isSystem);
      tabRoles.setAttribute("aria-selected", isSystem ? "false" : "true");
      tabSystem.classList.toggle("active", isSystem);
      tabSystem.setAttribute("aria-selected", isSystem ? "true" : "false");
      roleSection.classList.toggle("hidden", isSystem);
      updateBox.classList.toggle("hidden", !isSystem);
    }

    if (initiallyReloaded) selectTab("system");

    tabRoles.addEventListener("click", () => selectTab("roles"));
    tabSystem.addEventListener("click", () => selectTab("system"));

    let lastUpdateData = null;

    function applyLang(nextLang) {
      const normalized = i18n.normalizeLang(nextLang);
      if (!normalized || normalized === currentLang) return;
      currentLang = normalized;
      titleEl.textContent = tr("hostCardTitle");
      subtitleEl.textContent = tr("hostCardSubtitle");
      tabRoles.textContent = tr("settingsTabRoles");
      tabSystem.textContent = tr("hostTabSystem");
      updateHeading.textContent = tr("hotUpdateTitle");
      updateDesc.textContent = tr("hotUpdateDesc");
      check.textContent = tr("btnCheckUpdate");
      update.textContent = tr("btnHotUpdate");
      reload.textContent = tr("btnHotReload");
      roleFormCtrl?.setLang?.(currentLang);
      if (lastUpdateData) showVersion(lastUpdateData);
    }

    function setStatus(text, tone = "") {
      status.textContent = text;
      status.className = tone ? `status ${tone}` : "status";
    }

    function showVersion(data) {
      lastUpdateData = data;
      const g = data.git || {};
      const r = data.release || {};
      const hasUpdate = Boolean(data.hasRemoteUpdate ?? r.hasRemoteUpdate ?? g.hasRemoteUpdate);
      const latestTag = r.latestVersion ? (r.tag || `v${r.latestVersion}`) : "";
      const commit = g.localHead ? g.localHead.slice(0, 8) : tr("noGitCommit");
      const branch = g.branch ? `${g.branch} @ ` : "";
      versionText.textContent = `v${data.sidecarVersion} · ${commit}`;
      versionPill.className = "version-pill";
      if (r.compatible === false) {
        versionPill.classList.add("update");
        versionText.textContent = `v${data.sidecarVersion} · ${tr("statusIncompatible")}`;
      } else if (hasUpdate) {
        versionPill.classList.add("update");
        versionText.textContent = latestTag
          ? `v${data.sidecarVersion} → ${latestTag}`
          : `v${data.sidecarVersion} · ${tr("statusUpdateAvailable")}`;
      } else if (g.dirty) {
        versionPill.classList.add("update");
        versionText.textContent = `v${data.sidecarVersion} · ${tr("statusLocalDirty")}`;
      } else if (r.latestVersion || g.localHead) {
        versionPill.classList.add("ok");
      }
      if (r.source === "latest-json" || r.source === "github-api") {
        metaLine.textContent = latestTag
          ? `v${r.currentVersion || data.sidecarVersion} → ${latestTag}`
          : `v${r.currentVersion || data.sidecarVersion}`;
      } else {
        const upstream = g.remoteHead ? ` → ${g.upstreamRef || "upstream"} ${g.remoteHead.slice(0, 8)}` : "";
        metaLine.textContent = `${branch}${commit}${upstream}`;
      }
    }

    void api("/api/system/update-status")
      .then((data) => {
        if (!headingLang && data.uiLang) applyLang(data.uiLang);
        showVersion(data);
      })
      .catch((error) => setStatus(error.message, "err"));

    function action(button, pendingKey, run) {
      button.addEventListener("click", async (event) => {
        if (!event.isTrusted) return;
        for (const control of buttons) control.disabled = true;
        setStatus(tr(pendingKey));
        try {
          await run();
        } catch (error) {
          setStatus(error.message, "err");
        } finally {
          if (!section.dataset.restarting) {
            for (const control of buttons) control.disabled = false;
          }
        }
      });
    }

    action(check, "msgCheckingUpdate", async () => {
      const data = await api("/api/system/update-status?fetch=1");
      showVersion(data);
      const r = data.release || {};
      const git = data.git || {};
      if (r.source === "latest-json" || r.source === "github-api") {
        if (r.compatible === false) setStatus(r.incompatReason || tr("statusIncompatible"), "err");
        else if (r.hasRemoteUpdate) setStatus(tr("msgReleaseUpdateAvailable", { version: r.tag || `v${r.latestVersion}` }), "warn");
        else setStatus(tr("msgUpToDate"), "ok");
      } else if (r.fetchError) setStatus(r.fetchError, "err");
      else if (git.fetchError) setStatus(git.fetchError, "err");
      else if (!git.remoteName) setStatus(tr("msgNoUpstream"), "warn");
      else if (git.hasRemoteUpdate) setStatus(tr("msgUpdateAvailable"), "warn");
      else setStatus(tr("msgUpToDate"), "ok");
    });

    const hot = (route) => async () => {
      const data = await api(route, { method: "POST", body: "{}" });
      if (data.restarting) {
        section.dataset.restarting = "true";
        setStatus(tr("msgWaitingRespawn"));
        setTimeout(() => {
          if (!section.isConnected) return;
          delete section.dataset.restarting;
          setStatus(tr("msgReloadTimeout"), "warn");
          for (const control of buttons) control.disabled = false;
        }, 18_000);
      } else if (data.reloadDeferred) {
        setStatus(tr("msgReloadDeferred"), "warn");
      } else {
        setStatus(data.pulled ? tr("msgPulled") : tr("msgPanelRefreshed"), "ok");
      }
    };

    action(update, "msgPullingUpdate", hot("/api/system/hot-update"));
    action(reload, "msgReloading", hot("/api/system/hot-reload"));

    target.prepend(section);
    section._applyLang = applyLang;
    return section;
  }

  function sync() {
    queued = false;
    if (disposed) return;
    if (owner.agyOrchSettingsBoot !== bootId) {
      dispose();
      return;
    }
    const found = findModelsPane();
    const target = found?.container || null;
    if (target === pane && card?.isConnected) {
      if (found?.headingLang) card._applyLang?.(found.headingLang);
      return;
    }
    card?.remove();
    pane = target;
    card = target ? mount(target, found?.headingLang || null) : null;
  }

  const observer = new MutationObserver(() => {
    if (queued) return;
    queued = true;
    queueMicrotask(sync);
  });
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: [
      "hidden", "inert", "aria-hidden", "aria-selected",
      "data-closed", "data-ending-style", "data-agy-orch-settings-boot", "class", "style", "lang",
    ],
  });

  function dispose() {
    disposed = true;
    observer.disconnect();
    requests.abort();
    card?.remove();
  }
  globalThis.agyOrchHostSettings = { dispose };
  sync();
  return true;
})
