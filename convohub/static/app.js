"use strict";

// ---------- helpers ----------

const $ = (sel, root = document) => root.querySelector(sel);
const el = (tag, attrs = {}, ...children) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") e.className = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (v !== null && v !== undefined && v !== false) e.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined) e.append(c);
  return e;
};

async function api(path, opts = {}) {
  const init = { ...opts };
  if (opts.json !== undefined) {
    init.body = JSON.stringify(opts.json);
    init.headers = { "Content-Type": "application/json" };
    delete init.json;
  }
  const res = await fetch("/api" + path, init);
  if (!res.ok) {
    let msg = t("common.error_status", { status: res.status });
    try {
      const body = await res.json();
      if (typeof body.detail === "string") msg = body.detail;
    } catch {}
    throw new Error(msg);
  }
  return res.json();
}

// Numbers in the interface language's digits (the name is historical: it formats for I18N.locale).
const fa = (n) => Number(n || 0).toLocaleString(I18N.locale);
// Counted phrases: English needs singular and plural, so such texts have "key.one" and "key.other"
// (in Persian both are the same). {n} is the formatted number.
const tn = (key, n, vars = {}) => t(`${key}.${Number(n) === 1 ? "one" : "other"}`, { n: fa(n), ...vars });
const SOURCE_NAMES = { gemini: "Gemini", claude: "Claude", grok: "Grok", chatgpt: "ChatGPT", native: t("source.native"), other: t("source.other") };
const METHOD_NAMES = { paste: "paste", link: t("method.link"), file: t("method.file"), extension: t("method.extension"), native: "" };
// Line icons from the sprite at the top of index.html (they take the text colour).
function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "ic");
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", `#i-${name}`);
  svg.append(use);
  return svg;
}
const badge = (source) => el("span", { class: `badge ${source}` }, SOURCE_NAMES[source] || source);

function fmtDate(s) {
  if (!s) return "";
  const d = new Date(s.replace(" ", "T") + "Z");
  return d.toLocaleString(I18N.locale, { dateStyle: "medium", timeStyle: "short" });
}

// Short date for the list: the time for today, else day and month.
function fmtShortDate(s) {
  if (!s) return "";
  const d = new Date(s.replace(" ", "T") + "Z");
  return d.toDateString() === new Date().toDateString()
    ? d.toLocaleTimeString(I18N.locale, { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString(I18N.locale, { month: "short", day: "numeric" });
}

// 2140 -> "2.1k" (technical numbers stay in Latin digits, like model ids).
function fmtK(n) {
  n = Number(n || 0);
  if (n < 1000) return String(n);
  const k = n / 1000;
  return (k < 100 ? k.toFixed(1).replace(/\.0$/, "") : Math.round(k)) + "k";
}

// Model id in monospace, isolated from the surrounding (maybe right-to-left) text.
const monoEl = (text, cls = "") => el("span", { class: `mono ${cls}`.trim(), dir: "ltr" }, text);

// The "who" line above an answer: a small avatar and the model id.
function whoEl(model) {
  const name = String(model || "").split("/").pop() || "?";
  return el("div", { class: "who" }, el("span", { class: "av", "aria-hidden": "true" }, name[0].toUpperCase()), monoEl(model));
}

// A small "⋯" menu. items: {icon, label, onclick, danger} objects, "sep" for a line, null to skip.
function dotsMenu(items) {
  const menu = el("div", { class: "menu", role: "menu", hidden: true });
  const btn = el("button", {
    class: "ib", type: "button", title: t("menu.more"), "aria-label": t("menu.more"), "aria-haspopup": "menu", "aria-expanded": "false",
  }, icon("dots"));
  const wrap = el("div", { class: "menu-wrap" }, btn, menu);
  const outside = (e) => { if (!wrap.contains(e.target)) close(); };
  const onKey = (e) => {
    if (e.key === "Escape") { e.stopPropagation(); close(); btn.focus(); return; }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const all = [...menu.querySelectorAll("button")];
    const i = all.indexOf(document.activeElement);
    all[(i + (e.key === "ArrowDown" ? 1 : all.length - 1)) % all.length]?.focus();
  };
  function close() {
    menu.hidden = true;
    btn.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", outside, true);
    document.removeEventListener("keydown", onKey, true);
  }
  for (const it of items) {
    if (!it) continue;
    if (it === "sep") { menu.append(el("hr")); continue; }
    menu.append(el("button", { type: "button", role: "menuitem", class: it.danger ? "danger" : null,
      onclick: (e) => { close(); it.onclick(e); } }, icon(it.icon), it.label));
  }
  btn.addEventListener("click", () => {
    if (!menu.hidden) { close(); return; }
    menu.hidden = false;
    btn.setAttribute("aria-expanded", "true");
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", onKey, true);
    menu.querySelector("button")?.focus();
  });
  return wrap;
}

function fmtCost(usd) {
  if (usd === null || usd === undefined) return "";
  if (usd === 0) return t("cost.free");
  if (usd < 0.001) return "$" + usd.toFixed(5);
  return "$" + usd.toFixed(usd < 0.1 ? 4 : 3);
}

const store = {
  get(k, d = null) { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
};

// Minimal, safe markdown: escape first, then add a few formats.
function renderMarkdown(src) {
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const blocks = src.split(/```/);
  let html = "";
  blocks.forEach((block, i) => {
    if (i % 2 === 1) {
      const code = block.replace(/^[\w+-]*\n/, "");
      html += `<pre><code>${esc(code)}</code></pre>`;
      return;
    }
    const lines = esc(block).split("\n");
    let list = null;
    let para = [];
    const flushPara = () => { if (para.length) { html += `<p>${para.join("<br>")}</p>`; para = []; } };
    const flushList = () => { if (list) { html += `</${list}>`; list = null; } };
    for (const raw of lines) {
      const line = inline(raw);
      let m;
      if ((m = raw.match(/^(#{1,4})\s+(.*)$/))) {
        flushPara(); flushList();
        html += `<h${m[1].length + 1}>${inline(m[2])}</h${m[1].length + 1}>`;
      } else if ((m = raw.match(/^\s*[-*•]\s+(.*)$/))) {
        flushPara();
        if (list !== "ul") { flushList(); html += "<ul>"; list = "ul"; }
        html += `<li>${inline(m[1])}</li>`;
      } else if ((m = raw.match(/^\s*[\d\u06F0-\u06F9]+[.)]\s+(.*)$/))) { // also Persian digits
        flushPara();
        if (list !== "ol") { flushList(); html += "<ol>"; list = "ol"; }
        html += `<li>${inline(m[1])}</li>`;
      } else if (/^\s*([-*_])\1{2,}\s*$/.test(raw)) {
        flushPara(); flushList();
        html += "<hr>";
      } else if ((m = raw.match(/^\s*&gt;\s?(.*)$/))) { // lines are already escaped
        flushPara(); flushList();
        html += `<blockquote>${inline(m[1])}</blockquote>`;
      } else if (!raw.trim()) {
        flushPara(); flushList();
      } else {
        flushList();
        para.push(line);
      }
    }
    flushPara(); flushList();
  });
  return html;

  function inline(s) {
    return s
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>");
  }
}

// ---------- in-page dialogs ----------
// Native alert/confirm/prompt can be silently blocked (e.g. in an embedded browser), which made delete and
// rename do nothing. These draw the dialog inside the page instead.

function uiDialog({ message, input = null, ok = t("common.ok"), cancel = t("common.cancel"), danger = false }) {
  const dlg = $("#ui-dialog");
  const field = $("#ui-input");
  const okBtn = $("#ui-ok");
  const cancelBtn = $("#ui-cancel");
  $("#ui-message").textContent = message;
  field.hidden = input === null;
  field.value = input ?? "";
  okBtn.textContent = ok;
  okBtn.classList.toggle("danger-fill", danger);
  cancelBtn.hidden = cancel === null;
  cancelBtn.textContent = cancel || "";
  return new Promise((resolve) => {
    const done = (value) => {
      dlg.removeEventListener("close", onClose);
      cancelBtn.onclick = null;
      resolve(value);
    };
    const onClose = () => done(dlg.returnValue === "ok" ? (input === null ? true : field.value) : (input === null ? false : null));
    dlg.addEventListener("close", onClose);
    cancelBtn.onclick = () => { dlg.returnValue = "cancel"; dlg.close(); };
    dlg.returnValue = "";
    dlg.showModal();
    (input === null ? okBtn : field).focus();
    if (input !== null) field.select();
  });
}
const notify = (message) => uiDialog({ message, cancel: null });
const askConfirm = (message, ok = t("common.ok"), danger = false) => uiDialog({ message, ok, danger });
const askText = (message, value = "") => uiDialog({ message, input: value });

// ---------- state ----------

const state = {
  conversations: [],
  models: [],
  current: null, // {type: 'conv'|'chat', id}
  streaming: null, // AbortController
  memory: { enabled: true, items: [] },
};

// ---------- sidebar ----------

async function refreshList() {
  const q = $("#search").value.trim();
  const items = await api("/conversations" + (q ? "?q=" + encodeURIComponent(q) : ""));
  if (!q) state.conversations = items;
  renderList(items, !!q);
}

function renderList(items, isSearch) {
  const lists = $("#lists");
  lists.innerHTML = "";
  const chats = items.filter((c) => c.source === "native");
  const convs = items.filter((c) => c.source !== "native");
  const item = (c) => {
    const native = c.source === "native";
    const open = () => (native ? openChat(c.id) : openConversation(c.id));
    const del = el("button", {
      class: "item-del", type: "button", title: t("common.delete"), "aria-label": t("common.delete"),
      onclick: (e) => { e.stopPropagation(); deleteConv(c).catch(showFatal); },
    }, icon("trash"));
    const size = c.chars < 1000 ? t("list.chars", { n: fa(c.chars) }) : t("list.chars_k", { n: fa(Math.round(c.chars / 1000)) });
    // chats: the model in monospace and the date; library: the source, the size, and whether it has a summary
    const meta = native
      ? [c.model ? monoEl(c.model) : null, c.model ? el("span", { "aria-hidden": "true" }, "·") : null, el("span", {}, fmtShortDate(c.updated_at))]
      : [badge(c.source), el("span", {}, size), c.has_summary ? el("span", { "aria-hidden": "true" }, "·") : null,
         c.has_summary ? el("span", {}, t("list.has_summary")) : null];
    const li = el("li", { tabindex: "0", onclick: open, onkeydown: (e) => { if (e.key === "Enter" && e.target === e.currentTarget) open(); } },
      el("span", { class: "item-title", title: c.title, dir: "auto" }, c.title),
      el("span", { class: "item-meta" }, ...meta),
      c.snippet ? el("span", { class: "snippet" }, c.snippet) : null,
      del);
    if (state.current && state.current.id === c.id) {
      li.classList.add("active");
      li.setAttribute("aria-current", "true");
    }
    return li;
  };
  const section = (title, arr, empty) => {
    lists.append(el("h3", {}, el("span", {}, title), arr.length ? el("span", { class: "count" }, fa(arr.length)) : null));
    lists.append(arr.length ? el("ul", {}, arr.map(item)) : empty);
  };
  if (isSearch && !items.length) {
    lists.append(el("div", { class: "side-empty" }, t("list.no_results")));
    return;
  }
  section(t("list.my_chats"), chats, el("div", { class: "side-empty" },
    t("list.chats_empty"),
    el("div", {}, el("button", { onclick: () => newChat().catch(showFatal) }, t("side.new_chat")))));
  section(t("list.library"), convs, el("div", { class: "side-empty" },
    t("list.library_empty"),
    el("div", {}, el("button", { onclick: () => $("#btn-import").click() }, t("side.import")))));
}

// What the main area shows when nothing is open: the next steps, depending on what exists already.
function showWelcome() {
  const hasLibrary = state.conversations.some((c) => c.source !== "native");
  const hasChat = state.conversations.some((c) => c.source === "native");
  const hasKey = state.keySet;
  const step = (n, title, text, done) => el("li", { class: done ? "done" : null },
    el("span", { class: "n" }, done ? "✓" : fa(n)), el("div", {}, el("b", {}, title), el("span", {}, text)));
  $("#view").replaceChildren(el("div", { class: "scroll" }, el("div", { class: "welcome" },
    el("div", { class: "logo", "aria-hidden": "true" }, "C"),
    el("h2", {}, t("welcome.hello")),
    el("p", {}, t("welcome.lead")),
    el("ol", { class: "steps" },
      step(1, t("welcome.step1_title"), t("welcome.step1_text"), hasKey),
      step(2, t("welcome.step2_title"), t("welcome.step2_text"), hasLibrary),
      step(3, t("welcome.step3_title"), t("welcome.step3_text"), hasChat),
      step(4, t("welcome.step4_title"), t("welcome.step4_text"), false)),
    el("div", { class: "cta" },
      hasKey ? null : el("button", { class: "primary", onclick: openKeyDialog }, t("welcome.enter_key")),
      el("button", { class: hasKey && !hasLibrary ? "primary" : "", onclick: () => $("#btn-import").click() }, t("side.import")),
      el("button", { class: hasKey && hasLibrary ? "primary" : "", onclick: () => newChat().catch(showFatal) }, t("side.new_chat")),
      el("button", { onclick: openConnect }, t("welcome.connect"))))));
}

let searchTimer;
$("#search").addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => refreshList().catch(showFatal), 250);
});

function showFatal(err) {
  console.error(err);
  notify(err.message || String(err));
}

// ---------- conversation view ----------

async function openConversation(id) {
  closeNav();
  stopStreaming();
  state.current = { type: "conv", id };
  refreshList().catch(() => {});
  const conv = await api(`/conversations/${id}`);
  const view = $("#view");
  view.innerHTML = "";

  const title = el("h1", { title: t("common.click_to_rename"), dir: "auto", onclick: () => renameConv(conv) }, conv.title);
  const actions = el("div", { class: "actions" },
    el("button", { class: "primary", type: "button", onclick: () => newChat([{ id: conv.id, use_summary: false }]) }, icon("chat"), t("conv.chat_with")),
    conv.import_method === "link" ? el("button", { type: "button", onclick: (e) => refreshLink(conv, e.currentTarget) }, icon("refresh"), t("conv.reread")) : null,
    el("button", { type: "button", onclick: (e) => summarize(conv, e.currentTarget) }, icon("summary"), conv.summary ? t("conv.resummarize") : t("conv.summarize")),
    el("button", { type: "button", onclick: (e) => extractMemory(conv, e.currentTarget), title: t("conv.memory_title") },
      icon("memory"), t("conv.memory_btn")),
    dotsMenu([
      { icon: "edit", label: t("common.rename"), onclick: () => renameConv(conv) },
      "sep",
      { icon: "trash", label: t("common.delete"), danger: true, onclick: () => deleteConv(conv) },
    ]));

  const meta = el("div", { class: "meta" },
    t("conv.meta_import", { method: METHOD_NAMES[conv.import_method] || conv.import_method, date: fmtDate(conv.created_at) }),
    conv.updated_at !== conv.created_at ? t("conv.meta_updated", { date: fmtDate(conv.updated_at) }) : "",
    t("conv.meta_size", { chars: fa(conv.raw_text.length), tokens: fa(conv.tokens) }),
    conv.source_url ? el("div", { dir: "ltr" }, el("a", { href: conv.source_url, target: "_blank", rel: "noreferrer" }, conv.source_url)) : null);

  const inner = el("div", { class: "conv-body" }, meta);
  if (conv.import_method === "link") {
    inner.append(el("div", { class: "notice" },
      t("conv.link_notice")));
  }
  if (conv.import_method === "extension") {
    inner.append(el("div", { class: "meta" }, t("conv.ext_note")));
  }
  if (conv.summary) {
    const det = el("details", { class: "summary" },
      el("summary", {}, t("conv.summary_head", { tokens: fa(conv.summary_tokens), model: conv.summary_model })),
      el("div", { class: "msg" }));
    det.lastChild.innerHTML = renderMarkdown(conv.summary);
    inner.append(det);
  }
  inner.append(el("div", { class: "transcript" }, conv.raw_text));

  view.append(el("div", { class: "view-header" }, title, badge(conv.source), el("div", { class: "sp" }), actions),
    el("div", { class: "scroll" }, inner));
}

async function renameConv(conv) {
  const txt = await askText(t("conv.rename_prompt"), conv.title);
  if (!txt || !txt.trim() || txt === conv.title) return;
  await api(`/conversations/${conv.id}`, { method: "PATCH", json: { title: txt.trim() } });
  conv.source === "native" ? openChat(conv.id) : openConversation(conv.id);
}

async function deleteConv(conv) {
  const question = conv.source === "native" ? "conv.delete_chat_confirm" : "conv.delete_conv_confirm";
  if (!(await askConfirm(t(question, { title: conv.title }), t("common.delete_ok"), true))) return;
  await api(`/conversations/${conv.id}`, { method: "DELETE" });
  if (state.current && state.current.id === conv.id) {
    stopStreaming();
    state.current = null;
    showWelcome();
  }
  refreshList();
}

async function refreshLink(conv, btn) {
  btn.disabled = true;
  btn.replaceChildren(el("span", { class: "spinner" }), " " + t("conv.reading"));
  try {
    await api(`/conversations/${conv.id}/refresh`, { method: "POST" });
    openConversation(conv.id);
  } catch (err) {
    notify(err.message);
    btn.disabled = false;
    btn.textContent = t("conv.reread");
  }
}

async function summarize(conv, btn) {
  const model = store.get("model");
  if (!model) { notify(t("conv.need_model_summary")); return; }
  if (!(await askConfirm(t("conv.summary_confirm", { model, tokens: fa(conv.tokens) }), t("conv.summary_ok")))) return;
  btn.disabled = true;
  btn.replaceChildren(el("span", { class: "spinner" }), " " + t("conv.summarizing"));
  try {
    await api(`/conversations/${conv.id}/summarize`, { method: "POST", json: { model } });
    openConversation(conv.id);
  } catch (err) {
    notify(err.message);
    btn.disabled = false;
    btn.textContent = t("conv.summarize");
  }
}

// ---------- chat view ----------

async function newChat(context = []) {
  const { id } = await api("/chats", { method: "POST", json: { model: store.get("model"), context } });
  await refreshList();
  openChat(id);
}

async function loadModels() {
  if (state.models.length) return state.models;
  try {
    state.models = await api("/models");
    const dl = $("#models-dl");
    dl.innerHTML = "";
    for (const m of state.models) {
      const price = m.prompt_price !== null ? ` · $${(m.prompt_price * 1e6).toFixed(2)}/M` : "";
      dl.append(el("option", { value: m.id }, `${m.name}${price} · ${Math.round(m.context_length / 1000)}K`));
    }
  } catch (err) {
    console.warn("models:", err.message);
  }
  return state.models;
}

async function openChat(id) {
  closeNav();
  stopStreaming();
  state.current = { type: "chat", id };
  refreshList().catch(() => {});
  const [data] = await Promise.all([api(`/chats/${id}`), loadModels(), refreshMemory()]);
  const { chat, messages, context } = data;
  const view = $("#view");
  view.innerHTML = "";

  // ---------- model: a pill in the composer; the header chip shows it ----------
  const modelInput = el("input", {
    type: "text", list: "models-dl", placeholder: t("chat.model_placeholder"), "aria-label": t("chat.model_label"),
    title: t("chat.model_label"), value: store.get("model") || chat.model || "", spellcheck: "false", autocomplete: "off",
  });
  const modelChipText = monoEl("");
  const modelLed = el("span", { class: "led", "aria-hidden": "true" });
  const modelChip = el("button", { class: "chip", type: "button", title: t("chat.model_chip_title"),
    onclick: () => openModels() }, modelLed, modelChipText);
  const syncModelChip = () => {
    const v = modelInput.value.trim();
    modelChipText.textContent = v || t("chat.no_model");
    modelChipText.classList.toggle("mono", !!v); // a model id is mono; the "no model" words are normal text
    modelChipText.dir = v ? "ltr" : "auto";
    modelLed.classList.toggle("off", !v || !state.keySet);
  };
  syncModelChip();
  modelInput.addEventListener("input", syncModelChip);
  modelInput.addEventListener("change", () => {
    const v = modelInput.value.trim();
    if (v) store.set("model", v);
    updateEstimate();
  });

  const titleEl = el("h1", { title: t("common.click_to_rename"), dir: "auto", onclick: () => renameConv(chat) }, chat.title);

  // Agent mode is remembered per chat in this browser.
  const agentKey = `agent:${id}`;
  // A chat that was never toggled starts in the mode you used last.
  const agentToggle = el("input", {
    type: "checkbox", id: `agent-${id}`, checked: (store.get(agentKey) ?? store.get("agent:last")) === "1",
  });
  const agentPill = el("label", { class: "cpill", title: t("chat.agent_title") }, agentToggle, icon("sliders"), t("chat.agent_mode"));
  const agentWarn = el("div", { class: "agent-warn", role: "status" });
  const refreshAgentWarn = async () => {
    agentWarn.textContent = "";
    if (!agentToggle.checked) return;
    try {
      const s = await api("/agent/settings");
      const m = state.models.find((x) => x.id === modelInput.value.trim());
      if (!s.allowed_folders.length) agentWarn.textContent = t("chat.warn_no_folders");
      else if (m && !m.tools) agentWarn.textContent = t("chat.warn_no_tools");
    } catch {}
  };
  agentToggle.addEventListener("change", () => {
    store.set(agentKey, agentToggle.checked ? "1" : "0");
    store.set("agent:last", agentToggle.checked ? "1" : "0");
    header.classList.toggle("agent-on", agentToggle.checked);
    refreshAgentWarn();
  });
  modelInput.addEventListener("change", refreshAgentWarn);
  state.refreshAgentWarn = refreshAgentWarn; // only the open chat listens (see the listener below)

  // Memory on/off per chat (remembered in this browser); a chat never toggled follows the global setting.
  const memKey = `memory:${id}`;
  const memoryToggle = el("input", {
    type: "checkbox", id: `mem-${id}`, checked: (store.get(memKey) ?? (state.memory.enabled ? "1" : "0")) === "1",
  });
  memoryToggle.addEventListener("change", () => {
    store.set(memKey, memoryToggle.checked ? "1" : "0");
    updateEstimate();
  });
  const memPill = el("label", { class: "cpill", title: t("chat.memory_title") }, memoryToggle, icon("memory"), t("chat.memory"));

  // ---------- references: chips in the composer, a count in the header ----------
  let currentContext = context;
  const refsChip = el("button", { class: "chip", type: "button", title: t("chat.pick_refs_title"),
    onclick: () => pickContext(currentContext) });
  const refsRow = el("div", { class: "refs" });
  const renderContext = (items) => {
    refsChip.textContent = items.length ? tn("chat.refs_count", items.length) : t("chat.refs_zero");
    refsRow.replaceChildren();
    for (const it of items) {
      // full text or summary: a small toggle inside the chip (only when a summary exists)
      const canSummary = it.has_summary || it.use_summary;
      const mode = el("button", {
        type: "button", class: "ref-mode" + (it.use_summary ? " sum" : ""), disabled: !canSummary,
        title: canSummary ? t("chat.ref_mode_title") : t("chat.ref_summary_none"),
      }, it.use_summary ? t("chat.ref_summary") : t("chat.ref_full"));
      mode.addEventListener("click", () => {
        it.use_summary = !it.use_summary;
        saveContext(items);
      });
      refsRow.append(el("span", { class: "ref" },
        badge(it.source),
        el("span", { class: "ref-title", dir: "auto", title: it.title }, it.title),
        mode,
        el("button", { type: "button", class: "ref-x", title: t("common.remove"), "aria-label": t("chat.ref_remove", { title: it.title }),
          onclick: () => saveContext(items.filter((x) => x !== it)) }, icon("x"))));
    }
    refsRow.append(el("button", { type: "button", class: "ref add", title: t("chat.pick_refs_title"),
      onclick: () => pickContext(currentContext) }, icon("plus"), t("chat.add_ref")));
  };
  const saveContext = async (items) => {
    const res = await api(`/chats/${id}/context`, {
      method: "PUT", json: { items: items.map((x) => ({ id: x.id, use_summary: !!x.use_summary })) },
    });
    currentContext = res.context;
    renderContext(currentContext);
    updateEstimate();
  };
  renderContext(currentContext);

  const pickContext = (items) => {
    const dlg = $("#context-dialog");
    const list = $("#context-options");
    const chosen = new Map(items.map((x) => [x.id, x]));
    const renderOptions = () => {
      const f = $("#context-filter").value.trim().toLowerCase();
      list.innerHTML = "";
      for (const c of state.conversations) {
        if (c.id === id) continue;
        if (f && !c.title.toLowerCase().includes(f)) continue;
        const cb = el("input", { type: "checkbox", id: `ctx-${c.id}`, checked: chosen.has(c.id) });
        cb.addEventListener("change", () => {
          cb.checked ? chosen.set(c.id, { id: c.id, use_summary: false }) : chosen.delete(c.id);
        });
        list.append(el("li", {}, cb, el("label", { for: `ctx-${c.id}` }, badge(c.source), el("span", { dir: "auto" }, c.title))));
      }
      if (!list.children.length) list.append(el("li", { class: "hint" }, t("chat.pick_empty")));
    };
    $("#context-filter").value = "";
    $("#context-filter").oninput = renderOptions;
    renderOptions();
    $("#context-save").onclick = () => { dlg.close(); saveContext([...chosen.values()]); };
    $("#context-cancel").onclick = () => dlg.close();
    dlg.showModal();
  };

  // ---------- header: one row ----------
  const header = el("div", { class: "view-header" },
    titleEl, modelChip, refsChip,
    el("div", { class: "sp" }),
    el("button", { class: "ib", type: "button", title: t("chat.handoff_title"), "aria-label": t("chat.handoff"),
      onclick: () => openHandoff(id, () => modelInput.value.trim()) }, icon("share")),
    dotsMenu([
      { icon: "edit", label: t("common.rename"), onclick: () => renameConv(chat) },
      { icon: "list", label: t("chat.agent_log"), onclick: () => showAgentLog(id) },
      "sep",
      { icon: "trash", label: t("common.delete"), danger: true, onclick: () => deleteConv(chat) },
    ]));
  header.classList.toggle("agent-on", agentToggle.checked);
  refreshAgentWarn();

  // ---------- messages ----------
  const list = el("div", { class: "messages" });
  const scroller = el("div", { class: "scroll" }, list);
  for (let i = 0; i < messages.length; i++) {
    if (messages[i].kind === "panel" || messages[i].kind === "synthesis") {
      const group = [];
      while (i < messages.length && (messages[i].kind === "panel" || messages[i].kind === "synthesis")) group.push(messages[i++]);
      i--;
      list.append(panelView(group.filter((m) => m.kind === "panel").map((m) => m.model),
        group.find((m) => m.kind === "synthesis")?.model, group, continueWith).node);
    } else {
      list.append(messageEl(messages[i]));
    }
  }
  if (!messages.length) {
    const tip = (n, text) => el("div", { class: "tip" }, el("span", { class: "n", dir: "ltr" }, n), el("span", {}, text));
    list.append(el("div", { class: "chat-empty empty" },
      el("h3", {}, t("chat.empty_title")),
      el("div", {}, t("chat.empty_text")),
      el("div", { class: "tips" },
        tip("01", t("chat.tip1")),
        tip("02", t("chat.tip2")),
        tip("03", t("chat.tip3")))));
  }

  // ---------- composer ----------
  const input = el("textarea", { rows: 2, placeholder: t("chat.input_placeholder"), "aria-label": t("chat.input_label"), dir: "auto" });
  const autoGrow = () => {
    input.style.height = "auto";
    input.style.height = Math.min(input.scrollHeight + 2, 300) + "px";
  };
  input.addEventListener("input", autoGrow);
  const sendBtn = el("button", { class: "send", type: "button" });
  const setSending = (on) => {
    sendBtn.classList.toggle("stop", on);
    sendBtn.replaceChildren(icon(on ? "stop" : "send"));
    sendBtn.title = on ? t("chat.stop") : t("chat.send_title");
    sendBtn.setAttribute("aria-label", on ? t("chat.stop") : t("chat.send"));
  };
  setSending(false);
  const estimateLine = el("span", { class: "est" });

  let estTimer;
  let estSeq = 0;
  const updateEstimate = () => {
    clearTimeout(estTimer);
    estTimer = setTimeout(async () => {
      const seq = ++estSeq;
      try {
        const est = await api(`/chats/${id}/estimate`, {
          method: "POST",
          json: { draft: input.value, model: modelInput.value.trim() || null, models: panelCfg.extra.filter((x) => x.trim()), memory: memoryToggle.checked },
        });
        if (seq !== estSeq) return; // a newer estimate is on its way
        // the full breakdown goes into the tooltip; the line itself stays short
        const parts = [t("est.input", { tokens: fa(est.total_tokens) })];
        if (est.system_tokens > 500) parts.push(t("est.breakdown", { refs: fa(est.system_tokens - (est.memory_tokens || 0)), history: fa(est.history_tokens) }));
        if (est.memory_notes) parts.push(tn("est.memory", est.memory_notes, { tokens: fa(est.memory_tokens) }));
        if (est.models_count) parts.push(t("est.models", { n: fa(est.models_count) }));
        if (est.input_cost !== undefined) parts.push(t("est.cost", { cost: fmtCost(est.input_cost) }) + (panelCfg.orchestrator && est.models_count ? t("est.plus_synth") : ""));
        if (est.model && est.model.context_length) parts.push(t("est.limit", { k: fa(Math.round(est.model.context_length / 1000)) }));
        const notListed = modelInput.value.trim() && !est.model && state.models.length;
        if (notListed) parts.push(t("est.not_listed"));
        if (est.over_context) parts.push(t("est.over"));
        // short line: just "≈ $0.0006" (or "≈ 2.1k tokens" without a price); the full breakdown is in the tooltip
        const piece = (text, dir = "ltr") => el("span", { dir }, text);
        const warnMark = est.over_context || notListed ? "⚠ " : "";
        const short = est.input_cost !== undefined && est.input_cost !== null
          ? [piece(warnMark + "≈ " + fmtCost(est.input_cost))]
          : [piece(warnMark + "≈ " + fmtK(est.total_tokens)), " ", piece(t("est.tokens_word"), I18N.dir)];
        estimateLine.replaceChildren(...short);
        estimateLine.title = parts.join("\n");
        estimateLine.classList.toggle("warn", !!(est.over_context || notListed));
      } catch (err) {
        estimateLine.textContent = "";
        estimateLine.title = "";
      }
    }, 300);
  };
  input.addEventListener("input", updateEstimate);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); }
  });
  sendBtn.addEventListener("click", () => (state.streaming ? stopStreaming() : send()));

  async function send() {
    const content = input.value.trim();
    const model = modelInput.value.trim();
    if (!content) return;
    if (!model) { notify(t("chat.need_model")); openModels(); return; }
    store.set("model", model);
    if (panelCfg.extra.some((x) => x.trim())) return sendPanel(content, model);
    const placeholder = list.querySelector(".empty");
    if (placeholder) placeholder.remove();

    list.append(messageEl({ role: "user", content }));
    const spinner = el("span", { class: "spinner" });
    const reply = el("div", { class: "msg assistant" }, whoEl(model), spinner);
    list.append(reply);
    scroller.scrollTop = scroller.scrollHeight;
    input.value = "";
    autoGrow();

    const agentMode = agentToggle.checked;
    const ctrl = new AbortController();
    state.streaming = ctrl;
    setSending(true);
    let usage = null;
    let error = null;

    // The reply is a sequence of text segments and tool cards, in the order they happen.
    let segText = "";
    let segEl = null;
    const cards = {};
    const groups = [];
    const offered = new Set();
    let curGroup = null; // consecutive tool steps are folded into one compact line
    const flushText = () => { if (segEl) segEl.innerHTML = renderMarkdown(segText); };
    const endText = () => { flushText(); segEl = null; segText = ""; };
    const addBlock = (node) => { spinner.remove(); reply.append(node); };
    const scrollIfNear = () => {
      if (scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 200) scroller.scrollTop = scroller.scrollHeight;
    };
    const handle = (ev) => {
      if (ev.type === "delta") {
        if (!segEl) { segEl = el("div", { class: "seg-text", dir: "auto" }); addBlock(segEl); curGroup = null; }
        segText += ev.text;
      } else if (ev.type === "tool_call") {
        endText();
        if (!curGroup) { curGroup = toolGroup(); groups.push(curGroup); addBlock(curGroup.node); }
        cards[ev.id] = curGroup.addStep({ name: ev.name, args: ev.args, status: ev.needs_approval ? "waiting" : "running" });
      } else if (ev.type === "approval_request") {
        cards[ev.id]?.askApproval(ev);
        scroller.scrollTop = scroller.scrollHeight;
      } else if (ev.type === "tool_result") {
        cards[ev.id]?.setResult(ev);
        if (ev.grant_folder && !offered.has(ev.grant_folder)) {
          offered.add(ev.grant_folder);
          addBlock(grantBar(ev.grant_folder));
          curGroup = null;
        }
      } else if (ev.type === "memory_suggestion") {
        endText();
        curGroup = null;
        if (!state.memory.items.some((n) => n.id === ev.id)) state.memory.items.unshift({ id: ev.id, text: ev.text, status: "suggested" });
        updateMemoryBadge();
        addBlock(memoryCard(ev));
      } else if (ev.type === "notice") {
        endText();
        curGroup = null;
        addBlock(el("div", { class: "notice" }, ev.message));
      } else if (ev.type === "error") error = ev.message;
      else if (ev.type === "done") usage = ev.usage;
    };

    try {
      const res = await fetch(`/api/chats/${id}/messages`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content, model, agent: agentMode, memory: memoryToggle.checked }), signal: ctrl.signal,
      });
      if (!res.ok) {
        let msg = t("common.error_status", { status: res.status });
        try { msg = (await res.json()).detail || msg; } catch {}
        throw new Error(msg);
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      let lastRender = 0;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let idx;
        while ((idx = buf.indexOf("\n\n")) >= 0) {
          const line = buf.slice(0, idx).trim();
          buf = buf.slice(idx + 2);
          if (!line.startsWith("data:")) continue;  // ": ping" keep-alives while waiting for approval
          handle(JSON.parse(line.slice(5)));
        }
        const now = performance.now();
        if (now - lastRender > 60) {
          flushText();
          lastRender = now;
          scrollIfNear();
        }
      }
    } catch (err) {
      if (err.name !== "AbortError") error = err.message;
    } finally {
      state.streaming = null;
      setSending(false);
    }
    flushText();
    spinner.remove();
    for (const c of Object.values(cards)) c.finish();
    for (const g of groups) g.refresh();
    if (error) {
      reply.classList.add("error");
      reply.append(el("div", {}, "⚠ " + error));
    }
    if (usage && (usage.prompt_tokens || usage.cost !== undefined)) {
      reply.append(usageEl({ model, ...usage }));
    }
    scroller.scrollTop = scroller.scrollHeight;
    refreshList().catch(() => {});
    updateEstimate();
    api(`/chats/${id}`).then((d) => { titleEl.textContent = d.chat.title; chat.title = d.chat.title; }).catch(() => {});
  }

  // ---------- models: every model of this chat as a chip in the bar, one small editor for all (DECISIONS #98) ----------
  const panelKey = `panel:${id}`;
  const panelCfg = (() => {
    try { return { extra: [], orchestrator: "", ...JSON.parse(store.get(panelKey) || "{}") }; } catch { return { extra: [], orchestrator: "" }; }
  })();
  const modelField = (value, onChange, placeholder = t("panel.model")) => {
    const f = el("input", { type: "text", list: "models-dl", value, placeholder, spellcheck: "false", class: "model-field", "aria-label": placeholder });
    f.addEventListener("change", () => onChange(f.value.trim()));
    return f;
  };
  const savePanel = () => {
    panelCfg.extra = panelCfg.extra.map((x) => x.trim()).filter((x, i, a) => x && a.indexOf(x) === i);
    store.set(panelKey, JSON.stringify(panelCfg));
    renderModels();
    updateEstimate();
  };
  const modelsBox = el("div", { class: "models" });
  const modelsPop = el("div", { class: "models-pop", role: "dialog", "aria-label": t("models.title"), hidden: true });
  const modelsWrap = el("div", { class: "models-wrap" }, modelsBox, modelsPop);
  // the editor closes when focus leaves it (a click elsewhere) or on Esc
  modelsWrap.addEventListener("focusout", () => setTimeout(() => {
    if (!modelsWrap.contains(document.activeElement)) closeModels();
  }, 0));
  modelsPop.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation(); // a chat isn't a dialog, but don't let Esc reach anything else
    closeModels();
    modelsBox.querySelector(".mchip-main")?.focus();
  });

  function openModels(focus = null) {
    renderPop();
    modelsPop.hidden = false;
    modelsBox.querySelector(".mchip-main")?.setAttribute("aria-expanded", "true");
    const f = (typeof focus === "string" && modelsPop.querySelector(focus)) || modelInput;
    f.focus();
    if (f.select) f.select();
  }
  function closeModels() {
    if (modelsPop.hidden) return;
    modelsPop.hidden = true;
    if (panelCfg.extra.some((x) => !x.trim())) savePanel();
    modelsBox.querySelector(".mchip-main")?.setAttribute("aria-expanded", "false");
  }
  const addExtra = () => {
    if (panelCfg.extra.length >= 3) return openModels(".models-extra .model-field");
    panelCfg.extra.push("");
    openModels(`.models-extra [data-i="${panelCfg.extra.length - 1}"]`);
  };
  const removeExtra = (i) => {
    panelCfg.extra.splice(i, 1);
    savePanel();
    if (!modelsPop.hidden) renderPop();
  };

  // the editor: main model, other models (several answers side by side), synthesis
  function renderPop() {
    const extras = panelCfg.extra.map((m, i) => {
      const f = modelField(m, (v) => { panelCfg.extra[i] = v; savePanel(); });
      f.dataset.i = String(i);
      return el("div", { class: "models-line" }, f,
        el("button", { class: "ref-x", type: "button", title: t("common.remove"), "aria-label": t("common.remove"),
          onclick: () => removeExtra(i) }, icon("x")));
    });
    const multi = panelCfg.extra.length > 0;
    modelsPop.replaceChildren(
      el("label", { class: "models-label" }, t("models.main")),
      el("div", { class: "models-line" }, modelInput),
      el("div", { class: "models-label" }, t("models.others"), el("span", { class: "hint" }, t("models.others_hint"))),
      el("div", { class: "models-extra" }, ...extras,
        panelCfg.extra.length < 3 ? el("button", { class: "models-add", type: "button", onclick: addExtra }, icon("plus"), t("panel.add_first").replace(/^\+\s*/, "")) : null),
      multi ? el("label", { class: "models-label" }, t("panel.synth_with").replace(/:$/, "")) : null,
      multi ? el("div", { class: "models-line" }, modelField(panelCfg.orchestrator, (v) => { panelCfg.orchestrator = v; savePanel(); }, t("panel.no_synth"))) : null);
  }

  // the chips: the chat's model first, then the other models; a click opens the editor at that model
  function renderModels() {
    const main = modelInput.value.trim();
    const multi = panelCfg.extra.some((x) => x.trim());
    const chips = [el("button", { class: "mchip mchip-main", type: "button", "aria-haspopup": "dialog", "aria-expanded": String(!modelsPop.hidden),
      title: main ? t("models.main_title", { model: main }) : t("chat.model_label"), onclick: () => (modelsPop.hidden ? openModels() : closeModels()) },
      el("span", { class: "led" + (main && state.keySet ? "" : " off"), "aria-hidden": "true" }),
      main ? el("span", { class: "mchip-name", dir: "ltr" }, shortModel(main)) : el("span", { class: "mchip-empty" }, t("chat.model_placeholder")),
      icon("chevron"))];
    panelCfg.extra.forEach((m, i) => {
      if (!m) return;
      chips.push(el("span", { class: "mchip extra" },
        el("button", { class: "mchip-name", type: "button", dir: "ltr", title: m, onclick: () => openModels(`.models-extra [data-i="${i}"]`) }, shortModel(m)),
        el("button", { class: "mchip-x", type: "button", title: t("common.remove"), "aria-label": t("chat.ref_remove", { title: m }),
          onclick: () => removeExtra(i) }, icon("x"))));
    });
    if (multi && panelCfg.orchestrator) {
      chips.push(el("button", { class: "mchip synth", type: "button", title: t("models.synth_title", { model: panelCfg.orchestrator }),
        onclick: () => openModels(".models-pop > .models-line:last-child .model-field") }, "Σ"));
    }
    if (panelCfg.extra.filter(Boolean).length < 3) {
      chips.push(el("button", { class: "mchip-add", type: "button", title: t("panel.add_first"), "aria-label": t("panel.add_first"), onclick: addExtra }, icon("plus")));
    }
    modelsBox.replaceChildren(...chips);
    // several models answer without tools, so agent mode steps aside (hidden, not just greyed out)
    agentToggle.disabled = multi;
    agentPill.hidden = multi;
  }
  modelInput.addEventListener("input", renderModels);
  renderPop(); // puts the model field in the page (hidden until the editor opens)
  renderModels();

  // "Continue with this model" under an answer: that model becomes the chat's model, the other models leave
  // (the multi-model row closes), and the cursor goes to the message box.
  function continueWith(model) {
    modelInput.value = model;
    modelInput.dispatchEvent(new Event("input"));
    modelInput.dispatchEvent(new Event("change"));
    if (panelCfg.extra.length) { panelCfg.extra = []; savePanel(); }
    notify(t("panel.continued", { model: shortModel(model) }));
    input.focus();
  }

  async function sendPanel(content, model) {
    const extra = panelCfg.extra.filter((m) => m.trim());
    const models = [model, ...extra.filter((m) => m !== model)];
    const placeholder = list.querySelector(".empty");
    if (placeholder) placeholder.remove();
    list.append(messageEl({ role: "user", content }));
    const pv = panelView(models, panelCfg.orchestrator || null, null, continueWith);
    list.append(pv.node);
    scroller.scrollTop = scroller.scrollHeight;
    input.value = "";
    autoGrow();

    const ctrl = new AbortController();
    state.streaming = ctrl;
    setSending(true);
    let lastRender = 0;
    try {
      await readSSE(`/api/chats/${id}/messages`,
        { content, model, models: extra, orchestrator: panelCfg.orchestrator || null, memory: memoryToggle.checked },
        ctrl.signal, (ev) => {
          pv.handle(ev);
          const now = performance.now();
          if (now - lastRender > 80) { pv.flush(); lastRender = now; }
        });
    } catch (err) {
      if (err.name !== "AbortError") pv.fail(err.message);
    } finally {
      state.streaming = null;
      setSending(false);
    }
    pv.flush();
    pv.finish();
    refreshList().catch(() => {});
    updateEstimate();
    api(`/chats/${id}`).then((d) => { titleEl.textContent = d.chat.title; chat.title = d.chat.title; }).catch(() => {});
  }

  const composer = el("div", { class: "composer" },
    el("div", { class: "composer-inner" },
      refsRow,
      input,
      agentWarn,
      el("div", { class: "bar" },
        modelsWrap, memPill, agentPill,
        el("span", { class: "bar-end" }, estimateLine, sendBtn))));

  view.append(header, scroller, composer);
  scroller.scrollTop = scroller.scrollHeight;
  updateEstimate();
  if (modelInput.value) input.focus(); else openModels();
}

function usageEl(m) {
  const bits = [];
  if (m.prompt_tokens) bits.push(`${m.prompt_tokens.toLocaleString("en-US")} in`);
  if (m.cached_tokens) bits.push(`${m.cached_tokens.toLocaleString("en-US")} cached`);
  if (m.completion_tokens) bits.push(`${m.completion_tokens.toLocaleString("en-US")} out`);
  if (m.cost !== null && m.cost !== undefined) bits.push(fmtCost(m.cost));
  return el("div", { class: "msg-meta" }, bits.join(" · "));
}

// The server appends one of these to a saved reply that was cut off (messages.py "api.answer_cut", in
// Persian as older chats have it, or in English).
const INCOMPLETE_MARKS = ["[جواب ناقص ماند]", "[Answer incomplete]"];

function messageEl(m) {
  if (m.role === "user") return el("div", { class: "msg user", dir: "auto" }, m.content);
  const div = el("div", { class: "msg assistant" });
  if (m.model) div.append(whoEl(m.model));
  if (m.tool_trace && m.tool_trace.length) {
    let group = null;
    for (const seg of m.tool_trace) {
      if (seg.type === "text") {
        group = null;
        const segEl = el("div", { class: "seg-text", dir: "auto" });
        segEl.innerHTML = renderMarkdown(seg.text);
        div.append(segEl);
      } else if (seg.type === "memory") {
        group = null;
        div.append(memoryCard({ id: seg.memory_id, text: seg.text }));
      } else {
        if (!group) { group = toolGroup(); div.append(group.node); }
        const step = group.addStep({ name: seg.name, args: seg.args, status: seg.status });
        step.setResult({ status: seg.status, approval: seg.approval, preview: seg.preview });
      }
    }
    if (m.content && INCOMPLETE_MARKS.some((s) => m.content.endsWith(s))) div.append(el("div", { class: "notice" }, t("chat.incomplete")));
  } else {
    const body = el("div", { class: "seg-text", dir: "auto" });
    body.innerHTML = renderMarkdown(m.content);
    div.append(body);
  }
  if (m.model) div.append(usageEl(m));
  return div;
}

// ---------- streaming helper ----------

async function readSSE(url, body, signal, onEvent) {
  const res = await fetch(url, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal,
  });
  if (!res.ok) {
    let msg = t("common.error_status", { status: res.status });
    try { msg = (await res.json()).detail || msg; } catch {}
    throw new Error(typeof msg === "string" ? msg : JSON.stringify(msg));
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buf.indexOf("\n\n")) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 2);
      if (line.startsWith("data:")) onEvent(JSON.parse(line.slice(5)));
    }
  }
}

// ---------- multi-model answers side by side ----------

function usageText(u) {
  if (!u) return "";
  const bits = [];
  if (u.prompt_tokens) bits.push(`${u.prompt_tokens.toLocaleString("en-US")} in`);
  if (u.completion_tokens) bits.push(`${u.completion_tokens.toLocaleString("en-US")} out`);
  if (u.cost !== null && u.cost !== undefined) bits.push(fmtCost(u.cost));
  return bits.join(" · ");
}

// Short model name for a tab: "anthropic/claude-fable-5.2" -> "claude-fable-5.2".
const shortModel = (m) => (m || "").split("/").pop();

// How several answers are shown (DECISIONS #97): "tabs" (one at a time, full reading width) or "side" (side by side,
// wider than the chat column, each answer scrolling on its own). The choice is remembered.
const PANEL_VIEW_KEY = "panelView";

// models: the panel; orchestrator: synthesis model or null; stored: saved messages to show instead of streaming;
// onContinue(model): "continue with this model" (the chat goes on with that model alone).
function panelView(models, orchestrator, stored = null, onContinue = null) {
  const node = el("div", { class: "panel" });
  const setView = (v) => {
    node.dataset.view = v;
    modeBtn.replaceChildren(icon(v === "side" ? "list" : "layers"), v === "side" ? t("panel.view_tabs") : t("panel.view_side"));
    modeBtn.title = v === "side" ? t("panel.view_tabs_title") : t("panel.view_side_title");
  };
  const modeBtn = el("button", { class: "panel-mode", type: "button" });
  modeBtn.addEventListener("click", () => {
    const v = node.dataset.view === "side" ? "tabs" : "side";
    store.set(PANEL_VIEW_KEY, v);
    setView(v);
  });

  const makeBox = (cls, head) => {
    const body = el("div", { class: "panel-body" }, stored ? null : el("span", { class: "spinner" }));
    const meta = el("span", { class: "msg-meta", dir: "ltr" });
    const foot = el("div", { class: "panel-foot" }, meta);
    const node = el("div", { class: cls }, head, body, foot);
    return { node, body, meta, foot, text: "", dirty: false, done: false, error: false, usage: null };
  };
  const copyBtn = (b) => el("button", { class: "panel-act", type: "button", onclick: async (e) => {
    const btn = e.currentTarget;
    try {
      await navigator.clipboard.writeText(b.text);
      btn.textContent = t("common.copied");
      setTimeout(() => (btn.textContent = t("common.copy")), 1500);
    } catch { notify(t("common.copy_failed")); }
  } }, t("common.copy"));
  const addActions = (b, model) => {
    if (b.foot.querySelector(".panel-act") || !b.text) return;
    b.foot.append(el("span", { class: "sp" }), copyBtn(b));
    if (onContinue && model) {
      b.foot.append(el("button", { class: "panel-act", type: "button", title: t("panel.continue_title"),
        onclick: () => onContinue(model) }, t("panel.continue")));
    }
  };

  // tabs: one per model, with a short state (writing…, failed, or its cost)
  const tabs = el("div", { class: "panel-tabs", role: "tablist", "aria-label": t("panel.answers") });
  const cols = models.map((m, i) => {
    const tab = el("button", { class: "panel-tab", type: "button", role: "tab", dir: "ltr", title: m },
      el("span", { class: "panel-tab-name" }, shortModel(m)), el("span", { class: "panel-tab-state" }));
    const col = { model: m, tab, ...makeBox("panel-col", el("div", { class: "panel-head", dir: "ltr", title: m }, m)) };
    col.node.setAttribute("role", "tabpanel");
    tab.addEventListener("click", () => select(i));
    tab.addEventListener("keydown", (e) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (!step) return;
      e.preventDefault();
      const dir = getComputedStyle(node).direction === "rtl" ? -step : step;
      const j = (i + dir + models.length) % models.length;
      select(j);
      cols[j].tab.focus();
    });
    tabs.append(tab);
    return col;
  });
  function select(i) {
    cols.forEach((c, j) => {
      c.tab.classList.toggle("active", i === j);
      c.tab.setAttribute("aria-selected", i === j);
      c.tab.tabIndex = i === j ? 0 : -1;
      c.node.classList.toggle("active", i === j);
    });
  }
  const tabState = (c) => {
    const st = c.tab.querySelector(".panel-tab-state");
    c.tab.classList.toggle("failed", c.error);
    if (!c.done && !stored) { st.replaceChildren(el("span", { class: "spinner" })); return; }
    st.textContent = c.error ? "⚠" : !c.text ? "–" : c.usage && c.usage.cost != null ? fmtCost(c.usage.cost) : "✓";
  };

  const grid = el("div", { class: "panel-grid" }, cols.map((c) => c.node));
  grid.style.setProperty("--cols", String(Math.min(models.length, 3)));
  node.append(el("div", { class: "panel-bar" }, tabs, modeBtn), grid);
  select(0);
  setView(store.get(PANEL_VIEW_KEY) === "side" ? "side" : "tabs");

  let synth = null;
  const makeSynth = (model) => {
    synth = makeBox("panel-synth", el("div", { class: "panel-head" }, t("panel.synth_head"), el("span", { dir: "ltr" }, model)));
    synth.model = model;
    node.append(synth.node);
  };
  const slot = (s) => (s === "s" ? synth : cols[s]);

  if (stored) {
    for (const m of stored) {
      let box;
      if (m.kind === "synthesis") { makeSynth(m.model); box = synth; }
      else box = cols.find((c) => c.model === m.model && !c.text);
      if (!box) continue;
      box.text = m.content;
      box.done = true;
      box.usage = m;
      box.body.innerHTML = renderMarkdown(m.content);
      box.meta.textContent = usageText(m);
      addActions(box, box.model);
    }
    for (const c of cols) if (!c.text) c.body.append(el("span", { class: "hint" }, t("panel.not_saved")));
  }
  for (const c of cols) tabState(c);

  return {
    node,
    handle(ev) {
      if (ev.type === "synth_start") makeSynth(ev.model);
      else if (ev.type === "delta") {
        const b = slot(ev.slot);
        if (b) { b.text += ev.text; b.dirty = true; }
      } else if (ev.type === "slot_done") {
        const b = slot(ev.slot);
        if (!b) return;
        b.done = true;
        b.dirty = true;
        b.usage = ev.usage || null;
        b.error = !!ev.error;
        b.meta.textContent = usageText(ev.usage);
        if (ev.error) b.foot.append(el("div", { class: "error" }, "⚠ " + ev.error));
        if (b.tab) tabState(b);
      } else if (ev.type === "done" && ev.usage && ev.usage.cost) {
        node.append(el("div", { class: "msg-meta panel-total", dir: "auto" }, t("panel.total", { usage: usageText(ev.usage) })));
      }
    },
    flush() {
      for (const b of [...cols, synth].filter(Boolean)) {
        if (!b.dirty) continue;
        b.body.innerHTML = b.text ? renderMarkdown(b.text) : (b.done ? "" : '<span class="spinner"></span>');
        b.dirty = false;
        if (b.done) addActions(b, b.model);
      }
    },
    finish() {
      for (const b of [...cols, synth].filter(Boolean)) {
        if (!b.text) b.body.replaceChildren(el("span", { class: "hint" }, t("panel.no_answer")));
        b.done = true;
        addActions(b, b.model);
        if (b.tab) tabState(b);
      }
    },
    fail(msg) { node.append(el("div", { class: "error" }, "⚠ " + msg)); },
  };
}

// ---------- agent: tool cards, approvals, log, settings ----------

const AGENT_TOOLS = ["list_allowed_folders", "list_directory", "read_file", "find_files", "write_file", "edit_file",
  "run_command", "delete_path", "read_skill"];
const keyed = (names, prefix) => Object.fromEntries(names.map((k) => [k, t(prefix + k)]));
const TOOL_LABELS = keyed(AGENT_TOOLS, "tool.");
const STATUS_LABELS = keyed(["running", "waiting", "ok", "error", "denied", "blocked", "stopped"], "status.");

function argSummary(name, args = {}) {
  if (args.command) return args.command;
  if (args.path) return args.path + (args.pattern ? `  (${args.pattern}${args.contains ? ` ∋ "${args.contains}"` : ""})` : "");
  if (args.name) return args.name;
  const s = JSON.stringify(args);
  return s === "{}" ? "" : s.slice(0, 160);
}

function diffEl(diff) {
  const pre = el("pre", { class: "diff" });
  const lines = (diff || t("diff.no_change")).split("\n");
  for (const line of lines) {
    const cls = line.startsWith("+") && !line.startsWith("+++") ? "add"
      : line.startsWith("-") && !line.startsWith("---") ? "del" : line.startsWith("@@") ? "hunk" : "";
    pre.append(el("span", { class: cls }, line || " "));
  }
  // The whole diff is always there (scroll inside the box); this only makes the box taller.
  const added = lines.filter((l) => l.startsWith("+") && !l.startsWith("+++")).length;
  const removed = lines.filter((l) => l.startsWith("-") && !l.startsWith("---")).length;
  const toggle = el("button", { class: "link", type: "button" }, t("diff.bigger"));
  toggle.onclick = () => {
    const tall = pre.classList.toggle("tall");
    toggle.textContent = tall ? t("diff.smaller") : t("diff.bigger");
  };
  return el("div", { class: "diff-wrap" },
    el("div", { class: "diff-meta" }, t("diff.lines", { added: fa(added), removed: fa(removed) }), lines.length > 15 ? toggle : null),
    pre);
}

// Short verbs for one-line steps, and phrases for the folded group summary.
const STEP_VERBS = keyed(AGENT_TOOLS, "verb.");
const GROUP_PHRASES = {
  list_allowed_folders: () => t("group.list_allowed_folders"),
  ...Object.fromEntries(AGENT_TOOLS.filter((k) => k !== "list_allowed_folders").map((k) => [k, (n) => tn(`group.${k}`, n)])),
};
const PROBLEM_LABELS = keyed(["denied", "blocked", "error", "stopped"], "problem.");

function shortPath(p) {
  const parts = String(p).split(/[\\/]+/).filter(Boolean);
  return parts.length > 3 ? "…/" + parts.slice(-2).join("/") : String(p);
}

function stepArgs(name, args = {}) {
  if (args.command) return args.command;
  if (args.path) return shortPath(args.path) + (args.contains ? `  ∋ "${args.contains}"` : args.pattern && args.pattern !== "*" ? `  ${args.pattern}` : "");
  if (args.name) return args.name;
  const s = JSON.stringify(args);
  return s === "{}" ? "" : s.slice(0, 120);
}

// A folded block of consecutive tool steps: one clickable summary line, like Claude Code.
function toolGroup() {
  const steps = [];
  // Points toward the line's end ("›" is mirrored to "‹" in right-to-left text); turns down when open (app.css).
  const chevron = el("span", { class: "chev" }, "›");
  const summary = el("span", { class: "group-summary" });
  const state = el("span", { class: "group-state" });
  const list = el("div", { class: "group-steps" });
  const node = el("div", { class: "tool-group" },
    el("button", { class: "group-head", type: "button", onclick: () => node.classList.toggle("open") },
      summary, state, chevron),
    list);

  const refresh = () => {
    const counts = {}, order = [];
    let problems = 0, running = false, waiting = false;
    for (const s of steps) {
      const key = s.name.startsWith("mcp__") ? "mcp" : s.name;
      if (!(key in counts)) { counts[key] = 0; order.push(key); }
      counts[key]++;
      if (PROBLEM_LABELS[s.status]) problems++;
      if (s.status === "running") running = true;
      if (s.status === "waiting") waiting = true;
    }
    summary.textContent = order.map((k) =>
      k === "mcp" ? tn("group.mcp", counts[k]) : (GROUP_PHRASES[k] || ((n) => `${k} ×${fa(n)}`))(counts[k])).join(t("common.list_sep"));
    node.classList.toggle("has-problem", problems > 0);
    node.classList.toggle("busy", running && !waiting);
    node.classList.toggle("waiting", waiting);
    state.innerHTML = "";
    if (waiting) state.append(el("span", { class: "pill waiting" }, t("status.waiting")));
    else if (running) state.append(el("span", { class: "spinner" }));
    if (problems) state.append(el("span", { class: "pill problem" }, tn("group.problems", problems)));
  };

  return {
    node,
    refresh,
    addStep({ name, args, status }) {
      const step = toolStep({ name, args, status, onChange: () => { refresh(); }, onNeedsAttention: () => node.classList.add("open") });
      steps.push(step.info);
      list.append(step.node);
      refresh();
      return step;
    },
  };
}

function toolStep({ name, args, status, onChange, onNeedsAttention }) {
  const info = { name, status };
  const verb = STEP_VERBS[name] || (name.startsWith("mcp__") ? "MCP · " + name.slice(5).split("__").pop() : name);
  const dot = el("span", { class: `dot ${status}` });
  const flag = el("span", { class: "step-flag" });
  const body = el("div", { class: "step-body" });
  const node = el("div", { class: "tool-step" },
    el("button", { class: "step-head", type: "button", title: (args && (args.path || args.command)) || "",
      onclick: () => node.classList.toggle("open") },
      dot,
      el("span", { class: "step-verb" }, verb),
      el("span", { class: "step-args", dir: "ltr" }, stepArgs(name, args)),
      flag),
    body);
  let current = status;
  const setStatus = (s) => {
    current = info.status = s;
    dot.className = `dot ${s}`;
    flag.textContent = PROBLEM_LABELS[s] || (s === "waiting" ? t("step.waiting") : "");
    flag.className = `step-flag ${s}`;
    onChange();
  };
  return {
    node,
    info,
    askApproval(ev) {
      setStatus("waiting");
      node.classList.add("open");
      onNeedsAttention();
      const p = ev.preview || {};
      const box = el("div", { class: "approval" });
      if (p.kind === "write" || p.kind === "edit") {
        box.append(el("div", {}, p.exists ? t("approve.edit_existing") : t("approve.create")),
          el("div", { class: "path", dir: "ltr" }, p.path), diffEl(p.diff));
      } else if (p.kind === "command") {
        box.append(
          el("div", { class: "danger-text" }, t("approve.command_warn")),
          el("pre", { dir: "ltr" }, p.command),
          el("div", { class: "path", dir: "ltr" }, t("approve.cwd", { cwd: p.cwd })));
      } else if (p.kind === "delete") {
        const isFolder = p.target === "folder";
        box.append(el("div", { class: "danger-text" },
          isFolder ? t("approve.delete_folder") : t("approve.delete_file")),
          el("div", { class: "path", dir: "ltr" }, p.path),
          isFolder ? el("div", {}, tn("approve.folder_files", p.files)) : null);
      } else if (p.kind === "mcp") {
        box.append(el("div", {}, t("approve.mcp", { tool: p.tool, server: p.server })),
          el("pre", { dir: "ltr" }, JSON.stringify(p.args, null, 2)));
      }
      const yes = el("button", { class: "primary" }, t("approve.yes"));
      const no = el("button", {}, t("approve.no"));
      // MCP tools: "always allow" this one tool (saved in settings, can be taken back there).
      const always = p.kind === "mcp"
        ? el("button", { title: t("approve.always_title", { key: p.key }) }, t("approve.always"))
        : null;
      const buttons = [yes, always, no].filter(Boolean);
      const answer = async (approved, alwaysAllow = false) => {
        buttons.forEach((b) => (b.disabled = true));
        try {
          await api(`/agent/approvals/${ev.approval_id}`, { method: "POST", json: { approved, always: alwaysAllow } });
          setStatus(approved ? "running" : "denied");
          box.classList.add("answered");
          box.querySelector(".approval-actions").replaceWith(el("div", { class: "hint" },
            alwaysAllow ? t("approve.done_always", { key: p.key }) : approved ? t("approve.done_yes") : t("approve.done_no")));
        } catch (err) {
          notify(err.message);
          buttons.forEach((b) => (b.disabled = false));
        }
      };
      yes.onclick = () => answer(true);
      no.onclick = () => answer(false);
      if (always) always.onclick = () => answer(true, true);
      box.append(el("div", { class: "approval-actions" }, ...buttons));
      body.append(box);
    },
    setResult(ev) {
      setStatus(ev.status);
      if (ev.preview) body.append(el("pre", { class: "step-result", dir: "auto" }, ev.preview));
      if (ev.status !== "waiting") node.classList.remove("open"); // fold back once answered
    },
    finish() {
      if (current === "running" || current === "waiting") setStatus("stopped");
      body.querySelectorAll(".approval button").forEach((b) => (b.disabled = true));
    },
  };
}

// Shown when the agent tried a folder that isn't allowed: one click adds it to the settings.
// Only the user can press this; the model can never widen its own access.
function grantBar(folder) {
  const btn = el("button", { class: "primary" }, t("grant.btn"));
  const bar = el("div", { class: "grant-bar" },
    el("span", {}, t("grant.text")),
    el("code", { dir: "ltr" }, folder),
    btn);
  btn.onclick = async () => {
    btn.disabled = true;
    try {
      const s = await api("/agent/settings");
      await api("/agent/settings", { method: "PUT", json: { allowed_folders: [...s.allowed_folders, folder] } });
      bar.replaceChildren(el("span", {}, t("grant.added")), el("code", { dir: "ltr" }, folder),
        el("span", { class: "hint" }, t("grant.continue")));
      window.dispatchEvent(new Event("agent-settings-changed"));
    } catch (err) {
      notify(err.message);
      btn.disabled = false;
    }
  };
  return bar;
}

async function showAgentLog(chatId) {
  const dlg = $("#log-dialog");
  const box = $("#log-entries");
  box.innerHTML = '<span class="spinner"></span>';
  dlg.showModal();
  try {
    const rows = await api(`/chats/${chatId}/agent-log`);
    box.innerHTML = "";
    if (!rows.length) { box.append(el("div", { class: "hint" }, t("log.empty"))); return; }
    for (const r of rows) {
      box.append(el("details", { class: "log-row" },
        el("summary", {},
          el("span", { class: "log-time" }, fmtDate(r.created_at)),
          el("span", { class: "tool-name" }, TOOL_LABELS[r.tool] || r.tool),
          el("span", { class: "tool-args", dir: "ltr" }, argSummary(r.tool, r.args)),
          el("span", { class: `tool-status ${r.status}` }, STATUS_LABELS[r.status] || r.status),
          r.approval !== "auto" ? el("span", { class: "hint" }, r.approval === "approved" ? t("log.approved") : t("log.denied")) : null),
        el("pre", { dir: "auto" }, JSON.stringify(r.args, null, 2) + "\n\n" + (r.result || ""))));
    }
  } catch (err) {
    box.textContent = err.message;
  }
}
$("#log-close").addEventListener("click", () => $("#log-dialog").close());

async function openAgentSettings() {
  const dlg = $("#settings-dialog");
  $("#settings-error").hidden = true;
  try {
    const s = await api("/agent/settings");
    $("#set-folders").value = s.allowed_folders.join("\n");
    $("#set-skills").value = s.skill_folders.join("\n");
    $("#set-mcp").value = Object.keys(s.mcp_servers).length
      ? JSON.stringify({ mcpServers: s.mcp_servers }, null, 2) : "";
    renderSkills(s.skills);
    renderAlways(s.mcp_always_allow || []);
    $("#set-ext-id").value = (await api("/settings/extension")).paired || "";
  } catch (err) {
    notify(err.message);
    return;
  }
  renderSettingsStates();
  dlg.showModal();
}

// One short state per row of the agent settings (DECISIONS #96), kept current while typing.
function renderSettingsStates() {
  const lines = (id) => $(id).value.split("\n").map((x) => x.trim()).filter(Boolean).length;
  const count = (n, key) => (n ? t(key, { n: fa(n) }) : t("settings.state_none"));
  const put = (id, text, ok) => { const e = $(id); e.textContent = text; e.classList.toggle("ok", ok); };
  const nf = lines("#set-folders");
  put("#set-folders-state", count(nf, "settings.n_folders"), nf > 0);
  const ns = $("#set-skill-list").querySelectorAll("li:not(.hint)").length;
  put("#set-skills-state", count(ns, "settings.n_skills"), ns > 0);
  let nm = 0;
  try { const j = JSON.parse($("#set-mcp").value || "{}"); nm = Object.keys(j.mcpServers || j).length; } catch {}
  put("#set-mcp-state", count(nm, "settings.n_servers"), nm > 0);
  const na = $("#set-always").querySelectorAll("li:not(.hint)").length;
  put("#set-always-state", count(na, "settings.n_tools"), false);
  const paired = !!$("#set-ext-id").value.trim();
  put("#set-ext-state", t(paired ? "settings.ext_on" : "settings.ext_off"), paired);
}
for (const id of ["#set-folders", "#set-skills", "#set-mcp", "#set-ext-id"]) $(id).addEventListener("input", renderSettingsStates);

function renderAlways(keys) {
  const ul = $("#set-always");
  ul.innerHTML = "";
  if (!keys.length) ul.append(el("li", { class: "hint" }, t("settings.always_none")));
  for (const k of keys) {
    ul.append(el("li", {}, el("span", { dir: "ltr" }, k), " ",
      el("button", { class: "link", title: t("settings.revoke"), onclick: async () => {
        const s = await api("/agent/settings", { method: "PUT", json: { mcp_always_allow: keys.filter((x) => x !== k) } });
        renderAlways(s.mcp_always_allow);
        renderSettingsStates();
      } }, "×")));
  }
}

$("#set-ext-save").addEventListener("click", async () => {
  try {
    const s = await api("/settings/extension", { method: "PUT", json: { id: $("#set-ext-id").value.trim() || null } });
    $("#set-ext-id").value = s.paired || "";
    checkExtensionPending();
    notify(s.paired ? t("settings.ext_saved") : t("settings.ext_removed"));
  } catch (err) {
    notify(err.message);
  }
});

// An extension that isn't paired yet tried to connect: offer a one-click "accept".
async function checkExtensionPending() {
  const bar = $("#ext-pending");
  let st;
  try { st = await api("/settings/extension"); } catch { return; }
  bar.hidden = !st.pending;
  if (!st.pending) return;
  bar.replaceChildren(
    el("div", {}, t("ext.pending_title")),
    el("code", { dir: "ltr" }, st.pending),
    el("div", { class: "hint" }, t("ext.pending_hint")),
    el("div", { class: "row" },
      el("button", { class: "primary", onclick: async () => {
        await api("/settings/extension", { method: "PUT", json: { id: st.pending } });
        bar.hidden = true;
        notify(t("ext.accepted"));
      } }, t("ext.accept")),
      el("button", { onclick: () => { bar.hidden = true; } }, t("ext.decline"))));
}
setInterval(checkExtensionPending, 10000);

function renderSkills(skills) {
  const ul = $("#set-skill-list");
  ul.innerHTML = "";
  if (!skills.length) ul.append(el("li", { class: "hint" }, t("settings.no_skills")));
  for (const s of skills) ul.append(el("li", {}, el("strong", { dir: "ltr" }, s.name), " — ", s.description));
}

$("#btn-settings").addEventListener("click", openAgentSettings);

// ---------- backups ----------

function fmtSize(n) {
  return n < 1024 * 1024 ? `${fa(Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function renderBackups(info) {
  $("#backup-folder").value = info.default ? "" : info.folder;
  $("#backup-folder").placeholder = info.default ? info.folder
    : I18N.platform === "darwin" ? "/Users/me/Backups/ConvoHub" : "D:\\Backups\\ConvoHub";
  const ul = $("#backup-list");
  ul.innerHTML = "";
  if (!info.items.length) ul.append(el("li", { class: "hint" }, t("backup.none")));
  for (const b of info.items) {
    ul.append(el("li", {},
      // backup names use local time (unlike the database's UTC timestamps)
      el("span", {}, new Date(b.created.replace(" ", "T")).toLocaleString(I18N.locale, { dateStyle: "medium", timeStyle: "short" })),
      el("span", { class: "hint" }, b.auto ? t("backup.auto") : t("backup.manual")),
      el("span", { class: "hint" }, fmtSize(b.size)),
      el("a", { href: `/api/backups/${encodeURIComponent(b.name)}`, download: b.name }, t("backup.download"))));
  }
}

async function openBackups() {
  $("#backup-msg").textContent = "";
  try {
    renderBackups(await api("/backups"));
  } catch (err) {
    notify(err.message);
    return;
  }
  $("#backup-dialog").showModal();
}

$("#btn-backup").addEventListener("click", openBackups);

// ---------- shutting down ----------
$("#btn-quit").addEventListener("click", async () => {
  if (!(await askConfirm(t("quit.confirm"), t("quit.ok"), true))) return;
  stopStreaming();
  try {
    await api("/shutdown", { method: "POST" });
  } catch (err) {
    notify(err.message);
    return;
  }
  $("#app").replaceChildren(el("div", { class: "welcome" },
    el("h2", {}, t("quit.title")),
    el("p", {}, t("quit.text"))));
});
$("#backup-close").addEventListener("click", () => $("#backup-dialog").close());
$("#backup-now").addEventListener("click", async () => {
  const btn = $("#backup-now");
  btn.disabled = true;
  $("#backup-msg").textContent = t("backup.running");
  try {
    const res = await api("/backups", { method: "POST" });
    renderBackups(res);
    $("#backup-msg").textContent = tn("backup.saved", res.created.conversations, { path: res.created.path });
  } catch (err) {
    $("#backup-msg").textContent = "⚠ " + err.message;
  } finally {
    btn.disabled = false;
  }
});
$("#backup-folder-save").addEventListener("click", async () => {
  try {
    renderBackups(await api("/backups/folder", { method: "PUT", json: { folder: $("#backup-folder").value.trim() } }));
    $("#backup-msg").textContent = t("backup.folder_saved");
  } catch (err) {
    $("#backup-msg").textContent = "⚠ " + err.message;
  }
});
window.addEventListener("agent-settings-changed", () => state.refreshAgentWarn?.());
$("#settings-cancel").addEventListener("click", () => $("#settings-dialog").close());
$("#settings-save").addEventListener("click", async () => {
  const errBox = $("#settings-error");
  errBox.hidden = true;
  const lines = (s) => s.split("\n").map((x) => x.trim()).filter(Boolean);
  let mcp = {};
  const raw = $("#set-mcp").value.trim();
  if (raw) {
    try { mcp = JSON.parse(raw); } catch (e) {
      errBox.textContent = t("settings.bad_mcp_json", { error: e.message });
      errBox.hidden = false;
      return;
    }
  }
  try {
    const s = await api("/agent/settings", {
      method: "PUT",
      json: { allowed_folders: lines($("#set-folders").value), skill_folders: lines($("#set-skills").value), mcp_servers: mcp },
    });
    renderSkills(s.skills);
    $("#settings-dialog").close();
    window.dispatchEvent(new Event("agent-settings-changed"));
  } catch (err) {
    errBox.textContent = err.message;
    errBox.hidden = false;
  }
});

function stopStreaming() {
  if (state.streaming) state.streaming.abort();
}

// ---------- import dialog ----------

const importDlg = $("#import-dialog");
let importTab = "paste";

function setImportTab(tab) {
  importTab = tab;
  for (const b of importDlg.querySelectorAll(".tab")) b.classList.toggle("active", b.dataset.tab === tab);
  for (const s of importDlg.querySelectorAll("[data-pane]")) s.hidden = s.dataset.pane !== tab;
  $("#meta-row").hidden = tab === "link";
  $("#import-error").hidden = true;
}

for (const b of importDlg.querySelectorAll(".tab")) b.addEventListener("click", () => setImportTab(b.dataset.tab));

$("#btn-import").addEventListener("click", () => {
  $("#paste-text").value = "";
  $("#paste-info").textContent = "";
  $("#file-input").value = "";
  $("#link-url").value = "";
  $("#import-title").value = "";
  $("#import-source").value = "";
  setImportTab("paste");
  importDlg.showModal();
});
$("#import-cancel").addEventListener("click", () => importDlg.close());

let previewTimer;
$("#paste-text").addEventListener("input", () => {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(async () => {
    const text = $("#paste-text").value;
    if (!text.trim()) { $("#paste-info").textContent = ""; return; }
    try {
      const p = await api("/import/preview", { method: "POST", json: { text } });
      $("#paste-info").textContent =
        t("import.preview", { chars: fa(p.chars), tokens: fa(p.tokens), source: SOURCE_NAMES[p.source] || p.source });
      $("#import-title").placeholder = p.title;
    } catch {}
  }, 300);
});

$("#import-submit").addEventListener("click", async () => {
  const btn = $("#import-submit");
  const errBox = $("#import-error");
  errBox.hidden = true;
  btn.disabled = true;
  const label = btn.textContent;
  btn.replaceChildren(el("span", { class: "spinner" }), " " + (importTab === "link" ? t("import.reading_page") : t("import.importing")));
  try {
    let res;
    const title = $("#import-title").value.trim() || null;
    const source = $("#import-source").value || null;
    if (importTab === "paste") {
      const text = $("#paste-text").value;
      if (!text.trim()) throw new Error(t("import.no_text"));
      res = await api("/import/paste", { method: "POST", json: { text, title, source } });
    } else if (importTab === "file") {
      const f = $("#file-input").files[0];
      if (!f) throw new Error(t("import.no_file"));
      const fd = new FormData();
      fd.append("file", f);
      if (source) fd.append("source", source);
      res = await api("/import/file", { method: "POST", body: fd });
      if (title && res.ids.length === 1) {
        await api(`/conversations/${res.ids[0]}`, { method: "PATCH", json: { title } });
      }
    } else {
      const url = $("#link-url").value.trim();
      if (!url) throw new Error(t("import.no_link"));
      res = await api("/import/link", { method: "POST", json: { url } });
    }
    importDlg.close();
    await refreshList();
    if (res.ids.length === 1) openConversation(res.ids[0]);
    else notify(tn("import.done_many", res.ids.length));
  } catch (err) {
    errBox.textContent = err.message;
    errBox.hidden = false;
  } finally {
    btn.disabled = false;
    btn.textContent = label;
  }
});

// ---------- startup ----------

$("#btn-new-chat").addEventListener("click", () => newChat().catch(showFatal));

// ---------- theme and narrow-window menu ----------

// auto follows the system; the rail button cycles auto -> dark -> light (icon only, the tooltip names it).
const THEME_ICONS = { auto: "auto", dark: "moon", light: "sun" };
function applyTheme(name) {
  if (!THEME_ICONS[name]) name = "auto";
  if (name === "light" || name === "dark") document.documentElement.dataset.theme = name;
  else delete document.documentElement.dataset.theme;
  const btn = $("#btn-theme");
  const label = t("theme.now", { name: t(`theme.${name}`) });
  btn.replaceChildren(icon(THEME_ICONS[name]));
  btn.title = label;
  btn.setAttribute("aria-label", label);
  for (const r of document.querySelectorAll('input[name="pref-theme"]')) r.checked = r.value === name;
  syncTitleBar();
}
// ConvoHub's own window (Windows, window.py): its title bar follows the app's theme.
function syncTitleBar() {
  const api = window.pywebview?.api;
  if (!api?.set_theme) return;
  const css = getComputedStyle(document.documentElement);
  const theme = document.documentElement.dataset.theme;
  const dark = theme ? theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  api.set_theme(dark, css.getPropertyValue("--rail").trim(), css.getPropertyValue("--text").trim()).catch(() => {});
}
window.addEventListener("pywebviewready", syncTitleBar);
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", syncTitleBar);
function setTheme(name) {
  store.set("theme", name);
  applyTheme(name);
}
$("#btn-theme").addEventListener("click", () => {
  const order = ["auto", "dark", "light"];
  setTheme(order[(order.indexOf(store.get("theme", "auto")) + 1) % order.length]);
});
for (const r of document.querySelectorAll('input[name="pref-theme"]')) {
  r.addEventListener("change", () => { if (r.checked) setTheme(r.value); });
}
applyTheme(store.get("theme", "auto"));

// Narrow windows: the rail and the panel are a drawer.
const narrow = () => matchMedia("(max-width: 820px)").matches;
function closeNav() { $("#app").classList.remove("nav-open"); }
function openNav() { if (narrow()) $("#app").classList.add("nav-open"); }
$("#btn-menu").addEventListener("click", () => $("#app").classList.add("nav-open"));
$("#scrim").addEventListener("click", closeNav);

// "Chats" on the rail: the lists (opens the drawer on a narrow window).
$("#btn-chats").addEventListener("click", () => {
  openNav();
  ($("#lists li.active") || $("#lists li") || $("#search")).focus();
});

// Ctrl+K (⌘K on a Mac) jumps to the search box; Esc closes the drawer.
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.code === "KeyK" || e.key.toLowerCase() === "k")) {
    if (document.querySelector("dialog[open]")) return;
    e.preventDefault();
    openNav();
    $("#search").focus();
    $("#search").select();
  } else if (e.key === "Escape" && $("#app").classList.contains("nav-open") && !document.querySelector("dialog[open]")) {
    closeNav();
  }
});

// The rail shows which part is open: a dialog's button while it's open, else "Chats".
const RAIL_DIALOGS = { "memory-dialog": "btn-memory", "notes-dialog": "btn-notes", "connect-dialog": "btn-connect",
  "settings-dialog": "btn-settings", "prefs-dialog": "btn-prefs" };
const railObserver = new MutationObserver(() => {
  let any = false;
  for (const [dlg, btn] of Object.entries(RAIL_DIALOGS)) {
    const open = document.getElementById(dlg).open;
    document.getElementById(btn).classList.toggle("on", open);
    any ||= open;
  }
  $("#btn-chats").classList.toggle("on", !any);
});
for (const dlg of Object.keys(RAIL_DIALOGS)) railObserver.observe(document.getElementById(dlg), { attributes: true, attributeFilter: ["open"] });

// ---------- settings: language, theme, OpenRouter key, backups, start with the computer ----------

function renderPrefsKey() {
  const st = state.keyInfo || { set: !!state.keySet };
  const box = $("#prefs-key-state");
  box.textContent = !st.set ? t("key.none") : st.source === "env" ? t("prefs.key_env", { hint: st.hint }) : t("key.saved_hint", { hint: st.hint });
  box.classList.toggle("warn-text", !st.set);
}

async function openPrefs() {
  closeNav();
  $("#prefs-msg").textContent = "";
  applyTheme(store.get("theme", "auto"));
  renderPrefsKey();
  $("#prefs-dialog").showModal();
  refreshKeyState().then(renderPrefsKey).catch(() => {});
  try {
    const ls = await api("/settings/login-start");
    $("#prefs-login-row").hidden = !ls.supported;
    $("#prefs-login").checked = ls.enabled;
  } catch {}
  try {
    renderOpenIn(await api("/settings/window"));
  } catch {}
}
function renderOpenIn(w) {
  $("#prefs-window-row").hidden = !w.available;
  for (const r of document.querySelectorAll('input[name="pref-open"]')) r.checked = r.value === w.mode;
}
for (const r of document.querySelectorAll('input[name="pref-open"]')) {
  r.addEventListener("change", async () => {
    if (!r.checked) return;
    const msg = $("#prefs-msg");
    msg.classList.remove("error");
    try {
      renderOpenIn(await api("/settings/window", { method: "PUT", json: { mode: r.value } }));
      msg.textContent = t("prefs.open_in_saved");
    } catch (err) {
      msg.textContent = err.message;
      msg.classList.add("error");
      api("/settings/window").then(renderOpenIn).catch(() => {});
    }
  });
}
$("#btn-prefs").addEventListener("click", openPrefs);
$("#prefs-close").addEventListener("click", () => $("#prefs-dialog").close());
$("#prefs-login").addEventListener("change", async (e) => {
  const msg = $("#prefs-msg");
  msg.classList.remove("error");
  try {
    const r = await api("/settings/login-start", { method: "PUT", json: { enabled: e.target.checked } });
    e.target.checked = r.enabled;
    $("#login-start").checked = r.enabled; // the same switch in "Connect → Gemini"
    msg.textContent = t(r.enabled ? "rfixed.login_on" : "rfixed.login_off");
  } catch (err) {
    e.target.checked = !e.target.checked;
    msg.textContent = err.message;
    msg.classList.add("error");
  }
});

// ---------- OpenRouter key (asked in the UI on first run) ----------

async function refreshKeyState() {
  const st = await api("/settings/key");
  state.keySet = st.set;
  state.keyInfo = st;
  $("#key-warning").hidden = st.set;
  $("#prefs-badge").hidden = st.set;
  if ($("#prefs-dialog").open) renderPrefsKey();
  return st;
}

async function openKeyDialog() {
  closeNav();
  const st = await refreshKeyState().catch(() => ({ set: false }));
  $("#key-input").value = "";
  $("#key-error").hidden = true;
  $("#key-state").textContent = !st.set ? t("key.none")
    : st.source === "env" ? t("key.from_env", { hint: st.hint })
    : t("key.saved_hint", { hint: st.hint });
  $("#key-remove").hidden = st.source !== "saved";
  $("#key-dialog").showModal();
  $("#key-input").focus();
}

$("#key-save").addEventListener("click", async () => {
  const btn = $("#key-save");
  const key = $("#key-input").value.trim();
  if (!key) { $("#key-input").focus(); return; }
  btn.disabled = true;
  btn.replaceChildren(el("span", { class: "spinner" }), " " + t("key.checking"));
  try {
    const res = await api("/settings/key", { method: "PUT", json: { key } });
    $("#key-input").value = "";
    $("#key-dialog").close();
    await refreshKeyState();
    state.models = [];
    loadModels();
    notify(res.warning ? t("key.saved_warning", { warning: res.warning }) : t("key.saved_ok", { hint: res.hint }));
    if (!state.current) showWelcome();
  } catch (err) {
    $("#key-error").textContent = err.message;
    $("#key-error").hidden = false;
  } finally {
    btn.disabled = false;
    btn.textContent = t("key.save");
  }
});
$("#key-remove").addEventListener("click", async () => {
  if (!(await askConfirm(t("key.remove_confirm"), t("common.delete_ok"), true))) return;
  await api("/settings/key", { method: "DELETE" });
  $("#key-dialog").close();
  await refreshKeyState();
  if (!state.current) showWelcome();
});
$("#key-close").addEventListener("click", () => $("#key-dialog").close());
$("#btn-key").addEventListener("click", openKeyDialog);
$("#key-warning").addEventListener("click", openKeyDialog);

// ---------- connect: extension guide + MCP commands with this machine's paths ----------

async function openConnect(tab = "ext") {
  closeNav();
  let info, pairing;
  try {
    [info, pairing] = await Promise.all([api("/integrations"), api("/settings/extension")]);
  } catch (err) {
    notify(err.message);
    return;
  }
  $("#ext-dir").textContent = info.extension_dir;
  $("#ext-open").disabled = !info.extension_dir_exists;
  $("#ext-state").textContent = pairing.paired
    ? t("connect.ext_paired", { id: pairing.paired })
    : t("connect.ext_none");
  // the install steps matter until an extension is connected; after that they fold away (DECISIONS #96)
  $("#ext-status").classList.toggle("ok", !!pairing.paired);
  $("#ext-steps").open = !pairing.paired;
  $("#mcp-claude").textContent = info.claude_code;
  $("#mcp-hermes").textContent = info.hermes;
  $("#mcp-opencode").textContent = info.opencode;
  $("#mcp-cline").textContent = info.cline;
  setConnectTab(typeof tab === "string" ? tab : "ext");
  $("#connect-dialog").showModal();
}

function setConnectTab(tab) {
  for (const b of document.querySelectorAll("[data-ctab]")) b.classList.toggle("active", b.dataset.ctab === tab);
  for (const s of document.querySelectorAll("[data-cpane]")) s.hidden = s.dataset.cpane !== tab;
  clearInterval(state.remoteTimer);
  if (tab === "remote") { refreshRemote(); loadFixed(); loadRemoteFiles(); loadAgents(); }
}

// Rows that open in place (Gemini pane, other tools, agent settings; DECISIONS #95, #96): a closed part slides shut and can't be tabbed into.
function setReveal(box, open) {
  box.classList.toggle("open", open);
  box.inert = !open;
}
for (const box of document.querySelectorAll(".rreveal")) setReveal(box, box.classList.contains("open"));
for (const head of document.querySelectorAll(".rrow-head")) {
  head.addEventListener("click", () => {
    const row = head.closest(".rrow");
    const open = !row.classList.contains("open");
    row.classList.toggle("open", open);
    head.setAttribute("aria-expanded", open);
    setReveal(row.querySelector(".rreveal"), open);
  });
}
$("#rhow-btn").addEventListener("click", (e) => {
  const open = !$("#rhow").classList.contains("open");
  setReveal($("#rhow"), open);
  e.currentTarget.setAttribute("aria-expanded", open);
});

// Optional: what Gemini may do on this computer through the online address (each part off by default).
const rfiles = { data: null };

function fmtTime(sec) {
  return new Date(sec * 1000).toLocaleTimeString(I18N.locale, { hour: "2-digit", minute: "2-digit" });
}

function renderRemoteFiles(f) {
  rfiles.data = f;
  $("#rfiles-enabled").checked = f.enabled;
  $("#rfiles-changes").checked = f.changes;
  $("#rfiles-commands").checked = f.commands;
  $("#rfiles-notes").checked = f.notes;
  $("#rfiles-folders").value = f.folders.join("\n");
  for (const r of document.querySelectorAll('input[name="rfiles-scope"]')) r.checked = r.value === f.scope;
  $("#rfiles-folders").disabled = f.scope === "computer";
  $("#rfiles-protected").textContent = [...f.protected, "", ...f.protected_write.map((p) => `${p}  (${t("rfiles.readonly_tag")})`)].join("\n");
  const fileWhat = [f.enabled && t("rfiles.what_read"), f.changes && t("rfiles.what_changes"), f.commands && t("rfiles.what_commands")].filter(Boolean);
  const what = [...fileWhat, f.notes && t("rfiles.what_notes")].filter(Boolean);
  const where = f.scope === "computer" ? t("rfiles.where_computer") : t("rfiles.where_folders", { n: fa(f.folders.length) });
  const usable = (fileWhat.length && (f.scope === "computer" || f.folders.length)) || f.notes;
  $("#rfiles-state").textContent = usable ? t("rfiles.state", { what: what.join(I18N.lang === "fa" ? "، " : ", "), where }) : t("rfiles.off");
  $("#rstep-files").classList.toggle("done", !!usable);
  renderAuto(f.auto);
}

function renderAuto(a) {
  $("#rauto-mode").value = !a.on ? "off" : a.session ? "session" : "1h";
  const st = $("#rauto-state");
  st.textContent = !a.on ? t("rauto.off") : a.session ? t("rauto.session") : t("rauto.until", { time: fmtTime(a.until) });
  st.classList.toggle("warn-text", a.on);
  const sum = $("#rauto-summary");
  sum.textContent = t(a.on ? "rauto.sum_on" : "rauto.sum_off");
  sum.classList.toggle("ok", !a.on);
  sum.classList.toggle("warn", a.on);
}

async function loadRemoteFiles() {
  $("#rfiles-msg").textContent = "";
  try { renderRemoteFiles(await api("/remote/files")); } catch {}
  refreshGeminiRequests();
}

for (const r of document.querySelectorAll('input[name="rfiles-scope"]')) {
  r.addEventListener("change", () => { $("#rfiles-folders").disabled = r.value === "computer" && r.checked; });
}

// Every switch and choice saves at once; typed folders save when the field is left (the button shows meanwhile).
for (const inp of document.querySelectorAll('#rstep-files input[type="checkbox"], input[name="rfiles-scope"]')) {
  inp.addEventListener("change", () => $("#rfiles-save").click());
}
$("#rfiles-folders").addEventListener("input", (e) => {
  $("#rfiles-save").hidden = e.target.value === (rfiles.data?.folders || []).join("\n");
});
$("#rfiles-folders").addEventListener("change", () => $("#rfiles-save").click());

$("#rfiles-save").addEventListener("click", async () => {
  const folders = $("#rfiles-folders").value.split("\n").map((x) => x.trim()).filter(Boolean);
  const scope = document.querySelector('input[name="rfiles-scope"]:checked')?.value || "folders";
  const body = { folders, scope, enabled: $("#rfiles-enabled").checked, changes: $("#rfiles-changes").checked,
    commands: $("#rfiles-commands").checked, notes: $("#rfiles-notes").checked };
  const msg = $("#rfiles-msg");
  msg.classList.remove("error");
  const anything = body.enabled || body.changes || body.commands;
  if (anything && scope === "folders" && !folders.length) { msg.textContent = t("rfiles.no_folders"); msg.classList.add("error"); return; }
  if (anything && scope === "computer" && rfiles.data?.scope !== "computer"
      && !(await askConfirm(t("rfiles.computer_confirm"), t("common.ok")))) {
    if (rfiles.data) renderRemoteFiles(rfiles.data);  // back to what is saved
    return;
  }
  try {
    renderRemoteFiles(await api("/remote/files", { method: "PUT", json: body }));
    $("#rfiles-save").hidden = true;
    msg.textContent = t("rfiles.saved");
    clearTimeout(rfiles.msgTimer);
    rfiles.msgTimer = setTimeout(() => { if (msg.textContent === t("rfiles.saved")) msg.textContent = ""; }, 2500);
  } catch (err) {
    msg.textContent = err.message;
    msg.classList.add("error");
  }
});

$("#rauto-mode").addEventListener("change", async (e) => {
  const mode = e.target.value;
  if (mode !== "off" && !(await askConfirm(t("rauto.confirm"), t("rauto.confirm_ok"), true))) {
    e.target.value = "off";
    return;
  }
  try { renderAuto(await api("/remote/auto", { method: "PUT", json: { mode } })); } catch (err) { notify(err.message); }
});

// ---------- Gemini's requests: an approval card on every page, plus its running programs ----------

const greq = { shown: new Set(), timer: null, baseTitle: document.title };

function geminiRequestCard(r) {
  const p = r.preview || {};
  const body = el("div", { class: "greq-body" });
  if (r.kind === "write" || r.kind === "edit") {
    body.append(el("code", { dir: "ltr" }, p.path), p.exists === false ? el("span", { class: "hint" }, " · " + t("greq.new_file")) : "");
    body.append(diffEl(p.diff));
  } else if (r.kind === "mkdir") {
    body.append(el("code", { dir: "ltr" }, p.path), p.exists ? el("span", { class: "hint" }, " · " + t("greq.folder_exists")) : "");
  } else if (r.kind === "note") {
    body.append(el("b", { dir: "auto" }, p.title || ""), el("div", { class: "greq-note", dir: "auto" }, p.text || ""));
  } else if (r.kind === "agent") {
    body.append(el("b", { dir: "auto" }, `${p.agent}: ${p.title || ""}`),
      el("div", { class: "greq-note", dir: "auto" }, p.task || ""),
      el("div", { class: "hint" }, t("greq.in", { cwd: p.cwd || "" })),
      p.model ? el("div", { class: "hint" }, t("greq.model", { model: p.model })) : "",
      el("pre", { class: "greq-cmd", dir: "ltr" }, p.command || ""),
      el("div", { class: "hint warn-text" }, t("greq.agent_warn")));
  } else {
    body.append(el("pre", { class: "greq-cmd", dir: "ltr" }, p.command || r.title),
      el("div", { class: "hint" }, t("greq.in", { cwd: p.cwd || "" })),
      el("div", { class: "hint warn-text" }, t("greq.cmd_warn")));
  }
  const act = async (approve, btns) => {
    btns.forEach((b) => (b.disabled = true));
    try { await api(`/remote/requests/${r.id}`, { method: "POST", json: { approve } }); } catch (err) { notify(err.message); }
    refreshGeminiRequests();
  };
  const allow = el("button", { class: "primary", type: "button" }, t("greq.allow"));
  const deny = el("button", { type: "button" }, t("greq.deny"));
  allow.onclick = () => act(true, [allow, deny]);
  deny.onclick = () => act(false, [allow, deny]);
  return el("div", { class: "greq-card" },
    el("div", { class: "greq-head" }, el("b", {}, t("greq.title")), " ", t(`greq.kind.${r.kind}`)),
    body, el("div", { class: "greq-actions" }, allow, deny));
}

function renderProcesses(list) {
  const box = $("#rprocs-box");
  if (!box) return;
  box.hidden = !list.length;
  $("#rprocs").replaceChildren(...list.map((p) => {
    const stop = el("button", { type: "button", disabled: !p.running }, t("rprocs.stop"));
    stop.onclick = async () => {
      try { renderProcesses((await api(`/remote/processes/${p.id}/stop`, { method: "POST" })).processes); } catch (err) { notify(err.message); }
    };
    return el("li", {}, el("code", { dir: "ltr" }, p.command), " ",
      el("span", { class: "hint" }, p.running ? t("rprocs.running") : t("rprocs.exited")), " ", p.running ? stop : null);
  }));
}

// ---------- agents Gemini can hand a task to (DECISIONS #91) ----------

const agentsUi = { presets: {}, detected: [], geminiFolders: [], rows: 0 };

// ---------- choosing a folder with the system's own dialog (folder_picker.py, DECISIONS #94) ----------

let folderPickerOn = true; // false once the server said this system has no dialog

async function pickFolder({ title = "", start = "" } = {}) {
  try {
    const r = await api("/pick-folder", { method: "POST", json: { title, start } });
    if (r.supported === false) { folderPickerOn = false; notify(t("folder.pick_unsupported")); }
    return r.path || null;
  } catch (err) {
    notify(err.message);
    return null;
  }
}

// A "Choose…" button for a folder field. For an input it replaces the value; for a textarea (one folder a line)
// it adds a line. onPick runs after, e.g. to save.
function folderPickButton(field, { title = "", onPick = null, compact = false } = {}) {
  const b = el("button", { type: "button", class: "folder-pick" + (compact ? " compact" : ""), title: t("folder.pick_tip"), "aria-label": t("folder.pick_tip") },
    "📁", compact ? null : el("span", { "data-i18n": "folder.pick" }, t("folder.pick")));
  b.onclick = async () => {
    if (field.disabled) return;
    if (!folderPickerOn) return notify(t("folder.pick_unsupported"));
    b.disabled = true;
    b.classList.add("waiting"); // the dialog can take a few seconds to appear (browser: through PowerShell)
    const lines = field.tagName === "TEXTAREA" ? field.value.split("\n").map((x) => x.trim()).filter(Boolean) : [];
    const path = await pickFolder({ title, start: field.tagName === "TEXTAREA" ? lines[lines.length - 1] || "" : field.value.trim() });
    b.disabled = false;
    b.classList.remove("waiting");
    if (!path) return;
    if (field.tagName === "TEXTAREA") {
      if (!lines.some((x) => x.toLowerCase() === path.toLowerCase())) lines.push(path);
      field.value = lines.join("\n");
    } else {
      field.value = path;
    }
    field.dispatchEvent(new Event("input", { bubbles: true }));
    if (onPick) onPick(path);
  };
  return b;
}

// The program a command runs, as a plain name ("opencode" for `opencode run {task}` and for
// `& "E:\tools\opencode.exe" run {task}`), like delegate.program on the server.
function agentProgram(command) {
  let s = (command || "").trim().replace(/^&\s*/, "");
  const q = s[0];
  const first = q === '"' || q === "'" ? s.slice(1).split(q)[0] : s.split(/\s+/)[0];
  return first.split(/[\\/]/).pop().toLowerCase().replace(/\.(exe|cmd|bat|ps1)$/, "");
}

function agentRow(a, { custom = false } = {}) {
  const name = el("input", { type: "text", class: "agent-name", value: a.name || "", "aria-label": t("agents.name"), placeholder: t("agents.name"), dir: "auto" });
  const command = el("input", { type: "text", class: "agent-command mono", value: a.command || "", "aria-label": t("agents.command"), placeholder: "my-agent --prompt {task}", dir: "ltr", spellcheck: "false" });
  const folders = el("datalist", { id: `agent-folders-${agentsUi.rows + 1}` },
    ...agentsUi.geminiFolders.map((f) => el("option", { value: f })));
  const folder = el("input", { type: "text", class: "agent-folder mono", value: a.folder || "", list: folders.id, "aria-label": t("agents.folder"), placeholder: t("agents.folder"), dir: "auto", spellcheck: "false", autocomplete: "off" });
  const folderBox = el("div", { class: "folder-field agent-folder-box" }, folder, folders,
    folderPickButton(folder, { title: t("agents.folder_pick_title", { name: a.name || "" }), onPick: saveAgents, compact: true }));
  const listId = `agent-models-${++agentsUi.rows}`;
  const models = el("datalist", { id: listId });
  const model = el("input", { type: "text", class: "agent-model mono", value: a.model || "", list: listId, "aria-label": t("agents.model"), placeholder: t("agents.model"), dir: "auto", spellcheck: "false", autocomplete: "off" });
  const remove = el("button", { type: "button", class: "agent-remove", title: t("agents.remove"), "aria-label": t("agents.remove") }, "×");
  // The command is set by ConvoHub for the agents it knows; only your own agents need it, so it's tucked away.
  const known = Object.values(agentsUi.presets).some((p) => agentProgram(p.command) === agentProgram(a.command));
  const adv = el("details", { class: "agent-adv", open: custom || !known },
    el("summary", {}, t("agents.advanced")), command,
    el("div", { class: "hint" }, t("agents.command_hint")));
  const row = el("div", { class: "agent-row" }, name, model, models, folderBox, remove, adv);
  remove.onclick = () => { row.remove(); saveAgents(); };
  // Suggestions for the model field come from the agent itself (opencode lists its models; claude has aliases),
  // fetched when the row appears and again after the command changes (the server keeps opencode's list a while).
  let loadedFor = null;
  const loadModels = async () => {
    const cmd = command.value.trim();
    if (!cmd || cmd === loadedFor) return;
    loadedFor = cmd;
    try {
      const s = await api("/agents/models", { method: "POST", json: { command: cmd } });
      models.replaceChildren(...(s.models || []).map((m) => el("option", { value: m })));
      model.placeholder = s.flag || cmd.includes("{model}")
        ? (s.example ? t("agents.model_eg", { eg: s.example }) : t("agents.model"))
        : t("agents.model_custom");
    } catch { loadedFor = null; }
  };
  model.addEventListener("focus", loadModels);
  command.addEventListener("change", loadModels);
  loadModels();
  return row;
}

function agentRows() {
  return [...document.querySelectorAll("#agents-list .agent-row")];
}

// The agents found on this computer: one click adds one. Already added ones show a check mark.
function renderDetected() {
  const added = new Set(agentRows().map((r) => agentProgram(r.querySelector(".agent-command").value)));
  const found = agentsUi.detected.filter((d) => d.found);
  const missing = agentsUi.detected.filter((d) => !d.found);
  $("#agents-detected").replaceChildren(...(found.length ? found.map((d) => {
    const done = added.has(d.program);
    const b = el("button", { type: "button", class: "agent-chip" + (done ? " added" : ""), disabled: done, title: d.path, dir: "auto" },
      done ? `✓ ${d.name}` : `+ ${d.name}`);
    b.onclick = () => addAgent(d);
    return b;
  }) : [el("span", { class: "hint" }, t("agents.none_found"))]));
  const miss = $("#agents-missing");
  miss.hidden = !missing.length;
  miss.textContent = missing.length ? t("agents.missing", { names: missing.map((d) => d.name).join(" · ") }) : "";
}

function renderAgentsState(s) {
  $("#agents-commands-off").hidden = s.commands_on;
  const n = (s.agents || []).length;
  $("#agents-state").textContent = n && s.commands_on ? t("agents.state", { n: fa(n) }) : t("agents.state_off");
  $("#rstep-agents").classList.toggle("done", !!n && s.commands_on);
  renderAgentTasks(s.tasks || []);
}

function renderAgents(s) {
  agentsUi.presets = s.presets || {};
  agentsUi.detected = s.detected || [];
  agentsUi.geminiFolders = s.gemini_folders || [];
  $("#agents-list").replaceChildren(...(s.agents || []).map((a) => agentRow(a)));
  renderDetected();
  renderAgentsState(s);
}

async function loadAgents() {
  $("#agents-msg").textContent = "";
  try { renderAgents(await api("/agents")); } catch {}
}

function addAgent(d) {
  const taken = new Set(agentRows().map((r) => r.querySelector(".agent-name").value.trim().toLowerCase()));
  let name = d.name;
  for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${d.name} ${i}`;
  const row = agentRow({ name, command: d.command, model: "", folder: "" });
  $("#agents-list").append(row);
  saveAgents();
  row.querySelector(".agent-model").focus();
}

// Every change is saved at once (no Save button). The rows stay as they are, so typing isn't interrupted.
let agentsSaveSeq = 0;
async function saveAgents() {
  const agents = agentRows().map((r) => ({
    name: r.querySelector(".agent-name").value.trim(),
    command: r.querySelector(".agent-command").value.trim(),
    model: r.querySelector(".agent-model").value.trim(),
    folder: r.querySelector(".agent-folder").value.trim(),
  }));
  const seq = ++agentsSaveSeq;
  const msg = $("#agents-msg");
  renderDetected();
  try {
    const s = await api("/agents", { method: "PUT", json: { agents } });
    if (seq !== agentsSaveSeq) return;
    msg.classList.remove("error");
    msg.textContent = t("agents.saved");
    renderAgentsState(s);
  } catch (err) {
    if (seq !== agentsSaveSeq) return;
    msg.textContent = t("agents.not_saved", { why: err.message });
    msg.classList.add("error");
  }
}

$("#agents-list").addEventListener("change", (e) => { if (e.target.matches("input")) saveAgents(); });

$("#agents-custom").addEventListener("click", () => {
  const row = agentRow({ name: t("agents.custom_name"), command: "", model: "", folder: "" }, { custom: true });
  $("#agents-list").append(row);
  row.querySelector(".agent-command").focus();
});

$("#agents-rescan").addEventListener("click", async () => {
  try { agentsUi.detected = (await api("/agents")).detected || []; renderDetected(); } catch {}
});

function renderAgentTasks(list) {
  const box = $("#agents-tasks-box");
  if (!box) return;
  box.hidden = !list.length;
  $("#agents-tasks").replaceChildren(...list.map((k) => {
    const mins = Math.max(0, Math.round((Date.now() / 1000 - k.started) / 60));
    const state = k.running ? t("agents.running", { min: fa(mins) })
      : (k.code === 0 && !k.stopped && !k.timed_out) ? t("agents.finished") : t("agents.not_finished");
    const stop = el("button", { type: "button" }, t("agents.stop"));
    stop.onclick = async () => {
      stop.disabled = true;
      try { renderAgentTasks((await api(`/agents/tasks/${k.id}/stop`, { method: "POST" })).tasks); } catch (err) { notify(err.message); }
    };
    return el("li", {}, el("b", { dir: "auto" }, k.agent), k.model ? el("span", { class: "hint", dir: "ltr" }, ` (${k.model})`) : null, ": ", el("span", { dir: "auto" }, k.title), " ",
      el("span", { class: "hint" }, state), k.note_id ? el("span", { class: "hint" }, " · " + t("agents.note", { id: fa(k.note_id) })) : null,
      " ", k.running ? stop : null);
  }));
}

async function refreshGeminiRequests() {
  let s;
  try { s = await api("/remote/requests"); } catch { return; }
  const panel = $("#gemini-requests");
  const ids = new Set(s.pending.map((r) => r.id));
  const alerts = s.alerts || [];
  if (alerts.length) ids.add("alerts");
  for (const card of [...panel.children]) if (!ids.has(card.dataset.id)) card.remove();
  for (const r of s.pending) {
    if (panel.querySelector(`[data-id="${r.id}"]`)) continue;
    const card = geminiRequestCard(r);
    card.dataset.id = r.id;
    panel.append(card);
    if (!greq.shown.has(r.id) && document.hidden && "Notification" in window && Notification.permission === "granted") {
      try { new Notification("ConvoHub", { body: `${t("greq.notify")}: ${r.title}` }); } catch {}
    }
    greq.shown.add(r.id);
  }
  const alertKey = JSON.stringify([alerts.map((a) => [a.id, a.count]), s.remote_mode]);
  if (alerts.length && alertKey !== greq.alertKey) {
    panel.querySelector('[data-id="alerts"]')?.remove();
    const card = remoteAlertCard(alerts, s.remote_mode);
    card.dataset.id = "alerts";
    panel.prepend(card);
    if (document.hidden && "Notification" in window && Notification.permission === "granted") {
      try { new Notification("ConvoHub", { body: t("ralert.notify") }); } catch {}
    }
  }
  greq.alertKey = alerts.length ? alertKey : "";
  panel.hidden = !s.pending.length && !alerts.length;
  document.title = s.pending.length ? `(${fa(s.pending.length)}) ${greq.baseTitle}` : greq.baseTitle;
  renderProcesses(s.processes || []);
  renderAgentTasks(s.agent_tasks || []);
  updateNotesBadge(s.notes_open || 0);
  if ($("#notes-dialog").open && s.notes_open !== greq.notesOpen) loadNotes();
  greq.notesOpen = s.notes_open;
  if ($("#connect-dialog").open && s.auto) renderAuto(s.auto);
}

// Ask for browser notifications once access for changes or commands is turned on (so a waiting request is
// noticed even when ConvoHub's tab is in the background).
$("#rfiles-save").addEventListener("click", () => {
  if (($("#rfiles-changes").checked || $("#rfiles-commands").checked || $("#rfiles-notes").checked) && "Notification" in window
      && Notification.permission === "default") Notification.requestPermission().catch(() => {});
});

// ---------- what Gemini did on this computer, with undo (DECISIONS #83) ----------

function geminiHistoryEntry(e) {
  const p = e.preview || {};
  const what = e.path || p.command || e.title;
  const tags = [
    e.new_file && t("ghistory.new_file"),
    e.status === "denied" ? "" : e.approval === "auto" ? t("ghistory.auto") : e.approval === "asked" ? t("ghistory.asked") : "",
    e.status !== "done" && t(`ghistory.status.${e.status}`),
  ].filter(Boolean).join(" · ");
  const head = el("div", { class: "ghist-head" },
    el("span", { class: "hint" }, fmtDate(e.created_at)), " ",
    el("b", {}, t(`ghistory.kind.${e.kind}`)), " ",
    el("code", { dir: "ltr" }, what), " ",
    tags ? el("span", { class: "hint" }, tags) : "");
  const side = el("div", { class: "ghist-side" });
  if (e.undone_at) side.append(el("span", { class: "ghist-undone" }, t("ghistory.undone")));
  else if (e.can_undo) {
    const btn = el("button", { type: "button" }, t("ghistory.undo"));
    btn.onclick = () => undoGeminiChange(e, btn);
    side.append(btn);
  }
  const details = el("details", {}, el("summary", {}, t("ghistory.details")));
  if (p.diff !== undefined) details.append(diffEl(p.diff));
  if (p.command) details.append(el("pre", { class: "greq-cmd", dir: "ltr" }, p.command), p.cwd ? el("div", { class: "hint" }, t("greq.in", { cwd: p.cwd })) : "");
  if (e.kind === "note") details.append(el("div", { class: "greq-note", dir: "auto" }, p.text || ""));
  if (e.result) details.append(el("pre", { class: "ghist-result", dir: "ltr" }, e.result));
  return el("div", { class: "ghist-entry" + (e.undone_at ? " undone" : "") },
    el("div", { class: "ghist-row" }, head, side), details);
}

async function undoGeminiChange(e, btn) {
  if (e.new_file && !(await askConfirm(t("ghistory.undo_new_file", { path: e.path }), t("ghistory.undo")))) return;
  btn.disabled = true;
  try {
    let r = await api(`/remote/history/${e.id}/undo`, { method: "POST", json: {} });
    if (!r.ok && r.confirm) {
      if (!(await askConfirm(r.message, t("ghistory.undo_anyway"), true))) { btn.disabled = false; return; }
      r = await api(`/remote/history/${e.id}/undo`, { method: "POST", json: { force: true } });
    }
  } catch (err) {
    notify(err.message);
  }
  loadGeminiHistory();
}

async function loadGeminiHistory() {
  const list = $("#ghistory-list");
  if (!list.children.length) list.innerHTML = '<span class="spinner"></span>';
  try {
    const h = await api("/remote/history");
    $("#ghistory-hint").textContent = t("ghistory.hint", { dir: h.backups });
    list.replaceChildren(...(h.items.length ? h.items.map(geminiHistoryEntry) : [el("p", { class: "hint" }, t("ghistory.empty"))]));
  } catch (err) {
    list.replaceChildren(el("p", { class: "error" }, err.message));
  }
}

$("#ghistory-open").addEventListener("click", () => {
  $("#ghistory-list").replaceChildren();
  $("#ghistory-dialog").showModal();
  loadGeminiHistory();
});
$("#ghistory-close").addEventListener("click", () => $("#ghistory-dialog").close());

// ---------- work notes between the assistants and the user (DECISIONS #86) ----------

const notes = { show: "open" };

function updateNotesBadge(n) {
  const b = $("#notes-badge");
  b.hidden = !n;
  b.textContent = fa(n);
  b.title = tn("notes.badge_title", n);
}

function noteAuthor(a) {
  return a === "user" ? t("notes.author.user") : a;
}

function noteCard(n) {
  const actions = el("div", { class: "note-actions" });
  if (n.status === "open") {
    const done = el("button", { type: "button", class: "primary" }, t("notes.done"));
    done.onclick = async () => {
      const reply = await askText(t("notes.reply_prompt"), "");
      if (reply === null || reply === undefined) return;
      await notesAct(() => api(`/notes/${n.id}/status`, { method: "POST", json: { status: "done", reply } }));
    };
    actions.append(done);
  } else {
    const reopen = el("button", { type: "button" }, t("notes.reopen"));
    reopen.onclick = () => notesAct(() => api(`/notes/${n.id}/status`, { method: "POST", json: { status: "open" } }));
    actions.append(reopen);
  }
  const copy = el("button", { type: "button" }, t("notes.copy"));
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(`${n.title}\n\n${n.text}`);
      copy.textContent = t("common.copied");
      setTimeout(() => (copy.textContent = t("notes.copy")), 1500);
    } catch {}
  };
  const del = el("button", { type: "button", title: t("notes.delete"), "aria-label": t("notes.delete") }, icon("trash"));
  del.onclick = async () => {
    if (await askConfirm(t("notes.delete_confirm"), t("notes.delete"), true)) notesAct(() => api(`/notes/${n.id}`, { method: "DELETE" }));
  };
  actions.append(copy, del);
  return el("div", { class: "note-card" + (n.status === "done" ? " done" : "") },
    el("div", { class: "note-head" },
      el("span", { class: "note-author" }, noteAuthor(n.author)),
      el("b", { dir: "auto" }, n.title),
      el("span", { class: "hint" }, fmtDate(n.created_at) + " · " + t(`notes.status.${n.status}`))),
    el("div", { class: "note-text", dir: "auto" }, n.text),
    n.reply ? el("div", { class: "note-reply", dir: "auto" }, t("notes.reply", { by: noteAuthor(n.done_by || ""), text: n.reply })) : "",
    actions);
}

async function loadNotes() {
  const list = $("#notes-list");
  try {
    const r = await api(`/notes${notes.show === "all" ? "" : `?status=${notes.show}`}`);
    updateNotesBadge(r.open);
    list.replaceChildren(...(r.items.length ? r.items.map(noteCard)
      : [el("p", { class: "hint" }, t(notes.show === "open" ? "notes.empty_open" : "notes.empty"))]));
  } catch (err) {
    list.replaceChildren(el("p", { class: "error" }, err.message));
  }
}

async function notesAct(call) {
  try { await call(); } catch (err) { notify(err.message); }
  loadNotes();
}

$("#btn-notes").addEventListener("click", () => {
  closeNav();
  $("#notes-dialog").showModal();
  loadNotes();
});
$("#notes-close").addEventListener("click", () => $("#notes-dialog").close());
for (const r of document.querySelectorAll('input[name="notes-show"]')) {
  r.addEventListener("change", () => { if (r.checked) { notes.show = r.value; loadNotes(); } });
}
$("#notes-add").addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = $("#notes-text").value.trim();
  if (!text) { $("#notes-text").focus(); return; }
  await notesAct(() => api("/notes", { method: "POST", json: { title: $("#notes-title").value, text } }));
  $("#notes-title").value = "";
  $("#notes-text").value = "";
});

greq.timer = setInterval(refreshGeminiRequests, 2500);

// ---------- remote connector: a temporary public address for Gemini and other cloud MCP clients ----------

// Where a call to the online address came from (DECISIONS #87).
function callerTag(c) {
  if (!c.from) return "";
  const label = c.from === "unchecked" ? c.ip : t(`rcall.from.${c.from}`);
  const extra = c.from === "unknown" ? ` ${c.ip}${c.country ? " · " + c.country : ""}` : (c.country && c.from !== "local" ? ` · ${c.country}` : "");
  return el("span", { class: "caller-tag " + c.from, title: [c.ip, c.country].filter(Boolean).join(" · ") }, label + extra);
}

function remoteAlertCard(alerts, mode) {
  const body = el("div", { class: "greq-body" }, ...alerts.map((a) => el("div", { class: "hint" },
    t("ralert.body", { ip: a.ip, country: a.country ? ` (${a.country})` : "", count: fa(a.count), last: a.last, tool: a.tool }))),
    el("div", { class: "hint warn-text" }, t(mode === "fixed" ? "ralert.fixed_hint" : "ralert.quick_hint")));
  const mine = el("button", { type: "button" }, t("ralert.mine"));
  mine.onclick = async () => { try { await api("/remote/alerts/dismiss", { method: "POST" }); } catch {} refreshGeminiRequests(); };
  const act = el("button", { type: "button", class: "danger" }, t(mode === "fixed" ? "ralert.change_key" : "ralert.turn_off"));
  act.onclick = async () => {
    if (mode === "fixed") {
      if (!(await askConfirm(t("rfixed.new_secret_confirm"), t("connect.remote.new_secret"), true))) return;
      try { await api("/remote/fixed/new-secret", { method: "POST" }); notify(t("rfixed.new_secret_done")); } catch (err) { notify(err.message); return; }
    } else {
      try { await api("/remote/stop", { method: "POST" }); } catch (err) { notify(err.message); return; }
    }
    try { await api("/remote/alerts/dismiss", { method: "POST" }); } catch {}
    refreshGeminiRequests();
    if ($("#connect-dialog").open) refreshRemote();
  };
  return el("div", { class: "greq-card remote-alert" }, el("div", { class: "greq-head" }, el("b", {}, t("ralert.title"))),
    body, el("div", { class: "greq-actions" }, mode ? act : "", mine));
}

function renderRemote(s) {
  const on = s.running;
  const inst = s.install || { state: "idle" };
  const installing = inst.state === "downloading";

  // first time only: the tunnel tool
  $("#rstep-1").hidden = !!s.cloudflared;
  const manual = s.can_install === false; // not Windows: the user installs cloudflared (macOS: Homebrew)
  $("#remote-manual").hidden = !manual;
  $("#remote-install-hint").textContent = manual ? s.install_hint || "" : "";
  $("#remote-brew-box").hidden = !(manual && I18N.platform === "darwin");
  $("#remote-install").hidden = installing || manual;
  $("#remote-progress").hidden = !installing;
  if (installing) {
    const pct = inst.total ? Math.round((100 * inst.done) / inst.total) : 0;
    $("#remote-progress-bar").style.width = `${pct}%`;
    $("#remote-install-state").textContent = inst.total
      ? t("remote.downloading", { done: fa((inst.done / 1e6).toFixed(0)), total: fa((inst.total / 1e6).toFixed(0)) })
      : t("remote.download_starting");
  } else {
    $("#remote-install-state").textContent = inst.state === "error" ? inst.error : "";
  }
  $("#remote-install-state").classList.toggle("error", inst.state === "error");

  // the hero: the line from Gemini to ConvoHub, and the one main button
  const hero = $("#rhero");
  hero.classList.toggle("on", on);
  hero.classList.toggle("live", on && s.reachable === true);
  hero.classList.toggle("bad", on && s.reachable === false);
  $("#rwire-label").textContent = !on ? t("remote.wire_off")
    : s.reachable === true ? t("remote.wire_on") : s.reachable === false ? t("remote.unreachable") : t("remote.preparing");
  $("#remote-toggle").disabled = !s.cloudflared && !on;
  $("#remote-toggle").textContent = on ? t("remote.turn_off") : t("connect.remote.turn_on");
  $("#remote-toggle").classList.toggle("primary", !on);
  $("#remote-state").textContent = !on ? (s.cloudflared ? "" : t("remote.do_step1"))
    : s.reachable === true ? t("remote.on_since", { time: s.started_at })
    : s.reachable === false ? s.reach_detail
    : t("remote.checking", { detail: s.reach_detail || "" });

  // while on: the address, revealed under the hero
  setReveal($("#remote-on"), on);
  if (on) $("#remote-url").textContent = s.url;
  $("#remote-next-quick").hidden = s.mode === "fixed";
  $("#remote-next-fixed").hidden = s.mode !== "fixed";
  $("#remote-calls").replaceChildren(...(s.calls.length
    ? s.calls.map((c) => el("li", {}, el("span", { class: "hint" }, c.at), " ", c.tool, " ",
        el("code", { dir: "ltr" }, Object.keys(c.args).length ? JSON.stringify(c.args) : ""), " ", callerTag(c)))
    : [el("li", { class: "hint" }, t("remote.no_calls"))]));
  $("#remote-error").hidden = !s.error;
  $("#remote-error").textContent = s.error || "";

  // poll faster while something is in progress
  const busy = installing || (on && s.reachable == null);
  clearInterval(state.remoteTimer);
  if ($("#connect-dialog").open) state.remoteTimer = setInterval(refreshRemote, busy ? 1500 : 4000);
}

async function refreshRemote() {
  try { renderRemote(await api("/remote")); } catch {}
}

$("#remote-install").addEventListener("click", async () => {
  try { renderRemote(await api("/remote/install", { method: "POST" })); } catch (err) { notify(err.message); }
});
$("#remote-recheck").addEventListener("click", async (e) => {
  const btn = e.currentTarget;
  btn.disabled = true;
  try { renderRemote(await api("/remote")); } catch (err) { notify(err.message); } finally { btn.disabled = false; }
});

$("#remote-toggle").addEventListener("click", async (e) => {
  const btn = e.currentTarget;
  const s = await api("/remote").catch(() => ({ running: false }));
  if (!s.running && !(await askConfirm(t("remote.confirm"), t("remote.confirm_ok")))) return;
  btn.disabled = true;
  btn.textContent = s.running ? t("remote.stopping") : t("remote.starting");
  try {
    renderRemote(await api(s.running ? "/remote/stop" : "/remote/start", { method: "POST" }));
  } catch (err) {
    notify(err.message);
    refreshRemote();
  }
});

// ---------- fixed address on the user's own domain (named Cloudflare tunnel; DECISIONS #84) ----------

function renderFixed(f) {
  for (const r of document.querySelectorAll('input[name="rfixed-mode"]')) r.checked = r.value === f.mode;
  $("#rfixed-summary").textContent = t(f.mode === "fixed" ? "rfixed.sum_fixed" : "rfixed.sum_quick");
  $("#rfixed-fields").hidden = f.mode !== "fixed";
  $("#rfixed-hint").innerHTML = t("rfixed.hint", { port: f.port });
  if (document.activeElement !== $("#rfixed-host")) $("#rfixed-host").value = f.host;
  $("#rfixed-token").value = "";
  $("#rfixed-token-state").textContent = f.token_set ? t("rfixed.token_saved", { id: (f.tunnel || "").slice(0, 8) }) : t("rfixed.token_none");
  $("#rfixed-clear").hidden = !f.token_set;
  $("#rfixed-autostart").checked = !!f.autostart;
}

async function loadFixed() {
  $("#rfixed-msg").textContent = "";
  try { renderFixed(await api("/remote/fixed")); } catch {}
  try {
    const ls = await api("/settings/login-start");
    $("#login-start-row").hidden = !ls.supported;
    $("#login-start").checked = ls.enabled;
  } catch {}
}

// "Always available" (DECISIONS #85): the fixed address turns on with ConvoHub, and ConvoHub with the computer.
$("#rfixed-autostart").addEventListener("change", async (e) => {
  const on = e.target.checked;
  if (!(await saveFixed({ autostart: on }, t(on ? "rfixed.autostart_on" : "rfixed.autostart_off")))) return;
  const s = await api("/remote").catch(() => ({ running: true }));
  if (on && !s.running) {  // turn it on now too, the way it will be from now on
    $("#remote-toggle").disabled = true;
    $("#remote-toggle").textContent = t("remote.starting");
    try { renderRemote(await api("/remote/start", { method: "POST" })); } catch (err) { notify(err.message); refreshRemote(); }
  }
});

$("#login-start").addEventListener("change", async (e) => {
  const msg = $("#rfixed-msg");
  msg.classList.remove("error");
  try {
    const r = await api("/settings/login-start", { method: "PUT", json: { enabled: e.target.checked } });
    e.target.checked = r.enabled;
    msg.textContent = t(r.enabled ? "rfixed.login_on" : "rfixed.login_off");
  } catch (err) {
    e.target.checked = !e.target.checked;
    msg.textContent = err.message;
    msg.classList.add("error");
  }
});

async function saveFixed(body, msgOk = t("rfixed.saved")) {
  const msg = $("#rfixed-msg");
  msg.classList.remove("error");
  try {
    const r = await api("/remote/fixed", { method: "PUT", json: body });
    renderFixed(r.fixed);
    renderRemote(r.status);
    msg.textContent = msgOk;
    return true;
  } catch (err) {
    msg.textContent = err.message;
    msg.classList.add("error");
    return false;
  }
}

for (const r of document.querySelectorAll('input[name="rfixed-mode"]')) {
  r.addEventListener("change", async () => {
    if (!r.checked) return;
    const s = await api("/remote").catch(() => ({ running: false }));
    if (s.running && !(await askConfirm(t("rfixed.switch_confirm"), t("common.ok")))) { loadFixed(); return; }
    await saveFixed({ mode: r.value }, s.running ? t("rfixed.stopped") : "");
  });
}

$("#rfixed-save").addEventListener("click", async () => {
  const body = { host: $("#rfixed-host").value };
  const token = $("#rfixed-token").value.trim();
  if (token) body.token = token;
  const s = await api("/remote").catch(() => ({ running: false }));
  await saveFixed(body, s.running ? t("rfixed.stopped") : t("rfixed.saved"));
});

$("#rfixed-clear").addEventListener("click", async () => {
  if (await askConfirm(t("rfixed.clear_confirm"), t("connect.remote.fixed_clear"), true)) await saveFixed({ clear_token: true });
});

$("#rfixed-new-secret").addEventListener("click", async () => {
  if (!(await askConfirm(t("rfixed.new_secret_confirm"), t("connect.remote.new_secret"), true))) return;
  try {
    renderRemote(await api("/remote/fixed/new-secret", { method: "POST" }));
    notify(t("rfixed.new_secret_done"));
  } catch (err) { notify(err.message); }
});

document.querySelectorAll("[data-ctab]").forEach((b) => b.addEventListener("click", () => setConnectTab(b.dataset.ctab)));
document.querySelectorAll("button.copy").forEach((b) => b.addEventListener("click", async () => {
  const text = document.getElementById(b.dataset.copyFrom).textContent;
  try {
    await navigator.clipboard.writeText(text);
    const old = b.textContent;
    b.textContent = t("common.copied");
    setTimeout(() => (b.textContent = old), 1500);
  } catch {
    notify(t("common.copy_failed"));
  }
}));
$("#ext-open").addEventListener("click", () => api("/open-folder", { method: "POST", json: { which: "extension" } }).catch((e) => notify(e.message)));
$("#connect-close").addEventListener("click", () => { clearInterval(state.remoteTimer); $("#connect-dialog").close(); });
$("#btn-connect").addEventListener("click", () => openConnect("ext"));

// ---------- memory: notes about the user that every model sees (the user approves each one) ----------

async function refreshMemory() {
  try {
    state.memory = await api("/memory");
    updateMemoryBadge();
  } catch {}
  return state.memory;
}

function updateMemoryBadge() {
  const n = state.memory.items.filter((x) => x.status === "suggested").length;
  const b = $("#memory-badge");
  b.hidden = !n;
  b.textContent = fa(n);
  b.title = tn("memory.badge_title", n);
}

// Runs a memory API call, keeps state.memory in sync and redraws the open memory dialog.
async function memoryAct(call) {
  try {
    state.memory = await call();
    updateMemoryBadge();
    if ($("#memory-dialog").open) renderMemory();
    return true;
  } catch (err) {
    notify(err.message);
    return false;
  }
}

const memApprove = (id, text) =>
  memoryAct(() => api(`/memory/${id}`, { method: "PATCH", json: { status: "active", ...(text ? { text } : {}) } }));
const memDelete = (id) => memoryAct(() => api(`/memory/${id}`, { method: "DELETE" }));

// The card a model's suggestion shows in the chat: save, edit then save, or drop.
function memoryCard({ id, text }) {
  const node = el("div", { class: "memory-card" });
  const render = () => {
    const note = state.memory.items.find((n) => n.id === id);
    const status = !note ? "dropped" : note.status;
    node.classList.toggle("done", status !== "suggested");
    const label = t(`memory.card.${status}`);
    node.replaceChildren(el("span", { class: "mc-label" }, icon("memory"), label),
      el("span", { class: "mc-text", dir: "auto" }, note ? note.text : text));
    if (status === "suggested") {
      node.append(
        el("button", { class: "primary", type: "button", onclick: async () => { if (await memApprove(id)) render(); } }, t("memory.save")),
        el("button", { type: "button", onclick: async () => {
          const txt = await askText(t("memory.edit_prompt"), note.text);
          if (txt && txt.trim() && (await memApprove(id, txt.trim()))) render();
        } }, t("memory.edit")),
        el("button", { type: "button", onclick: async () => { if (await memDelete(id)) render(); } }, t("memory.no")));
    }
  };
  render();
  return node;
}

async function openMemory() {
  closeNav();
  await refreshMemory();
  renderMemory();
  $("#memory-dialog").showModal();
  $("#memory-input").focus();
}

function memoryRow(n) {
  const src = n.source_title ? el("span", { class: "mem-src" }, t("memory.from", { title: n.source_title })) : null;
  const actions = n.status === "suggested"
    ? [el("button", { class: "primary", type: "button", onclick: () => memApprove(n.id) }, t("memory.save")),
       el("button", { type: "button", onclick: () => memDelete(n.id) }, t("memory.no"))]
    : [el("button", { type: "button", onclick: async () => {
          const txt = await askText(t("memory.edit_prompt"), n.text);
          if (txt && txt.trim() && txt.trim() !== n.text) memoryAct(() => api(`/memory/${n.id}`, { method: "PATCH", json: { text: txt.trim() } }));
        } }, t("memory.edit")),
       el("button", { type: "button", title: t("memory.delete"), "aria-label": t("memory.delete"), onclick: () => memDelete(n.id) }, icon("trash"))];
  return el("li", { class: n.status === "suggested" ? "pending" : "" },
    el("span", { class: "mem-text", dir: "auto" }, n.text, src), el("span", { class: "mem-actions" }, ...actions));
}

function renderMemory() {
  const s = state.memory;
  $("#memory-enabled").checked = s.enabled;
  const pending = s.items.filter((n) => n.status === "suggested");
  const active = s.items.filter((n) => n.status === "active");
  $("#memory-suggested").hidden = !pending.length;
  $("#memory-suggested-list").replaceChildren(...pending.map(memoryRow));
  $("#memory-list").replaceChildren(...(active.length ? active.map(memoryRow)
    : [el("li", { class: "empty-row" }, t("memory.empty"))]));
  $("#memory-meta").textContent = active.length
    ? tn("memory.meta", active.length, { tokens: fa(s.tokens) }) +
      (s.all_fit ? "" : t("memory.meta_over", { cap: fa(s.token_cap) }))
    : "";
}

$("#btn-memory").addEventListener("click", openMemory);
$("#memory-close").addEventListener("click", () => $("#memory-dialog").close());
$("#memory-enabled").addEventListener("change", (e) =>
  memoryAct(() => api("/memory/settings", { method: "PUT", json: { enabled: e.target.checked } })));
$("#memory-add").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = $("#memory-input");
  const text = input.value.trim();
  if (!text) return;
  if (await memoryAct(() => api("/memory", { method: "POST", json: { texts: [text] } }))) input.value = "";
});

// "Notes for memory" on an imported conversation: a model lists candidate notes, the user picks.
async function extractMemory(conv, btn) {
  const model = store.get("model");
  if (!model) { notify(t("memory.need_model")); return; }
  const tokens = conv.tokens > 120000 && conv.summary ? conv.summary_tokens : conv.tokens;
  if (!(await askConfirm(t("memory.extract_confirm", { model, tokens: fa(tokens) }), t("memory.extract_ok")))) return;
  const old = [...btn.childNodes];
  btn.disabled = true;
  btn.replaceChildren(el("span", { class: "spinner" }), " " + t("conv.reading"));
  let res;
  try {
    res = await api(`/conversations/${conv.id}/memory/extract`, { method: "POST", json: { model } });
  } catch (err) {
    notify(err.message);
    return;
  } finally {
    btn.disabled = false;
    btn.replaceChildren(...old);
  }
  const list = $("#extract-list");
  $("#extract-intro").textContent =
    t("memory.extract_intro", { title: conv.title });
  list.replaceChildren(...(res.suggestions.length ? res.suggestions.map((s, i) => {
    const cb = el("input", { type: "checkbox", id: `ex-${i}`, checked: !s.known, disabled: s.known });
    const text = el("input", { type: "text", value: s.text, maxlength: 500, disabled: s.known });
    return el("li", { class: s.known ? "known" : "" }, cb, el("span", { class: "mem-text" }, text,
      s.known ? el("span", { class: "mem-src" }, t("memory.known")) : null));
  }) : [el("li", { class: "empty-row" }, t("memory.none_found"))]));
  $("#extract-meta").textContent = "";
  $("#extract-save").disabled = !res.suggestions.some((s) => !s.known);
  $("#extract-save").onclick = async () => {
    const texts = [...list.querySelectorAll("li")]
      .filter((li) => li.querySelector("input[type=checkbox]")?.checked)
      .map((li) => li.querySelector("input[type=text]").value.trim()).filter(Boolean);
    if (!texts.length) { $("#extract-meta").textContent = t("memory.none_selected"); return; }
    if (await memoryAct(() => api("/memory", { method: "POST", json: { texts, source_conversation_id: conv.id } }))) {
      $("#extract-dialog").close();
      notify(tn("memory.added", texts.length));
    }
  };
  $("#extract-dialog").showModal();
}
$("#extract-close").addEventListener("click", () => $("#extract-dialog").close());

// ---------- handoff: continue this chat in the original AI chat, or in another chatbot ----------
// ConvoHub never writes into those sites itself: it prepares the text, and the user pastes it (or the
// extension puts it into the message box) and presses Send.

const ho = { chatId: null, getModel: null, info: null, upto: 0, format: "full", target: "new", req: 0 };
const hoTarget = () => document.querySelector('input[name="ho-target"]:checked')?.value || "new";
const hoFormat = () => document.querySelector('input[name="ho-format"]:checked')?.value || "full";

async function openHandoff(chatId, getModel) {
  ho.chatId = chatId;
  ho.getModel = getModel;
  try {
    ho.info = await api(`/chats/${chatId}/handoff`);
  } catch (err) {
    notify(err.message);
    return;
  }
  if (!ho.info.turns) {
    notify(t("handoff.no_messages"));
    return;
  }
  const hasRefs = ho.info.references.length > 0;
  const orig = document.querySelector('input[name="ho-target"][value="original"]');
  orig.disabled = !hasRefs;
  orig.closest(".ho-card").title = hasRefs ? "" : t("handoff.no_refs");
  document.querySelector(`input[name="ho-target"][value="${hasRefs ? "original" : "new"}"]`).checked = true;
  document.querySelector('input[name="ho-format"][value="full"]').checked = true;
  $("#ho-since").checked = true;
  $("#handoff-dialog").showModal();
  hoRefresh();
}

function hoRender() {
  const target = hoTarget();
  const last = ho.info.last;
  $("#ho-since-wrap").hidden = !(target === "original" && last);
  if (last) {
    $("#ho-since-label").textContent =
      t("handoff.since", { date: fmtDate(last.created_at), n: fa(ho.info.new_since_last) });
  }
  const origin = $("#ho-origin");
  origin.innerHTML = "";
  if (target === "original") {
    origin.append(t("handoff.origin"));
    ho.info.references.forEach((r, i) => {
      if (i) origin.append(t("common.list_sep"));
      origin.append(badge(r.source), t("handoff.ref_title", { title: r.title }));
      if (r.source_url) origin.append(el("a", { href: r.source_url, target: "_blank", rel: "noreferrer" }, t("handoff.open")));
    });
    if (ho.info.references.length > 1) origin.append(el("br"), t("handoff.many_refs"));
  } else {
    origin.textContent = t("handoff.new_note");
  }
}

async function hoRefresh() {
  hoRender();
  const target = hoTarget();
  const format = hoFormat();
  const text = $("#ho-text");
  const meta = $("#ho-meta");
  $("#ho-error").hidden = true;
  meta.innerHTML = "";
  ho.target = target;
  ho.format = format;
  const req = ++ho.req;
  const body = { target, since_last: $("#ho-since").checked, format };
  if (format === "brief") {
    const model = ho.getModel() || store.get("model") || "";
    text.value = "";
    text.placeholder = t("handoff.brief_none");
    if (!model) {
      meta.textContent = t("handoff.brief_need_model");
      return;
    }
    const btn = el("button", { type: "button" }, t("handoff.brief_build", { model }));
    btn.onclick = async () => {
      btn.disabled = true;
      btn.textContent = t("handoff.brief_writing");
      try {
        const res = await api(`/chats/${ho.chatId}/handoff/build`, { method: "POST", json: { ...body, model } });
        if (req !== ho.req) return;
        hoShow(res);
      } catch (err) {
        $("#ho-error").textContent = err.message;
        $("#ho-error").hidden = false;
        btn.disabled = false;
        btn.textContent = t("handoff.brief_build", { model });
      }
    };
    meta.append(btn, " ", el("span", {}, t("handoff.brief_note")));
    return;
  }
  text.placeholder = "…";
  try {
    const res = await api(`/chats/${ho.chatId}/handoff/build`, { method: "POST", json: body });
    if (req === ho.req) hoShow(res);
  } catch (err) {
    $("#ho-error").textContent = err.message;
    $("#ho-error").hidden = false;
  }
}

function hoShow(res) {
  ho.upto = res.upto;
  $("#ho-text").value = res.text;
  const meta = $("#ho-meta");
  meta.innerHTML = "";
  if (!res.text) {
    meta.textContent = t("handoff.nothing_new");
    return;
  }
  const what = ho.target === "original" ? tn("handoff.count", res.count) : t("handoff.refs_and_chat");
  meta.textContent = t("handoff.meta", { what, tokens: fa(res.tokens), chars: fa(res.text.length) }) +
    (res.text.length > 30000 ? t("handoff.long") : "") +
    t("handoff.editable");
}

async function hoDone(via) {
  const text = $("#ho-text").value;
  if (!text.trim()) {
    notify(t("handoff.nothing_to_send"));
    return false;
  }
  try {
    ho.info = { ...ho.info, ...(await api(`/chats/${ho.chatId}/handoff/done`, {
      method: "POST", json: { target: ho.target, format: ho.format, upto: ho.upto, via, text: via === "extension" ? text : null },
    })) };
    return true;
  } catch (err) {
    notify(err.message);
    return false;
  }
}

function hoFlash(btn, label) {
  const old = [...btn.childNodes];
  btn.textContent = label;
  setTimeout(() => btn.replaceChildren(...old), 1800);
}

document.querySelectorAll('input[name="ho-target"], input[name="ho-format"]').forEach((r) => r.addEventListener("change", hoRefresh));
$("#ho-since").addEventListener("change", hoRefresh);
$("#ho-copy").addEventListener("click", async (e) => {
  const text = $("#ho-text").value;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    $("#ho-text").select();
    if (!document.execCommand("copy")) { notify(t("common.copy_failed")); return; }
  }
  if (await hoDone("copy")) hoFlash(e.currentTarget || $("#ho-copy"), t("handoff.copied"));
});
$("#ho-file").addEventListener("click", async () => {
  const text = $("#ho-text").value;
  if (!text.trim() || !(await hoDone("file"))) return;
  const title = (ho.info.references[0]?.title || "convohub").replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 60);
  const a = el("a", { href: URL.createObjectURL(new Blob([text], { type: "text/markdown;charset=utf-8" })),
    download: `ConvoHub handoff - ${title}.md` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
});
$("#ho-ext").addEventListener("click", async () => {
  if (!(await hoDone("extension"))) return;
  const ref = ho.target === "original" && ho.info.references.length === 1 ? ho.info.references[0] : null;
  const meta = $("#ho-meta");
  meta.innerHTML = "";
  meta.append(t("handoff.ext_waiting"));
  if (ref?.source_url) meta.append(" ", el("a", { href: ref.source_url, target: "_blank", rel: "noreferrer" }, t("handoff.open_original")));
});
$("#ho-close").addEventListener("click", () => $("#handoff-dialog").close());

$("#btn-lang").addEventListener("click", () =>
  I18N.switchTo(I18N.lang === "fa" ? "en" : "fa").catch((e) => notify(e.message)));

(async () => {
  await I18N.init(); // the saved language (a new install saves the browser's); fills data-i18n texts
  // "Choose…" buttons next to the folder fields (the system's own folder dialog)
  $("#set-folders").after(folderPickButton($("#set-folders"), { title: t("settings.folders") }));
  $("#rfiles-folders").after(folderPickButton($("#rfiles-folders"), { title: t("folder.pick_gemini_title"), onPick: () => $("#rfiles-save").click() }));
  $("#backup-folder").after(folderPickButton($("#backup-folder"), { title: t("backup.folder"), onPick: () => $("#backup-folder-save").click() }));
  if (I18N.platform === "darwin") { // path examples in this system's style (index.html has the Windows ones)
    $("#set-folders").placeholder = "/Users/me/Projects/MyApp";
    $("#set-skills").placeholder = "~/.claude/skills";
    $("#backup-folder").placeholder = "/Users/me/Backups/ConvoHub";
    $("#search-kbd").textContent = "⌘K";
  }
  $("#search-kbd").title = t("side.search_kbd_title");
  api("/health").then((h) => {
    $("#app-version").textContent = "v" + h.version;
    $("#prefs-version").textContent = "ConvoHub v" + h.version;
  }).catch(() => {});
  try {
    await refreshKeyState();
  } catch {}
  await refreshList().catch(showFatal);
  if (!state.current) showWelcome();
  if (!state.keySet) openKeyDialog();  // first run: ask for the key right away
  loadModels();
  refreshMemory();
  checkExtensionPending();
})();
