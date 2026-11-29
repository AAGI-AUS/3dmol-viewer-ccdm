// Comparison to experimental complexes (issue #38).
//
// The second viewer: pick one of the experimental complexes from the
// manuscript benchmark, and compare each method's prediction with it. Every
// metric and every superposition is precomputed (benchmark/build-benchmark.py),
// so this file only fetches, draws and tabulates.
//
// Runs as a plain script inside index.html and borrows its helpers: apiGet()
// and the bearer token (both back ends), heatColor(), themeMode, VIEWER_BG,
// PALETTES and EXTRAS. API_BASE comes from index.html, where nginx's beta
// rewrite of '/api/' can reach it (it only rewrites HTML, not this file).

const BENCH = (() => {
  const METHOD_LABEL = { af3: 'AF3', afm: 'AFM', boltz2: 'Boltz-2', chai: 'Chai-1', esmfold2: 'ESMFold2' };
  const MONO_LABEL = { af2: 'AF2', af3: 'AF3', boltz: 'Boltz-2', chai: 'Chai-1', esmfold2: 'ESMFold2' };
  // Experimental structure is always drawn in neutral greys, so the coloured
  // chains on screen are always the prediction.
  const EXP_GREY = { dark: { A: '#C8CDD4', B: '#8A929C' }, light: { A: '#7C838C', B: '#4A5058' } };

  let data = null;          // benchmark.json
  let entry = null;         // selected entry
  let mode = 'complex';     // 'complex' | 'effector'
  let method = null;        // selected complex method
  let viewer = null;
  let started = false;
  let showExp = true, showPred = true, plddt = false;
  // Effector mode layers: experimental effector + any subset of these.
  let layers = { af2: true, afm: true };
  const fileCache = new Map();

  const $ = id => document.getElementById(id);
  const fmt = (v, d = 2) => (v === null || v === undefined || Number.isNaN(v)) ? '—' : Number(v).toFixed(d);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function authHeaders_() {
    return (typeof authHeaders === 'function') ? authHeaders() : { Authorization: `Bearer ${token}` };
  }

  async function fetchStructure(pdb, file) {
    const key = `${pdb}/${file}`;
    if (fileCache.has(key)) return fileCache.get(key);
    const r = await fetch(`${API_BASE}benchmark/structure/${pdb}/${file}`, { headers: authHeaders_() });
    if (r.status === 401) { logout(); return null; }
    if (!r.ok) return null;
    const text = await r.text();
    fileCache.set(key, text);
    return text;
  }

  // ── Entry points ──────────────────────────────────────────────────────────
  async function available() {
    try {
      const r = await fetch(`${API_BASE}benchmark`, { method: 'GET', headers: authHeaders_() });
      if (!r.ok) return false;
      data = await r.json();
      return Array.isArray(data.entries) && data.entries.length > 0;
    } catch { return false; }
  }

  async function open() {
    $('bench-app').classList.add('visible');
    if (!viewer) {
      viewer = $3Dmol.createViewer($('bench-viewer'), { backgroundColor: VIEWER_BG[themeMode] });
    }
    syncThemeButtons();
    if (!data) data = await apiGet(`${API_BASE}benchmark`);
    if (!data) return;
    if (!started) {
      started = true;
      renderList();
      $('bench-tools').textContent = toolNote();
    }
    viewer.resize(); viewer.render();
  }

  function close() { $('bench-app').classList.remove('visible'); }

  function reset() {
    data = null; entry = null; method = null; started = false; fileCache.clear();
    if (viewer) { viewer.clear(); viewer = null; $('bench-viewer').innerHTML = ''; }
    $('bench-entry-list').innerHTML = '';
    $('bench-detail').style.display = 'none';
    $('bench-empty').style.display = '';
    $('bench-placeholder').style.display = '';
    $('bench-legend').innerHTML = '';
  }

  function toolNote() {
    const t = (data && data.tools) || {};
    return `Superpositions and TM-scores: US-align${t.usalign ? ' ' + t.usalign : ''}` +
           ` (whole complex, -mm 1 -ter 1) and its TM-align mode (single chains), normalised by the` +
           ` experimental structure. Interface: DockQ${t.dockq ? ' ' + t.dockq : ''}. Each method's` +
           ` prediction is the same model the PPI viewer shows.`;
  }

  // Link to the entry on RCSB. stopPropagation keeps a click on the link from
  // also selecting the row it sits in.
  const RCSB = pdb => `https://www.rcsb.org/structure/${pdb}`;
  const pdbLink = (pdb, text = pdb, cls = 'bench-pdb') =>
    `<a class="${cls}" href="${RCSB(pdb)}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()"
        title="Open ${pdb} in the RCSB Protein Data Bank">${text}</a>`;

  // ── Entry list ────────────────────────────────────────────────────────────
  function label(e) { return `${e.allele || e.effector} – ${e.host}`; }

  // "Puccinia graminis f. sp. tritici" -> names in italics, rank markers
  // (f. sp., subsp., pv., var.) upright, as species are normally written.
  const RANKS = new Set(['f.', 'sp.', 'subsp.', 'pv.', 'var.', 'f.sp.']);
  function speciesHtml(name) {
    return name.split(/\s+/).filter(Boolean)
      .map(w => RANKS.has(w) ? esc(w) : `<i>${esc(w)}</i>`).join(' ');
  }
  // Pathogen → plant, falling back to the pair identifier without underscores.
  function originHtml(e) {
    if (e.pathogen_species && e.plant_species) return `${speciesHtml(e.pathogen_species)} → ${speciesHtml(e.plant_species)}`;
    return esc((e.pair || '').replace(/_+/g, ' '));
  }
  function originText(e) {
    return e.pathogen_species && e.plant_species ? `${e.pathogen_species} → ${e.plant_species}` : (e.pair || '').replace(/_+/g, ' ');
  }

  function renderList() {
    const q = ($('bench-search').value || '').toLowerCase();
    const rows = data.entries.filter(e =>
      !q || [e.pdb, e.effector, e.allele, e.host, e.pair, e.pathogen_species, e.plant_species].some(s => (s || '').toLowerCase().includes(q)));
    $('bench-count').textContent = rows.length;
    $('bench-entry-list').innerHTML = rows.map(e => {
      const af3 = e.complexes.af3;
      const best = Math.max(...Object.values(e.complexes).filter(Boolean).map(c => (c.dockq && c.dockq.DockQ) || 0));
      return `<div class="pair-item bench-item${entry && entry.pdb === e.pdb ? ' selected' : ''}" onclick="BENCH.select('${e.pdb}')"
                   title="${esc(originText(e))}">
        ${pdbLink(e.pdb)}${esc(label(e))}
        <span class="bench-best" title="Best DockQ across methods" style="color:${heatColor(best, 1)}">${fmt(best)}</span>
      </div>`;
    }).join('') || '<div class="pair-empty">No match</div>';
  }

  async function select(pdb) {
    entry = data.entries.find(e => e.pdb === pdb);
    if (!entry) return;
    if (!method || !entry.complexes[method]) {
      // Default to the method with the best DockQ for this complex.
      method = Object.entries(entry.complexes).filter(([, c]) => c)
        .sort((a, b) => ((b[1].dockq || {}).DockQ || 0) - ((a[1].dockq || {}).DockQ || 0))[0]?.[0] || null;
    }
    renderList();
    renderDetail();
    await draw();
  }

  // ── Sidebar detail ────────────────────────────────────────────────────────
  function setMode(m) { mode = m; renderDetail(); draw(); }
  function setMethod(m) { method = m; renderDetail(); draw(); }
  function toggleLayer(k) { layers[k] = !layers[k]; renderDetail(); draw(); }
  function setFlag(k, v) { if (k === 'exp') showExp = v; if (k === 'pred') showPred = v; if (k === 'plddt') plddt = v; draw(); }

  function renderDetail() {
    if (!entry) return;
    $('bench-empty').style.display = 'none';
    $('bench-detail').style.display = '';
    const e = entry;
    const copies = (e.n_eff_copies > 1 || e.n_host_copies > 1)
      ? `<div class="bench-note">The deposited entry has ${e.n_eff_copies} effector and ${e.n_host_copies} host
           copies; the benchmark scores one pair (deposited chains ${esc(e.deposited_chains.effector)} and
           ${esc(e.deposited_chains.host)}). Curation flag: ${esc(e.confidence)}.</div>` : '';
    $('bench-head').innerHTML = `
      <div class="sel-name">${esc(label(e))}</div>
      <div class="sel-sub">${originHtml(e)}</div>
      <div class="sel-sub">${pdbLink(e.pdb, `Open ${e.pdb} in the RCSB PDB ↗`, 'bench-pdb-open')}</div>
      <div class="sel-sub">Chain A = effector, chain B = host</div>${experimentDetails(e.experiment)}${copies}`;

    $('bench-mode-complex').classList.toggle('active', mode === 'complex');
    $('bench-mode-effector').classList.toggle('active', mode === 'effector');
    $('bench-complex').style.display = mode === 'complex' ? '' : 'none';
    $('bench-effector').style.display = mode === 'effector' ? '' : 'none';
    if (mode === 'complex') renderComplex(); else renderEffector();
  }

  // A construct reads "C4B8B8, res 22–113 (of 113 aa)"; link the accession
  // when it is a UniProt one.
  function construct(text) {
    const m = /^([A-Z][0-9][A-Z0-9]{3}[0-9](?:[A-Z0-9]{4})?)(,.*)$/.exec(text || '');
    return m ? `<a href="https://www.uniprot.org/uniprotkb/${m[1]}" target="_blank" rel="noopener noreferrer">${m[1]}</a>${esc(m[2])}`
             : esc(text || '—');
  }

  function experimentDetails(x) {
    if (!x) return '';
    return `<table class="bench-meta">
      <tr><th>Method</th><td>${esc(x.method)}, ${x.resolution} Å resolution</td></tr>
      <tr><th>Released</th><td>${esc(x.released)}</td></tr>
      <tr><th>Effector</th><td>${construct(x.effector_construct)}</td></tr>
      <tr><th>Host</th><td>${construct(x.host_construct)}</td></tr></table>`;
  }

  function heatCell(v, d = 2, invert = false, max = 1) {
    if (v === null || v === undefined) return '<td class="na">—</td>';
    const t = invert ? Math.max(0, 1 - Math.min(v, max) / max) : Math.min(Math.max(v, 0), 1);
    return `<td style="background:${heatColor(t, .30)}">${fmt(v, d)}</td>`;
  }

  function dockqBand(v) {
    if (v === null || v === undefined) return '';
    return v >= 0.80 ? 'high' : v >= 0.49 ? 'medium' : v >= 0.23 ? 'acceptable' : 'incorrect';
  }

  function renderComplex() {
    const e = entry;
    $('bench-method-row').innerHTML = Object.keys(METHOD_LABEL).map(m => {
      const c = e.complexes[m];
      return `<button class="method-btn${m === method ? ' active' : ''}" ${c ? '' : 'disabled title="No prediction for this pair"'}
                onclick="BENCH.setMethod('${m}')">${METHOD_LABEL[m]}
                ${c ? `<span class="mb-score" style="color:${heatColor(c.tm_complex, 1)}">${fmt(c.tm_complex)}</span>` : ''}</button>`;
    }).join('');
    const rows = Object.keys(METHOD_LABEL).map(m => {
      const c = e.complexes[m];
      if (!c) return `<tr><th>${METHOD_LABEL[m]}</th><td colspan="7" class="na">no prediction</td></tr>`;
      const q = c.dockq || {};
      return `<tr class="${m === method ? 'sel' : ''}" onclick="BENCH.setMethod('${m}')">
        <th>${METHOD_LABEL[m]}</th>${heatCell(c.tm_complex)}${heatCell(q.DockQ)}${heatCell(q.fnat)}
        ${heatCell(q.iRMSD, 1, true, 8)}${heatCell(q.LRMSD, 1, true, 20)}${heatCell(c.tm_effector)}${heatCell(c.tm_host)}</tr>`;
    }).join('');
    $('bench-complex-table').innerHTML = `<table class="bench-table">
      <thead><tr><th></th><th title="US-align TM-score of the whole complex">TM</th><th>DockQ</th><th>Fnat</th>
        <th title="Interface RMSD (Å)">iRMS</th><th title="Ligand RMSD (Å)">LRMS</th>
        <th title="TM-score of the effector chain">TM A</th><th title="TM-score of the host chain">TM B</th></tr></thead>
      <tbody>${rows}</tbody></table>`;
    const c = method && e.complexes[method];
    $('bench-complex-note').innerHTML = c
      ? `<b>${METHOD_LABEL[method]}</b>: DockQ ${fmt((c.dockq || {}).DockQ)} (${dockqBand((c.dockq || {}).DockQ)}),
         complex RMSD ${fmt(c.rmsd_complex, 1)} Å after superposition.` : '';
  }

  function renderEffector() {
    const e = entry, i = e.induced_folding;
    $('bench-induced').innerHTML = i ? `
      <div class="bench-cards">
        <div class="bench-card"><div class="k">AF2 monomer</div><div class="v" style="color:${heatColor(i.tm_af2_monomer, 1)}">${fmt(i.tm_af2_monomer)}</div><div class="s">TM vs experimental</div></div>
        <div class="bench-card"><div class="k">AFM effector</div><div class="v" style="color:${heatColor(i.tm_afm_effector, 1)}">${fmt(i.tm_afm_effector)}</div><div class="s">TM vs experimental</div></div>
        <div class="bench-card"><div class="k">ΔTM</div><div class="v">${i.delta_tm > 0 ? '+' : ''}${fmt(i.delta_tm)}</div><div class="s">complex − monomer</div></div>
      </div>
      <div class="bench-note">The AF2 monomer and the AFM effector chain are ${fmt(i.tm_af2_vs_afm)} TM apart
        (RMSD ${fmt(i.rmsd_af2_vs_afm, 1)} Å). A positive ΔTM means the effector gets closer to its
        experimental bound form when predicted with its host.</div>`
      : `<div class="bench-note">No AlphaFold-Multimer prediction for this pair, so induced folding can't be
         assessed. The monomers are still compared below.</div>`;

    const opt = [['af2', 'AF2 monomer', e.monomers.af2], ['afm', 'AFM complex effector', e.complexes.afm && { tm: e.complexes.afm.tm_effector, rmsd: e.complexes.afm.rmsd_effector }]]
      .concat(['af3', 'boltz', 'chai', 'esmfold2'].map(t => [t, `${MONO_LABEL[t]} monomer`, e.monomers[t]]));
    $('bench-layer-list').innerHTML = opt.map(([k, name, m], idx) => `
      <label class="bench-layer${m ? '' : ' off'}">
        <input type="checkbox" ${layers[k] && m ? 'checked' : ''} ${m ? '' : 'disabled'} onchange="BENCH.toggleLayer('${k}')">
        <span class="bench-swatch" style="background:${layerColor(k)}"></span>${name}
        <span class="bench-layer-tm">${m ? `TM ${fmt(m.tm)} · ${fmt(m.rmsd, 1)} Å${m.ptm !== undefined && m.ptm !== null ? ` · pTM ${fmt(m.ptm)}` : ''}` : 'not available'}</span>
      </label>`).join('');
  }

  // ── Drawing ───────────────────────────────────────────────────────────────
  function layerColor(k) {
    const pal = PALETTES[themeMode], ex = EXTRAS[themeMode].base;
    return { af2: ex[0], afm: pal['color-A-base'], af3: '#E69F00', boltz: ex[1], chai: '#CC79A7', esmfold2: '#56B4E9' }[k];
  }

  function plddtColor(atom) {
    const b = atom.b;
    return b > 90 ? '#0053D6' : b > 70 ? '#65CBF3' : b > 50 ? '#FFDB13' : '#FF7D45';
  }

  async function draw() {
    if (!entry || !viewer) return;
    const e = entry;
    $('bench-spinner').classList.add('active');
    const legend = [];
    try {
      const grey = EXP_GREY[themeMode], pal = PALETTES[themeMode];
      const jobs = [];
      if (mode === 'complex') {
        if (showExp) jobs.push(['experimental', m => {
          m.setStyle({ chain: 'A' }, { cartoon: { color: grey.A, opacity: 0.85 } });
          m.setStyle({ chain: 'B' }, { cartoon: { color: grey.B, opacity: 0.85 } });
        }, () => { legend.push([grey.A, `Experimental effector (${e.pdb})`], [grey.B, `Experimental host (${e.pdb})`]); }]);
        if (showPred && method && e.complexes[method]) jobs.push([`complex_${method}`, m => {
          if (plddt) m.setStyle({}, { cartoon: { colorfunc: plddtColor } });
          else {
            m.setStyle({ chain: 'A' }, { cartoon: { color: pal['color-A-base'] } });
            m.setStyle({ chain: 'B' }, { cartoon: { color: pal['color-B-base'] } });
          }
        }, () => {
          if (plddt) legend.push(['#65CBF3', `${METHOD_LABEL[method]} coloured by pLDDT`]);
          else legend.push([pal['color-A-base'], `${METHOD_LABEL[method]} effector`], [pal['color-B-base'], `${METHOD_LABEL[method]} host`]);
        }]);
      } else {
        if (showExp) jobs.push(['experimental', m => {
          m.setStyle({}, {});
          m.setStyle({ chain: 'A' }, { cartoon: { color: grey.A, opacity: 0.85 } });
        }, () => legend.push([grey.A, `Experimental effector (${e.pdb})`])]);
        for (const k of ['af2', 'afm', 'af3', 'boltz', 'chai', 'esmfold2']) {
          if (!layers[k]) continue;
          const file = k === 'afm' ? (e.complexes.afm && 'effector_afm') : (e.monomers[k] && `monomer_${k}`);
          if (!file) continue;
          const col = layerColor(k);
          jobs.push([file, m => m.setStyle({}, { cartoon: plddt ? { colorfunc: plddtColor } : { color: col } }),
            () => legend.push([col, k === 'afm' ? 'AFM complex effector chain' : `${MONO_LABEL[k]} monomer`])]);
        }
      }
      const texts = await Promise.all(jobs.map(([f]) => fetchStructure(e.pdb, f)));
      viewer.clear();
      jobs.forEach(([, style, leg], idx) => {
        if (!texts[idx]) return;
        const m = viewer.addModel(texts[idx], 'pdb');
        style(m); leg();
      });
      $('bench-placeholder').style.display = jobs.length ? 'none' : '';
      viewer.zoomTo(); viewer.render();
      $('bench-legend').innerHTML = legend.map(([c, t]) =>
        `<div class="chain-legend-row"><span class="chain-legend-swatch" style="background:${c}"></span>${esc(t)}</div>`).join('');
      $('bench-legend').classList.toggle('visible', legend.length > 0);
    } finally {
      $('bench-spinner').classList.remove('active');
    }
  }

  // ── Theme ────────────────────────────────────────────────────────────────
  function syncThemeButtons() {
    $('bench-bg-dark').classList.toggle('active', themeMode === 'dark');
    $('bench-bg-light').classList.toggle('active', themeMode === 'light');
  }
  function onTheme() {
    syncThemeButtons();
    if (viewer) { viewer.setBackgroundColor(VIEWER_BG[themeMode]); draw(); }
  }

  // ── Overview of all complexes ─────────────────────────────────────────────
  let overviewMetric = 'tm_complex';
  const OVERVIEW = {
    tm_complex: ['TM-score (complex)', c => c.tm_complex],
    dockq: ['DockQ', c => (c.dockq || {}).DockQ],
    tm_effector: ['TM-score (effector chain)', c => c.tm_effector],
    tm_host: ['TM-score (host chain)', c => c.tm_host],
  };

  function openOverview() {
    if (!data) return;
    $('bench-overview').classList.add('open');
    renderOverview();
  }
  function closeOverview() { $('bench-overview').classList.remove('open'); }
  function setOverviewMetric(k) { overviewMetric = k; renderOverview(); }

  function renderOverview() {
    document.querySelectorAll('#bench-overview-seg button').forEach(b => b.classList.toggle('active', b.dataset.k === overviewMetric));
    const get = OVERVIEW[overviewMetric][1];
    const rows = data.entries.map(e => {
      const vals = Object.keys(METHOD_LABEL).map(m => e.complexes[m] ? get(e.complexes[m]) : null);
      const best = Math.max(...vals.filter(v => v !== null && v !== undefined));
      const i = e.induced_folding;
      return `<tr onclick="BENCH.closeOverview(); BENCH.select('${e.pdb}')" style="cursor:pointer">
        <th class="ov-name">${pdbLink(e.pdb)}${esc(label(e))}</th>
        <td class="ov-exp">${e.experiment ? `${esc(e.experiment.method)} ${e.experiment.resolution} Å` : '—'}</td>
        ${vals.map(v => v === null || v === undefined ? '<td class="na">—</td>'
          : `<td style="background:${heatColor(v, .30)}${v === best ? ';font-weight:700' : ''}">${fmt(v)}</td>`).join('')}
        <td class="sep"></td>${heatCell(e.monomers.af2 && e.monomers.af2.tm)}${heatCell(i && i.tm_afm_effector)}
        <td>${i ? (i.delta_tm > 0 ? '+' : '') + fmt(i.delta_tm) : '—'}</td></tr>`;
    }).join('');
    const means = Object.keys(METHOD_LABEL).map(m => {
      const v = data.entries.map(e => e.complexes[m] && get(e.complexes[m])).filter(x => x !== null && x !== undefined);
      return v.length ? `<td><b>${fmt(v.reduce((a, b) => a + b, 0) / v.length)}</b><div class="ov-n">n=${v.length}</div></td>` : '<td>—</td>';
    }).join('');
    let extra = '';
    if (overviewMetric === 'dockq') {
      const counts = Object.keys(METHOD_LABEL).map(m => data.entries.filter(e => e.complexes[m] && ((e.complexes[m].dockq || {}).DockQ || 0) >= 0.23).length);
      extra = `<tr class="ov-foot"><th>Acceptable or better (≥ 0.23)</th><td></td>${counts.map(n => `<td>${n}</td>`).join('')}<td class="sep"></td><td colspan="3"></td></tr>`;
    }
    $('bench-overview-body').innerHTML = `
      <table class="bench-table ov">
        <thead><tr><th>Complex</th><th>Experiment</th>${Object.values(METHOD_LABEL).map(l => `<th>${l}</th>`).join('')}
          <th class="sep"></th><th title="TM-score of the AF2 monomer vs the experimental effector">AF2 mono</th>
          <th title="TM-score of the AFM complex's effector chain vs the experimental effector">AFM eff.</th><th>ΔTM</th></tr></thead>
        <tbody>${rows}</tbody>
        <tfoot><tr class="ov-foot"><th>Mean</th><td></td>${means}<td class="sep"></td><td colspan="3"></td></tr>${extra}</tfoot>
      </table>
      <div class="bench-note" style="margin-top:12px">${esc(toolNote())} DockQ bands: ≥ 0.80 high, 0.49–0.80 medium,
        0.23–0.49 acceptable, below 0.23 incorrect. Click a row to open that complex.</div>`;
  }

  function downloadCsv() {
    const head = ['pdb', 'pair', 'effector', 'allele', 'host', 'pathogen_species', 'plant_species', 'confidence', 'exp_method', 'resolution_A', 'released',
                  'effector_construct', 'host_construct', 'kind', 'tool',
                  'tm_complex', 'rmsd_complex', 'dockq', 'fnat', 'irmsd', 'lrmsd', 'tm_effector', 'rmsd_effector',
                  'tm_host', 'rmsd_host', 'tm', 'rmsd', 'ptm'];
    const lines = [head.join(',')];
    const q = v => (v === null || v === undefined) ? '' : (typeof v === 'string' && /[",]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    for (const e of data.entries) {
      const x = e.experiment || {};
      const base = [e.pdb, e.pair, e.effector, e.allele, e.host, e.pathogen_species, e.plant_species, e.confidence,
                    x.method, x.resolution, x.released, x.effector_construct, x.host_construct];
      for (const [m, c] of Object.entries(e.complexes)) {
        if (!c) continue;
        const d = c.dockq || {};
        lines.push([...base, 'complex', m, c.tm_complex, c.rmsd_complex, d.DockQ, d.fnat, d.iRMSD, d.LRMSD,
          c.tm_effector, c.rmsd_effector, c.tm_host, c.rmsd_host, '', '', ''].map(q).join(','));
      }
      for (const [t, mo] of Object.entries(e.monomers)) {
        if (!mo) continue;
        lines.push([...base, 'monomer', t, '', '', '', '', '', '', '', '', '', '', mo.tm, mo.rmsd, mo.ptm].map(q).join(','));
      }
    }
    const blob = new Blob([lines.join('\n') + '\n'], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'experimental_comparison_metrics.csv';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  return {
    available, open, close, reset, select, setMode, setMethod, toggleLayer, setFlag, onTheme,
    renderList, openOverview, closeOverview, setOverviewMetric, downloadCsv,
    resize: () => { if (viewer) { viewer.resize(); viewer.render(); } },
    zoomReset: () => { if (viewer) { viewer.zoomTo(); viewer.render(); } },
    png: () => {
      if (!viewer || !entry) return;
      const a = document.createElement('a');
      a.href = viewer.pngURI();
      a.download = `${entry.pdb}_${mode === 'complex' ? method : 'effector'}_vs_experimental.png`;
      document.body.appendChild(a); a.click(); a.remove();
    },
  };
})();
