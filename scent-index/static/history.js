"use strict";

window.scentHistory = (() => {
  const key = "scent-index.recommendation-history.v1";
  const limit = 30;
  const fields = ["scene", "goal", "intensity", "affect"];
  const lists = ["like_notes", "avoid_notes", "like_families", "avoid_families", "forms", "avoid_forms"];
  const modes = ["scene", "preference", "context"];
  let session = [];
  let usable = true;

  function valid(entry) {
    return entry && typeof entry.id === "string" &&
      Number.isFinite(entry.time) && !isNaN(new Date(entry.time)) &&
      modes.includes(entry.mode) && entry.intent &&
      fields.every(field => typeof entry.intent[field] === "string") &&
      lists.every(field => Array.isArray(entry.intent[field]) &&
        entry.intent[field].every(value => typeof value === "string")) &&
      Array.isArray(entry.cards) && entry.cards.every(card => card && typeof card.name === "string");
  }

  function read() {
    if (!usable) return session.slice();
    try {
      const raw = JSON.parse(localStorage.getItem(key) || "[]");
      session = Array.isArray(raw) ? raw.filter(valid).slice(0, limit) : [];
      usable = true;
    } catch {
      usable = false;
    }
    return session.slice();
  }

  function write(entries) {
    session = entries.slice(0, limit);
    try {
      localStorage.setItem(key, JSON.stringify(session));
      usable = true;
    } catch {
      usable = false;
    }
    return usable;
  }

  function add(data) {
    const entries = read();
    const intent = data.intent;
    const signature = JSON.stringify(intent);
    const current = entries[0];
    const id = current && JSON.stringify(current.intent) === signature ? current.id : crypto.randomUUID();
    write([{ id, time: Date.now(), mode: data.mode, intent,
      cards: data.results.map(result => ({ name: result.name, forms: result.forms })) },
      ...entries.filter(entry => entry.id !== id)]);
    return id;
  }

  function update(id, data) {
    const entries = read();
    const record = entries.find(entry => entry.id === id);
    if (!record || JSON.stringify(record.intent) !== JSON.stringify(data.intent)) return;
    write(entries.map(entry => entry.id !== id ? entry : {
      ...entry, mode: data.mode, cards: data.results.map(result => ({ name: result.name, forms: result.forms })),
    }));
  }

  return {
    key, read, add, update, usable: () => usable,
    remove: id => write(read().filter(entry => entry.id !== id)),
    clear: () => write([]),
  };
})();
