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
    const labels = /^(Models?|Models & Usage|Model Configuration|模型|模型设置|模型配置|模型[与和及]用量)$/i;
    for (const modal of document.querySelectorAll(".settings-modal-container, [role=dialog]")) {
      if (modal.closest(closed) || !modal.getClientRects().length) continue;
      const scroller = modal.querySelector('[data-testid="settings-main-scroller"]');
      if (!scroller && !modal.querySelector(nav)) continue;
      const heading = [...(scroller || modal).querySelectorAll("h1, h2, h3, [role=heading]")].find((item) =>
        labels.test(item.textContent.trim()) && !item.closest(`${closed}, ${nav}`) && item.getClientRects().length);
      if (heading) return heading.closest(".max-w-2xl") || heading.parentElement;
      const labelledPanel = [...modal.querySelectorAll('[role="tabpanel"][aria-labelledby]')].find((panel) => {
        const label = document.getElementById(panel.getAttribute("aria-labelledby"));
        return label?.closest(nav) && !panel.closest(closed) && panel.getClientRects().length;
      });
      if (labelledPanel) return labelledPanel;
    }
    return null;
  }

  function add(parent, tag, text = "") {
    const element = document.createElement(tag);
    element.textContent = text;
    parent.append(element);
    return element;
  }

  function mount(target) {
    const section = document.createElement("section");
    section.id = cardId;
    const root = section.attachShadow({ mode: "closed" });
    add(root, "style", `
      :host { display:block; padding:14px; margin:12px 0; min-width:0; border-radius:8px;
        color:inherit; background:var(--vscode-editor-background, var(--background, transparent));
        border:1px solid var(--vscode-settings-dropdownBorder, var(--border, #8886)); font:inherit }
      h3 { font-size:1.05em; margin:0 }
      p { margin:8px 0; overflow-wrap:anywhere }
      .actions { display:flex; flex-wrap:wrap; gap:8px; margin-top:12px }
      button { font:inherit; color:inherit; background:var(--vscode-button-secondaryBackground, transparent);
        border:1px solid var(--vscode-button-border, #8887); border-radius:5px; padding:5px 9px; cursor:pointer }
      button.primary { color:var(--vscode-button-foreground, inherit);
        background:var(--vscode-button-background, var(--button-primary-background, transparent)) }
      button:disabled { opacity:.55; cursor:default }
    `);
    add(root, "h3", "AGY Orch 模型与热更新配置");
    const version = add(root, "p");
    const editor = add(root, "div");
    globalThis.agyOrchRoleForm.mountRoleForm(editor, api);
    const actions = add(root, "div");
    actions.className = "actions";
    const check = add(actions, "button", "检查更新");
    const update = add(actions, "button", "立即热更新");
    update.className = "primary";
    const reload = add(actions, "button", "热重载面板");
    const status = add(root, "p", reloaded ? "Sidecar 已热重载。" : "");
    reloaded = false;
    status.setAttribute("role", "status");
    const buttons = [check, update, reload];
    for (const button of buttons) button.type = "button";

    function showVersion(data) {
      const commit = data.git?.localHead?.slice(0, 12) ?? "无 Git 提交信息";
      version.textContent = `v${data.sidecarVersion} · ${commit}`;
    }
    void api("/api/system/update-status").then(showVersion).catch((error) => { status.textContent = error.message; });
    function action(button, pending, run) {
      button.addEventListener("click", async (event) => {
        if (!event.isTrusted) return;
        for (const control of buttons) control.disabled = true;
        status.textContent = pending;
        try {
          await run();
        } catch (error) {
          status.textContent = error.message;
        } finally {
          if (!section.dataset.restarting) for (const control of buttons) control.disabled = false;
        }
      });
    }
    action(check, "正在检查更新…", async () => {
      const data = await api("/api/system/update-status?fetch=1");
      showVersion(data);
      const git = data.git;
      status.textContent = git.fetchError || (!git.remoteName ? "当前安装没有 Git 上游。"
        : git.hasRemoteUpdate ? "检测到上游更新。" : "当前已同步。");
    });
    const hot = (route) => async () => {
      const data = await api(route, { method: "POST", body: "{}" });
      if (data.restarting) {
        section.dataset.restarting = "true";
        status.textContent = "正在等待 Sidecar 重新启动…";
        setTimeout(() => {
          if (!section.isConnected) return;
          delete section.dataset.restarting;
          status.textContent = "等待超时。请重新打开设置后检查 Sidecar。";
          for (const control of buttons) control.disabled = false;
        }, 18_000);
      } else {
        status.textContent = data.reloadDeferred ? "当前有活跃操作，热重载已推迟。"
          : data.pulled ? "代码已更新。" : "面板已刷新。";
      }
    };
    action(update, "正在拉取上游…", hot("/api/system/hot-update"));
    action(reload, "正在热重载…", hot("/api/system/hot-reload"));
    target.prepend(section);
    return section;
  }

  function sync() {
    queued = false;
    if (disposed) return;
    if (owner.agyOrchSettingsBoot !== bootId) {
      dispose();
      return;
    }
    const target = findModelsPane();
    if (target === pane && card?.isConnected) return;
    card?.remove();
    pane = target;
    card = target ? mount(target) : null;
  }

  const observer = new MutationObserver(() => {
    if (queued) return;
    queued = true;
    queueMicrotask(sync);
  });
  observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true,
    attributeFilter: ["hidden", "inert", "aria-hidden", "aria-selected", "data-closed", "data-ending-style",
      "data-agy-orch-settings-boot", "class", "style"] });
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
