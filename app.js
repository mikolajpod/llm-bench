// app.js — router + dispatcher (classic script, no modules; works on file://)

// Sample content/reasoning live in data/<exp>/<nt|wt>_NN.js (split_details in build_app_data.py).
// loadDetail injects that script once and merges the texts into the matrix cells in place.
// Returns a Promise; resolves immediately when already merged (or the data was never split).
// 2026-12-05: files are content-addressed (data/details/<sha>.js) and shared by views with the same answers, so the
// script is loaded once per FILE (key = its path) and merged once per (view, stage, model).
window.loadDetail = (function () {
  const files = {}, merged = {};
  function loadFile(rel) {
    if (files[rel]) return files[rel];
    return (files[rel] = new Promise((resolve, reject) => {
      const el = document.createElement("script");
      el.src = "data/" + rel;
      el.onload = () => resolve((window.DATA_DETAIL || {})[rel] || {});
      el.onerror = () => { delete files[rel]; reject(new Error("nie udało się wczytać " + rel)); };
      document.head.appendChild(el);
    }));
  }
  // index[stage][model] = {prompt_id: file} (one file per cell: identical cells of different views share it)
  return function (data, stage, model) {
    const idx = data.detail_index?.[stage]?.[model];
    if (!idx) return Promise.resolve();
    const key = `${data.detail_name}|${stage}|${model}`;
    if (merged[key]) return merged[key];
    const row = data[stage]?.matrix?.[model] || {};
    return (merged[key] = Promise.all(Object.entries(idx).map(([pid, rel]) => loadFile(rel).then(arr => {
      (row[pid]?.samples || []).forEach((s, i) => Object.assign(s, (arr || [])[i] || {}));
    }))).catch(e => { delete merged[key]; throw e; }));
  };
})();

// UI state shared by all views and kept across reloads (stage NT/WT/all, scatter axis, zoom).
// Defined at load time, before any view renders.
window.APP_STATE = (function () {
  const PREFIX = "llmbench.";
  const mem = {};
  return {
    get(k, def) {
      if (k in mem) return mem[k];
      try { const v = localStorage.getItem(PREFIX + k); if (v != null) return (mem[k] = JSON.parse(v)); } catch (e) {}
      return def;
    },
    set(k, v) {
      mem[k] = v;
      try { localStorage.setItem(PREFIX + k, JSON.stringify(v)); } catch (e) {}
    },
  };
})();
(function () {
  const VIEW = document.getElementById("view");
  const TABS = document.getElementById("tabs");
  const STATUS = document.getElementById("footer-status");

  const ROUTES = {
    "models": () => window.renderModels(VIEW),
    "experiment3": () => window.renderExperiment3(VIEW),
    "etap4": () => window.renderEtap4(VIEW),
    "etap5": () => window.renderEtap5C(VIEW),          // 2026-12-05: canonical view
    "etap5lim": () => window.renderEtap5Limits(VIEW),  // old Etap 5 / 5B (limit comparison)
    "etap5b": () => window.renderEtap5Limits(VIEW, "etap5b"),
    "quant": () => window.renderQuant(VIEW),
    "drafters": () => window.renderDrafters(VIEW),
    "kvq": () => window.renderKVQ(VIEW),
    "help": () => window.renderHelp(VIEW),
  };
  const DEFAULT_VIEW = "experiment3";

  function currentView() {
    let hash = location.hash.replace(/^#\//, "");
    if (hash === "mtp") hash = "drafters";  // 2026-11-17: MTP tab merged into Drafters (history block)
    return ROUTES[hash] ? hash : DEFAULT_VIEW;
  }

  function setActiveTab(name) {
    for (const t of TABS.querySelectorAll(".tab")) {
      t.classList.toggle("active", t.dataset.view === name);
    }
  }

  const SUBNAV = document.getElementById("subnav");
  function route() {
    const v = currentView();
    setActiveTab(v);
    SUBNAV.innerHTML = "";  // views populate this if they want a sticky subnav
    VIEW.innerHTML = `<div class="loading">renderowanie…</div>`;
    STATUS.textContent = `widok: ${v}`;
    try {
      ROUTES[v]();
      STATUS.textContent = `widok: ${v} · gotowe`;
    } catch (e) {
      VIEW.innerHTML = `<div class="loading">błąd: ${e.message}<br><pre style="text-align:left">${(e.stack || "").replace(/</g, "&lt;")}</pre></div>`;
      STATUS.textContent = `błąd: ${e.message}`;
      console.error(e);
    }
  }

  window.addEventListener("hashchange", route);

  function boot() {
    if (!window.DATA || !window.DATA.models || !window.DATA.prompts || !window.DATA.experiment3) {
      VIEW.innerHTML = `<div class="loading">błąd: brak danych. Uruchom <code>build_app_data.py</code>.</div>`;
      STATUS.textContent = "brak danych";
      return;
    }
    if (!location.hash) location.hash = `#/${DEFAULT_VIEW}`;
    else route();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
