(() => {
  const roles = ["lead", "reviewer", "implementer"];
  let nextList = 0;

  function add(parent, tag, text = "") {
    const element = document.createElement(tag);
    element.textContent = text;
    parent.append(element);
    return element;
  }

  function mountRoleForm(container, api, { showLimits = false } = {}) {
    const root = container.attachShadow({ mode: "closed" });
    add(root, "style", `
      :host { display:block; color:inherit; font:inherit }
      form { display:grid; gap:10px }
      fieldset { border:1px solid var(--ao-border, var(--vscode-settings-dropdownBorder, currentColor));
        border-radius:6px; display:grid; gap:8px; margin:0; padding:8px; min-width:0;
        grid-template-columns:repeat(auto-fit, minmax(114px, 1fr)) }
      label { display:grid; gap:4px; min-width:0; font-size:.9em }
      input, select, button { box-sizing:border-box; color:inherit; font:inherit; min-width:0;
        border:1px solid var(--ao-border, var(--vscode-input-border, #8887)); border-radius:5px; padding:5px 7px;
        background:var(--ao-bg, var(--vscode-input-background, transparent)); }
      button { cursor:pointer; justify-self:start }
      button:disabled { cursor:default; opacity:.55 }
      p { margin:0; overflow-wrap:anywhere }
    `);
    const form = add(root, "form");
    const status = add(root, "p", "正在读取角色配置…");
    status.setAttribute("role", "status");

    function render(data) {
      form.replaceChildren();
      const fields = new Map();
      const baseline = new Map();
      for (const role of roles) {
        const current = data.roles[role];
        const group = add(form, "fieldset");
        add(group, "legend", role);
        function field(tag, caption) {
          return add(add(group, "label", caption), tag);
        }
        const backend = field("select", "Backend");
        const names = new Set(data.backends.map(({ name }) => name));
        for (const item of data.backends) {
          add(backend, "option", item.display_name).value = item.name;
        }
        if (!names.has(current.backend)) add(backend, "option", current.backend).value = current.backend;
        backend.value = current.backend;
        const model = field("input", "Model");
        const effort = field("input", "Reasoning Effort");
        const inputLists = new Map();
        for (const input of [model, effort]) {
          const list = add(group, "datalist");
          list.id = `agy-orch-options-${++nextList}`;
          input.setAttribute("list", list.id);
          inputLists.set(input, list);
        }
        function updateOptions() {
          const profile = data.backends.find(({ name }) => name === backend.value);
          const isCodex = backend.value === "codex";
          const defaults = isCodex ? data.defaults : profile?.defaults;
          const models = isCodex ? data.models : [];
          model.placeholder = defaults?.model || "默认";
          effort.placeholder = defaults?.effort || "默认";
          const modelOptions = inputLists.get(model);
          modelOptions.replaceChildren();
          for (const entry of models) {
            add(modelOptions, "option", entry.label).value = entry.id;
          }
          const selected = models.find(({ id }) => id === (model.value || defaults?.model));
          const efforts = selected?.efforts ?? (defaults?.effort ? [defaults.effort] : []);
          const effortOptions = inputLists.get(effort);
          effortOptions.replaceChildren();
          for (const name of efforts) add(effortOptions, "option").value = name;
        }
        model.value = current.model ?? "";
        effort.value = current.effort ?? "";
        backend.addEventListener("change", () => {
          model.value = backend.value === current.backend ? current.model ?? "" : "";
          effort.value = backend.value === current.backend ? current.effort ?? "" : "";
          updateOptions();
        });
        model.addEventListener("input", updateOptions);
        updateOptions();
        const controls = { backend, model, effort };
        if (showLimits) {
          for (const [key, label] of [["max_rounds", "最大轮次"], ["timeout_sec", "超时（秒）"]]) {
            const input = field("input", label);
            input.type = "number";
            input.min = "1";
            input.step = "1";
            input.value = current[key] ?? "";
            controls[key] = input;
          }
        }
        fields.set(role, controls);
        baseline.set(role, Object.fromEntries(Object.entries(controls).map(([key, input]) => [key, input.value])));
      }
      const button = add(form, "button", "保存配置");
      button.type = "submit";
      form.onsubmit = async (event) => {
        event.preventDefault();
        const changes = {};
        for (const [role, inputs] of fields) {
          const diff = {};
          for (const [key, input] of Object.entries(inputs)) {
            const value = input.value.trim();
            if (value === baseline.get(role)[key]) continue;
            if (input.type === "number" && !value) {
              status.textContent = "轮次和超时需要填写正整数。";
              return;
            }
            diff[key] = input.type === "number" ? Number(value) : value || null;
          }
          if (Object.keys(diff).length) changes[role] = diff;
        }
        if (!Object.keys(changes).length) {
          status.textContent = "配置没有变化。";
          return;
        }
        const groups = [...form.querySelectorAll("fieldset")];
        button.disabled = true;
        for (const group of groups) group.disabled = true;
        status.textContent = "正在保存…";
        try {
          render(await api("/api/config/roles", { method: "POST", body: JSON.stringify({ roles: changes }) }));
          status.textContent = "角色配置已保存。";
        } catch (error) {
          status.textContent = error.message;
        } finally {
          button.disabled = false;
          for (const group of groups) group.disabled = false;
        }
      };
      form.title = data.userConfigPath;
    }

    async function load() {
      try {
        render(await api("/api/config/roles"));
        status.textContent = "";
      } catch (error) {
        status.textContent = error.message;
        const retry = add(form, "button", "重试");
        retry.type = "button";
        retry.onclick = () => { retry.remove(); void load(); };
      }
    }
    void load();
  }

  globalThis.agyOrchRoleForm = { mountRoleForm };
})();
