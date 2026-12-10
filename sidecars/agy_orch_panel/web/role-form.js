/**
 * Shared AGY Orch role-routing configuration form.
 * Mounted inside both the Antigravity Settings -> Models card and the Sidecar Settings tab.
 */
(() => {
  const ROLES = [
    { id: "reviewer", nameKey: "roleReviewerName", hintKey: "roleReviewerHint" },
    { id: "implementer", nameKey: "roleImplementerName", hintKey: "roleImplementerHint" },
    { id: "dispatcher", nameKey: "roleDispatcherName", hintKey: "roleDispatcherHint" },
  ];
  const CUSTOM_SENTINEL = "__agy_custom__";

  function getI18n() {
    return globalThis.agyOrchI18n || {
      normalizeLang: (v) => (typeof v === "string" && v.trim().toLowerCase().startsWith("zh") ? "zh-CN" : "en"),
      detectInitialLang: () => "en",
      t: (_lang, key) => key,
    };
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

  function mountRoleForm(container, api, { showLimits = false, lang: initialLang } = {}) {
    const i18n = getI18n();
    let currentLang = i18n.normalizeLang(initialLang) || i18n.detectInitialLang();
    let lastData = null;
    let loading = true;
    let saving = false;
    let lastError = "";
    let statusMessage = "";
    let statusTone = "muted"; // muted | success | error

    const tr = (key, vars) => i18n.t(currentLang, key, vars);

    const root = container.attachShadow({ mode: "closed" });
    el(root, "style", {
      text: `
        :host {
          display: block;
          color: inherit;
          font-family: var(--ao-font, var(--font-family, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", sans-serif));
          font-size: 12.5px;
          line-height: 1.45;
          --rf-border: var(--ao-border, var(--card-border, var(--vscode-settings-dropdownBorder, color-mix(in srgb, currentColor 14%, transparent))));
          --rf-line: var(--ao-line, color-mix(in srgb, currentColor 9%, transparent));
          --rf-surface: var(--ao-card, var(--card, color-mix(in srgb, currentColor 3.5%, transparent)));
          --rf-field: var(--ao-bg, var(--background, var(--vscode-input-background, color-mix(in srgb, currentColor 4%, transparent))));
          --rf-hover: var(--ao-hover, color-mix(in srgb, currentColor 6%, transparent));
          --rf-muted: var(--ao-fg-muted, var(--muted-foreground, color-mix(in srgb, currentColor 62%, transparent)));
          --rf-primary: var(--ao-primary, var(--primary, var(--vscode-button-background, #007acc)));
          --rf-primary-fg: var(--ao-primary-fg, var(--primary-foreground, var(--vscode-button-foreground, #ffffff)));
          --rf-success: var(--ao-success, #2a7a4b);
          --rf-warning: var(--ao-warning, #b57614);
          --rf-error: var(--ao-error, var(--error, #c9423d));
          --rf-mono: var(--ao-mono, var(--editor-font-family, ui-monospace, SFMono-Regular, Menlo, monospace));
        }
        * { box-sizing: border-box; }
        form { display: flex; flex-direction: column; gap: 10px; }
        .role-list { display: flex; flex-direction: column; gap: 8px; }
        .role-row {
          border: 1px solid var(--rf-border);
          border-radius: 8px;
          padding: 10px 12px;
          background: var(--rf-surface);
          display: flex;
          flex-direction: column;
          gap: 9px;
          transition: border-color 140ms ease;
        }
        .role-row.dirty {
          border-color: color-mix(in srgb, var(--rf-primary) 55%, var(--rf-border));
        }
        .role-head {
          display: flex;
          align-items: baseline;
          justify-content: space-between;
          gap: 8px;
          flex-wrap: wrap;
        }
        .role-title-wrap {
          display: flex;
          align-items: center;
          gap: 7px;
          min-width: 0;
        }
        .role-name {
          font-size: 12.5px;
          font-weight: 600;
          letter-spacing: -0.01em;
        }
        .role-hint {
          font-size: 11.5px;
          color: var(--rf-muted);
        }
        .role-dot {
          width: 6px;
          height: 6px;
          border-radius: 50%;
          background: var(--rf-primary);
          opacity: 0;
          transition: opacity 140ms ease;
          flex-shrink: 0;
        }
        .role-row.dirty .role-dot { opacity: 1; }
        .fields-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(126px, 1fr));
          gap: 8px;
          align-items: end;
        }
        .field {
          display: flex;
          flex-direction: column;
          gap: 4px;
          min-width: 0;
        }
        .field-label {
          font-size: 11px;
          font-weight: 500;
          color: var(--rf-muted);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .model-stack {
          display: flex;
          flex-direction: column;
          gap: 5px;
        }
        input, select {
          width: 100%;
          min-width: 0;
          height: 30px;
          padding: 0 8px;
          border-radius: 6px;
          border: 1px solid var(--rf-border);
          background: var(--rf-field);
          color: inherit;
          font: inherit;
          font-size: 12px;
          transition: border-color 120ms ease, box-shadow 120ms ease;
        }
        input.mono, select.mono {
          font-family: var(--rf-mono);
          font-size: 11.5px;
        }
        input:hover:not(:disabled), select:hover:not(:disabled) {
          border-color: color-mix(in srgb, currentColor 26%, transparent);
        }
        input:focus-visible, select:focus-visible, button:focus-visible {
          outline: none;
          border-color: var(--rf-primary);
          box-shadow: 0 0 0 2px color-mix(in srgb, var(--rf-primary) 26%, transparent);
        }
        input:disabled, select:disabled { opacity: 0.55; cursor: not-allowed; }
        .hidden { display: none !important; }
        .footer {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          flex-wrap: wrap;
          padding-top: 2px;
        }
        .footer-left {
          display: flex;
          align-items: center;
          gap: 8px;
          min-width: 0;
          flex: 1;
        }
        .dirty-pill {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          padding: 2px 8px;
          border-radius: 999px;
          font-size: 11px;
          font-weight: 500;
          background: color-mix(in srgb, var(--rf-primary) 14%, transparent);
          color: var(--rf-primary);
          border: 1px solid color-mix(in srgb, var(--rf-primary) 30%, transparent);
        }
        .status-text {
          margin: 0;
          font-size: 11.5px;
          color: var(--rf-muted);
          overflow-wrap: anywhere;
        }
        .status-text.success { color: var(--rf-success); }
        .status-text.error { color: var(--rf-error); }
        .btn-group {
          display: flex;
          align-items: center;
          gap: 6px;
          flex-shrink: 0;
        }
        button {
          height: 30px;
          padding: 0 11px;
          border-radius: 6px;
          border: 1px solid var(--rf-border);
          background: var(--rf-surface);
          color: inherit;
          font: inherit;
          font-size: 12px;
          font-weight: 500;
          cursor: pointer;
          white-space: nowrap;
          transition: background 120ms ease, border-color 120ms ease, opacity 120ms ease;
        }
        button:hover:not(:disabled) { background: var(--rf-hover); }
        button.primary {
          background: var(--rf-primary);
          border-color: var(--rf-primary);
          color: var(--rf-primary-fg);
        }
        button.primary:hover:not(:disabled) { filter: brightness(1.06); }
        button.ghost {
          background: transparent;
          border-color: transparent;
          color: var(--rf-muted);
        }
        button.ghost:hover:not(:disabled) {
          background: var(--rf-hover);
          color: inherit;
        }
        button:disabled { opacity: 0.48; cursor: not-allowed; }
        .skeleton-box {
          padding: 12px;
          border-radius: 8px;
          border: 1px dashed var(--rf-border);
          color: var(--rf-muted);
          font-size: 12px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
        }
      `,
    });

    const hostWrap = el(root, "div");

    function renderLoadingOrError() {
      hostWrap.replaceChildren();
      const box = el(hostWrap, "div", { className: "skeleton-box" });
      const msg = el(box, "span", { text: lastError || tr("roleLoading") });
      msg.setAttribute("role", "status");
      if (lastError) {
        const retry = el(box, "button", { text: tr("roleRetry"), attrs: { type: "button" } });
        retry.onclick = () => void load();
      }
    }

    function renderForm(data) {
      hostWrap.replaceChildren();
      const form = el(hostWrap, "form");
      if (data.userConfigPath) form.title = data.userConfigPath;
      const list = el(form, "div", { className: "role-list" });

      const roleControllers = new Map();
      const baseline = new Map();

      function computeChanges() {
        const changes = {};
        let count = 0;
        for (const [roleId, ctrl] of roleControllers) {
          const vals = ctrl.getValues();
          const base = baseline.get(roleId);
          const diff = {};
          for (const [key, val] of Object.entries(vals)) {
            if (val === base[key]) continue;
            diff[key] = val;
            count++;
          }
          ctrl.rowEl.classList.toggle("dirty", Object.keys(diff).length > 0);
          if (Object.keys(diff).length > 0) changes[roleId] = diff;
        }
        return { changes, count };
      }

      const footer = el(form, "div", { className: "footer" });
      const footerLeft = el(footer, "div", { className: "footer-left" });
      const dirtyPill = el(footerLeft, "span", { className: "dirty-pill hidden" });
      const statusEl = el(footerLeft, "p", {
        className: `status-text ${statusTone}`,
        text: statusMessage,
        attrs: { role: "status" },
      });
      const btnGroup = el(footer, "div", { className: "btn-group" });
      const resetBtn = el(btnGroup, "button", {
        text: tr("roleReset"),
        className: "ghost hidden",
        attrs: { type: "button" },
      });
      const saveBtn = el(btnGroup, "button", {
        text: tr("roleSave"),
        className: "primary",
        attrs: { type: "submit" },
      });

      function syncDirtyUi() {
        const { count } = computeChanges();
        if (count > 0) {
          dirtyPill.textContent = tr("roleUnsavedCount", { n: count });
          dirtyPill.classList.remove("hidden");
          resetBtn.classList.remove("hidden");
        } else {
          dirtyPill.classList.add("hidden");
          resetBtn.classList.add("hidden");
        }
        saveBtn.disabled = saving || count === 0;
        resetBtn.disabled = saving || count === 0;
      }

      for (const roleMeta of ROLES) {
        const roleId = roleMeta.id;
        const current = data.roles[roleId] || { backend: "codex", model: null, effort: null };
        const rowEl = el(list, "div", { className: "role-row" });

        const head = el(rowEl, "div", { className: "role-head" });
        const titleWrap = el(head, "div", { className: "role-title-wrap" });
        el(titleWrap, "span", { className: "role-dot" });
        el(titleWrap, "span", { className: "role-name", text: tr(roleMeta.nameKey) });
        el(head, "span", { className: "role-hint", text: tr(roleMeta.hintKey) });

        const grid = el(rowEl, "div", { className: "fields-grid" });

        // 1. Backend
        const backendField = el(grid, "label", { className: "field" });
        el(backendField, "span", { className: "field-label", text: tr("fieldBackend") });
        const backendSel = el(backendField, "select");
        const backendNames = new Set(data.backends.map((b) => b.name));
        for (const item of data.backends) {
          const opt = el(backendSel, "option", { text: item.display_name || item.name });
          opt.value = item.name;
        }
        if (current.backend && !backendNames.has(current.backend)) {
          const opt = el(backendSel, "option", { text: current.backend });
          opt.value = current.backend;
        }
        backendSel.value = current.backend || "codex";

        // 2. Model (smart select for Codex live models, clean text input for custom/other backends)
        const modelField = el(grid, "label", { className: "field" });
        el(modelField, "span", { className: "field-label", text: tr("fieldModel") });
        const modelStack = el(modelField, "div", { className: "model-stack" });
        const modelSel = el(modelStack, "select", { className: "mono" });
        const modelInput = el(modelStack, "input", {
          className: "mono",
          attrs: { type: "text", placeholder: tr("customModelPlaceholder") },
        });

        // 3. Effort (smart select when efforts known, text input otherwise)
        const effortField = el(grid, "label", { className: "field" });
        el(effortField, "span", { className: "field-label", text: tr("fieldEffort") });
        const effortSel = el(effortField, "select", { className: "mono" });
        const effortInput = el(effortField, "input", { className: "mono", attrs: { type: "text" } });

        let modelValue = current.model ? String(current.model) : "";
        let effortValue = current.effort ? String(current.effort) : "";
        let customModelMode = false;

        function populateModelAndEffort() {
          const backendName = backendSel.value;
          const profile = data.backends.find((b) => b.name === backendName);
          const catalog = data.catalogs?.[backendName] || (backendName === "codex" ? { models: data.models, defaults: data.defaults } : null);
          const defaults = catalog?.defaults && Object.keys(catalog.defaults).length ? catalog.defaults : profile?.defaults;
          const models = Array.isArray(catalog?.models) ? catalog.models : [];
          const catalogEfforts = Array.isArray(catalog?.efforts) ? catalog.efforts : [];

          const defaultModelLabel = defaults?.model
            ? tr("optionDefaultWithVal", { val: defaults.model })
            : tr("optionDefault");

          if (models.length > 0) {
            const knownModelIds = new Set(models.map((m) => m.id));
            const isCustomVal = Boolean(modelValue && !knownModelIds.has(modelValue));
            if (isCustomVal) customModelMode = true;

            modelSel.classList.remove("hidden");
            modelSel.replaceChildren();
            el(modelSel, "option", { text: defaultModelLabel }).value = "";
            for (const m of models) {
              const label = m.label && m.label !== m.id ? `${m.label} (${m.id})` : m.id;
              el(modelSel, "option", { text: label }).value = m.id;
            }
            el(modelSel, "option", { text: tr("optionCustomModel") }).value = CUSTOM_SENTINEL;

            if (customModelMode) {
              modelSel.value = CUSTOM_SENTINEL;
              modelInput.classList.remove("hidden");
              modelInput.value = modelValue;
            } else {
              modelSel.value = modelValue || "";
              modelInput.classList.add("hidden");
            }
          } else {
            modelSel.classList.add("hidden");
            modelInput.classList.remove("hidden");
            modelInput.value = modelValue;
            modelInput.placeholder = defaults?.model || tr("optionDefault");
          }

          const effectiveModelId = modelValue || defaults?.model || "";
          const selectedModel = models.find((m) => m.id === effectiveModelId);
          const efforts = Array.isArray(selectedModel?.efforts) && selectedModel.efforts.length
            ? selectedModel.efforts
            : catalogEfforts.length
              ? catalogEfforts
              : defaults?.effort
                ? [defaults.effort]
                : [];

          const defaultEffortLabel = defaults?.effort
            ? tr("optionDefaultWithVal", { val: defaults.effort })
            : tr("optionDefault");

          if (efforts.length > 0) {
            effortSel.classList.remove("hidden");
            effortInput.classList.add("hidden");
            effortSel.replaceChildren();
            el(effortSel, "option", { text: defaultEffortLabel }).value = "";
            for (const ef of efforts) {
              el(effortSel, "option", { text: ef }).value = ef;
            }
            if (effortValue && !efforts.includes(effortValue)) {
              el(effortSel, "option", { text: effortValue }).value = effortValue;
            }
            effortSel.value = effortValue || "";
          } else {
            effortSel.classList.add("hidden");
            effortInput.classList.remove("hidden");
            effortInput.value = effortValue;
            effortInput.placeholder = defaults?.effort || tr("optionDefault");
          }
        }

        backendSel.addEventListener("change", () => {
          customModelMode = false;
          if (backendSel.value === current.backend) {
            modelValue = current.model ? String(current.model) : "";
            effortValue = current.effort ? String(current.effort) : "";
          } else {
            modelValue = "";
            effortValue = "";
          }
          populateModelAndEffort();
          syncDirtyUi();
        });

        modelSel.addEventListener("change", () => {
          if (modelSel.value === CUSTOM_SENTINEL) {
            customModelMode = true;
            modelInput.classList.remove("hidden");
            modelInput.value = modelValue;
            modelInput.focus();
          } else {
            customModelMode = false;
            modelValue = modelSel.value;
            populateModelAndEffort();
          }
          syncDirtyUi();
        });

        modelInput.addEventListener("input", () => {
          modelValue = modelInput.value.trim();
          syncDirtyUi();
        });

        effortSel.addEventListener("change", () => {
          effortValue = effortSel.value;
          syncDirtyUi();
        });

        effortInput.addEventListener("input", () => {
          effortValue = effortInput.value.trim();
          syncDirtyUi();
        });

        const limitInputs = {};
        if (showLimits) {
          for (const [key, labelKey] of [
            ["max_rounds", "fieldMaxRounds"],
            ["timeout_sec", "fieldTimeoutSec"],
          ]) {
            const lf = el(grid, "label", { className: "field" });
            el(lf, "span", { className: "field-label", text: tr(labelKey) });
            const inp = el(lf, "input", {
              className: "mono",
              attrs: { type: "number", min: "1", step: "1" },
            });
            inp.value = current[key] !== undefined && current[key] !== null ? String(current[key]) : "";
            inp.addEventListener("input", syncDirtyUi);
            limitInputs[key] = inp;
          }
        }

        populateModelAndEffort();

        const getValues = () => {
          const vals = {
            backend: backendSel.value,
            model: modelValue.trim(),
            effort: effortValue.trim(),
          };
          if (showLimits) {
            vals.max_rounds = limitInputs.max_rounds.value.trim();
            vals.timeout_sec = limitInputs.timeout_sec.value.trim();
          }
          return vals;
        };

        roleControllers.set(roleId, {
          rowEl,
          getValues,
          setDisabled(disabled) {
            backendSel.disabled = disabled;
            modelSel.disabled = disabled;
            modelInput.disabled = disabled;
            effortSel.disabled = disabled;
            effortInput.disabled = disabled;
            for (const inp of Object.values(limitInputs)) inp.disabled = disabled;
          },
        });
        baseline.set(roleId, getValues());
      }

      resetBtn.addEventListener("click", () => {
        statusMessage = "";
        statusTone = "muted";
        renderForm(data);
      });

      form.onsubmit = async (event) => {
        event.preventDefault();
        const { changes, count } = computeChanges();
        if (count === 0) {
          statusEl.textContent = tr("roleNoChanges");
          statusEl.className = "status-text muted";
          return;
        }
        const payloadRoles = {};
        for (const [roleId, diff] of Object.entries(changes)) {
          const out = {};
          for (const [key, val] of Object.entries(diff)) {
            if (key === "max_rounds" || key === "timeout_sec") {
              const num = Number(val);
              if (!val || !Number.isInteger(num) || num < 1) {
                statusEl.textContent = tr("roleInvalidNumber");
                statusEl.className = "status-text error";
                return;
              }
              out[key] = num;
            } else {
              out[key] = val || null;
            }
          }
          payloadRoles[roleId] = out;
        }

        saving = true;
        saveBtn.disabled = true;
        resetBtn.disabled = true;
        for (const ctrl of roleControllers.values()) ctrl.setDisabled(true);
        statusEl.textContent = tr("roleSaving");
        statusEl.className = "status-text muted";

        try {
          const updated = await api("/api/config/roles", {
            method: "POST",
            body: JSON.stringify({ roles: payloadRoles }),
          });
          lastData = updated;
          if (!initialLang && updated.uiLang) {
            currentLang = i18n.normalizeLang(updated.uiLang) || currentLang;
          }
          statusMessage = tr("roleSaved");
          statusTone = "success";
          saving = false;
          renderForm(updated);
        } catch (error) {
          saving = false;
          for (const ctrl of roleControllers.values()) ctrl.setDisabled(false);
          statusEl.textContent = error.message;
          statusEl.className = "status-text error";
          syncDirtyUi();
        }
      };

      syncDirtyUi();
    }

    async function load() {
      loading = true;
      lastError = "";
      renderLoadingOrError();
      try {
        const data = await api("/api/config/roles");
        lastData = data;
        loading = false;
        if (!initialLang && data.uiLang) {
          currentLang = i18n.normalizeLang(data.uiLang) || currentLang;
        }
        statusMessage = "";
        statusTone = "muted";
        renderForm(data);
      } catch (error) {
        loading = false;
        lastError = error.message;
        renderLoadingOrError();
      }
    }

    void load();

    return {
      setLang(nextLang) {
        const normalized = i18n.normalizeLang(nextLang);
        if (!normalized || normalized === currentLang) return;
        currentLang = normalized;
        if (lastData) renderForm(lastData);
        else renderLoadingOrError();
      },
      reload: load,
    };
  }

  globalThis.agyOrchRoleForm = { mountRoleForm };
})();
