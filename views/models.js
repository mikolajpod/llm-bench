// Models view — all GGUF LLMs on disk, pure static info.
// Runtime config (ngl, n_cpu_moe, ctx_used, sampler) lives in experiment views.
// 2026-12-08: drafter cards (DFlash / DSpark / MTP assistant), merged split GGUFs, disk location
// (C: / D: junction / D: / E: archive), "zastąpiony" tag from eval_etap5/canonical_models.json.
(function () {
  const html = String.raw;

  function fmtCtx(n) {
    if (!n) return "—";
    if (n >= 1024 * 1024) return (n / 1024 / 1024).toFixed(1).replace(".0", "") + "M";
    if (n >= 1024) return (n / 1024).toFixed(0) + "K";
    return String(n);
  }


  function expUsageBadge(m) {
    if (m.kind === "drafter") return "";  // drafters run next to a target model; their numbers are in the Drafters tab
    if (!m.used_by_experiments || !m.used_by_experiments.length) {
      return `<span class="tag" title="brak runów z tym modelem">unused</span>`;
    }
    const exps = [...new Set(m.used_by_experiments.map(e => e.experiment))];
    return exps.map(e =>
      `<span class="tag" style="background:rgba(76,209,129,0.12); color:var(--good); border-color:rgba(76,209,129,0.4)" title="testowany w eksperymencie ${e}">exp ${e}</span>`
    ).join("");
  }

  function modelCard(m) {
    const ownerTag = m.is_unsloth
      ? `<span class="tag unsloth">unsloth</span>` : "";
    const offline = m.on_disk === false;
    const offlineTag = !offline ? "" : m.archived
      ? `<span class="tag" style="background:rgba(153,153,153,0.14); color:var(--muted); border-color:rgba(153,153,153,0.4)" title="plik przeniesiony do archiwum na dysku zewnętrznym (E:\\llm_archive\\lmstudio_models) — LM Studio go nie widzi; do ponownego uruchomienia skopiować na D:\\models i odtworzyć junction. Karta z cache, wyniki eksperymentów pozostają aktualne.">archiwum E:</span>`
      : `<span class="tag" style="background:rgba(153,153,153,0.14); color:var(--muted); border-color:rgba(153,153,153,0.4)" title="plik GGUF nieobecny na dysku — karta odtworzona z cache (metadane z ostatniego skanu). Wyniki eksperymentów pozostają aktualne.">offline</span>`;
    const replacedTag = (m.replaced_by || []).map(k =>
      `<span class="tag warn" title="w kanonicznym widoku Etapu 5 zastąpiony przez ${k} (eval_etap5/canonical_models.json); wyniki tego pliku zostają w zakładce E5 limity">zastąpiony → ${k}</span>`
    ).join("");
    const quirkTags = (m.quirk_tags || []).map(t => {
      const titles = {
        PLE: "Per-Layer Embeddings — część wag siedzi na CPU/RAM, ładowane just-in-time per warstwę. Tłumaczy różnicę między liczbą parametrów na dysku a 'effective' rozmiarem (E4B przy 7.5B fizycznych).",
        MTP: "Multi-Token Prediction — dodatkowe głowy predykcyjne (jak w DeepSeek-V3). Bez flag w llama-server siedzą bez ruchu; przy włączeniu self-speculative decoding mogą dać ~1.5-2× szybsze decode.",
        "inline-think": "Model rozumujący na bazie qwen2 (brak natywnego kanału reasoning) — wypluwa <think>…</think> inline w content. Backend 2.22 (common_chat_parse) wywala wtedy HTTP 500 na części próbek; fix = reasoning_format=none w requeście.",
        "hybrid-conv": "Hybryda LFM2: większość warstw to double-gated short-conv (LIV), tylko nieliczne to GQA attention. KV cache rośnie wyłącznie na warstwach attention — stąd bardzo mały KV/token mimo dużego modelu.",
        engram: "Qwen4: haszowana tablica embeddingów n-gramów (engram, tensor per_layer_token_embd) w osobnym shardzie GGUF — liczona w params (stąd ~56B przy '35B-A3B'), ale nie siedzi w VRAM: w runtime -ot per_layer_token_embd=CPU + --lazy-mode on, czytana leniwie z SSD (dlatego plik zostaje na C:).",
        drafter: "Drafter do speculative decoding (DFlash / DSpark / głowa MTP w osobnym pliku) — nie działa samodzielnie, ładowany obok modelu docelowego. Pomiary przyspieszenia: zakładka Drafters i checkbox 'z najlepszym drafterem' w Etapie 5.",
      };
      return `<span class="tag quirk" title="${titles[t] || t}">${t}</span>`;
    }).join("");
    const moeBlock = m.n_experts ? html`
      <div class="card-stat"><span class="k">experts</span><span class="v">${m.n_experts} · aktywnych ${m.n_active_experts}</span></div>
    ` : "";

    // Sliding-window models (Gemma 4 etc.): KV/token is the INITIAL growth rate;
    // most layers cap at the window so KV @ ctx is far below ctx × KV/token.
    // Show init→effective and explain, so the two numbers aren't read as a bug.
    const kvCapped = m.kv_capped;
    const kvTokVal = kvCapped && m.kv_per_token_eff_q8_human
      ? `${m.kv_per_token_q8_human} → ${m.kv_per_token_eff_q8_human}`
      : (m.kv_per_token_q8_human || "—");
    const kvTokTitle = kvCapped
      ? `Sliding window (okno ${m.sliding_window} tok): wzrost początkowy ${m.kv_per_token_q8_human}/tok spada do ~${m.kv_per_token_eff_q8_human}/tok przy ctx natywnym, bo warstwy sliding przestają rosnąć po zapełnieniu okna. Dlatego ctx × KV/token ≠ KV @ ctx natywny.`
      : `Bajty KV cache na token (Q8), suma po warstwach attention. Dla modeli dense: KV @ ctx = ctx × KV/token.`;
    const kvTokTitleFull = m.kv_note ? `${m.kv_note} ${kvTokTitle}` : kvTokTitle;
    const kvCtxTitle = kvCapped
      ? `Realne KV przy ctx natywnym z uwzględnieniem capów sliding-window — NIE ctx × KV/token.`
      : `KV cache przy ctx natywnym (= ctx × KV/token dla modeli bez sliding window).`;
    const kvTokLabel = kvCapped ? "KV/token @Q8 (init→eff)" : "KV/token @Q8";

    return html`
      <div class="card" data-family="${m.family}" data-model="${m.model_key}" ${offline ? 'data-offline="1" style="opacity:0.72"' : ""}>
        <div class="card-title">
          <span class="family-bar" style="background:${m.family_color}"></span>
          <span class="name">${m.display_name}</span>
          ${ownerTag}${offlineTag}${quirkTags}${replacedTag}${expUsageBadge(m)}
        </div>
        <div class="muted mono" style="font-size:11px">${m.model_key}</div>
        <div style="display:grid; grid-template-columns: 1fr 1fr; gap: 2px var(--space-3); margin-top: 8px">
          <div class="card-stat"><span class="k">family</span><span class="v">${m.family}</span></div>
          <div class="card-stat"><span class="k">params</span><span class="v" ${m.params_ple ? `title="w tym tablica per_layer_token_embd (PLE / engram): ${fmtParams(m.params_ple)} — trzymana poza VRAM"` : ""}>${m.params_str || "?"}${m.params_ple ? ` <span class="muted">(PLE ${fmtParams(m.params_ple)})</span>` : ""}</span></div>
          <div class="card-stat"><span class="k">quant</span><span class="v mono">${m.quant}</span></div>
          <div class="card-stat"><span class="k">size</span><span class="v" ${shardsTitle(m)}>${m.file_size_human}${m.shards && m.shards.length > 1 ? ` <span class="muted">(${m.shards.length} pliki)</span>` : ""}</span></div>
          <div class="card-stat"><span class="k">arch</span><span class="v mono">${m.arch}</span></div>
          <div class="card-stat"><span class="k">layers</span><span class="v">${m.n_layers ?? "—"}</span></div>
          <div class="card-stat" style="grid-column: 1 / -1"><span class="k">attention</span><span class="v">${m.attention_label || "—"}</span></div>
          <div class="card-stat"><span class="k">heads (Q/KV)</span><span class="v">${m.n_heads ?? "—"} / ${m.n_kv_heads ?? "—"}</span></div>
          <div class="card-stat"><span class="k">head_dim</span><span class="v">${m.head_dim ?? "—"}</span></div>
          ${moeBlock}
          <div class="card-stat"><span class="k">ctx natywny</span><span class="v">${fmtCtx(m.ctx_native)}</span></div>
          <div class="card-stat"><span class="k">embedding</span><span class="v">${m.embedding_length ?? "—"}</span></div>
          <div class="card-stat"><span class="k">${kvTokLabel}</span><span class="v" title="${kvTokTitleFull}">${kvTokVal}${m.kv_note ? " *" : ""}</span></div>
          <div class="card-stat"><span class="k">KV @ ctx natywny</span><span class="v" title="${kvCtxTitle}">${m.kv_at_ctx_native_q8_human || "—"}</span></div>
          ${m.storage ? `<div class="card-stat"><span class="k">dysk</span><span class="v" title="${STORAGE_TITLES[m.storage] || ""}">${m.storage}</span></div>` : ""}
        </div>
        <details class="card-detail">
          <summary>metadane</summary>
          <div style="margin-top: 8px;">
            <div class="card-stat"><span class="k">deklaracja GGUF</span><span class="v mono">${m.size_label || "—"}</span></div>
            <div class="card-stat"><span class="k">liczba parametrów</span><span class="v mono">${m.params_count ? m.params_count.toLocaleString() : "—"}</span></div>
            <div class="card-stat" style="grid-column: 1 / -1"><span class="k">path</span></div>
            <div class="mono muted" style="font-size: 10.5px; word-break: break-all">${m.file_path}</div>
            ${m.shards && m.shards.length > 1 ? `<div class="card-stat" style="grid-column: 1 / -1"><span class="k">shardy</span></div>
            <div class="mono muted" style="font-size: 10.5px; word-break: break-all">${m.shards.map(s => `${s.file_name} · ${s.size_human} · ${s.params_str || "?"}`).join("<br>")}</div>` : ""}
          </div>
        </details>
      </div>
    `;
  }

  function fmtParams(n) {
    if (!n) return "—";
    return n >= 1e9 ? (n / 1e9).toFixed(1).replace(".0", "") + "B" : (n / 1e6).toFixed(0) + "M";
  }

  function shardsTitle(m) {
    if (!m.shards || m.shards.length < 2) return "";
    return `title="model w ${m.shards.length} plikach GGUF (split) — rozmiar i params to suma: ${m.shards.map(s => `${s.file_name} ${s.size_human}`).join(", ")}"`;
  }

  const STORAGE_TITLES = {
    "C:": "plik na dysku systemowym C:",
    "D:": "plik czytany bezpośrednio z D:\\models (poza katalogiem LM Studio)",
    "D: (junction)": "folder w ~\\.lmstudio\\models jest junction do D:\\models — LM Studio widzi go normalnie, D: spowalnia tylko ładowanie",
    "E: (archiwum)": "plik w archiwum na dysku zewnętrznym E:\\llm_archive (nie do uruchomienia bez skopiowania z powrotem)",
  };

  // eval_strata/strata_models.html embedded in a shadow root, so its CSS does not leak into the app
  // (and the app's does not leak in); dark palette forced to match the app; its tab + sort script re-wired here.
  function mountStrataModels(host) {
    const d = window.DATA.strata_models;
    if (!host || !d) return;
    const sh = host.attachShadow({ mode: "open" });
    const css = d.style
      .replace(/:root/g, ":host")
      .replace(/body\s*\{/, ".page {")
      .replace(/@media \(prefers-color-scheme: dark\)\s*\{/g, "@media all {");  // app is dark-only
    sh.innerHTML = `<style>${css} .page{margin:0;background:transparent} p,li{max-width:none}
      .scroll{overflow-x:auto}</style><div class="page"><div class="scroll">${d.body}</div></div>`;
    const btns = [...sh.querySelectorAll(".tabs button")];
    btns.forEach(b => b.onclick = () => {
      sh.querySelectorAll(".tabs button, .panel").forEach(e => e.classList.remove("on"));
      b.classList.add("on");
      sh.getElementById(b.dataset.p)?.classList.add("on");
    });
    sh.querySelectorAll("table.sortable th").forEach((th, i) => th.onclick = () => {
      const tb = th.closest("table").tBodies[0];
      const rows = [...tb.rows].filter(r => !r.classList.contains("grp"));
      const num = s => { const m = s.replace(",", ".").match(/[\d.]+/); return m ? parseFloat(m[0]) : NaN; };
      const dir = th.dataset.dir === "asc" ? -1 : 1; th.dataset.dir = dir === 1 ? "asc" : "desc";
      rows.sort((a, b) => {
        const x = a.cells[i].textContent, y = b.cells[i].textContent, nx = num(x), ny = num(y);
        return (isNaN(nx) || isNaN(ny) ? x.localeCompare(y) : nx - ny) * dir;
      });
      [...tb.querySelectorAll("tr.grp")].forEach(g => g.style.display = "none");
      rows.forEach(r => tb.appendChild(r));
    });
  }

  window.renderModels = function (root) {
    const models = window.DATA.models;
    const families = [...new Set(models.map(m => m.family))].sort();

    const usedCount = models.filter(m => m.used_by_experiments.length).length;
    const nDrafters = models.filter(m => m.kind === "drafter").length;
    const nModels = models.length - nDrafters;
    const nArchived = models.filter(m => m.archived).length;
    const nOffline = models.filter(m => m.on_disk === false && !m.archived).length;

    root.innerHTML = html`
      <h1 class="section-title">Models</h1>
      <p class="section-sub">
        ${nModels} modeli GGUF + ${nDrafters} drafterów (DFlash / DSpark / MTP do speculative decoding, tag
        <em>drafter</em>) z <code>~\.lmstudio\models</code> (część folderów to junction do
        <code>D:\models</code>), z <code>D:\models</code> i z rejestrów eksperymentów
        (pomijając mmproj-* / CLIP i imatrix). ${usedCount} modeli było używanych w eksperymentach;
        pozostałe leżą do dyspozycji na kolejne edycje. Model w kilku plikach (split) to jedna karta —
        rozmiar i params są sumą shardów.
        Wszystkie metadane są wyciągnięte z plików GGUF; liczba parametrów to dokładna suma
        wymiarów wszystkich tensorów modelu. Karty <em>archiwum E:</em> (${nArchived}) to pliki przeniesione
        na dysk zewnętrzny, <em>offline</em> (${nOffline}) — skasowane; metadane obu pochodzą z ostatniego
        skanu (cache), a ich wyniki eksperymentów pozostają aktualne.
      </p>

      <div class="controls">
        <label>family</label>
        <select id="family-filter">
          <option value="">wszystkie</option>
          ${families.map(f => `<option value="${f}">${f}</option>`).join("")}
        </select>
        <label>provider</label>
        <select id="quant-filter">
          <option value="">wszystkie</option>
          <option value="unsloth">tylko unsloth</option>
          <option value="non-unsloth">bez unsloth</option>
        </select>
        <label>typ</label>
        <select id="kind-filter">
          <option value="">wszystkie</option>
          <option value="model">modele</option>
          <option value="drafter">drafty</option>
        </select>
        <label>usage</label>
        <select id="usage-filter">
          <option value="">wszystkie</option>
          <option value="used">użyte w eksperymentach</option>
          <option value="unused">jeszcze nieużywane</option>
        </select>
        <label>dysk</label>
        <select id="disk-filter">
          <option value="">wszystkie</option>
          <option value="ondisk">na dysku</option>
          <option value="archived">archiwum E:</option>
          <option value="offline">offline (skasowane)</option>
        </select>
        <label>sortuj</label>
        <select id="sort">
          <option value="params_desc">params ↓</option>
          <option value="params_asc">params ↑</option>
          <option value="size_desc">rozmiar ↓</option>
          <option value="size_asc">rozmiar ↑</option>
          <option value="kv_desc">KV/token ↓</option>
          <option value="name_asc">nazwa A→Z</option>
          <option value="name_desc">nazwa Z→A</option>
          <option value="default">domyślnie</option>
        </select>
        <input type="text" id="search" placeholder="szukaj…" style="flex: 1; min-width: 200px">
      </div>

      <div class="cards" id="cards"></div>
      ${window.DATA.strata_models ? `<section class="panel" style="margin-top: var(--space-5, 32px)"><div id="strata-models-host"></div></section>` : ""}
    `;
    mountStrataModels(document.getElementById("strata-models-host"));

    const familySel = document.getElementById("family-filter");
    const quantSel = document.getElementById("quant-filter");
    const usageSel = document.getElementById("usage-filter");
    const diskSel = document.getElementById("disk-filter");
    const kindSel = document.getElementById("kind-filter");
    const sortSel = document.getElementById("sort");
    const search = document.getElementById("search");
    const cardsEl = document.getElementById("cards");

    function rerender() {
      const fam = familySel.value;
      const quant = quantSel.value;
      const usage = usageSel.value;
      const disk = diskSel.value;
      const kind = kindSel.value;
      const sort = sortSel.value;
      const q = search.value.trim().toLowerCase();

      let xs = models.slice();
      if (fam) xs = xs.filter(m => m.family === fam);
      if (quant === "unsloth") xs = xs.filter(m => m.is_unsloth);
      if (quant === "non-unsloth") xs = xs.filter(m => !m.is_unsloth);
      if (usage === "used") xs = xs.filter(m => m.used_by_experiments.length);
      if (usage === "unused") xs = xs.filter(m => !m.used_by_experiments.length);
      if (disk === "ondisk") xs = xs.filter(m => m.on_disk !== false);
      if (disk === "archived") xs = xs.filter(m => m.archived);
      if (disk === "offline") xs = xs.filter(m => m.on_disk === false && !m.archived);
      if (kind) xs = xs.filter(m => (m.kind || "model") === kind);
      if (q) xs = xs.filter(m =>
        m.model_key.toLowerCase().includes(q) ||
        m.display_name.toLowerCase().includes(q) ||
        m.arch.toLowerCase().includes(q) ||
        (m.params_str || "").toLowerCase().includes(q)
      );
      const nameOf = m => (m.model_key.split("/").pop() || m.model_key).toLowerCase();
      const sorters = {
        size_desc: (a, b) => b.file_size_bytes - a.file_size_bytes,
        size_asc:  (a, b) => a.file_size_bytes - b.file_size_bytes,
        params_desc: (a, b) => (b.params_count || 0) - (a.params_count || 0),
        params_asc:  (a, b) => (a.params_count || 0) - (b.params_count || 0),
        kv_desc: (a, b) => (b.kv_per_token_q8_bytes || 0) - (a.kv_per_token_q8_bytes || 0),
        name_asc:  (a, b) => nameOf(a).localeCompare(nameOf(b)),
        name_desc: (a, b) => nameOf(b).localeCompare(nameOf(a)),
      };
      if (sorters[sort]) xs.sort(sorters[sort]);
      cardsEl.innerHTML = xs.map(modelCard).join("");
    }

    familySel.addEventListener("change", rerender);
    quantSel.addEventListener("change", rerender);
    usageSel.addEventListener("change", rerender);
    diskSel.addEventListener("change", rerender);
    kindSel.addEventListener("change", rerender);
    sortSel.addEventListener("change", rerender);
    search.addEventListener("input", rerender);
    sortSel.value = "params_desc";
    rerender();
  };
})();
