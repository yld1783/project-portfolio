"use strict";

const $ = (query) => document.querySelector(query);
const byId = (id) => document.getElementById(id);
const labels = { scene: "只看场景", preference: "加入个人偏好", context: "再加入情绪信号" };
const tagFields = {
  like_notes: "偏好气味", avoid_notes: "避开气味", like_families: "偏好香调",
  avoid_families: "避开香调", forms: "指定形式", avoid_forms: "避开形式"
};
const headings = { discover: "title", library: "library-title", evaluation: "eval-title" };
const state = {
  config: null, intent: null, mode: "context", results: [], hasRanking: false,
  family: "", source: "notes", libraryPage: 1, rankingRun: 0, libraryRun: 0, historyId: null,
};

function make(tag, content, className) {
  const node = document.createElement(tag);
  if (content !== undefined) node.textContent = content;
  if (className) node.className = className;
  return node;
}

async function api(path, data) {
  const options = data ? {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data)
  } : undefined;
  const response = await fetch(path, options);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "本地服务暂时不可用");
  return result;
}

function showView(view, focus = false) {
  const current = Object.hasOwn(headings, view) ? view : "discover";
  document.querySelectorAll("[data-view]").forEach((node) => { node.hidden = node.dataset.view !== current; });
  document.querySelectorAll(".main-nav a").forEach((node) => {
    if (node.dataset.route === current) node.setAttribute("aria-current", "page");
    else node.removeAttribute("aria-current");
  });
  byId("skip-view").href = "#" + headings[current];
  document.documentElement.dataset.section = current;
  document.dispatchEvent(new CustomEvent("scent:view", { detail: current }));
  if (focus) {
    byId(headings[current]).focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: "instant" });
  }
}

document.querySelectorAll("[data-route]").forEach((node) => {
  node.addEventListener("click", (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    const route = node.dataset.route;
    if (location.hash !== "#" + route) history.pushState(null, "", node.getAttribute("href"));
    showView(route, true);
  });
});
window.addEventListener("hashchange", () => showView(location.hash.slice(1), true));
showView(location.hash.slice(1), Boolean(location.hash));

function selectedStep(step) {
  document.querySelectorAll("[data-step]").forEach((node) => {
    const active = Number(node.dataset.step) === step;
    node.classList.toggle("current", active);
    if (active) node.setAttribute("aria-current", "step");
    else node.removeAttribute("aria-current");
  });
}

function moveTo(section, heading) {
  const target = byId(section);
  target.hidden = false;
  byId(heading).focus({ preventScroll: true });
  target.scrollIntoView({ block: "start" });
}

function options(node, values, empty, current = "") {
  node.replaceChildren(new Option(empty, ""));
  for (const value of values) {
    const pair = Array.isArray(value) ? value : [value, value];
    node.add(new Option(pair[0], pair[1]));
  }
  node.value = current;
}

function renderTags() {
  const output = byId("detected-tags");
  const noteNames = new Map(state.config.note_options.map((note) => [note.id, note.name]));
  output.replaceChildren();
  for (const [field, label] of Object.entries(tagFields)) {
    for (const value of state.intent[field]) {
      const name = noteNames.get(value) || value;
      const button = make("button", label + " · " + name + " ×");
      button.type = "button";
      button.setAttribute("aria-label", "移除" + label + "：" + name);
      button.addEventListener("click", () => {
        state.intent[field] = state.intent[field].filter((item) => item !== value);
        if (field === "forms") byId("form-choice").value = "";
        renderTags();
      });
      output.append(button);
    }
  }
}

function renderPreference(data) {
  state.rankingRun += 1;
  state.hasRanking = false;
  state.historyId = null;
  state.results = [];
  byId("result-list").replaceChildren();
  byId("result-list").removeAttribute("aria-busy");
  byId("ranking-feedback").textContent = "";
  state.intent = data.intent;
  const tax = state.config.taxonomy;
  options(byId("scene"), tax.scenes, "不限空间", data.intent.scene);
  options(byId("goal"), tax.goals, "暂未确定", data.intent.goal);
  options(byId("intensity"), tax.intensities, "不限定", data.intent.intensity);
  options(byId("affect"), ["疲惫", "紧绷", "低落", "愉快"], "跳过状态", data.intent.affect);
  options(byId("form-choice"), Object.keys(tax.forms), "符合条件的形式", data.intent.forms.length === 1 ? data.intent.forms[0] : "");
  options(byId("exclude-family"), state.config.families, "添加避开项");
  const noteOptions = state.config.note_options.map((note) => [note.name, note.id]);
  options(byId("include-note"), noteOptions, "添加气味偏好");
  options(byId("exclude-note"), noteOptions, "添加避开的气味");
  byId("intent-mode").textContent = data.mode === "agent" ? "模型 Agent 已解析" : "本机规则";
  byId("notice").textContent = data.notice;
  byId("trace-list").replaceChildren(...data.trace.map((line) => make("li", line)));
  byId("results").hidden = true;
  renderTags();
  selectedStep(2);
  if (!byId("discover").hidden) moveTo("journey", "pref-title");
}

async function explore(skip = false) {
  const input = byId("brief");
  const text = skip ? "" : input.value.trim();
  if (!skip && !text) {
    input.focus();
    byId("brief-status").textContent = "可以写一句描述，或者直接选偏好。";
    return;
  }
  const start = byId("understand");
  start.disabled = true;
  byId("skip-brief").disabled = true;
  byId("brief-status").textContent = skip ? "正在打开偏好…" : "正在提取空间、偏好和避开项…";
  try {
    const value = await api("/api/explore", { text, use_agent: !skip && byId("use-agent").checked });
    renderPreference(value);
    byId("brief-status").textContent = "";
  } catch (error) {
    byId("brief-status").textContent = error.message;
  } finally {
    start.disabled = false;
    byId("skip-brief").disabled = false;
  }
}

function rankingFeedback(data, compareWithPrevious) {
  const signals = data.signals;
  const notes = [];
  if (data.mode === "scene") notes.push("当前按空间场景排序。");
  if (data.mode !== "scene") {
    notes.push(signals.explicit_preferences
      ? "已考虑填写的目标氛围、香调、气味和浓淡。"
      : "还没有填写会影响排序的偏好，可在上方补充想要的氛围、气味或浓淡。");
    if (signals.unavailable_notes.length) {
      notes.push("当前组合还没有「" + signals.unavailable_notes.join("、") + "」，未按这些气味加分。");
    }
  }
  if (data.mode === "context") {
    if (signals.affect_state === "not_selected") notes.push("还没有选择现在的状态，情绪未参与排序。");
    else if (signals.affect_state === "conflicting_goal") notes.push("已优先考虑你明确选择的目标氛围，情绪未加分。");
    else notes.push("当前状态可作为辅助排序信号。");
  }
  if (signals.excluded) notes.push("避开项在三种排序中都生效。");
  if (compareWithPrevious && data.results.length && state.results.length) {
    const before = state.results.map((item) => item.id);
    const after = data.results.map((item) => item.id);
    const identical = before.length === after.length && after.every((id, index) => id === before[index]);
    const sameCandidates = before.length === after.length && after.every((id) => before.includes(id));
    if (identical) notes.push("与上一组相比，推荐及顺序相同。");
    else if (sameCandidates) notes.push("与上一组相比，推荐相同，顺序有调整。");
    else notes.push("与上一组相比，推荐组合有变化。");
  }
  return notes.join("");
}

function renderRecommendations(output, results) {
  if (!results.length) {
    if (!output.querySelector(".empty-ranking")) {
      output.replaceChildren(make("p", "没有完全符合条件的组合。可以回到偏好区放宽香薰形式或排除项。", "empty-ranking"));
    }
    return;
  }
  output.querySelector(".empty-ranking")?.remove();
  const existing = new Map(Array.from(output.children, (card) => [card.dataset.id, card]));
  results.forEach((result, index) => {
    const card = existing.get(result.id) || make("article", undefined, "result-card");
    const signature = JSON.stringify([index, result.name, result.notes, result.reasons, result.forms, result.intensity]);
    if (card.dataset.signature !== signature) {
      card.dataset.id = result.id;
      card.dataset.signature = signature;
      const reasons = make("ul");
      reasons.append(...result.reasons.map((reason) => make("li", reason)));
      card.replaceChildren(make("div", String(index + 1).padStart(2, "0"), "rank"),
        make("h3", result.name), make("p", result.notes.map((note) => note.name).join(" · "), "notes"),
        reasons, make("p", "香薰形式 · " + result.forms.join(" / ") + "　·　" + result.intensity, "forms"));
    }
    existing.delete(result.id);
    if (output.children[index] !== card) output.insertBefore(card, output.children[index] || null);
  });
  existing.forEach((card) => card.remove());
}

async function rank(mode, move = true, save = move) {
  if (!state.intent) return;
  const run = ++state.rankingRun;
  const output = byId("result-list");
  const feedback = byId("ranking-feedback");
  const compareWithPrevious = state.hasRanking && state.mode !== mode && !move;
  byId("results").hidden = false;
  byId("share-status").textContent = "";
  if (!state.hasRanking) {
    feedback.textContent = "正在筛选可用气味组合…";
    byId("copy-card").disabled = true;
  }
  output.setAttribute("aria-busy", "true");
  try {
    for (const key of ["scene", "goal", "intensity", "affect"]) state.intent[key] = byId(key).value;
    const data = await api("/api/recommend", { intent: state.intent, mode });
    if (run !== state.rankingRun) return;
    feedback.textContent = rankingFeedback(data, compareWithPrevious);
    renderRecommendations(output, data.results);
    if (move && data.results.length && !byId("discover").hidden) {
      document.dispatchEvent(new CustomEvent("scent:result", { detail: output }));
    }
    state.mode = data.mode;
    state.results = data.results;
    state.hasRanking = true;
    if (save) state.historyId = window.scentHistory.add(data);
    else if (state.historyId) window.scentHistory.update(state.historyId, data);
    refreshHistoryCount();
    byId("copy-card").disabled = !data.results.length;
    document.querySelectorAll("[data-mode]").forEach((item) =>
      item.setAttribute("aria-pressed", String(item.dataset.mode === data.mode))
    );
    const trace = byId("trace-list");
    trace.querySelectorAll(".rank-step").forEach((node) => node.remove());
    trace.append(...data.trace.map((line) => make("li", line, "rank-step")));
    selectedStep(3);
    if (move && !byId("discover").hidden) moveTo("results", "results-title");
  } catch (error) {
    if (run === state.rankingRun) feedback.textContent = error.message;
  } finally {
    if (run === state.rankingRun) output.removeAttribute("aria-busy");
  }
}

function refreshHistoryCount() {
  const total = window.scentHistory.read().length;
  byId("open-history").textContent = total ? "历史记录 " + total : "历史记录";
}

function renderHistory(message = "") {
  const store = window.scentHistory;
  const entries = store.read();
  const list = byId("history-list");
  list.replaceChildren();
  byId("history-status").textContent = message || (
    !store.usable() ? "浏览器拒绝了本地存储，记录仅在本次页面中有效。" :
      entries.length ? "" : "暂无历史。生成一次推荐后，会在这里保存偏好和结果。"
  );
  byId("clear-history").hidden = !entries.length;
  byId("confirm-history-clear").hidden = true;
  const formatter = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeStyle: "short" });
  for (const record of entries) {
    const row = make("article", undefined, "history-entry");
    const copy = make("div");
    copy.append(make("h3", [record.intent.scene, record.intent.goal].filter(Boolean).join(" · ") || "自由选香"),
      make("p", formatter.format(new Date(record.time)) + " · " + labels[record.mode]),
      make("p", record.cards.map(card => card.name).join("、") || "当时无符合条件的组合"));
    const buttons = make("div", undefined, "history-entry-actions");
    const restore = make("button", "恢复", "quiet-button");
    restore.type = "button";
    restore.addEventListener("click", async () => {
      byId("history-dialog").close();
      if (location.hash !== "#discover") history.pushState(null, "", "#discover");
      showView("discover");
      byId("brief").value = "";
      renderPreference({ intent: record.intent, mode: "local", notice: "已恢复历史偏好。",
        trace: ["从当前浏览器恢复用户确认过的偏好"] });
      state.historyId = record.id;
      byId("intent-mode").textContent = "历史记录";
      await rank(record.mode, true, false);
    });
    const remove = make("button", "删除", "quiet-button");
    remove.type = "button";
    remove.addEventListener("click", () => {
      const saved = store.remove(record.id);
      if (state.historyId === record.id) state.historyId = null;
      renderHistory(saved ? "已删除该条记录。" : "该条记录已从当前页面移除，本地存储不可写。");
      refreshHistoryCount();
      (list.querySelector("button") || byId("close-history")).focus();
    });
    buttons.append(restore, remove);
    row.append(copy, buttons);
    list.append(row);
  }
}

function bindHistory() {
  const dialog = byId("history-dialog");
  byId("open-history").addEventListener("click", () => {
    renderHistory();
    dialog.showModal();
  });
  byId("close-history").addEventListener("click", () => dialog.close());
  byId("clear-history").addEventListener("click", () => {
    byId("confirm-history-clear").hidden = false;
    byId("clear-history").hidden = true;
    byId("confirm-clear").focus();
  });
  byId("cancel-clear").addEventListener("click", () => {
    byId("confirm-history-clear").hidden = true;
    byId("clear-history").hidden = false;
    byId("clear-history").focus();
  });
  byId("confirm-clear").addEventListener("click", () => {
    const saved = window.scentHistory.clear();
    state.historyId = null;
    renderHistory(saved ? "已清空当前浏览器的选香历史。" : "当前页面记录已清空，本地存储不可写。");
    refreshHistoryCount();
    byId("close-history").focus();
  });
  window.addEventListener("storage", event => {
    if (event.key !== window.scentHistory.key && event.key !== null) return;
    refreshHistoryCount();
    if (dialog.open) renderHistory();
  });
  refreshHistoryCount();
}

function showFamilies() {
  const strip = byId("family-strip");
  for (const family of ["", ...state.config.families]) {
    const button = make("button", family || "全部");
    button.type = "button";
    button.dataset.family = family;
    button.setAttribute("aria-pressed", String(family === state.family));
    button.addEventListener("click", () => {
      state.family = family;
      state.libraryPage = 1;
      strip.querySelectorAll("button").forEach((item) =>
        item.setAttribute("aria-pressed", String(item.dataset.family === family))
      );
      loadLibrary();
    });
    strip.append(button);
  }
}

const familyVisuals = {
  "Aromatic herb": "rosemary", "Floral": "rose", "White floral": "jasmine",
  "Wood": "cedar", "Oud": "oud", "Powdery": "powder", "Musk": "white_musk",
  "Marine & mineral": "sea_salt", "Earth & moss": "moss", "Gourmand": "vanilla",
  "Amber": "benzoin", "Resin & incense": "frankincense", "Green": "fig_leaf",
  "Spice": "cardamom", "Fruit": "peach", "Citrus": "bergamot", "Smoke & leather": "incense",
  "木质": "cedar", "柑橘": "bergamot", "草本": "rosemary", "花香": "rose",
  "茶香": "green_tea", "青绿": "fig_leaf", "树脂": "frankincense", "美食调": "vanilla",
  "辛香": "cardamom", "水生": "sea_salt", "苔藓": "moss", "烟熏": "incense",
  "果香": "peach", "洁净": "linen",
};

function libraryPicture(item) {
  const name = item.name.toLowerCase().trim();
  const exactNote = item.id ? item : state.noteAliases.get(name);
  const words = " " + name.replace(/[^a-z0-9]+/g, " ").trim() + " ";
  const near = exactNote || state.materialAliases.find(entry => words.includes(entry.words))?.note;
  const noteSlot = window.scentAtlas.slots[near?.id];
  const slot = noteSlot || window.scentAtlas.slots[familyVisuals[item.family] || "cedar"];
  const figure = make("figure", undefined, "note-picture");
  const cell = make("div", undefined, "atlas-cell");
  if (slot) cell.classList.add("atlas-" + slot.sheet, "atlas-slot-" + slot.cell);
  cell.setAttribute("role", "img");
  cell.setAttribute("aria-label", noteSlot ? near.name + "的气味意象" : item.family + "类气味示意");
  figure.append(cell);
  if (!noteSlot) figure.append(make("figcaption", "类别示意"));
  else if (!exactNote) figure.append(make("figcaption", "相近气味意象"));
  return figure;
}

function libraryCard(item) {
  const card = make("article", undefined, "library-card");
  card.append(libraryPicture(item), make("small", [item.family, item.source].filter(Boolean).join(" / ")),
    make("h3", item.name), make("p", item.description || "暂无公开描述。"));
  const aliases = Array.isArray(item.aliases) ? item.aliases.join(" · ") : item.aliases;
  if (aliases || item.origin) {
    const details = make("details");
    details.append(make("summary", "别名与资料"));
    if (aliases) details.append(make("p", "别名：" + aliases));
    if (item.origin) details.append(make("p", "原表来源属性：" + item.origin));
    card.append(details);
  }
  if (typeof item.url === "string" && item.url.startsWith("https://")) {
    const link = make("a", "查看原始词条");
    link.href = item.url;
    link.rel = "noreferrer";
    card.append(link);
  }
  return card;
}

async function loadLibrary() {
  const run = ++state.libraryRun;
  const query = new URLSearchParams({
    q: byId("search").value.trim(),
    family: state.source === "notes" ? state.family : "",
    source: state.source,
    page: String(state.libraryPage),
  });
  const output = byId("library-results");
  output.setAttribute("aria-busy", "true");
  try {
    const data = await api("/api/library?" + query.toString());
    if (run !== state.libraryRun) return;
    const status = byId("library-status");
    const pages = Math.ceil(data.count / data.page_size);
    const records = state.source === "notes" ? data.notes : data.materials;
    const start = (data.page - 1) * data.page_size + 1;
    status.textContent = records.length
      ? "共 " + data.count + " 条，当前显示第 " + start + "–" + (start + records.length - 1) + " 条。"
      : "暂无对应词条，试试其他分类或关键词。";
    output.replaceChildren(...records.map(libraryCard));
    byId("library-pages").hidden = pages <= 1;
    byId("page-number").textContent = "第 " + data.page + " / " + pages + " 页";
    byId("previous-page").disabled = data.page <= 1;
    byId("next-page").disabled = data.page >= pages;
  } catch (error) {
    if (run === state.libraryRun) byId("library-status").textContent = error.message;
  } finally {
    if (run === state.libraryRun) output.removeAttribute("aria-busy");
  }
}

function renderCase(data, id) {
  byId("case-description").textContent = data.case_notes[id] || "";
  const cards = data.details.filter(item => item.case === id).map(item => {
    const card = make("article", undefined, "benchmark-card");
    card.append(make("h3", labels[item.mode]));
    const score = item.ndcg_at_3 === null ? "本项未计入平均" : "NDCG@3 · " + item.ndcg_at_3.toFixed(3);
    card.append(make("small", score));
    if (item.top3.length) {
      const list = make("ol", undefined, "case-ranks");
      item.top3.forEach((candidate, index) => {
        const line = make("li");
        line.append(make("span", data.blend_names[candidate] || candidate),
          make("b", String(item.grades[index]) + " 分"));
        list.append(line);
      });
      card.append(list);
    } else card.append(make("p", "没有符合条件的候选。"));
    return card;
  });
  byId("case-results").replaceChildren(...cards);
}

async function benchmark() {
  try {
    const data = await api("/api/benchmark");
    const totals = data.metrics.scene;
    byId("benchmark-summary").textContent = "同一目录共 " + data.cases + " 条自建试评场景，"
      + totals.scored_cases + " 条纳入平均；" + totals.empty_matches + " 条正确保留空列表。";
    const area = byId("benchmark-results");
    for (const [name, metrics] of Object.entries(data.metrics)) {
      const card = make("article", undefined, "benchmark-card");
      card.append(make("span", labels[name]), make("strong", metrics.ndcg_at_3.toFixed(3)),
        make("small", "候选返回 " + metrics.returned + " 次 · 排除项冲突 " + metrics.conflicts + " 次"));
      area.append(card);
    }
    const preferenceOrder = new Map(data.details.filter(item => item.mode === "preference")
      .map(item => [item.case, JSON.stringify(item.top3)]));
    const changed = data.details.filter(item => item.mode === "context"
      && preferenceOrder.get(item.case) !== JSON.stringify(item.top3)).length;
    const difference = data.metrics.context.ndcg_at_3 - data.metrics.preference.ndcg_at_3;
    const direction = difference > 0 ? "上升" : difference < 0 ? "下降" : "无变化";
    const changeText = difference ? " " + Math.abs(difference).toFixed(3) : "";
    byId("benchmark-observation").textContent = "再加情绪相对加入偏好："
      + changed + " 条用例的前三名或其顺序有变化，平均 NDCG@3 " + direction + changeText + "。";
    const cases = byId("benchmark-case");
    for (const [id, description] of Object.entries(data.case_notes)) {
      cases.add(new Option(id + "｜" + description, id));
    }
    cases.addEventListener("change", () => renderCase(data, cases.value));
    renderCase(data, cases.value);
  } catch (error) {
    byId("benchmark-summary").textContent = error.message;
  }
}

function bind() {
  document.querySelectorAll("[data-example]").forEach((button) => button.addEventListener("click", () => {
    byId("brief").value = button.dataset.example;
    byId("brief").focus();
  }));
  byId("brief-form").addEventListener("submit", (event) => {
    event.preventDefault();
    explore();
  });
  byId("skip-brief").addEventListener("click", () => explore(true));
  byId("preference-form").addEventListener("submit", (event) => {
    event.preventDefault();
    rank("context");
  });
  for (const [id, field] of [["exclude-family","avoid_families"], ["include-note","like_notes"],
                              ["exclude-note","avoid_notes"], ["form-choice","forms"]]) {
    byId(id).addEventListener("change", (event) => {
      const node = event.currentTarget;
      if (field === "forms") state.intent.forms = node.value ? [node.value] : [];
      else {
        if (node.value && !state.intent[field].includes(node.value)) state.intent[field].push(node.value);
        node.value = "";
      }
      renderTags();
    });
  }
  document.querySelectorAll("[data-mode]").forEach((node) =>
    node.addEventListener("click", () => rank(node.dataset.mode, false))
  );
  let pause;
  byId("search").addEventListener("input", () => {
    state.libraryPage = 1;
    window.clearTimeout(pause);
    pause = window.setTimeout(loadLibrary, 150);
  });
  document.querySelectorAll("[data-source]").forEach((node) => {
    node.addEventListener("click", () => {
      window.clearTimeout(pause);
      state.source = node.dataset.source;
      state.libraryPage = 1;
      document.querySelectorAll("[data-source]").forEach((item) => {
        item.setAttribute("aria-pressed", String(item === node));
      });
      byId("family-strip").hidden = state.source !== "notes";
      loadLibrary();
    });
  });
  for (const [id, direction] of [["previous-page", -1], ["next-page", 1]]) {
    byId(id).addEventListener("click", async () => {
      state.libraryPage += direction;
      await loadLibrary();
      if (!byId("library").hidden) byId("library-title").focus();
    });
  }
  byId("edit-description").addEventListener("click", (event) => {
    event.preventDefault();
    byId("brief").focus();
  });
  byId("copy-card").addEventListener("click", async () => {
    const summary = state.results.map((item) => item.name + "｜" + item.notes.map((note) => note.name).join(" · ")
      + "｜" + item.forms.join(" / ")).join("\n");
    try {
      await navigator.clipboard.writeText(summary);
      byId("share-status").textContent = "已复制推荐摘要";
    } catch {
      byId("share-status").textContent = "浏览器未允许使用剪贴板，可从上方手动复制。";
    }
  });
}

async function start() {
  try {
    state.config = await api("/api/status");
    byId("provider-status").textContent = state.config.remote_ready ? "模型服务已配置" : "本机规则 · 可试用";
    byId("cloud-choice").hidden = !state.config.remote_ready;
    byId("catalog-count").textContent = state.config.notes + " 个中文词条 · " + state.config.materials + " 条原料描述";
    state.noteAliases = new Map();
    for (const note of state.config.note_options) {
      for (const alias of [note.name, ...note.aliases]) {
        const key = alias.toLowerCase().trim();
        if (!state.noteAliases.has(key)) state.noteAliases.set(key, note);
      }
    }
    state.materialAliases = [...state.noteAliases].filter(([alias]) => /^[a-z][a-z -]{3,}$/i.test(alias))
      .sort(([left], [right]) => right.length - left.length)
      .map(([alias, note]) => ({ words: " " + alias.replace(/[^a-z]+/g, " ").trim() + " ", note }));
    bind();
    bindHistory();
    showFamilies();
    await Promise.all([loadLibrary(), benchmark()]);
  } catch (error) {
    byId("provider-status").textContent = "启动失败";
    byId("brief-status").textContent = "请确认本机服务已启动。";
  }
}

start();
