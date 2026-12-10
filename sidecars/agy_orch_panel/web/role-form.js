/**
 * Shared AGY Orch role-centric configuration form.
 * Mounted inside both the Antigravity Settings -> Models card and the Sidecar Settings -> Roles tab.
 * Each role tab consolidates model routing, Markdown prompt, and JSON Schema output configuration.
 */
(() => {
  const BUILTIN_ROLE_META = {
    reviewer: { nameKey: "roleReviewerName", hintKey: "roleReviewerHint", order: 0 },
    implementer: { nameKey: "roleImplementerName", hintKey: "roleImplementerHint", order: 1 },
    dispatcher: { nameKey: "roleDispatcherName", hintKey: "roleDispatcherHint", order: 2 },
  };
  const CUSTOM_SENTINEL = "__agy_custom__";
  const ROLE_NAME_RE = /^[a-z][a-z0-9_-]{0,47}$/i;
  const VALID_SCHEMA_TYPES = new Set(["object", "array", "string", "number", "integer", "boolean", "null"]);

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

  function isPlainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }

  function formatSchemaJson(schema) {
    if (!schema || typeof schema !== "object") return "";
    return JSON.stringify(schema, null, 2);
  }

  function validateSchemaText(rawText) {
    const trimmed = String(rawText || "").trim();
    if (!trimmed) return { ok: true, empty: true, parsed: null };
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch (err) {
      return { ok: false, kind: "json", message: err?.message || "Invalid JSON" };
    }
    if (!isPlainObject(parsed)) {
      return { ok: false, kind: "shape", message: "Root must be a JSON object" };
    }
    const hasKeyword = ["type", "properties", "anyOf", "oneOf", "allOf", "enum", "const", "items", "$schema"].some(
      (k) => Object.prototype.hasOwnProperty.call(parsed, k)
    );
    if (!hasKeyword) {
      return { ok: false, kind: "shape", message: "Missing JSON Schema keyword (e.g. type, properties)" };
    }
    if (Object.prototype.hasOwnProperty.call(parsed, "type")) {
      const t = parsed.type;
      const validType =
        (typeof t === "string" && VALID_SCHEMA_TYPES.has(t)) ||
        (Array.isArray(t) && t.length > 0 && t.every((item) => typeof item === "string" && VALID_SCHEMA_TYPES.has(item)));
      if (!validType) {
        return { ok: false, kind: "shape", message: `Unsupported type '${String(t)}'` };
      }
    }
    if (Object.prototype.hasOwnProperty.call(parsed, "required")) {
      if (!Array.isArray(parsed.required) || !parsed.required.every((r) => typeof r === "string" && r.length > 0)) {
        return { ok: false, kind: "shape", message: "'required' must be an array of non-empty strings" };
      }
    }
    if (Object.prototype.hasOwnProperty.call(parsed, "properties") && !isPlainObject(parsed.properties)) {
      return { ok: false, kind: "shape", message: "'properties' must be an object" };
    }
    const requiredCount = Array.isArray(parsed.required) ? parsed.required.length : 0;
    return { ok: true, empty: false, parsed, requiredCount };
  }

  function sortedRoleIds(rolesObj) {
    const entries = Object.keys(rolesObj || {});
    return entries.sort((a, b) => {
      const aMeta = BUILTIN_ROLE_META[a];
      const bMeta = BUILTIN_ROLE_META[b];
      const aBuiltin = rolesObj[a]?.builtin ?? Boolean(aMeta);
      const bBuiltin = rolesObj[b]?.builtin ?? Boolean(bMeta);
      if (aBuiltin && bBuiltin) {
        const ao = aMeta ? aMeta.order : 50;
        const bo = bMeta ? bMeta.order : 50;
        return ao !== bo ? ao - bo : a.localeCompare(b);
      }
      if (aBuiltin !== bBuiltin) return aBuiltin ? -1 : 1;
      return a.localeCompare(b);
    });
  }

  function buildDraftFromServer(roleData) {
    const hasCustomPrompt = Boolean(roleData.has_custom_prompt);
    const promptMode = !hasCustomPrompt
      ? "inherit"
      : roleData.prompt_text === null
        ? "disabled"
        : "custom";
    const promptText = promptMode === "disabled"
      ? ""
      : String(roleData.prompt_text ?? roleData.default_prompt_text ?? "");
    const schemaText = roleData.has_custom_output_schema && roleData.output_schema
      ? formatSchemaJson(roleData.output_schema)
      : "";
    return {
      backend: roleData.backend || "codex",
      model: roleData.model ? String(roleData.model) : "",
      effort: roleData.effort ? String(roleData.effort) : "",
      max_rounds: roleData.max_rounds !== undefined && roleData.max_rounds !== null ? String(roleData.max_rounds) : "",
      timeout_sec: roleData.timeout_sec !== undefined && roleData.timeout_sec !== null ? String(roleData.timeout_sec) : "",
      description: roleData.description ? String(roleData.description) : "",
      promptMode,
      promptText,
      schemaText,
      customModelMode: false,
    };
  }

  function cloneDraft(d) {
    return { ...d };
  }

  function mountRoleForm(container, api, { showLimits = false, roleOverview = false, lang: initialLang } = {}) {
    const i18n = getI18n();
    let currentLang = i18n.normalizeLang(initialLang) || i18n.detectInitialLang();
    let selectedRoleId = "reviewer";
    let editingRole = false;
    let addFormOpen = false;
    let pendingDeleteRole = null;
    let lastData = null;
    let loading = true;
    let saving = false;
    let lastError = "";
    let statusMessage = "";
    let statusTone = "muted"; // muted | success | error

    const baseline = new Map();
    const drafts = new Map();

    const tr = (key, vars) => i18n.t(currentLang, key, vars);

    const root = container.attachShadow({ mode: "closed" });
    el(root, "style", {
      text: `
        [hidden] { display:none !important; }
        .role-index { display:grid; width:100%; gap:0; border-top:1px solid var(--rf-line); }
        .role-index button.role-pill { display:grid; grid-template-columns:minmax(80px,1fr) minmax(0,2fr) 16px; gap:8px; align-items:center; text-align:left; padding:10px 8px; min-height:44px; border:0; border-bottom:1px solid var(--rf-line); border-radius:0; color:inherit; background:transparent; }
        .role-index button.role-pill:hover { background:var(--rf-hover); }
        .role-index small { color:var(--rf-muted); overflow-wrap:anywhere; }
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
        .form-shell { display: flex; flex-direction: column; gap: 10px; }
        .editor-card, .add-card {
          border: 1px solid var(--rf-border);
          border-radius: 8px;
          padding: 11px 13px;
          background: var(--rf-surface);
          display: flex;
          flex-direction: column;
          gap: 9px;
          transition: border-color 140ms ease;
        }
        .add-card {
          border-color: color-mix(in srgb, var(--rf-primary) 42%, var(--rf-border));
          background: color-mix(in srgb, var(--rf-primary) 4%, var(--rf-surface));
        }
        .role-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          flex-wrap: wrap;
        }
        .role-title-wrap {
          display: flex;
          align-items: center;
          gap: 6px;
          min-width: 0;
          flex-wrap: wrap;
        }
        .role-actions {
          display: flex;
          align-items: center;
          gap: 6px;
          flex-shrink: 0;
        }
        .role-name {
          font-size: 13px;
          font-weight: 600;
          letter-spacing: -0.01em;
        }
        .role-name.mono { font-family: var(--rf-mono); }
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
        .role-pill.dirty .role-dot { opacity: 1; }
        .pill {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          padding: 1px 6px;
          border-radius: 999px;
          font-size: 10.5px;
          font-weight: 500;
          border: 1px solid var(--rf-line);
          color: var(--rf-muted);
          background: color-mix(in srgb, currentColor 4%, transparent);
          white-space: nowrap;
        }
        .pill.primary {
          color: var(--rf-primary);
          border-color: color-mix(in srgb, var(--rf-primary) 34%, transparent);
          background: color-mix(in srgb, var(--rf-primary) 12%, transparent);
        }
        .pill.success {
          color: var(--rf-success);
          border-color: color-mix(in srgb, var(--rf-success) 32%, transparent);
          background: color-mix(in srgb, var(--rf-success) 10%, transparent);
        }
        .pill.warn {
          color: var(--rf-warning);
          border-color: color-mix(in srgb, var(--rf-warning) 34%, transparent);
          background: color-mix(in srgb, var(--rf-warning) 10%, transparent);
        }
        .section-divider {
          border-top: 1px solid var(--rf-line);
          padding-top: 9px;
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
        .section-subtitle {
          font-size: 11.5px;
          font-weight: 600;
          color: var(--rf-muted);
        }
        .fields-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(126px, 1fr));
          gap: 8px;
          align-items: end;
        }
        .add-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
          gap: 8px;
          align-items: end;
        }
        .field {
          display: flex;
          flex-direction: column;
          gap: 4px;
          min-width: 0;
        }
        .field.span-all { grid-column: 1 / -1; }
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
        input, select, textarea {
          width: 100%;
          min-width: 0;
          border-radius: 6px;
          border: 1px solid var(--rf-border);
          background: var(--rf-field);
          color: inherit;
          font: inherit;
          font-size: 12px;
          transition: border-color 120ms ease, box-shadow 120ms ease;
        }
        input, select {
          height: 30px;
          padding: 0 8px;
        }
        textarea {
          padding: 8px 9px;
          line-height: 1.5;
          resize: vertical;
          min-height: 132px;
        }
        textarea.schema-area {
          min-height: 164px;
          tab-size: 2;
        }
        input.mono, select.mono, textarea.mono {
          font-family: var(--rf-mono);
          font-size: 11.5px;
        }
        input:hover:not(:disabled), select:hover:not(:disabled), textarea:hover:not(:disabled) {
          border-color: color-mix(in srgb, currentColor 26%, transparent);
        }
        input:focus-visible, select:focus-visible, textarea:focus-visible, button:focus-visible {
          outline: none;
          border-color: var(--rf-primary);
          box-shadow: 0 0 0 2px color-mix(in srgb, var(--rf-primary) 26%, transparent);
        }
        input:disabled, select:disabled, textarea:disabled { opacity: 0.55; cursor: not-allowed; }
        .hidden { display: none !important; }
        .role-bar {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          flex-wrap: wrap;
        }
        .role-pills {
          display: flex;
          align-items: center;
          gap: 6px;
          flex-wrap: wrap;
          flex: 1;
          min-width: 0;
        }
        .role-pill {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          height: 29px;
          padding: 0 10px;
          border-radius: 999px;
          border: 1px solid var(--rf-border);
          background: var(--rf-surface);
          color: var(--rf-muted);
          font-size: 12px;
          font-weight: 500;
          cursor: pointer;
          transition: background 120ms ease, color 120ms ease, border-color 120ms ease;
        }
        .role-pill:hover { color: inherit; background: var(--rf-hover); }
        .role-pill.active {
          color: var(--rf-primary);
          border-color: color-mix(in srgb, var(--rf-primary) 48%, transparent);
          background: color-mix(in srgb, var(--rf-primary) 13%, transparent);
          font-weight: 600;
        }
        .role-pill.custom-role {
          font-family: var(--rf-mono);
          font-size: 11.5px;
        }
        .editor-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          flex-wrap: wrap;
        }
        .editor-title-wrap {
          display: flex;
          align-items: center;
          gap: 6px;
          flex-wrap: wrap;
        }
        .editor-title {
          font-size: 12.5px;
          font-weight: 600;
        }
        .editor-desc {
          margin: 0;
          font-size: 11.5px;
          color: var(--rf-muted);
        }
        .editor-note {
          padding: 7px 9px;
          border-radius: 6px;
          border: 1px solid color-mix(in srgb, var(--rf-warning) 35%, transparent);
          background: color-mix(in srgb, var(--rf-warning) 9%, transparent);
          color: var(--rf-warning);
          font-size: 11.5px;
        }
        .editor-tools {
          display: flex;
          align-items: center;
          gap: 6px;
          flex-wrap: wrap;
        }
        .editor-tools select {
          width: auto;
          height: 26px;
          font-size: 11.5px;
          padding: 0 7px;
        }
        .validation-line {
          font-size: 11.5px;
          color: var(--rf-muted);
          margin: 0;
        }
        .validation-line.ok { color: var(--rf-success); }
        .validation-line.err { color: var(--rf-error); }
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
        button.sm {
          height: 26px;
          padding: 0 8px;
          font-size: 11.5px;
        }
        button:hover:not(:disabled) { background: var(--rf-hover); }
        button.primary {
          background: var(--rf-primary);
          border-color: var(--rf-primary);
          color: var(--rf-primary-fg);
        }
        button.primary:hover:not(:disabled) { filter: brightness(1.06); }
        button.danger {
          color: var(--rf-error);
          border-color: color-mix(in srgb, var(--rf-error) 38%, var(--rf-border));
          background: color-mix(in srgb, var(--rf-error) 7%, transparent);
        }
        button.danger:hover:not(:disabled) {
          background: color-mix(in srgb, var(--rf-error) 14%, transparent);
        }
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

    function roleLabel(roleId) {
      const meta = BUILTIN_ROLE_META[roleId];
      return meta ? tr(meta.nameKey) : roleId;
    }

    function roleHint(roleId, roleData) {
      if (roleData?.description) return roleData.description;
      const meta = BUILTIN_ROLE_META[roleId];
      if (meta) return tr(meta.hintKey);
      return tr("roleCustomHint", { id: roleId });
    }

    function resetDraftsFromData(data) {
      baseline.clear();
      drafts.clear();
      for (const roleId of sortedRoleIds(data.roles)) {
        const d = buildDraftFromServer(data.roles[roleId]);
        baseline.set(roleId, cloneDraft(d));
        drafts.set(roleId, cloneDraft(d));
      }
      const ids = sortedRoleIds(data.roles);
      if (!ids.includes(selectedRoleId)) {
        selectedRoleId = ids[0] || "reviewer";
      }
    }

    function computeRoleDiff(roleId) {
      const base = baseline.get(roleId);
      const draft = drafts.get(roleId);
      const roleData = lastData?.roles?.[roleId];
      if (!base || !draft || !roleData) return { diff: {}, count: 0, errors: [] };

      const diff = {};
      const errors = [];
      let count = 0;

      for (const key of ["backend", "model", "effort", "description"]) {
        if (draft[key].trim() !== base[key].trim()) {
          diff[key] = draft[key].trim() || null;
          count++;
        }
      }
      if (showLimits) {
        for (const key of ["max_rounds", "timeout_sec"]) {
          if (draft[key].trim() !== base[key].trim()) {
            const val = draft[key].trim();
            const num = Number(val);
            if (!val || !Number.isInteger(num) || num < 1) {
              errors.push(tr("roleInvalidNumber"));
            } else {
              diff[key] = num;
            }
            count++;
          }
        }
      }

      const promptChanged = draft.promptMode !== base.promptMode ||
        (draft.promptMode === "custom" && draft.promptText !== base.promptText);
      if (promptChanged) {
        count++;
        if (draft.promptMode === "inherit") {
          diff.prompt_text = "";
        } else if (draft.promptMode === "disabled") {
          diff.prompt_text = null;
        } else {
          diff.prompt_text = draft.promptText.trim() ? draft.promptText : "";
        }
      }

      if (draft.schemaText.trim() !== base.schemaText.trim()) {
        count++;
        const check = validateSchemaText(draft.schemaText);
        if (!check.ok) {
          errors.push(
            check.kind === "json"
              ? tr("schemaInvalidJson", { msg: check.message })
              : tr("schemaInvalidShape", { msg: check.message })
          );
        } else if (check.empty) {
          diff.output_schema = null;
        } else {
          diff.output_schema = check.parsed;
        }
      }

      return { diff, count, errors };
    }

    function computeAllChanges() {
      const roles = {};
      const errors = [];
      let totalCount = 0;
      const dirtyRoles = new Set();

      for (const roleId of drafts.keys()) {
        const { diff, count, errors: roleErrors } = computeRoleDiff(roleId);
        if (count > 0) {
          dirtyRoles.add(roleId);
          totalCount += count;
          roles[roleId] = diff;
        }
        if (roleErrors.length) errors.push(...roleErrors);
      }
      return { roles, count: totalCount, dirtyRoles, errors };
    }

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

    function renderAddRoleCard(parent, data) {
      if (!addFormOpen) return;
      const card = el(parent, "div", { className: "add-card" });
      const head = el(card, "div", { className: "editor-head" });
      el(head, "span", { className: "editor-title", text: tr("newRoleTitle") });
      const closeBtn = el(head, "button", {
        text: tr("btnCancel"),
        className: "ghost sm",
        attrs: { type: "button" },
      });
      closeBtn.onclick = () => {
        addFormOpen = false;
        renderCurrent();
      };

      const grid = el(card, "div", { className: "add-grid" });

      const idField = el(grid, "label", { className: "field" });
      el(idField, "span", { className: "field-label", text: tr("fieldRoleId") });
      const idInput = el(idField, "input", {
        className: "mono",
        attrs: { type: "text", placeholder: tr("roleIdPlaceholder"), maxlength: "48" },
      });

      const backendField = el(grid, "label", { className: "field" });
      el(backendField, "span", { className: "field-label", text: tr("fieldBackend") });
      const backendSel = el(backendField, "select");
      for (const item of data.backends || []) {
        const opt = el(backendSel, "option", { text: item.display_name || item.name });
        opt.value = item.name;
      }
      if ([...backendSel.options].some((o) => o.value === "codex")) {
        backendSel.value = "codex";
      }

      const presetField = el(grid, "label", { className: "field" });
      el(presetField, "span", { className: "field-label", text: tr("fieldRolePreset") });
      const presetSel = el(presetField, "select");
      el(presetSel, "option", { text: tr("presetBlank") }).value = "blank";
      el(presetSel, "option", { text: tr("presetCopyReviewer") }).value = "reviewer";
      el(presetSel, "option", { text: tr("presetCopyImplementer") }).value = "implementer";

      const descField = el(grid, "label", { className: "field span-all" });
      el(descField, "span", { className: "field-label", text: tr("fieldRoleDesc") });
      const descInput = el(descField, "input", {
        attrs: { type: "text", placeholder: tr("roleDescPlaceholder"), maxlength: "200" },
      });

      const foot = el(card, "div", { className: "footer" });
      const errEl = el(foot, "p", { className: "status-text error", attrs: { role: "status" } });
      const btns = el(foot, "div", { className: "btn-group" });
      const createBtn = el(btns, "button", {
        text: tr("btnCreateRole"),
        className: "primary sm",
        attrs: { type: "button" },
      });

      createBtn.onclick = async () => {
        const name = idInput.value.trim();
        if (!ROLE_NAME_RE.test(name)) {
          errEl.textContent = tr("roleIdInvalid");
          idInput.focus();
          return;
        }
        if (Object.prototype.hasOwnProperty.call(data.roles || {}, name)) {
          errEl.textContent = tr("roleIdExists", { name });
          idInput.focus();
          return;
        }
        const createRole = {
          name,
          backend: backendSel.value || "codex",
        };
        const desc = descInput.value.trim();
        if (desc) createRole.description = desc;

        const preset = presetSel.value;
        if (preset === "reviewer") {
          const rev = data.roles?.reviewer;
          if (rev?.prompt_text) createRole.prompt_text = rev.prompt_text;
          if (data.schemaTemplates?.review) createRole.output_schema = data.schemaTemplates.review;
        } else if (preset === "implementer") {
          const impl = data.roles?.implementer;
          if (impl?.prompt_text) createRole.prompt_text = impl.prompt_text;
          if (data.schemaTemplates?.delegate) createRole.output_schema = data.schemaTemplates.delegate;
        }

        saving = true;
        createBtn.disabled = true;
        errEl.className = "status-text muted";
        errEl.textContent = tr("roleCreating");
        try {
          const updated = await api("/api/config/roles", {
            method: "POST",
            body: JSON.stringify({ createRole }),
          });
          lastData = updated;
          selectedRoleId = name;
          editingRole = true;
          addFormOpen = false;
          pendingDeleteRole = null;
          saving = false;
          resetDraftsFromData(updated);
          statusMessage = tr("roleCreated", { name });
          statusTone = "success";
          renderCurrent();
        } catch (error) {
          saving = false;
          createBtn.disabled = false;
          errEl.className = "status-text error";
          errEl.textContent = error.message;
        }
      };

      setTimeout(() => idInput.focus(), 0);
    }

    async function handleDeleteRole(roleId) {
      saving = true;
      statusMessage = tr("roleDeleting");
      statusTone = "muted";
      renderCurrent();
      try {
        const updated = await api("/api/config/roles", {
          method: "POST",
          body: JSON.stringify({ deleteRole: roleId }),
        });
        lastData = updated;
        pendingDeleteRole = null;
        saving = false;
        resetDraftsFromData(updated);
        statusMessage = tr("roleDeleted", { name: roleId });
        statusTone = "success";
        renderCurrent();
      } catch (error) {
        saving = false;
        pendingDeleteRole = null;
        statusMessage = error.message;
        statusTone = "error";
        renderCurrent();
      }
    }

    function renderDeleteControls(parent, roleId) {
      if (pendingDeleteRole === roleId) {
        const confirmBtn = el(parent, "button", {
          text: tr("btnConfirmDeleteRole"),
          className: "danger sm",
          attrs: { type: "button" },
        });
        confirmBtn.disabled = saving;
        confirmBtn.onclick = () => void handleDeleteRole(roleId);

        const cancelBtn = el(parent, "button", {
          text: tr("btnCancelDelete"),
          className: "ghost sm",
          attrs: { type: "button" },
        });
        cancelBtn.disabled = saving;
        cancelBtn.onclick = () => {
          pendingDeleteRole = null;
          renderCurrent();
        };
        return;
      }
      const delBtn = el(parent, "button", {
        text: tr("btnDeleteRole"),
        className: "ghost sm",
        attrs: { type: "button" },
      });
      delBtn.disabled = saving;
      delBtn.onclick = () => {
        pendingDeleteRole = roleId;
        renderCurrent();
      };
    }

    function renderSelectedRole(form, data, syncFooter) {
      const roleIds = sortedRoleIds(data.roles);
      if (!roleIds.includes(selectedRoleId)) selectedRoleId = roleIds[0];

      // Top role tab bar + Add Role button
      const roleBar = el(form, "div", { className: "role-bar" });
      const overview = roleOverview && !editingRole;
      if(roleOverview && editingRole) {
        const back = el(roleBar,"button",{text: "‹ " + tr("backRoles"),attrs:{type:"button"}});
        back.onclick=()=>{editingRole=false;renderCurrent();};
      }
      const pillBar = el(roleBar, "div", { className: overview ? "role-index" : "role-pills", attrs: { role: overview ? "group" : "tablist" } });
      if(roleOverview && editingRole) pillBar.hidden=true;
      const pillEls = new Map();
      for (const id of roleIds) {
        const info = data.roles[id];
        const isActive = id === selectedRoleId;
        const draft=drafts.get(id);
        const pill = el(pillBar, "button", {
          className: `role-pill ${isActive ? "active" : ""} ${info?.builtin ? "" : "custom-role"}`.trim(),
          attrs: overview ? {type:"button"} : { type: "button", role: "tab", "aria-selected": isActive ? "true" : "false" },
        });
        if(!overview) el(pill, "span", { className: "role-dot" });
        el(pill, "span", { text: roleLabel(id) });
        if(overview) {
          el(pill,"small",{text:[draft?.backend,draft?.model,draft?.effort].filter(Boolean).join(" · ")});
          el(pill,"span",{text:"›",attrs:{"aria-hidden":"true"}});
        }
        pill.onclick = () => {
          editingRole = true;
          selectedRoleId = id;
          pendingDeleteRole = null;
          renderCurrent();
        };
        pillEls.set(id, pill);
      }

      const addBtn = el(roleBar, "button", {
        text: `+ ${tr("btnAddRole")}`,
        className: "sm",
        attrs: { type: "button" },
      });
      addBtn.disabled = saving;
      addBtn.onclick = () => {
        addFormOpen = !addFormOpen;
        renderCurrent();
      };

      renderAddRoleCard(form, data);
      if(overview) return pillEls;

      const roleData = data.roles[selectedRoleId];
      const draft = drafts.get(selectedRoleId);
      if (!roleData || !draft) return pillEls;

      // Card 1: Role identity & Model routing
      const routingCard = el(form, "div", { className: "editor-card" });
      const head = el(routingCard, "div", { className: "role-head" });
      const titleWrap = el(head, "div", { className: "role-title-wrap" });
      el(titleWrap, "span", {
        className: roleData.builtin ? "role-name" : "role-name mono",
        text: roleLabel(selectedRoleId),
      });
      el(titleWrap, "span", {
        className: roleData.builtin ? "pill" : "pill primary",
        text: roleData.builtin ? tr("badgeBuiltin") : tr("badgeCustom"),
      });
      if (roleData.has_custom_prompt) {
        el(titleWrap, "span", { className: "pill success", text: tr("badgeCustomPrompt") });
      }
      if (roleData.has_custom_output_schema) {
        el(titleWrap, "span", { className: "pill success", text: tr("badgeCustomSchema") });
      }
      if (!roleData.builtin) {
        const actions = el(head, "div", { className: "role-actions" });
        renderDeleteControls(actions, selectedRoleId);
      }

      if (roleData.builtin) {
        el(routingCard, "div", { className: "role-hint", text: roleHint(selectedRoleId, roleData) });
      } else {
        const descField = el(routingCard, "label", { className: "field" });
        el(descField, "span", { className: "field-label", text: tr("fieldRoleDesc") });
        const descInput = el(descField, "input", {
          attrs: { type: "text", placeholder: tr("roleDescPlaceholder"), maxlength: "200" },
        });
        descInput.disabled = saving;
        descInput.value = draft.description;
        descInput.addEventListener("input", () => {
          draft.description = descInput.value;
          syncFooter(pillEls);
        });
      }

      if (selectedRoleId === "dispatcher") {
        el(routingCard, "div", { className: "editor-note", text: tr("promptDispatcherNote") });
      }

      const routingSub = el(routingCard, "div", { className: "section-divider" });
      el(routingSub, "span", { className: "section-subtitle", text: tr("roleSectionTitle") });
      const grid = el(routingSub, "div", { className: "fields-grid" });

      // Backend
      const backendField = el(grid, "label", { className: "field" });
      el(backendField, "span", { className: "field-label", text: tr("fieldBackend") });
      const backendSel = el(backendField, "select");
      backendSel.disabled = saving;
      const backendNames = new Set((data.backends || []).map((b) => b.name));
      for (const item of data.backends || []) {
        const opt = el(backendSel, "option", { text: item.display_name || item.name });
        opt.value = item.name;
      }
      if (draft.backend && !backendNames.has(draft.backend)) {
        const opt = el(backendSel, "option", { text: draft.backend });
        opt.value = draft.backend;
      }
      backendSel.value = draft.backend || "codex";

      // Model
      const modelField = el(grid, "label", { className: "field" });
      el(modelField, "span", { className: "field-label", text: tr("fieldModel") });
      const modelStack = el(modelField, "div", { className: "model-stack" });
      const modelSel = el(modelStack, "select", { className: "mono" });
      const modelInput = el(modelStack, "input", {
        className: "mono",
        attrs: { type: "text", placeholder: tr("customModelPlaceholder") },
      });
      modelSel.disabled = saving;
      modelInput.disabled = saving;

      // Effort
      const effortField = el(grid, "label", { className: "field" });
      el(effortField, "span", { className: "field-label", text: tr("fieldEffort") });
      const effortSel = el(effortField, "select", { className: "mono" });
      const effortInput = el(effortField, "input", { className: "mono", attrs: { type: "text" } });
      effortSel.disabled = saving;
      effortInput.disabled = saving;

      function populateModelAndEffort() {
        const backendName = backendSel.value;
        const profile = (data.backends || []).find((b) => b.name === backendName);
        const catalog = data.catalogs?.[backendName] ||
          (backendName === "codex" ? { models: data.models, defaults: data.defaults } : null);
        const defaults = catalog?.defaults && Object.keys(catalog.defaults).length ? catalog.defaults : profile?.defaults;
        const models = Array.isArray(catalog?.models) ? catalog.models : [];
        const catalogEfforts = Array.isArray(catalog?.efforts) ? catalog.efforts : [];

        const defaultModelLabel = defaults?.model
          ? tr("optionDefaultWithVal", { val: defaults.model })
          : tr("optionDefault");

        if (models.length > 0) {
          const knownModelIds = new Set(models.map((m) => m.id));
          if (draft.model && !knownModelIds.has(draft.model)) draft.customModelMode = true;

          modelSel.classList.remove("hidden");
          modelSel.replaceChildren();
          el(modelSel, "option", { text: defaultModelLabel }).value = "";
          for (const m of models) {
            const label = m.label && m.label !== m.id ? `${m.label} (${m.id})` : m.id;
            el(modelSel, "option", { text: label }).value = m.id;
          }
          el(modelSel, "option", { text: tr("optionCustomModel") }).value = CUSTOM_SENTINEL;

          if (draft.customModelMode) {
            modelSel.value = CUSTOM_SENTINEL;
            modelInput.classList.remove("hidden");
            modelInput.value = draft.model;
          } else {
            modelSel.value = draft.model || "";
            modelInput.classList.add("hidden");
          }
        } else {
          modelSel.classList.add("hidden");
          modelInput.classList.remove("hidden");
          modelInput.value = draft.model;
          modelInput.placeholder = defaults?.model || tr("optionDefault");
        }

        const effectiveModelId = draft.model || defaults?.model || "";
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
          if (draft.effort && !efforts.includes(draft.effort)) {
            el(effortSel, "option", { text: draft.effort }).value = draft.effort;
          }
          effortSel.value = draft.effort || "";
        } else {
          effortSel.classList.add("hidden");
          effortInput.classList.remove("hidden");
          effortInput.value = draft.effort;
          effortInput.placeholder = defaults?.effort || tr("optionDefault");
        }
      }

      backendSel.addEventListener("change", () => {
        draft.backend = backendSel.value;
        draft.customModelMode = false;
        if (draft.backend === roleData.backend) {
          draft.model = roleData.model ? String(roleData.model) : "";
          draft.effort = roleData.effort ? String(roleData.effort) : "";
        } else {
          draft.model = "";
          draft.effort = "";
        }
        populateModelAndEffort();
        syncFooter(pillEls);
      });

      modelSel.addEventListener("change", () => {
        if (modelSel.value === CUSTOM_SENTINEL) {
          draft.customModelMode = true;
          modelInput.classList.remove("hidden");
          modelInput.value = draft.model;
          modelInput.focus();
        } else {
          draft.customModelMode = false;
          draft.model = modelSel.value;
          populateModelAndEffort();
        }
        syncFooter(pillEls);
      });

      modelInput.addEventListener("input", () => {
        draft.model = modelInput.value.trim();
        syncFooter(pillEls);
      });

      effortSel.addEventListener("change", () => {
        draft.effort = effortSel.value;
        syncFooter(pillEls);
      });

      effortInput.addEventListener("input", () => {
        draft.effort = effortInput.value.trim();
        syncFooter(pillEls);
      });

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
          inp.disabled = saving;
          inp.value = draft[key];
          inp.addEventListener("input", () => {
            draft[key] = inp.value.trim();
            syncFooter(pillEls);
          });
        }
      }
      populateModelAndEffort();

      // Card 2: Role Prompt (Markdown)
      const promptCard = el(form, "div", { className: "editor-card" });
      const promptHead = el(promptCard, "div", { className: "editor-head" });
      const promptTitleWrap = el(promptHead, "div", { className: "editor-title-wrap" });
      el(promptTitleWrap, "span", { className: "editor-title", text: tr("promptSectionTitle") });
      const promptBadge = el(promptTitleWrap, "span", { className: "pill" });
      const promptTools = el(promptHead, "div", { className: "editor-tools" });
      const resetPromptBtn = el(promptTools, "button", {
        text: tr("btnResetPrompt"),
        className: "ghost sm",
        attrs: { type: "button" },
      });
      const togglePromptBtn = el(promptTools, "button", {
        className: "sm",
        attrs: { type: "button" },
      });
      el(promptCard, "p", { className: "editor-desc", text: tr("promptSectionDesc") });
      const promptArea = el(promptCard, "textarea", {
        className: "mono",
        attrs: { spellcheck: "false" },
      });

      function syncPromptUi() {
        if (draft.promptMode === "disabled") {
          promptBadge.textContent = tr("badgePromptDisabled");
          promptBadge.className = "pill warn";
          promptArea.value = "";
          promptArea.disabled = true;
          promptArea.placeholder = tr("promptDisabledPlaceholder");
          togglePromptBtn.textContent = tr("btnEnablePrompt");
        } else if (draft.promptMode === "custom") {
          promptBadge.textContent = tr("badgePromptCustom");
          promptBadge.className = "pill success";
          promptArea.value = draft.promptText;
          promptArea.disabled = saving;
          promptArea.placeholder = tr("promptPlaceholder");
          togglePromptBtn.textContent = tr("btnDisablePrompt");
        } else {
          promptBadge.textContent = roleData.default_prompt_text !== null
            ? tr("badgePromptInherited")
            : tr("badgePromptDisabled");
          promptBadge.className = "pill";
          promptArea.value = draft.promptText;
          promptArea.disabled = saving;
          promptArea.placeholder = tr("promptPlaceholder");
          togglePromptBtn.textContent = tr("btnDisablePrompt");
        }
        togglePromptBtn.disabled = saving;
        const canResetPrompt = roleData.builtin && draft.promptMode !== "inherit";
        resetPromptBtn.classList.toggle("hidden", !canResetPrompt);
        resetPromptBtn.disabled = saving;
      }

      promptArea.addEventListener("input", () => {
        draft.promptText = promptArea.value;
        if (!draft.promptText.trim() && roleData.builtin && roleData.default_prompt_text === null) {
          draft.promptMode = "inherit";
        } else if (draft.promptText !== String(roleData.default_prompt_text ?? "")) {
          draft.promptMode = "custom";
        } else if (roleData.builtin) {
          draft.promptMode = "inherit";
        } else {
          draft.promptMode = draft.promptText.trim() ? "custom" : "inherit";
        }
        syncPromptUi();
        syncFooter(pillEls);
      });

      resetPromptBtn.onclick = () => {
        draft.promptMode = "inherit";
        draft.promptText = String(roleData.default_prompt_text ?? "");
        syncPromptUi();
        syncFooter(pillEls);
      };

      togglePromptBtn.onclick = () => {
        if (draft.promptMode === "disabled") {
          draft.promptMode = "custom";
          draft.promptText = String(roleData.default_prompt_text ?? "");
          syncPromptUi();
          promptArea.focus();
        } else {
          draft.promptMode = "disabled";
          draft.promptText = "";
          syncPromptUi();
        }
        syncFooter(pillEls);
      };
      syncPromptUi();

      // Card 3: Output Schema (JSON Schema)
      const schemaCard = el(form, "div", { className: "editor-card" });
      const schemaHead = el(schemaCard, "div", { className: "editor-head" });
      const schemaTitleWrap = el(schemaHead, "div", { className: "editor-title-wrap" });
      el(schemaTitleWrap, "span", { className: "editor-title", text: tr("schemaSectionTitle") });
      const schemaBadge = el(schemaTitleWrap, "span", { className: "pill" });
      const schemaTools = el(schemaHead, "div", { className: "editor-tools" });

      const tplSel = el(schemaTools, "select");
      tplSel.disabled = saving;
      el(tplSel, "option", { text: tr("schemaTemplateLabel") }).value = "";
      if (data.schemaTemplates?.review) {
        el(tplSel, "option", { text: tr("schemaTemplateReview") }).value = "review";
      }
      if (data.schemaTemplates?.delegate) {
        el(tplSel, "option", { text: tr("schemaTemplateDelegate") }).value = "delegate";
      }
      if (data.schemaTemplates?.basic) {
        el(tplSel, "option", { text: tr("schemaTemplateBasic") }).value = "basic";
      }

      const formatBtn = el(schemaTools, "button", {
        text: tr("btnFormatJson"),
        className: "sm",
        attrs: { type: "button" },
      });
      const resetSchemaBtn = el(schemaTools, "button", {
        text: tr("btnResetSchema"),
        className: "ghost sm",
        attrs: { type: "button" },
      });

      el(schemaCard, "p", { className: "editor-desc", text: tr("schemaSectionDesc") });
      const schemaArea = el(schemaCard, "textarea", {
        className: "mono schema-area",
        attrs: { spellcheck: "false", placeholder: tr("schemaPlaceholder") },
      });
      schemaArea.disabled = saving;
      schemaArea.value = draft.schemaText;
      const schemaValidationEl = el(schemaCard, "p", { className: "validation-line" });

      function syncSchemaUi() {
        const check = validateSchemaText(draft.schemaText);
        if (check.empty) {
          schemaBadge.textContent = roleData.default_output_schema ? tr("badgeSchemaDefault") : tr("badgeSchemaNone");
          schemaBadge.className = "pill";
          schemaValidationEl.textContent = tr("schemaInheritedPreview");
          schemaValidationEl.className = "validation-line";
          resetSchemaBtn.classList.add("hidden");
          formatBtn.disabled = true;
        } else if (check.ok) {
          schemaBadge.textContent = tr("badgeSchemaCustom");
          schemaBadge.className = "pill success";
          schemaValidationEl.textContent = check.requiredCount > 0
            ? tr("schemaValidSummary", { n: check.requiredCount })
            : tr("schemaValidSimple");
          schemaValidationEl.className = "validation-line ok";
          resetSchemaBtn.classList.remove("hidden");
          formatBtn.disabled = saving;
        } else {
          schemaBadge.textContent = tr("badgeSchemaCustom");
          schemaBadge.className = "pill warn";
          schemaValidationEl.textContent = check.kind === "json"
            ? tr("schemaInvalidJson", { msg: check.message })
            : tr("schemaInvalidShape", { msg: check.message });
          schemaValidationEl.className = "validation-line err";
          resetSchemaBtn.classList.remove("hidden");
          formatBtn.disabled = true;
        }
        resetSchemaBtn.disabled = saving;
      }

      schemaArea.addEventListener("input", () => {
        draft.schemaText = schemaArea.value;
        syncSchemaUi();
        syncFooter(pillEls);
      });

      tplSel.addEventListener("change", () => {
        const key = tplSel.value;
        tplSel.value = "";
        const tpl = data.schemaTemplates?.[key];
        if (!tpl) return;
        draft.schemaText = formatSchemaJson(tpl);
        schemaArea.value = draft.schemaText;
        syncSchemaUi();
        syncFooter(pillEls);
      });

      formatBtn.onclick = () => {
        const check = validateSchemaText(draft.schemaText);
        if (!check.ok || check.empty) return;
        draft.schemaText = formatSchemaJson(check.parsed);
        schemaArea.value = draft.schemaText;
        syncSchemaUi();
        syncFooter(pillEls);
      };

      resetSchemaBtn.onclick = () => {
        draft.schemaText = "";
        schemaArea.value = "";
        syncSchemaUi();
        syncFooter(pillEls);
      };
      syncSchemaUi();

      return pillEls;
    }

    function renderCurrent() {
      if (!lastData) {
        renderLoadingOrError();
        return;
      }
      const data = lastData;
      hostWrap.replaceChildren();
      const form = el(hostWrap, "form", { className: "form-shell" });
      if (data.userConfigPath) form.title = data.userConfigPath;

      const footer = el(null, "div", { className: "footer" });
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

      function syncFooter(dirtyTargets) {
        const { count, dirtyRoles, errors } = computeAllChanges();
        if (dirtyTargets) {
          for (const [roleId, targetEl] of dirtyTargets) {
            targetEl.classList.toggle("dirty", dirtyRoles.has(roleId));
          }
        }
        if (count > 0) {
          dirtyPill.textContent = tr("roleUnsavedCount", { n: count });
          dirtyPill.classList.remove("hidden");
          resetBtn.classList.remove("hidden");
        } else {
          dirtyPill.classList.add("hidden");
          resetBtn.classList.add("hidden");
        }
        saveBtn.disabled = saving || count === 0 || errors.length > 0;
        resetBtn.disabled = saving || count === 0;
      }

      const dirtyTargets = renderSelectedRole(form, data, syncFooter);
      form.append(footer);

      resetBtn.addEventListener("click", () => {
        statusMessage = "";
        statusTone = "muted";
        resetDraftsFromData(data);
        renderCurrent();
      });

      form.onsubmit = async (event) => {
        event.preventDefault();
        const { roles, count, errors } = computeAllChanges();
        if (count === 0) {
          statusEl.textContent = tr("roleNoChanges");
          statusEl.className = "status-text muted";
          return;
        }
        if (errors.length > 0) {
          statusEl.textContent = errors[0];
          statusEl.className = "status-text error";
          return;
        }

        saving = true;
        statusMessage = tr("roleSaving");
        statusTone = "muted";
        renderCurrent();

        try {
          const updated = await api("/api/config/roles", {
            method: "POST",
            body: JSON.stringify({ roles }),
          });
          lastData = updated;
          if (!initialLang && updated.uiLang) {
            currentLang = i18n.normalizeLang(updated.uiLang) || currentLang;
          }
          resetDraftsFromData(updated);
          statusMessage = tr("roleSaved");
          statusTone = "success";
          saving = false;
          renderCurrent();
        } catch (error) {
          saving = false;
          statusMessage = error.message;
          statusTone = "error";
          renderCurrent();
        }
      };

      syncFooter(dirtyTargets);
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
        resetDraftsFromData(data);
        statusMessage = "";
        statusTone = "muted";
        renderCurrent();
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
        if (lastData) renderCurrent();
        else renderLoadingOrError();
      },
      reload: load,
    };
  }

  globalThis.agyOrchRoleForm = { mountRoleForm };
})();
