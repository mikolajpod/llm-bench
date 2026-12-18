// Etap 5 view — RTX 3090, backend 2.64, new 20-prompt suite (copy of views/etap4.js;
// prompts come from data.prompts, not window.DATA.prompts which is the Etap 3/4 set).
(function () {
  const html = String.raw;

  function escapeHtml(s) {
    if (s == null) return "";
    return String(s)
      .replaceAll("&", "&amp;").replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  }

  function cellGradePill(grade) {
    if (grade == null) return `<span class="grade-pill" style="background:#2a313c">—</span>`;
    const txt = Number.isInteger(grade) ? grade : grade.toFixed(1);  // regrade v2: cell grade = mean of samples
    return `<span class="grade-pill" style="background:${gradeColor(grade)};color:${textOnGrade(grade)}">${txt}</span>`;
  }

  function sampleBlock(s, BL = "16k") {
    const reasoning = s.reasoning && s.reasoning.trim();
    return html`
      <div class="sample-block">
        <div class="sample-head">
          <span><strong>sample ${s.sample_idx}</strong></span>
          <span class="lbl">seed:</span><span class="mono">${s.seed}</span>
          <span class="lbl">temp:</span><span class="mono">${s.temperature}</span>
          <span class="lbl">decode:</span><span class="mono">${s.decode_tok_per_s} t/s</span>
          <span class="lbl">tokenów:</span><span class="mono">${s.predicted_n}</span>
          <span class="lbl">prompt:</span><span class="mono">${s.prompt_n}</span>
          <span class="lbl">wall:</span><span class="mono">${s.wall_seconds}s</span>
          ${s.trunc_flag ? `<span class="tag bad">${s.trunc_flag}</span>` : ""}
          ${s.source32k && s.source32k.startsWith("dogrywka") ? `<span class="tag" title="próbka ucięta na 16k (${s.orig_predicted_n ?? "?"} tok), przeliczona do 32k: ${s.source32k.endsWith("continue") ? "dogenerowanie od zapisanych 16k" : "pełne przeliczenie od zera"}">32k · ${s.source32k.endsWith("continue") ? "dogen." : "od zera"}</span>` : ""}
          ${s.grade != null ? `<span class="lbl">ocena:</span>${cellGradePill(s.grade)}` : ""}
          ${s.source32k === "budget16k" ? `<span class="tag" title="przebieg z budżetem myślenia 16k dał inną odpowiedź niż Etap 5 (tam ${s.orig_predicted_n ?? "—"} tok); ocena z paczek 21–25">budżet 16k</span>` : ""}
          ${s.grade_16k !== undefined ? `<span class="lbl">${BL}:</span>${cellGradePill(s.grade_16k)}` : ""}
          <span class="lbl" style="margin-left:auto">${s.finish_reason || ""}</span>
        </div>
        ${s.grade_note ? `<div class="muted" style="font-size:12px; margin: 4px 0 6px">${escapeHtml(s.grade_note)}</div>` : ""}
        ${s.grade_note_16k ? `<div class="muted" style="font-size:11.5px; margin: 0 0 6px; opacity:.75">${BL}: ${escapeHtml(s.grade_note_16k)}</div>` : ""}
        ${reasoning ? html`
          <details class="sample-reasoning">
            <summary>reasoning trace (${reasoning.length} znaków)</summary>
            <div style="margin-top: 6px">${escapeHtml(reasoning)}</div>
          </details>` : ""}
        <div class="sample-content">${escapeHtml(s.content)}</div>
      </div>
    `;
  }

  // 2026-12-03: one view for two tabs — Etap 5 (32k view, base column 16k) and Etap 5B (WT + reasoning budget 16k,
  // base column E5). cfg: dataKey, pfKey, stages (subnav buttons), title, intro(e4, prompts), replacedTxt(n).
  function renderEtapView(root, cfg) {
    const e4 = window.DATA[cfg.dataKey];
    const BL = e4.base_label || "16k";
    const models = window.DATA.models;
    const prompts = e4.prompts;
    const baseMeta = e4.model_configs;
    const fileMeta = Object.fromEntries(models.map(m => [m.model_key, m]));
    const promptMeta = Object.fromEntries(prompts.map(p => [p.prompt_id, p]));
    const graded = e4.graded_stages || { no_thinking: true, with_thinking: true };

    // 2026-12-05 canonical view: checkbox "z najlepszym drafterem" - per (stage, model) the best drafter's per-prompt
    // speed factors (data.drafters, build_app_data._drafter_factors): sample wall / fw, decode tok/s * ft; the
    // leaderboard is recomputed from the adjusted matrix (grades unchanged - drafters do not change the answers).
    const DR = e4.drafters || null;
    const allIds = new Set(prompts.map(p => p.prompt_id));
    const drCache = {};
    function draftedStage(st) {
      if (drCache[st]) return drCache[st];
      const src = e4[st], dmap = DR?.[st] || {}, matrix = {};
      for (const [m, row] of Object.entries(src.matrix)) {
        const d = dmap[m];
        if (!d) { matrix[m] = row; continue; }
        const nr = {};
        for (const [pid, c] of Object.entries(row)) {
          const fw = d.fw[pid], ft = d.ft[pid] ?? fw;
          if (!fw) { nr[pid] = c; continue; }
          nr[pid] = { ...c, median_decode_tps: c.median_decode_tps ? c.median_decode_tps * ft : c.median_decode_tps,
            samples: (c.samples || []).map(x => ({ ...x,
              wall_seconds: x.wall_seconds ? x.wall_seconds / fw : x.wall_seconds,
              decode_tok_per_s: x.decode_tok_per_s ? x.decode_tok_per_s * ft : x.decode_tok_per_s })) };
        }
        matrix[m] = nr;
      }
      return (drCache[st] = { leaderboard: PromptFilter.filterLeaderboard({ leaderboard: src.leaderboard, matrix }, allIds),
                              matrix });
    }
    function plainStage(st) { return state.dr && DR ? draftedStage(st) : e4[st]; }
    function syntheticAll() {
      const lb = [];
      const matrix = {};
      for (const st of ["no_thinking", "with_thinking"]) {
        const tag = st === "no_thinking" ? "NT" : "WT";
        const sd = plainStage(st);
        if (!sd) continue;
        for (const row of (sd.leaderboard || [])) {
          const k = `${row.model}@${tag}`;
          lb.push({ ...row, model: k });
          matrix[k] = sd.matrix[row.model];
        }
      }
      lb.sort((a, b) => b.avg_grade - a.avg_grade);
      return { leaderboard: lb, matrix };
    }
    const allCache = {};
    function getStageData(s) {
      if (s !== "all") return plainStage(s);
      const k = state.dr && DR ? "dr" : "plain";
      return allCache[k] || (allCache[k] = syntheticAll());
    }

    function decomposeKey(k) {
      const m = k.match(/^(.+)@(NT|WT)$/);
      if (m) return { model: m[1], stage: m[2] === "NT" ? "no_thinking" : "with_thinking" };
      return null;
    }

    const modelMeta = new Proxy(baseMeta, {
      get(target, key) {
        if (key in target) return target[key];
        if (typeof key !== "string") return undefined;
        const d = decomposeKey(key);
        if (!d) return undefined;
        const base = target[d.model];
        if (!base) return undefined;
        const tag = d.stage === "no_thinking" ? "NT" : "WT";
        return { ...base, short_name: `${base.short_name} · ${tag}` };
      },
    });

    // label suffix " · MTP2" for entries shown with their drafter (* = WT speed-up taken from the 32k run: the budget
    // re-run of that drafter is not measured yet)
    const viewMeta = new Proxy(modelMeta, {
      get(target, key) {
        const m = target[key];
        if (!m || !state.dr || !DR || typeof key !== "string") return m;
        let model = key, st = state.stage;
        const dk = decomposeKey(key);
        if (st === "all" && dk) { model = dk.model; st = dk.stage; }
        const d = DR[st]?.[model];
        return d ? { ...m, short_name: `${m.short_name} · ${d.label}${d.est.length ? "*" : ""}` } : m;
      },
    });

    const DEFAULT_DIR = {
      avg_grade: "desc", median_decode_tps: "desc",
      median_predicted_n: "desc", median_wall_seconds: "asc", mean_wall_seconds: "asc", mean_predicted_n: "desc",
    };
    const stage0 = APP_STATE.get("stage", "no_thinking");
    const state = { stage: cfg.stages.includes(stage0) ? stage0 : cfg.stages[0], sortBy: "avg_grade", sortDir: "desc",
                    vbX: APP_STATE.get("vbX", "mean_wall_seconds"), vbZoom: APP_STATE.get("vbZoom", false),
                    pf: APP_STATE.get(cfg.pfKey, "all"), dr: !!(cfg.drKey && APP_STATE.get(cfg.drKey, false)) };
    // Verbosity axis: wall = what you wait (engine speed × answer length + prefill); tokens = length alone.
    const VB = {
      mean_wall_seconds: {
        label: "czas na odpowiedź [s] (średnia, skala log)",
        sub: "średnia ocena vs średni czas odpowiedzi = gadatliwość × szybkość silnika",
        fmt: v => `${v.toFixed(1)} s/odp.`,
        extra: r => ` · ${r.mean_predicted_n} tok/odp. · ${Math.round(r.median_decode_tps || 0)} t/s · trunc ${Math.round(100 * r.trunc_rate)}%`,
      },
      mean_predicted_n: {
        label: "tokenów na odpowiedź (średnia, skala log)",
        sub: "średnia ocena vs średnia długość odpowiedzi (z myśleniem) — sama gadatliwość, bez sprzętu",
        fmt: v => `${Math.round(v)} tok/odp.`,
        extra: r => ` · ${r.mean_wall_seconds?.toFixed(1)} s/odp. · trunc ${Math.round(100 * r.trunc_rate)}%`,
      },
      median_decode_tps: {
        label: "decode tokens/s (mediana, skala log)",
        sub: "średnia ocena vs szybkość generowania — sam silnik × model, bez długości odpowiedzi",
        fmt: v => `${Math.round(v)} t/s`, frontier: "high",
        extra: r => ` · ${r.mean_predicted_n} tok/odp. · ${r.mean_wall_seconds?.toFixed(1)} s/odp.`,
      },
    };

    function setSort(key) {
      if (state.sortBy === key) {
        state.sortDir = state.sortDir === "asc" ? "desc" : "asc";
      } else {
        state.sortBy = key;
        state.sortDir = DEFAULT_DIR[key] || "desc";
      }
      renderAll();
    }

    function sortLeaderboard(lb) {
      const sgn = state.sortDir === "asc" ? 1 : -1;
      const k = state.sortBy;
      return lb.slice().sort((a, b) => {
        const av = a[k], bv = b[k];
        if (av == null && bv == null) return 0;
        if (av == null) return 1;
        if (bv == null) return -1;
        return sgn * (av - bv);
      });
    }

    root.innerHTML = html`
      ${cfg.intro(e4, prompts)}

      <div class="e3-grid">
        <section class="panel">
          <h2>Leaderboard <span class="panel-sub" id="lb-sub"></span></h2>
          <div id="lb-container"></div>
        </section>
        <section class="panel">
          <h2>Quality vs Speed / Gadatliwość <span class="panel-sub" id="vb-sub"></span></h2>
          <div style="display:flex; gap: var(--space-3); margin-bottom: var(--space-3); flex-wrap:wrap">
            <div class="stage-switch" id="vb-switch">
              <button data-x="mean_wall_seconds">czas / odpowiedź</button>
              <button data-x="mean_predicted_n">tokenów / odpowiedź</button>
              <button data-x="median_decode_tps">decode tok/s</button>
            </div>
            <div class="stage-switch">
              <button id="vb-zoom" title="rozciągnij wykres 2× w pionie">zoom 2×</button>
            </div>
          </div>
          <div id="vb-container"></div>
        </section>
        <section class="panel">
          <h2>Heatmap model × prompt <span class="panel-sub">klik na komórkę → odpowiedzi modelu</span></h2>
          <div class="heatmap-wrap" id="hm-container"></div>
        </section>
        <section class="panel">
          <h2>Obcięte odpowiedzi (TRUNC) model × prompt <span class="panel-sub">liczba sampli, które doszły do max_tokens · kolor = udział w komórce · Σ = suma · klik → odpowiedzi</span></h2>
          <div class="heatmap-wrap" id="tr-container"></div>
        </section>
      </div>

      <div class="backdrop" id="backdrop"></div>
      <aside class="drawer" id="drawer">
        <div class="drawer-head">
          <h2 id="drawer-title">…</h2>
          <button class="drawer-close" id="drawer-close" aria-label="zamknij">×</button>
        </div>
        <div class="drawer-body" id="drawer-body"></div>
      </aside>
    `;

    document.getElementById("subnav").innerHTML = `
      <div class="stage-switch" id="stage-switch">
        ${cfg.stages.includes("no_thinking") ? `<button data-stage="no_thinking">no_thinking</button>` : ""}
        <button data-stage="with_thinking">with_thinking${graded.with_thinking ? "" : " ⏳"}</button>
        ${cfg.stages.includes("all") ? `<button data-stage="all">all${graded.with_thinking ? "" : " ⏳"}</button>` : ""}
      </div>
      <div class="pf-wrap" id="e5-pf"></div>
      ${DR ? `<label class="dr-check" title="czasy, tok/s i front Pareto z najlepszym drafterem danego modelu (oceny bez zmian)">
        <input type="checkbox" id="e5-dr"${state.dr ? " checked" : ""}> z najlepszym drafterem</label>` : ""}
    `;
    if (DR) document.getElementById("e5-dr").addEventListener("change", ev => {
      state.dr = ev.target.checked; APP_STATE.set(cfg.drKey, state.dr); renderAll();
    });
    // 2026-11-17: shared prompt filter (charts/promptfilter.js) — recomputes leaderboard + scatter over a subset
    PromptFilter.select(document.getElementById("e5-pf"), prompts, state.pf, v => {
      state.pf = v; APP_STATE.set(cfg.pfKey, v); renderAll();
    });
    const switchEl = document.getElementById("stage-switch");
    for (const b of switchEl.querySelectorAll("button")) b.classList.toggle("active", b.dataset.stage === state.stage);
    for (const btn of switchEl.querySelectorAll("button")) {
      btn.addEventListener("click", () => {
        state.stage = btn.dataset.stage;
        if (cfg.stages.length > 1) APP_STATE.set("stage", state.stage);
        for (const b of switchEl.querySelectorAll("button")) b.classList.toggle("active", b === btn);
        renderAll();
      });
    }

    const vbSwitch = document.getElementById("vb-switch");
    for (const b of vbSwitch.querySelectorAll("button")) b.classList.toggle("active", b.dataset.x === state.vbX);
    for (const btn of vbSwitch.querySelectorAll("button")) {
      btn.addEventListener("click", () => {
        state.vbX = btn.dataset.x;
        APP_STATE.set("vbX", state.vbX);
        for (const b of vbSwitch.querySelectorAll("button")) b.classList.toggle("active", b === btn);
        renderAll();
      });
    }
    const vbZoom = document.getElementById("vb-zoom");
    vbZoom.classList.toggle("active", !!state.vbZoom);
    vbZoom.addEventListener("click", () => {
      state.vbZoom = !state.vbZoom;
      APP_STATE.set("vbZoom", state.vbZoom);
      vbZoom.classList.toggle("active", state.vbZoom);
      renderAll();
    });

    const drawer = document.getElementById("drawer");
    const backdrop = document.getElementById("backdrop");
    function closeDrawer() {
      drawer.classList.remove("open");
      backdrop.classList.remove("show");
    }
    document.getElementById("drawer-close").addEventListener("click", closeDrawer);
    backdrop.addEventListener("click", closeDrawer);
    document.addEventListener("keydown", e => {
      if (e.key === "Escape" && drawer.classList.contains("open")) closeDrawer();
    });

    function openCellDrawer(modelKey, promptId) {
      let realModel = modelKey, realStage = state.stage;
      if (state.stage === "all") {
        const d = decomposeKey(modelKey);
        if (d) { realModel = d.model; realStage = d.stage; }
      }
      document.getElementById("drawer-body").innerHTML = `<div class="loading">wczytywanie odpowiedzi…</div>`;
      drawer.classList.add("open");
      backdrop.classList.add("show");
      loadDetail(e4, realStage, realModel)
        .then(() => renderCellDrawer(modelKey, promptId))
        .catch(e => { document.getElementById("drawer-body").innerHTML = `<div class="loading">błąd: ${e.message}</div>`; });
    }

    function renderCellDrawer(modelKey, promptId) {
      let realModel = modelKey, realStage = state.stage;
      if (state.stage === "all") {
        const d = decomposeKey(modelKey);
        if (d) { realModel = d.model; realStage = d.stage; }
      }
      const cell = ((e4[realStage]?.matrix || {})[realModel] || {})[promptId];
      const p = promptMeta[promptId];
      const m = modelMeta[modelKey];
      const stage = realStage;
      if (!cell || !p) return;

      document.getElementById("drawer-title").innerHTML =
        `<span style="font-size:13px; color:var(--fg-3)">${stage}</span>
         <span style="margin: 0 8px; color:var(--fg-3)">·</span>
         <span style="font-weight:600">${m?.short_name || modelKey}</span>
         <span style="margin: 0 8px; color:var(--fg-3)">·</span>
         <span class="mono">${promptId}</span>`;

      document.getElementById("drawer-body").innerHTML = `
        <div class="drawer-prompt">${escapeHtml(p.prompt)}</div>
        <div style="display:flex; gap: var(--space-3); margin-bottom: var(--space-3); flex-wrap:wrap">
          <span>${cellGradePill(cell.grade)} ocena (średnia próbek)</span>
          ${cell.grade_16k != null && Math.abs(cell.grade_16k - (cell.grade ?? 0)) >= 0.005 ? `<span class="muted">${BL}: ${cell.grade_16k.toFixed(1)}${cell.n_replaced_32k ? ` · ${cfg.replacedTxt(cell.n_replaced_32k)}` : ""}</span>` : ""}
          ${cell.grade_median != null ? `<span class="muted">mediana ${cell.grade_median} · ≥8: ${Math.round(100 * (cell.grade_pass_rate || 0))}%</span>` : ""}
          ${cell.median_decode_tps ? `<span class="muted">${cell.median_decode_tps.toFixed(1)} t/s med.</span>` : ""}
          ${cell.median_predicted_n ? `<span class="muted">${cell.median_predicted_n} tok wygen. (med.)</span>` : ""}
          ${cell.any_truncated ? `<span class="tag bad">truncated</span>` : ""}
          <span class="muted">${cell.n_samples} sample(s)</span>
        </div>
        ${cell.note ? `<div class="drawer-grade-note"><strong>nota oceniającego:</strong> ${escapeHtml(cell.note)}</div>` : ""}
        ${cell.samples.map(x => sampleBlock(x, BL)).join("")}
      `;

      drawer.classList.add("open");
      backdrop.classList.add("show");
    }

    function openModelDrawer(modelKey) {
      let realModel = modelKey, realStage = state.stage;
      if (state.stage === "all") {
        const d = decomposeKey(modelKey);
        if (d) { realModel = d.model; realStage = d.stage; }
      }
      const stage = realStage;
      const m = modelMeta[modelKey];
      const cfg = baseMeta[realModel] || {};
      const diskModel = cfg.file_model_key ? fileMeta[cfg.file_model_key] : null;
      const stageMatrix = e4[stage]?.matrix?.[realModel] || {};

      document.getElementById("drawer-title").innerHTML =
        `<span style="font-size:13px; color:var(--fg-3)">${stage}</span>
         <span style="margin: 0 8px; color:var(--fg-3)">·</span>
         <span style="font-weight:600">${m?.short_name || modelKey}</span>
         <span style="margin: 0 8px; color:var(--fg-3)">·</span>
         <span class="muted">wszystkie prompty</span>`;

      const runtimeBlock = `
        <div class="drawer-grade-note" style="border-left-color: var(--accent)">
          <div style="font-weight:600; margin-bottom: 6px">Runtime config (Etap 5)</div>
          <div style="display:grid; grid-template-columns: 160px 1fr; gap: 4px var(--space-3); font-size:12px">
            ${diskModel ? `<div class="muted">plik na dysku</div><div><span class="mono">${escapeHtml(diskModel.display_name)}</span> · <span class="muted">${escapeHtml(diskModel.quant)}</span></div>` : ""}
            ${diskModel ? `<div class="muted">params</div><div><span class="mono">${escapeHtml(diskModel.params_str || "?")}</span> · <span class="muted">arch ${escapeHtml(diskModel.arch)}</span></div>` : ""}
            ${cfg.engine_note ? `<div class="muted">silnik</div><div style="font-size:11.5px">${escapeHtml(cfg.engine_note)}</div>` : ""}
            <div class="muted">thinking</div><div class="mono">${escapeHtml(cfg.thinking_mode || "—")}</div>
            <div class="muted">-ngl</div><div class="mono">${cfg.ngl ?? "—"}</div>
            ${cfg.n_cpu_moe != null ? `<div class="muted">--n-cpu-moe</div><div class="mono">${cfg.n_cpu_moe}</div>` : ""}
            <div class="muted">-c (ctx)</div><div class="mono">${cfg.ctx_used ?? "—"}</div>
            ${cfg.template_kwargs ? `<div class="muted">template kwargs</div><div class="mono" style="font-size:11px">${escapeHtml(JSON.stringify(cfg.template_kwargs))}</div>` : ""}
            ${cfg.sampler_override ? `<div class="muted">sampler override</div><div class="mono" style="font-size:11px">${escapeHtml(JSON.stringify(cfg.sampler_override))}</div>` : ""}
            ${diskModel ? `<div class="muted">file_path</div><div class="mono muted" style="font-size:10.5px; word-break:break-all">${escapeHtml(diskModel.file_path)}</div>` : ""}
          </div>
        </div>
      `;

      document.getElementById("drawer-body").innerHTML = `
        ${runtimeBlock}
        <div style="margin: var(--space-3) 0; color: var(--fg-3); font-size: 12px">
          Klik na wiersz, żeby zobaczyć pełne odpowiedzi.
        </div>
        <table style="width:100%; border-collapse: collapse">
          <thead>
            <tr style="text-align:left; color:var(--fg-3); font-size:11px; text-transform:uppercase">
              <th style="padding:6px 8px">prompt</th>
              <th style="padding:6px 8px; text-align:center">ocena</th>
              <th style="padding:6px 8px; text-align:center">${BL}</th>
              <th style="padding:6px 8px; text-align:right">tok/s</th>
              <th style="padding:6px 8px; text-align:right">tokenów</th>
              <th style="padding:6px 8px; text-align:center">trunc</th>
            </tr>
          </thead>
          <tbody>
          ${prompts.map(p => ({ p, cell: stageMatrix[p.prompt_id] })).map(({ p, cell }) => `
            <tr class="row-click" data-prompt="${p.prompt_id}" style="border-top:1px solid var(--border); cursor:pointer">
              <td style="padding:8px"><span class="mono" style="font-size:11px">${p.prompt_id}</span></td>
              <td style="padding:8px; text-align:center">${cellGradePill(cell?.grade)}</td>
              <td style="padding:8px; text-align:center" class="mono muted">${cell?.grade_16k != null && Math.abs(cell.grade_16k - (cell.grade ?? 0)) >= 0.005 ? cell.grade_16k.toFixed(1) : ""}</td>
              <td style="padding:8px; text-align:right" class="mono">${cell?.median_decode_tps?.toFixed(1) || "—"}</td>
              <td style="padding:8px; text-align:right" class="mono">${cell?.median_predicted_n || "—"}</td>
              <td style="padding:8px; text-align:center">${cell?.any_truncated ? "⚠" : ""}</td>
            </tr>
          `).join("")}
          </tbody>
        </table>
      `;
      document.querySelectorAll("#drawer-body .row-click").forEach(r => {
        r.addEventListener("click", () => openCellDrawer(modelKey, r.dataset.prompt));
      });

      drawer.classList.add("open");
      backdrop.classList.add("show");
    }

    function renderPlaceholder(title, msg) {
      document.getElementById("lb-sub").textContent = "";
      document.getElementById("lb-container").innerHTML =
        `<div class="loading" style="padding:40px 24px; text-align:left; line-height:1.6">
           <div style="font-size:15px; font-weight:600; margin-bottom:8px">${title}</div>
           <div class="muted">${msg}</div>
         </div>`;
      document.getElementById("vb-container").innerHTML =
        `<div class="loading" style="padding:24px" class="muted">—</div>`;
      document.getElementById("hm-container").innerHTML =
        `<div class="loading" style="padding:24px" class="muted">—</div>`;
    }

    function renderAll() {
      const stage = state.stage;
      // WT and synthetic "all" are placeholders until WT is graded.
      if ((stage === "with_thinking" || stage === "all") && !graded.with_thinking) {
        const what = stage === "all" ? "Widok „all” (NT + WT łącznie)" : "Scena with_thinking";
        renderPlaceholder(
          `${what} — oceny WT jeszcze nie gotowe ⏳`,
          `Bieg with_thinking został wykonany (odpowiedzi w <code>result_etap4_with_thinking.jsonl</code>), ` +
          `ale ocena manualna 0–10 dla tej sceny jest w kolejnym kroku. ` +
          `Na razie dostępna jest scena <strong>no_thinking</strong> — przełącz w panelu wyżej.`
        );
        return;
      }
      const data = getStageData(stage);
      const filtered = state.pf === "all" ? data.leaderboard
        : PromptFilter.filterLeaderboard(data, PromptFilter.ids(prompts, state.pf));
      const sorted = sortLeaderboard(filtered);
      const sortLabel = `${state.sortBy} ${state.sortDir === "asc" ? "↑" : "↓"}`;
      document.getElementById("lb-sub").textContent =
        `${sorted.length} modeli · sort: ${sortLabel}` + (state.pf === "all" ? "" : ` · prompty: ${PromptFilter.label(prompts, state.pf)}`);
      const sortedData = { leaderboard: sorted, matrix: data.matrix };
      renderLeaderboard(document.getElementById("lb-container"), sorted, viewMeta, {
        onClickModel: openModelDrawer,
        baseLabel: BL, newLabel: cfg.newLabel, replacedTxt: cfg.replacedTxt,
        onSortClick: setSort,
        currentSort: state.sortBy,
        currentDir: state.sortDir,
      });
      const vb = VB[state.vbX];
      document.getElementById("vb-sub").textContent = vb.sub + (state.pf === "all" ? "" : ` · prompty: ${PromptFilter.label(prompts, state.pf)}`) +
        (state.dr && DR ? " · z najlepszym drafterem (* = przyspieszenie zmierzone przy 32k bez limitu myślenia)" : "");
      renderScatter(document.getElementById("vb-container"), sorted, viewMeta, {
        onClickModel: openModelDrawer, xKey: state.vbX, xLabel: vb.label, xFmt: vb.fmt,
        xLog: true, frontier: vb.frontier || "low", tooltipExtra: vb.extra,
        hScale: state.vbZoom ? 2 : 1,
      });
      linkLeaderboardScatter(document.getElementById("lb-container"), document.getElementById("vb-container"));
      renderHeatmap(document.getElementById("hm-container"), sortedData, viewMeta, prompts, { onClick: openCellDrawer });
      renderTruncHeatmap(document.getElementById("tr-container"), sortedData, viewMeta, prompts, { onClick: openCellDrawer });
    }

    renderAll();
  }

  window.renderEtap5 = root => renderEtapView(root, {
    dataKey: "etap5", pfKey: "e5PF", stages: ["no_thinking", "with_thinking", "all"], newLabel: "32k",
    replacedTxt: n => `${n} próbek przeliczonych do 32k`,
    intro: (e4, prompts) => html`
      <h1 class="section-title">E5 limity — 16k vs 32k (Etap 5)</h1>
      <p class="section-sub">
        <strong>Hardware:</strong> RTX 3090 24 GB · llama-server 2.64 natywnie, zamrożony layout/ctx per model (bez <code>--fit</code>), KV f16.
        <strong>Prompty:</strong> nowy zestaw ${prompts.length} promptów (8 z Etapu 4 + 12 nowych z ocenami maszynowymi), max_tokens 16000,
        <strong>dogrywka do 32000</strong> (2026-11-08…11): każdy test ucięty na 16k (351 próbek) przeliczony do 32k — dogenerowanie od zapisanych 16k
        (prefiks zweryfikowany tokenizerem) albo od zera; ocena tych próbek (paczki 8–10) zastępuje ocenę z 16k. Bez dogrywki: Nanbeige i <code>longctx_qa_hard</code>.
        Kolumna <strong>Δ 16k</strong> i przerywana kreska na pasku = wynik przy limicie 16k; próbki z dogrywki mają znacznik <span class="tag">32k</span> i ocenę z 16k obok.
        <strong>Zakres:</strong> ${e4.no_thinking.leaderboard.length} wpisów no_thinking,
        ${e4.with_thinking.leaderboard.length} with_thinking × 5 sampli; sampler producenta.
        Muse-Glimmer nie ma wyłącznika thinking — <span class="mono">@low</span> to <code>reasoning_strength=low</code> (WT).
        Nanbeige NT bez longctx (19 promptów), Olmo-3-Think N=3.
        <strong>Oceny (2026-11-04):</strong> ślepa ocena Sonnet 5.5 wg <code>eval_etap5/benchmark_criteria_v3.md</code> v3.1
        + sprawdzenia maszynowe (pytest z mutantami, PostgreSQL 16, javac doclint, testy Java, liczenie słów, longctx);
        ocena komórki = <strong>średnia próbek</strong>. Kontrole (gemma-4-12b NT, gemma-4-e4b WT) w każdej z 7 paczek.
        <strong>Strata (paczka 11, 2026-11-11):</strong> Qwen3.8-Flash-Next na silniku <strong>Strata v0.2.13.1 / engine 0.1.59</strong>, pełny przebieg od nowa przy max_tokens 32000 i zegarach jak llama (mem P3, core ≤1000)
        (wpisy <span class="mono">strata/…</span>: IQ2_XS, Swift 1.5, Coder IQ1_M; low-RAM, KV int8, MTP) — WT na <code>reasoning_effort=medium</code>, Swift na domyślnym.
        Δ 16k dla Straty = różnica względem starego przebiegu 0.1.56 (P2, 16k, paczka 7) — w granicach szumu; Strata <strong>nie jest powtarzalna</strong> przy stałym seedzie (test 2026-11-11).
        <strong>all</strong> łączy NT i WT. Klik w nazwę modelu lub komórkę → szczegóły.
      </p>
    `,
  });

  window.renderEtap5B = root => renderEtapView(root, {
    dataKey: "etap5b", pfKey: "e5bPF", stages: ["with_thinking"], newLabel: "budżet 16k",
    replacedTxt: n => `${n} próbek zmienionych przez budżet`,
    intro: (e4, prompts) => html`
      <h1 class="section-title">E5 limity — 32k vs limit myślenia 16k (Etap 5B)</h1>
      <p class="section-sub">
        <strong>Co to jest:</strong> powtórka Etapu 5 (WT, ${prompts.length} promptów × 5 próbek, te same seedy, sampler, layout i warunki: mem P3, core ≤1000, sesja zablokowana)
        z limitem myślenia <strong>16384 tokenów</strong> (2026-11-29…12-03). llama.cpp: per-request <code>reasoning_budget_tokens</code>; po wyczerpaniu budżetu wstawiane jest
        zdanie zamykające Qwena („Considering the limited time by the user, I have to give the solution based on the thinking directly now.”) i model pisze odpowiedź; max_tokens 32000.
        Budżet ogranicza tylko myślenie — sama odpowiedź może nadal dojść do limitu.
        <strong>Próbki:</strong> gdy odpowiedź z budżetem jest identyczna jak w Etapie 5 (myślenie zmieściło się w budżecie), zostaje próbka i ocena z E5;
        zmienione próbki mają znacznik <span class="tag">budżet 16k</span>, nową ocenę (ślepy Sonnet, kryteria v3.3, paczki 21–25, max 7 wpisów na plik + kontrole) i ocenę z E5 obok.
        Kolumna <strong>Δ E5</strong> i przerywana kreska na pasku = wynik w Etapie 5 (limit 32k bez budżetu). Dryf oceniania na kotwicach (odpowiedzi E5 ocenione ponownie): −0.02 / +0.03.
        <strong>Strata</strong> (Flash-Next, Swift 1.5, Coder): pełna powtórka (niepowtarzalna przy stałym seedzie), tekst zamykający podmieniony na zdanie Qwena; różnice ±0.3 to szum.
        <strong>Ternary Bonsai 27B</strong> (PrismML, v1 / v2 / v2.5, wagi trójkowe g128): nowe wpisy, tylko przebieg z budżetem (stock llama.cpp b12651), bez kolumny Δ.
        Klik w nazwę modelu lub komórkę → szczegóły.
      </p>
    `,
  });
  // 2026-12-05 (user): the CANONICAL Etap 5 - one configuration per model (NT: 32k; WT: 32k + thinking budget 16k),
  // speeds without drafters, checkbox = best drafter per model. The limit comparison = tab "E5 limity" below.
  window.renderEtap5C = root => renderEtapView(root, {
    dataKey: "etap5c", pfKey: "e5cPF", drKey: "e5cDraft", stages: ["no_thinking", "with_thinking", "all"],
    newLabel: "", replacedTxt: n => "",
    intro: (e4, prompts) => html`
      <h1 class="section-title">Etap 5 — RTX 3090 · konfiguracja kanoniczna</h1>
      <p class="section-sub">
        <strong>Jedna konfiguracja na model:</strong> no_thinking = <code>max_tokens 32000</code>;
        with_thinking = <code>max_tokens 32000</code> + <strong>limit myślenia 16384</strong> (po wyczerpaniu wstawiane zdanie zamykające Qwena, model pisze odpowiedź).
        Porównanie limitów (16k / 32k / bez limitu myślenia) jest w zakładce <a href="#/etap5lim">E5 limity</a>.
        <strong>Sprzęt i warunki:</strong> RTX 3090 24 GB, zamrożony layout/ctx per model, KV f16, pamięć P3 + rdzeń ≤1000 MHz, sesja zablokowana, monitor wyłączony;
        ${prompts.length} promptów × 5 próbek (seedy 43–47), sampler producenta.
        <strong>Oceny:</strong> ślepy Sonnet wg <code>eval_etap5/benchmark_criteria_v3.md</code> + sprawdzenia maszynowe; ocena komórki = średnia próbek; kotwice i kontrole w każdej paczce.
        <strong>Prędkość zawsze bez dekodowania spekulatywnego.</strong> Strata (wpisy <span class="mono">strata/…</span>) biegła z MTP / DSpark — jej czasy to szacunek bez draftu
        z osobnego pomiaru (2026-12-04/05, walidacja ≤2.4% na łącznym czasie). Szybszy silnik (Strata ~1.6× llama.cpp na tych samych wagach) jest traktowany jako uczciwa przewaga.
        <strong>Checkbox „z najlepszym drafterem”</strong> (u góry): dla modeli z drafterem (MTP / DFlash / DSpark) czasy i tok/s z najszybszym z nich — mnożnik per prompt z pomiaru seed 43
        (Strata: te same odpowiedzi), oceny bez zmian. Nazwa dostaje dopisek drafteru; <strong>*</strong> = przyspieszenie zmierzone przy 32k bez limitu myślenia (pomiar z limitem jeszcze nie gotowy).
        Szczegóły drafterów: zakładka <a href="#/drafters">Drafters</a>.
        <strong>all</strong> łączy NT i WT. Klik w nazwę modelu lub komórkę → szczegóły.
      </p>
    `,
  });

  // "E5 limity": the old Etap 5 (16k vs 32k) and Etap 5B (32k vs thinking budget 16k) views behind one switch
  window.renderEtap5Limits = (root, which) => {
    const cur = which || APP_STATE.get("e5limWhich", "etap5");
    root.innerHTML = `
      <div class="stage-switch" id="lim-switch" style="margin: var(--space-3) 0">
        <button data-w="etap5">16k vs 32k (Etap 5)</button>
        <button data-w="etap5b">32k vs limit myślenia 16k (Etap 5B)</button>
      </div>
      <p class="muted" style="margin:0 0 var(--space-3)">Archiwum porównania limitów, stan na 2026-12-05 — nowe modele trafiają tylko do kanonicznego <a href="#/etap5">Etapu 5</a>.</p>
      <div id="lim-view"></div>`;
    const sw = document.getElementById("lim-switch");
    for (const b of sw.querySelectorAll("button")) {
      b.classList.toggle("active", b.dataset.w === cur);
      b.addEventListener("click", () => { APP_STATE.set("e5limWhich", b.dataset.w); window.renderEtap5Limits(root, b.dataset.w); });
    }
    const v = document.getElementById("lim-view");
    (cur === "etap5b" ? window.renderEtap5B : window.renderEtap5)(v);
  };
})();
