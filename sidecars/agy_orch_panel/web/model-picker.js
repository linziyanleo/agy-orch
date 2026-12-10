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
svg.glyph{display:block;flex:none;width:17px;height:17px;fill:none;stroke:currentColor;stroke-width:1.65;stroke-linecap:round;stroke-linejoin:round}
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
.brand{display:inline-grid;place-items:center;flex:none;width:20px;height:20px}.brand > svg{display:block;width:100%;height:100%}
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
    cmd:"M4 6l4 4-4 4m6 1h6",inherit:"M15 5h-6a4 4 0 0 0-4 4v5m-3-3 3 3 3-3",route:"M5 4v12m1-8h6a3 3 0 0 0 3-3"
  };
  let logoInstance = 0;
  function icon(name, cls = "") {
    if (cls === "brand" && Object.hasOwn(brandSvgs, name)) {
      // Repeated SVGs in one picker need distinct gradient, mask and filter IDs.
      const svg = brandSvgs[name].replaceAll("lobe-icons-", `agy-logo-${++logoInstance}-`);
      return `<span class="brand" aria-hidden="true">${svg}</span>`;
    }
    const path = Object.hasOwn(paths, name) ? paths[name] : paths.cmd;
    return `<svg class="glyph ${html(cls)}" viewBox="0 0 20 20" aria-hidden="true"><path d="${path}"/></svg>`;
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
  /*
   * SVG originals from LobeHub Icons (https://icons.lobehub.com).
   * @lobehub/icons-static-svg 1.107.0, packages/static-svg/icons/
   * https://github.com/lobehub/lobe-icons/tree/7b99c6da401e58a966f9f6f3373b000be01b14ba/packages/static-svg/icons
   * Keep these assets embedded so host settings and the standalone HTML work offline.
   *
   * MIT License
   *
   * Copyright (c) 2023 LobeHub
   *
   * Permission is hereby granted, free of charge, to any person obtaining a copy
   * of this software and associated documentation files (the "Software"), to deal
   * in the Software without restriction, including without limitation the rights
   * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
   * copies of the Software, and to permit persons to whom the Software is
   * furnished to do so, subject to the following conditions:
   *
   * The above copyright notice and this permission notice shall be included in all
   * copies or substantial portions of the Software.
   *
   * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
   * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
   * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
   * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
   * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
   * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
   * SOFTWARE.
   */
  const brandSvgs = {
    "codex": `<svg height="1em" style="flex:none;line-height:1" viewBox="0 0 24 24" width="1em" xmlns="http://www.w3.org/2000/svg"><title>Codex</title><path d="M19.503 0H4.496A4.496 4.496 0 000 4.496v15.007A4.496 4.496 0 004.496 24h15.007A4.496 4.496 0 0024 19.503V4.496A4.496 4.496 0 0019.503 0z" fill="#fff"></path><path d="M9.064 3.344a4.578 4.578 0 012.285-.312c1 .115 1.891.54 2.673 1.275.01.01.024.017.037.021a.09.09 0 00.043 0 4.55 4.55 0 013.046.275l.047.022.116.057a4.581 4.581 0 012.188 2.399c.209.51.313 1.041.315 1.595a4.24 4.24 0 01-.134 1.223.123.123 0 00.03.115c.594.607.988 1.33 1.183 2.17.289 1.425-.007 2.71-.887 3.854l-.136.166a4.548 4.548 0 01-2.201 1.388.123.123 0 00-.081.076c-.191.551-.383 1.023-.74 1.494-.9 1.187-2.222 1.846-3.711 1.838-1.187-.006-2.239-.44-3.157-1.302a.107.107 0 00-.105-.024c-.388.125-.78.143-1.204.138a4.441 4.441 0 01-1.945-.466 4.544 4.544 0 01-1.61-1.335c-.152-.202-.303-.392-.414-.617a5.81 5.81 0 01-.37-.961 4.582 4.582 0 01-.014-2.298.124.124 0 00.006-.056.085.085 0 00-.027-.048 4.467 4.467 0 01-1.034-1.651 3.896 3.896 0 01-.251-1.192 5.189 5.189 0 01.141-1.6c.337-1.112.982-1.985 1.933-2.618.212-.141.413-.251.601-.33.215-.089.43-.164.646-.227a.098.098 0 00.065-.066 4.51 4.51 0 01.829-1.615 4.535 4.535 0 011.837-1.388zm3.482 10.565a.637.637 0 000 1.272h3.636a.637.637 0 100-1.272h-3.636zM8.462 9.23a.637.637 0 00-1.106.631l1.272 2.224-1.266 2.136a.636.636 0 101.095.649l1.454-2.455a.636.636 0 00.005-.64L8.462 9.23z" fill="url(#lobe-icons-codex-_R_0_)"></path><defs><linearGradient gradientUnits="userSpaceOnUse" id="lobe-icons-codex-_R_0_" x1="12" x2="12" y1="3" y2="21"><stop stop-color="#B1A7FF"></stop><stop offset=".5" stop-color="#7A9DFF"></stop><stop offset="1" stop-color="#3941FF"></stop></linearGradient></defs></svg>`,
    "agy": `<svg height="1em" style="flex:none;line-height:1" viewBox="0 0 24 24" width="1em" xmlns="http://www.w3.org/2000/svg"><title>Antigravity</title><mask height="23" id="lobe-icons-antigravity-0-_R_0_" maskUnits="userSpaceOnUse" width="24" x="0" y="1"><path d="M21.751 22.607c1.34 1.005 3.35.335 1.508-1.508C17.73 15.74 18.904 1 12.037 1 5.17 1 6.342 15.74.815 21.1c-2.01 2.009.167 2.511 1.507 1.506 5.192-3.517 4.857-9.714 9.715-9.714 4.857 0 4.522 6.197 9.714 9.715z" fill="#fff"></path></mask><g mask="url(#lobe-icons-antigravity-0-_R_0_)"><g filter="url(#lobe-icons-antigravity-1-_R_0_)"><path d="M-1.018-3.992c-.408 3.591 2.686 6.89 6.91 7.37 4.225.48 7.98-2.043 8.387-5.633.408-3.59-2.686-6.89-6.91-7.37-4.225-.479-7.98 2.043-8.387 5.633z" fill="#FFE432"></path></g><g filter="url(#lobe-icons-antigravity-2-_R_0_)"><path d="M15.269 7.747c1.058 4.557 5.691 7.374 10.348 6.293 4.657-1.082 7.575-5.653 6.516-10.21-1.058-4.556-5.691-7.374-10.348-6.292-4.657 1.082-7.575 5.653-6.516 10.21z" fill="#FC413D"></path></g><g filter="url(#lobe-icons-antigravity-3-_R_0_)"><path d="M-12.443 10.804c1.338 4.703 7.36 7.11 13.453 5.378 6.092-1.733 9.947-6.95 8.61-11.652C8.282-.173 2.26-2.58-3.833-.848-9.925.884-13.78 6.1-12.443 10.804z" fill="#00B95C"></path></g><g filter="url(#lobe-icons-antigravity-4-_R_0_)"><path d="M-12.443 10.804c1.338 4.703 7.36 7.11 13.453 5.378 6.092-1.733 9.947-6.95 8.61-11.652C8.282-.173 2.26-2.58-3.833-.848-9.925.884-13.78 6.1-12.443 10.804z" fill="#00B95C"></path></g><g filter="url(#lobe-icons-antigravity-5-_R_0_)"><path d="M-7.608 14.703c3.352 3.424 9.126 3.208 12.896-.483 3.77-3.69 4.108-9.459.756-12.883C2.69-2.087-3.083-1.871-6.853 1.82c-3.77 3.69-4.108 9.458-.755 12.883z" fill="#00B95C"></path></g><g filter="url(#lobe-icons-antigravity-6-_R_0_)"><path d="M9.932 27.617c1.04 4.482 5.384 7.303 9.7 6.3 4.316-1.002 6.971-5.448 5.93-9.93-1.04-4.483-5.384-7.304-9.7-6.301-4.316 1.002-6.971 5.448-5.93 9.93z" fill="#3186FF"></path></g><g filter="url(#lobe-icons-antigravity-7-_R_0_)"><path d="M2.572-8.185C.392-3.329 2.778 2.472 7.9 4.771c5.122 2.3 11.042.227 13.222-4.63 2.18-4.855-.205-10.656-5.327-12.955-5.122-2.3-11.042-.227-13.222 4.63z" fill="#FBBC04"></path></g><g filter="url(#lobe-icons-antigravity-8-_R_0_)"><path d="M-3.267 38.686c-5.277-2.072 3.742-19.117 5.984-24.83 2.243-5.712 8.34-8.664 13.616-6.592 5.278 2.071 11.533 13.482 9.29 19.195-2.242 5.713-23.613 14.298-28.89 12.227z" fill="#3186FF"></path></g><g filter="url(#lobe-icons-antigravity-9-_R_0_)"><path d="M28.71 17.471c-1.413 1.649-5.1.808-8.236-1.878-3.135-2.687-4.531-6.201-3.118-7.85 1.412-1.649 5.1-.808 8.235 1.878s4.532 6.2 3.119 7.85z" fill="#749BFF"></path></g><g filter="url(#lobe-icons-antigravity-10-_R_0_)"><path d="M18.163 9.077c5.81 3.93 12.502 4.19 14.946.577 2.443-3.612-.287-9.727-6.098-13.658-5.81-3.931-12.502-4.19-14.946-.577-2.443 3.612.287 9.727 6.098 13.658z" fill="#FC413D"></path></g><g filter="url(#lobe-icons-antigravity-11-_R_0_)"><path d="M-.915 2.684c-1.44 3.473-.97 6.967 1.05 7.804 2.02.837 4.824-1.3 6.264-4.772 1.44-3.473.97-6.967-1.05-7.804-2.02-.837-4.824 1.3-6.264 4.772z" fill="#FFEE48"></path></g></g><defs><filter color-interpolation-filters="sRGB" filterUnits="userSpaceOnUse" height="17.587" id="lobe-icons-antigravity-1-_R_0_" width="19.838" x="-3.288" y="-11.917"><feFlood flood-opacity="0" result="BackgroundImageFix"></feFlood><feBlend in="SourceGraphic" in2="BackgroundImageFix" result="shape"></feBlend><feGaussianBlur result="effect1_foregroundBlur_977_115" stdDeviation="1.117"></feGaussianBlur></filter><filter color-interpolation-filters="sRGB" filterUnits="userSpaceOnUse" height="38.565" id="lobe-icons-antigravity-2-_R_0_" width="38.9" x="4.251" y="-13.493"><feFlood flood-opacity="0" result="BackgroundImageFix"></feFlood><feBlend in="SourceGraphic" in2="BackgroundImageFix" result="shape"></feBlend><feGaussianBlur result="effect1_foregroundBlur_977_115" stdDeviation="5.4"></feGaussianBlur></filter><filter color-interpolation-filters="sRGB" filterUnits="userSpaceOnUse" height="36.517" id="lobe-icons-antigravity-3-_R_0_" width="40.955" x="-21.889" y="-10.592"><feFlood flood-opacity="0" result="BackgroundImageFix"></feFlood><feBlend in="SourceGraphic" in2="BackgroundImageFix" result="shape"></feBlend><feGaussianBlur result="effect1_foregroundBlur_977_115" stdDeviation="4.591"></feGaussianBlur></filter><filter color-interpolation-filters="sRGB" filterUnits="userSpaceOnUse" height="36.517" id="lobe-icons-antigravity-4-_R_0_" width="40.955" x="-21.889" y="-10.592"><feFlood flood-opacity="0" result="BackgroundImageFix"></feFlood><feBlend in="SourceGraphic" in2="BackgroundImageFix" result="shape"></feBlend><feGaussianBlur result="effect1_foregroundBlur_977_115" stdDeviation="4.591"></feGaussianBlur></filter><filter color-interpolation-filters="sRGB" filterUnits="userSpaceOnUse" height="36.595" id="lobe-icons-antigravity-5-_R_0_" width="36.632" x="-19.099" y="-10.278"><feFlood flood-opacity="0" result="BackgroundImageFix"></feFlood><feBlend in="SourceGraphic" in2="BackgroundImageFix" result="shape"></feBlend><feGaussianBlur result="effect1_foregroundBlur_977_115" stdDeviation="4.591"></feGaussianBlur></filter><filter color-interpolation-filters="sRGB" filterUnits="userSpaceOnUse" height="34.087" id="lobe-icons-antigravity-6-_R_0_" width="33.533" x=".981" y="8.758"><feFlood flood-opacity="0" result="BackgroundImageFix"></feFlood><feBlend in="SourceGraphic" in2="BackgroundImageFix" result="shape"></feBlend><feGaussianBlur result="effect1_foregroundBlur_977_115" stdDeviation="4.363"></feGaussianBlur></filter><filter color-interpolation-filters="sRGB" filterUnits="userSpaceOnUse" height="35.276" id="lobe-icons-antigravity-7-_R_0_" width="35.978" x="-6.143" y="-21.659"><feFlood flood-opacity="0" result="BackgroundImageFix"></feFlood><feBlend in="SourceGraphic" in2="BackgroundImageFix" result="shape"></feBlend><feGaussianBlur result="effect1_foregroundBlur_977_115" stdDeviation="3.954"></feGaussianBlur></filter><filter color-interpolation-filters="sRGB" filterUnits="userSpaceOnUse" height="46.523" id="lobe-icons-antigravity-8-_R_0_" width="45.114" x="-11.96" y="-.46"><feFlood flood-opacity="0" result="BackgroundImageFix"></feFlood><feBlend in="SourceGraphic" in2="BackgroundImageFix" result="shape"></feBlend><feGaussianBlur result="effect1_foregroundBlur_977_115" stdDeviation="3.531"></feGaussianBlur></filter><filter color-interpolation-filters="sRGB" filterUnits="userSpaceOnUse" height="24.054" id="lobe-icons-antigravity-9-_R_0_" width="25.094" x="10.485" y=".58"><feFlood flood-opacity="0" result="BackgroundImageFix"></feFlood><feBlend in="SourceGraphic" in2="BackgroundImageFix" result="shape"></feBlend><feGaussianBlur result="effect1_foregroundBlur_977_115" stdDeviation="3.159"></feGaussianBlur></filter><filter color-interpolation-filters="sRGB" filterUnits="userSpaceOnUse" height="30.007" id="lobe-icons-antigravity-10-_R_0_" width="33.508" x="5.833" y="-12.467"><feFlood flood-opacity="0" result="BackgroundImageFix"></feFlood><feBlend in="SourceGraphic" in2="BackgroundImageFix" result="shape"></feBlend><feGaussianBlur result="effect1_foregroundBlur_977_115" stdDeviation="2.669"></feGaussianBlur></filter><filter color-interpolation-filters="sRGB" filterUnits="userSpaceOnUse" height="26.151" id="lobe-icons-antigravity-11-_R_0_" width="22.194" x="-8.355" y="-8.876"><feFlood flood-opacity="0" result="BackgroundImageFix"></feFlood><feBlend in="SourceGraphic" in2="BackgroundImageFix" result="shape"></feBlend><feGaussianBlur result="effect1_foregroundBlur_977_115" stdDeviation="3.303"></feGaussianBlur></filter></defs></svg>`,
    "claude-code": `<svg height="1em" style="flex:none;line-height:1" viewBox="0 0 24 24" width="1em" xmlns="http://www.w3.org/2000/svg"><title>Claude Code</title><path clip-rule="evenodd" d="M20.998 10.949H24v3.102h-3v3.028h-1.487V20H18v-2.921h-1.487V20H15v-2.921H9V20H7.488v-2.921H6V20H4.487v-2.921H3V14.05H0V10.95h3V5h17.998v5.949zM6 10.949h1.488V8.102H6v2.847zm10.51 0H18V8.102h-1.49v2.847z" fill="#D97757" fill-rule="evenodd"></path></svg>`,
    "qodercli": `<svg fill="currentColor" height="1em" style="flex:none;line-height:1" viewBox="0 0 24 24" width="1em" xmlns="http://www.w3.org/2000/svg"><title>Qoder</title><path d="M23.376 14.458v-4.056c0-2.304-1.003-4.154-2.748-5.075L11.612.574l-.046.086-.045.086c1.68.886 2.644 2.673 2.644 4.902v4.056a7.928 7.928 0 01-.014.454l-.005.061c-.005.081-.01.164-.018.245a4.897 4.897 0 01-.011.1l-.01.076c-.008.068-.015.135-.025.203l-.018.113-.01.058a9.99 9.99 0 01-.098.513l-.007.03a7.209 7.209 0 01-.074.294l-.024.086c-.027.099-.056.197-.087.296l-.027.085a9.592 9.592 0 01-.111.323l-.033.085-.018.046c-.032.082-.064.166-.098.248-.019.048-.04.096-.061.145l-.007.017a6 6 0 01-.084.187c-.024.056-.05.11-.077.165-.03.061-.058.122-.089.182a9.423 9.423 0 01-.176.332c-.03.056-.062.111-.094.167-.031.053-.062.108-.095.16-.033.055-.066.11-.101.164-.033.053-.065.104-.1.155-.034.055-.07.107-.111.169l-.099.144a15.193 15.193 0 01-.34.457c-.04.05-.08.102-.121.151l-.107.128-.007.008a6.987 6.987 0 01-.262.298l-.149.16-.116.12a9.562 9.562 0 01-.204.198l-.03.03-.072.069a9.05 9.05 0 01-.263.235l-.025.022-.029.026-.042.035a11.7 11.7 0 01-.22.18l-.07.055-.018.013a8.904 8.904 0 01-.194.146c-.029.02-.057.042-.086.063a7.7 7.7 0 01-.22.152l-.057.04a8.865 8.865 0 01-.293.185l-.062.037a10.424 10.424 0 01-.307.173l-.037.02-.196.103-.108.052-.012.006a6.196 6.196 0 01-.315.143c-.065.028-.13.054-.196.08l-.035.014-.086.034c-.07.026-.143.05-.215.075l-.039.014-.064.023a8.056 8.056 0 01-.323.097l-.63.173a7.285 7.285 0 01-.33.08l-.07.015c-.053.012-.104.023-.157.032l-.065.011-.085.015a2.332 2.332 0 01-.194.027l-.085.01a4.715 4.715 0 01-.16.018l-.034.003a4.861 4.861 0 01-.246.016h-.033a2.714 2.714 0 01-.155.005h-.106a3.384 3.384 0 01-.225-.007H4.86l-.15-.012-.066-.006a5.586 5.586 0 01-.187-.02l-.04-.005a5.14 5.14 0 01-.219-.035l-.054-.01a6.943 6.943 0 01-.347-.082l-.03-.008-.038-.01a5.034 5.034 0 01-.269-.086l-.063-.023a4.216 4.216 0 01-.188-.073l-.071-.031-.016-.007a4.959 4.959 0 01-.16-.074l-.026-.013a.164.164 0 00-.014-.007l-.671-.351.486.486h.016l8.995 4.742.093.048.03.014.02.01c.056.026.111.052.169.076l.016.008.073.032.195.076.022.008a.718.718 0 01.03.012l.014.004a4.693 4.693 0 00.323.1l.027.007c.073.02.147.038.22.055l.018.004.027.006.066.013.088.016c.075.014.15.026.226.038l.042.004c.064.009.128.016.193.022l.126.012.06.003.05.002.098.005c.046.002.094.002.14.003h.12c.05 0 .1-.002.161-.005h.033l.07-.004a6.17 6.17 0 00.184-.014l.033-.003a.753.753 0 00.058-.005l.108-.012.081-.01.08-.01.129-.021.082-.014.071-.012c.054-.01.107-.021.16-.033l.066-.013.059-.013c.096-.022.192-.046.287-.073l.63-.172a7.354 7.354 0 00.397-.122l.04-.015c.075-.025.149-.051.222-.078.032-.011.062-.024.093-.037l.03-.012c.067-.027.135-.054.2-.082l.128-.056.195-.09.021-.01.102-.05c.068-.034.135-.069.202-.105l.037-.02.073-.038c.08-.044.16-.092.24-.139l.026-.015a8.086 8.086 0 00.322-.2l.065-.045 1.98.902a1.748 1.748 0 002.472-1.59v-7.33l.004.004z" fill="#2ADB5C"></path><path d="M11.617.576a3.904 3.904 0 00-.093-.047c-.016-.009-.033-.016-.05-.024a5.854 5.854 0 00-.166-.077l-.09-.04a4.094 4.094 0 00-.194-.074c-.017-.006-.035-.015-.053-.02l-.013-.005a5.18 5.18 0 00-.277-.088l-.07-.019a4.034 4.034 0 00-.219-.053c-.015-.003-.03-.008-.044-.012L10.253.1l-.057-.011a5.177 5.177 0 00-.225-.036L9.928.047a5.972 5.972 0 00-.191-.022L9.669.02a1.33 1.33 0 00-.058-.005L9.515.009a4.058 4.058 0 00-.111-.005C9.354 0 9.304 0 9.254 0h-.109c-.052 0-.106.004-.16.004L8.884.01A5.32 5.32 0 008.7.022l-.083.006h-.008c-.05.005-.1.013-.15.019l-.12.014c-.056.008-.112.018-.169.028-.037.006-.074.011-.11.018a7.054 7.054 0 00-.572.133l-.63.172c-.111.031-.22.064-.33.1-.037.011-.072.025-.108.037a12.91 12.91 0 00-.345.126c-.067.027-.133.054-.2.083l-.128.055a11.916 11.916 0 00-.318.15 7.376 7.376 0 00-.311.163c-.082.045-.16.092-.24.14a9.424 9.424 0 00-.35.218l-.016.01-.06.04a9.242 9.242 0 00-.51.37 12.54 12.54 0 00-.315.254l-.043.034-.01.007-.045.041c-.09.078-.18.158-.268.24l-.106.101c-.07.067-.139.135-.207.204l-.056.054-.063.067-.153.164-.12.133-.148.17c-.024.03-.049.057-.073.086l-.043.053a5.96 5.96 0 00-.123.155l-.118.151c-.04.053-.08.106-.118.16l-.075.101-.038.056-.107.155-.11.164a9.91 9.91 0 00-.168.265c-.012.02-.023.043-.037.063a12.43 12.43 0 00-.192.335l-.09.168c-.019.034-.04.07-.057.105-.011.022-.02.043-.032.065l-.092.188-.08.167a19.15 19.15 0 00-.083.192c-.017.038-.035.076-.05.115-.008.016-.014.034-.021.051-.035.083-.067.167-.1.253l-.051.134c-.04.11-.077.22-.113.33l-.02.057c0 .002 0 .005-.002.007l-.008.026c-.032.1-.06.2-.09.301l-.023.089c-.027.1-.052.2-.075.301l-.007.03a7.63 7.63 0 00-.057.267l-.008.048c-.015.074-.026.148-.038.223L.082 8.4c-.011.078-.02.156-.029.234-.006.051-.013.103-.017.154a6.57 6.57 0 00-.02.26c-.003.044-.007.086-.009.13-.004.128-.007.257-.007.386v4.056c0 1.478.42 2.741 1.138 3.692A4.75 4.75 0 002.73 18.67l9.015 4.753c-1.656-.874-2.728-2.685-2.73-5.051v-4.056c0-.13.004-.26.01-.39.002-.043.006-.085.01-.128.005-.088.01-.174.019-.261l.017-.155c.01-.077.018-.155.029-.234l.026-.164c.013-.074.025-.15.039-.223.02-.105.04-.21.064-.313l.008-.031c.023-.1.048-.201.075-.301l.023-.088c.028-.1.058-.202.09-.302l.008-.025.021-.063c.036-.11.073-.22.113-.33l.052-.134c.031-.085.065-.169.1-.253.022-.056.047-.111.07-.166a13.856 13.856 0 01.164-.358c.03-.063.06-.126.092-.188l.088-.172a9.22 9.22 0 01.187-.338l.096-.164c.034-.057.069-.112.104-.168l.1-.159a10.49 10.49 0 01.567-.786l.123-.155.116-.139c.05-.057.098-.115.148-.171a14.092 14.092 0 01.272-.297 9.706 9.706 0 01.432-.425c.088-.083.177-.163.268-.241l.054-.048a10.08 10.08 0 01.553-.435l.092-.068c.075-.053.15-.105.226-.156.019-.013.038-.028.06-.04a9.18 9.18 0 01.362-.227c.08-.047.16-.094.241-.139l.11-.058a7.643 7.643 0 01.521-.256l.126-.056a7.509 7.509 0 01.546-.208l.107-.037c.11-.036.22-.069.33-.1l.63-.172c.095-.026.191-.05.287-.072l.097-.02c.062-.014.125-.029.187-.04l.114-.018c.055-.01.11-.02.166-.028.04-.006.08-.01.12-.014.053-.007.105-.014.157-.019l.083-.006c.061-.005.123-.01.184-.013.034-.003.067-.003.101-.004l.16-.006h.11a3.187 3.187 0 01.261.008l.153.01.067.007c.064.006.128.013.192.022l.043.005a5.232 5.232 0 01.281.047l.141.03c.073.016.146.035.218.053l.07.019c.094.026.187.055.278.087l.067.025a4.326 4.326 0 01.449.19l.143.072L11.617.576z"></path></svg>`,
    "pi": `<svg fill="currentColor" fill-rule="evenodd" height="1em" style="flex:none;line-height:1" viewBox="0 0 24 24" width="1em" xmlns="http://www.w3.org/2000/svg"><title>Pi</title><path clip-rule="evenodd" d="M1 1h16.5v11H12v5.5H6.5V23H1V1zm5.5 5.5V12H12V6.5H6.5z"></path><path d="M17.5 12H23v11h-5.5V12z"></path></svg>`,
  };

  globalThis.agyOrchModelPicker = {mount, get isOpen() { return !!activeDialog?.open && activeDialog.isConnected; }};
})();
