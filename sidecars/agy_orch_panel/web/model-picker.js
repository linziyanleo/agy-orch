/* Model configuration dialog shared by the workbench and injected host settings. */
(() => {
  const css = `
:host { display:block; min-width:0; color:var(--fg); font:13px/1.45 var(--ao-font,system-ui,sans-serif);
  --fg:var(--foreground,light-dark(#22232c,#ececf3)); --surface:var(--card,light-dark(#fffefd,#23232c));
  --soft:var(--muted,light-dark(#f4f3f6,#30303d)); --muted-ink:var(--muted-foreground,light-dark(#656470,#b1aebb));
  --line:var(--border,light-dark(#dedce3,#45434f)); --ink:var(--primary,light-dark(#5744b0,#c3b6ff));
  --wash:color-mix(in srgb,var(--ink) 13%,var(--surface)); --mark:var(--ink); --mono:var(--ao-mono,ui-monospace,monospace);
}
dialog {width:min(490px,calc(100% - 20px)); max-height:calc(100dvh - 20px); padding:0; border:1px solid var(--line);
  border-radius:14px; color:var(--fg); background:var(--surface); box-shadow:0 14px 58px #15132038; overflow:auto; overscroll-behavior:contain;}
dialog::backdrop {background:#15132044}
.textbtn {display:inline-flex;align-items:center;gap:6px;padding:5px 8px;border-radius:6px;font-size:12px}
.actions {position:sticky;bottom:0;background:var(--surface)}
*{box-sizing:border-box}
button,input{font:inherit;color:inherit}
button{border:0;background:transparent;cursor:pointer}
button:disabled{opacity:.5;cursor:default}
button:focus-visible,input:focus-visible{outline:2px solid var(--mark);outline-offset:2px}
svg{display:block;flex:none;width:17px;height:17px;fill:none;stroke:currentColor;stroke-width:1.65;stroke-linecap:round;stroke-linejoin:round}
[hidden]{display:none!important}
.trigger{display:flex;align-items:center;gap:10px;width:100%;min-height:44px;border:1px solid var(--line);border-radius:10px;padding:8px 12px;text-align:left;background:var(--surface)}
.trigger strong{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:580}
.trigger .effort{font-size:12px;color:var(--muted-ink);border-left:1px solid var(--line);padding-left:9px}
.trigger .chev{margin-left:auto}.trigger[aria-expanded=true] .chev{transform:rotate(180deg)}
.search{display:flex;align-items:center;gap:9px;margin:0 16px;height:46px;color:var(--muted-ink);border-bottom:1px solid var(--line)}
.search input{width:0;flex:1;min-width:0;outline:none;border:0;background:none;color:var(--fg)}
.search:focus-within{border-color:var(--mark)}
kbd{font:11px var(--mono);border:1px solid var(--line);border-radius:4px;padding:2px 4px;color:var(--muted-ink)}
.iconbtn{display:inline-grid;width:30px;height:30px;place-items:center;padding:0;border-radius:6px;color:var(--muted-ink)}
.iconbtn:hover,.textbtn:hover{background:var(--soft)}
.backends{display:flex;align-items:center;gap:5px;padding:8px 14px;border-bottom:1px solid var(--line);overflow-x:auto}
.backends button{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-width:34px;height:30px;padding:0 7px;border-radius:6px;white-space:nowrap}
.backends button b{display:none;font-size:12px;font-weight:600}
.backends [aria-pressed=true]{background:var(--wash);color:var(--ink)}
.backends [aria-pressed=true] b{display:inline}
.divider{width:1px;height:16px;background:var(--line);margin:0 3px}
.brand{width:20px;height:20px}.brand.agy{color:#4389c4}.brand.claude{color:#ca785b}.brand.pi{color:#6263bf}.brand.qoder{color:#359475}
.models{padding:6px 8px;max-height:min(218px,32dvh);overflow-y:auto;scrollbar-width:thin}
.item{display:grid;grid-template-columns:minmax(0,1fr) 30px;gap:2px;align-items:center;padding:1px 5px;border-radius:7px;min-height:37px}
.item:hover,.item:focus-within{background:var(--soft)}
.item.chosen{background:var(--wash)}
.pick{display:grid;grid-template-columns:22px minmax(0,1fr) 18px;align-items:center;gap:8px;min-height:35px;width:100%;padding:4px 5px;text-align:left}
.pick span{overflow-wrap:anywhere}.pick .check{color:var(--ink)}
.fav[aria-pressed=false]{opacity:0}.item:is(:hover,:focus-within) .fav,.fav[aria-pressed=true]{opacity:1}
.fav[aria-pressed=true] svg{fill:currentColor;stroke-width:1.3;width:15px;color:var(--mark)}
.custom{padding:8px 8px 5px;color:var(--ink)}
.empty{margin:16px;color:var(--muted-ink);font-size:13px}
.config{padding:11px 16px 14px;border-top:1px solid var(--line);display:grid;gap:10px}
.caption{display:flex;align-items:center;gap:7px;font-size:12px;color:var(--muted-ink);min-width:0}
.caption code{font:11px var(--mono);overflow-wrap:anywhere}.caption .route{margin-left:auto;white-space:nowrap}
legend{font-size:12px;padding:0;color:var(--muted-ink);margin-bottom:5px}
fieldset{border:0;padding:0;margin:0;min-width:0}
.rail{display:flex;flex-wrap:wrap;gap:2px;padding:3px;border:1px solid var(--line);background:var(--soft);border-radius:8px}
.rail label{flex:1 1 auto;position:relative;text-align:center;min-width:38px;padding:4px 6px;font-size:12px;color:var(--muted-ink);border-radius:5px;cursor:pointer;white-space:nowrap}
.rail input{position:absolute;opacity:0;inset:0;width:100%;height:100%;margin:0;cursor:pointer}
.rail label:has(:checked){background:var(--surface);color:var(--ink);box-shadow:0 0 0 1px var(--line),0 1px 3px #22153016;font-weight:650}
.rail label:has(:focus-visible){outline:2px solid var(--mark)}
.actions{display:flex;align-items:center;flex-wrap:wrap;gap:4px;padding:8px 12px;border-top:1px solid var(--line)}
.actions .textbtn{font-weight:500}
.actions .push{margin-left:auto}
.primary{background:var(--ink);color:var(--surface);border-radius:6px;font-weight:600;font-size:12px;min-height:30px;padding:0 12px}
.options{padding:10px 16px 12px;border-top:1px solid var(--line);display:grid;gap:8px}
.free-text{display:grid;gap:5px;font-size:12px;color:var(--muted-ink)}
.free-text input{min-width:0;width:100%;background:var(--surface);border:1px solid var(--line);border-radius:6px;padding:7px 9px;color:var(--fg)}
@media(pointer:coarse){.fav[aria-pressed=false]{opacity:.55}.item,.pick,.iconbtn,.textbtn,.backends button{min-height:38px}}
@media(max-width:380px){.search{margin-inline:10px}.config,.options{padding-inline:10px}.backends{gap:2px;padding-inline:7px}.actions{padding:7px;gap:2px}.actions .textbtn{padding:5px}}
`;
  let sheet;
  const html = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"}[c]));
  const paths = {
    refresh:"M16 8a6.5 6.5 0 1 0 .2 4M16 3v5h-5",
    check:"m4 10 4 4 8-9",chev:"m5 8 5 5 5-5",
    search:"M14 8.5a5.5 5.5 0 1 1-11 0 5.5 5.5 0 0 1 11 0zm-1.5 4L17 17",star:"m10 2 2.5 5.1 5.6.8-4 4 1 5.6-5.1-2.7-5.1 2.7 1-5.6-4-4 5.6-.8z",
    bolt:"M11 2 4 11h5l-1 7 8-10h-6z",shield:"m10 2 7 3v5c0 4-3.3 6.6-7 8-3.7-1.4-7-4-7-8V5z",plus:"M10 4v12M4 10h12",
    cmd:"M4 6l4 4-4 4m6 1h6",inherit:"M15 5h-6a4 4 0 0 0-4 4v5m-3-3 3 3 3-3",route:"M5 4v12m1-8h6a3 3 0 0 0 3-3",
    agy:"M2 16C7.7 15.4 7.1 3 10 3c2.3 0 3.9 10.8 8 13-4.7-.4-6.6-5.5-8.1-7.1-1.7 2.1-3.6 7-7.9 7.1z",pi:"M3 3h14v14H3zm4 9V7h5v4H7m7-4v6",
    qoder:"M16 15.5A7 7 0 1 0 13 17m-3-6 6 6",claude:"M10 2v16M2 10h16M4 4l12 12M16 4 4 16M6 2.8l8 14.4M17.2 6l-14.4 8",
    codex:"M5 3.5h10A2.5 2.5 0 0 1 17.5 6v8a2.5 2.5 0 0 1-2.5 2.5H5A2.5 2.5 0 0 1 2.5 14V6A2.5 2.5 0 0 1 5 3.5zM5.6 7.4 8.2 10l-2.6 2.6m4.7.1h3.5"
  };
  function icon(name,cls="") {
    const key=({"claude-code":"claude",qodercli:"qoder"})[name]||name;
    return `<svg class="${html(cls)} ${html(key)}" viewBox="0 0 20 20" aria-hidden="true"><path d="${Object.hasOwn(paths,key) ? paths[key] : paths.cmd}"/></svg>`;
  }

  const starKey = (backend, model) => JSON.stringify([backend, model]);
  const storageKey = "agy-orch.model-favorites.v1";
  let stars = new Set();
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey));
    if (Array.isArray(stored)) stars = new Set(stored);
  } catch { /* Some embedded hosts disable storage. Favorites still work in memory. */ }

  let activeDialog;
  function mount(slot, { tr, role = false, value, catalogs, sandboxes = [], policies = [], refresh, onApply, onClose, disabled = false }) {
    const root = slot.attachShadow({ mode: "open" });
    if (!sheet) {
      sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
    }
    root.adoptedStyleSheets = [sheet];
    const $ = selector => root.querySelector(selector);
    const source = name => catalogs().find(item => item.name === name);
    const list = name => source(name)?.models || [];
    const modelName = v => list(v.backend).find(m => m.id === v.model)?.label || v.model || tr("optionDefault");
    const effortLabel = id => ({ low:"Low", medium:"Medium", high:"High", xhigh:"Extra high", max:"Max", ultra:"Ultra" })[id] || id || tr("optionDefault");
    const selected = { ...value };
    let draft, filter, manual, pane;
    root.innerHTML = `<button class="trigger" type="button" aria-haspopup="dialog" aria-expanded="false"></button>
      <dialog aria-label="${html(tr("modelConfig"))}">
        <div class="search">${icon("search")}<input type="search" autofocus autocomplete="off" aria-label="${html(tr("modelSearch"))}" placeholder="${html(tr("modelSearch"))}">
        ${refresh ? `<button class="iconbtn" data-refresh title="${html(tr("refresh"))}" aria-label="${html(tr("refresh"))}">${icon("refresh")}</button>` : ""}<kbd>Esc</kbd></div>
        <div class="backends" role="group" aria-label="${html(tr("fieldBackend"))}"></div>
        <div class="models" role="group" aria-label="${html(tr("fieldModel"))}"></div>
        <div class="config"></div><div class="options" hidden></div><footer class="actions"></footer>
      </dialog>`;
    const trigger = $(".trigger"), dialog = $("dialog"), search = $("input[type=search]");
    trigger.disabled = disabled;

    function drawTrigger() {
      trigger.innerHTML = icon(selected.backend,"brand") + `<strong>${html(modelName(selected))}</strong>
        <span class="effort">${html(effortLabel(selected.effort))}</span>` + icon("chev","chev");
      trigger.title = [tr("modelConfig"), selected.backend, selected.model, selected.effort].filter(Boolean).join(" · ");
      trigger.setAttribute("aria-label", trigger.title);
    }
    function drawList() {
      const query = search.value.trim().toLowerCase();
      const rows = [];
      const sources = catalogs();
      $(".backends").innerHTML = [`<button type="button" data-stars aria-label="${html(tr("modelFavorites"))}" title="${html(tr("modelFavorites"))}" aria-pressed="${filter === null}">${icon("star")}<b>${html(tr("modelFavorites"))}</b></button><span class="divider"></span>`,
        ...sources.map(b => `<button type="button" data-filter="${html(b.name)}" aria-label="${html(b.label)}" title="${html(b.label)}" aria-pressed="${filter === b.name}">${icon(b.name,"brand")}<b>${html(b.label)}</b></button>`)].join("");
      for (const b of sources) {
        if (filter !== null && filter !== b.name) continue;
        const models = [...(b.models || [])];
        if (selected.backend === b.name && selected.model && !models.some(m => m.id === selected.model)) {
          models.push({ id:selected.model, label:selected.model });
        }
        if (role && filter !== null) models.unshift({ id:"", label: b.defaults?.model ? tr("optionDefaultWithVal",{val:b.defaults.model}) : tr("optionDefault") });
        for (const m of models) {
          const label = m.label || m.id;
          const favorite = stars.has(starKey(b.name,m.id));
          if ((filter === null && !favorite) || ![label,m.id].some(v => v.toLowerCase().includes(query))) continue;
          const checked = !manual && draft.backend === b.name && draft.model === m.id;
          const favoriteLabel = html(tr(favorite ? "modelUnstar" : "modelStar",{val:label}));
          rows.push(`<div class="item ${checked ? "chosen" : ""}"><button type="button" class="pick" data-model="${html(m.id)}" data-backend="${html(b.name)}" aria-pressed="${checked}">${icon(m.id ? b.name : "inherit","brand")}<span>${html(label)}</span>${checked ? icon("check","check") : ""}</button>
            ${m.id ? `<button type="button" class="iconbtn fav" data-fav="${html(starKey(b.name,m.id))}" aria-pressed="${favorite}" aria-label="${favoriteLabel}" title="${favoriteLabel}">${icon("star")}</button>` : ""}</div>`);
        }
      }
      if (!rows.length) rows.push(`<p class="empty">${html(tr(filter === null && !query ? "modelNoFavorites" : "modelNoResults"))}</p>`);
      if (role && filter !== null) rows.push(`<button type="button" class="textbtn custom" data-custom>${icon("plus")}${html(tr("optionCustomModel"))}</button>`);
      $(".models").innerHTML = rows.join("");
    }
    function model() {
      const id = draft.model || (!manual && source(draft.backend)?.defaults?.model);
      return list(draft.backend).find(m => m.id === id);
    }
    function efforts() {
      const catalog = source(draft.backend);
      if (model()?.efforts?.length) return model().efforts;
      return catalog?.efforts || [];
    }
    function rail(name, title, options) {
      const items = options.map(({id,label}) => `<label><input type="radio" name="${name}" value="${html(id)}" ${draft[name] === id ? "checked" : ""}>${html(label || id)}</label>`);
      return `<fieldset><legend>${html(title)}</legend><div class="rail">${items.join("")}</div></fieldset>`;
    }
    const accessKeys = {"read-only":"ctxReadonly","workspace-write":"ctxWrite","danger-full-access":"fullAccess","on-request":"modelAsk","untrusted":"modelUntrusted","never":"modelNever"};
    const accessLabel = item => Object.hasOwn(accessKeys,item.id) ? tr(accessKeys[item.id]) : item.label || item.id;
    function optionsWithCurrent(items, key) {
      const v = draft[key];
      return v && !items.some(item => item.id === v) ? [...items,{ id:v, label:v }] : items;
    }
    function drawConfig() {
      const catalog = source(draft.backend);
      let markup = `<div class="caption">${icon("route")}<code>${html(draft.model || tr("optionDefault"))}</code><span class="route">${html(catalog?.label || draft.backend)}</span></div>`;
      if (manual) markup += `<label class="free-text">${html(tr("fieldModel"))}<input id="custom-id" autocomplete="off" value="${html(draft.model)}" placeholder="${html(tr("customModelPlaceholder"))}"></label>`;
      const supported = efforts();
      if (supported.length || (!role && draft.effort)) {
        const opts = supported.map(id => ({id,label:effortLabel(id)}));
        if (role) opts.unshift({id:"",label:tr("optionDefault")});
        markup += rail("effort",tr("fieldEffort"),optionsWithCurrent(opts,"effort"));
      } else if (role) {
        markup += `<label class="free-text">${html(tr("fieldEffort"))}<input id="custom-effort" value="${html(draft.effort)}" placeholder="${html(tr("optionDefault"))}"></label>`;
      }
      $(".config").innerHTML = markup;
      drawActions();
    }
    function drawActions() {
      const tiers = optionsWithCurrent(model()?.serviceTiers?.length ? model().serviceTiers : [{id:"default", label:tr("modelStandard")}], "serviceTier");
      let controls = "", extra = "";
      if (!role) {
        const tier = tiers.find(t => t.id === draft.serviceTier);
        const sandbox = sandboxes.find(s => s.id === draft.sandbox) || {id:draft.sandbox};
        controls = `<button class="textbtn" data-pane="tier" aria-expanded="${pane === "tier"}" title="${html(tr("labelServiceTier"))}">${icon("bolt")}${html(tier?.label || tr("modelStandard"))}</button>
          <button class="textbtn" data-pane="access" aria-expanded="${pane === "access"}" title="${html(tr("labelSandbox"))}">${icon("shield")}${html(accessLabel(sandbox))}${icon("chev")}</button>`;
        if (pane === "tier") extra = rail("serviceTier", tr("labelServiceTier"), tiers);
        if (pane === "access") {
          for (const [key,label,items] of [["sandbox","labelSandbox",sandboxes],["approvalPolicy","labelApprovalPolicy",policies]]) {
            extra += rail(key,tr(label),optionsWithCurrent(items,key).map(item => ({id:item.id,label:accessLabel(item)})));
          }
        }
      }
      $(".options").innerHTML = extra;
      $(".options").hidden = !extra;
      $(".actions").innerHTML = controls + `<button class="textbtn push" data-cancel>${html(tr("btnCancel"))}</button><button class="primary" data-apply>${html(tr(role ? "modelApplyRole" : "modelApply"))}</button>`;
      $("[data-apply]").disabled = (manual && !draft.model.trim()) || Object.keys(selected).every(key => selected[key] === draft[key]);
    }
    function pick(backend, id, custom = false) {
      const priorBackend = draft.backend;
      Object.assign(draft, {backend, model:id});
      manual = custom;
      if (priorBackend !== backend || !efforts().includes(draft.effort)) {
        draft.effort = role ? "" : model()?.defaultEffort || efforts()[0] || "";
      }
      if (!role && !model()?.serviceTiers?.some(t => t.id === draft.serviceTier)) draft.serviceTier = "default";
      pane = "";
      drawList();
      drawConfig();
      if (custom) $("#custom-id").focus();
      else [...root.querySelectorAll(".pick")].find(b => b.dataset.model === id && b.dataset.backend === backend)?.focus();
    }
    trigger.onclick = () => {
      draft = {...selected};
      filter = draft.backend;
      manual = Boolean(role && draft.model && !list(filter).some(m => m.id === draft.model));
      pane = "";
      search.value = "";
      drawList();
      drawConfig();
      activeDialog = dialog;
      trigger.setAttribute("aria-expanded","true");
      dialog.showModal();
      search.focus();
      root.querySelector(".chosen")?.scrollIntoView({block:"nearest"});
    };
    function close() {
      dialog.close();
      if (activeDialog === dialog) activeDialog = null;
      trigger.setAttribute("aria-expanded","false");
      drawTrigger();
      const owner = slot.getRootNode();
      onClose?.();
      (slot.isConnected ? trigger : owner.getElementById?.(slot.id)?.shadowRoot?.querySelector(".trigger"))?.focus({preventScroll:true});
    }
    dialog.oncancel = event => { event.preventDefault(); close(); };
    dialog.onclick = async event => {
      const b = event.target.closest("button");
      if (!b) return;
      if (b.hasAttribute("data-cancel")) return close();
      if (b.hasAttribute("data-apply")) {
        if (b.disabled) return;
        Object.assign(selected, draft);
        onApply({...selected});
        close();
      } else if (b.hasAttribute("data-refresh")) {
        b.disabled = true;
        try {
          await refresh();
          if (dialog.open) { drawList(); drawConfig(); }
        } finally { b.disabled = false; }
      } else if (b.hasAttribute("data-filter") || b.hasAttribute("data-stars")) {
        filter = b.dataset.filter ?? null;
        search.value = "";
        drawList();
        $(".models").scrollTop = 0;
        search.focus();
      } else if (b.hasAttribute("data-model")) pick(b.dataset.backend, b.dataset.model);
      else if (b.hasAttribute("data-custom")) pick(filter, search.value.trim(), true);
      else if (b.hasAttribute("data-fav")) {
        const key = b.dataset.fav;
        if (stars.has(key)) stars.delete(key); else stars.add(key);
        try { localStorage.setItem(storageKey, JSON.stringify([...stars])); } catch { /* In-memory fallback. */ }
        drawList();
        ([...root.querySelectorAll("[data-fav]")].find(el => el.dataset.fav === key) || search).focus();
      } else if (b.dataset.pane) {
        pane = pane === b.dataset.pane ? "" : b.dataset.pane;
        drawActions();
        ($(".options input:checked") || $(`[data-pane="${b.dataset.pane}"]`)).focus();
      }
    };
    dialog.oninput = ({target}) => {
      if (target === search) { drawList(); $(".models").scrollTop = 0; }
      if (target.id === "custom-id" || target.id === "custom-effort") {
        draft[target.id === "custom-id" ? "model" : "effort"] = target.value.trim();
        $(".caption code").textContent = draft.model || tr("optionCustomModel");
        drawActions();
      }
    };
    dialog.onchange = ({target}) => {
      if (target.type !== "radio") return;
      draft[target.name] = target.value;
      drawActions();
      $(`input[name="${target.name}"]:checked`)?.focus();
    };
    dialog.onkeydown = e => {
      e.stopPropagation();
      if (e.isComposing) return;
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); $("[data-apply]").click(); return; }
      const choices = [...root.querySelectorAll(".pick")];
      const index = choices.indexOf(e.target);
      if (!choices.length || (e.target !== search && index < 0)) return;
      if (e.key === "Enter") { e.preventDefault(); choices[Math.max(0,index)].click(); }
      if (index >= 0 && (e.key === "Home" || e.key === "End")) {
        e.preventDefault();
        choices[e.key === "Home" ? 0 : choices.length - 1].focus();
        return;
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        choices[e.key === "ArrowDown" ? (index + 1) % choices.length : (index <= 0 ? choices.length - 1 : index - 1)].focus();
      }
    };
    drawTrigger();
  }
  globalThis.agyOrchModelPicker = {mount, get isOpen() { return !!activeDialog?.open && activeDialog.isConnected; }};
})();
