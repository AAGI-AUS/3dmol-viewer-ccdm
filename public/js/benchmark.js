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
  // Models currently in the viewer: [{ file, name, model }]. Labels and the
  // interface refer to models by file name, so they survive a restyle.
  let drawn = [];
  // Interface (complex mode): computed in the browser from the atoms 3Dmol
  // already holds, with the same rule as the PPI viewer's server: a residue
  // is at the interface if any of its atoms is within the cutoff of any atom
  // of the partner chain.
  let ifaceOn = false, ifaceCutoff = 10;
  let ifaceByFile = {};      // file -> { A: [resi], B: [resi] }
  // Clicked residues: "file|chain|resi" -> { label, file, chain, resi, resn }
  let picks = {};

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
    picks = {}; drawn = []; ifaceOn = false; ifaceByFile = {};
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
    clearPicks(false);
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
  function setMode(m) { mode = m; clearPicks(false); renderDetail(); draw(); }
  function setMethod(m) { method = m; renderDetail(); draw(); }
  function toggleLayer(k) { layers[k] = !layers[k]; renderDetail(); draw(true); }
  function setFlag(k, v) { if (k === 'exp') showExp = v; if (k === 'pred') showPred = v; if (k === 'plddt') plddt = v; draw(true); }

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

  async function draw(keepView = false) {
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
      const view = keepView ? viewer.getView() : null;
      viewer.clear();
      drawn = [];
      jobs.forEach(([file, style, leg], idx) => {
        if (!texts[idx]) return;
        const m = viewer.addModel(texts[idx], 'pdb');
        style(m); leg();
        drawn.push({ file, name: modelName(file), model: m });
      });
      // Labels on models that are no longer drawn go; the rest are re-added.
      for (const k of Object.keys(picks)) if (!drawn.some(d => d.file === picks[k].file)) delete picks[k];
      if (mode === 'complex' && ifaceOn) computeInterfaces();
      applyInterfaceOverlay(legend);
      for (const pk of Object.values(picks)) pk.label = addPickLabel(pk);
      viewer.setClickable({}, true, onAtomClick);
      $('bench-placeholder').style.display = jobs.length ? 'none' : '';
      if (view) viewer.setView(view); else viewer.zoomTo();
      viewer.render();
      renderInterfaceStatus();
      renderPicks();
      $('bench-legend').innerHTML = legend.map(([c, t]) =>
        `<div class="chain-legend-row"><span class="chain-legend-swatch" style="background:${c}"></span>${esc(t)}</div>`).join('');
      $('bench-legend').classList.toggle('visible', legend.length > 0);
    } finally {
      $('bench-spinner').classList.remove('active');
    }
  }

  // ── Models, interface and residue selection ──────────────────────────────
  function modelName(file) {
    if (file === 'experimental') return 'Experimental';
    const [kind, tool] = file.split('_');
    if (kind === 'complex') return METHOD_LABEL[tool];
    if (kind === 'effector') return `${METHOD_LABEL[tool]} effector`;
    return `${MONO_LABEL[tool]} monomer`;
  }
  const ROLE = { A: 'Effector', B: 'Host' };

  function interfaceOf(model, cutoff) {
    const atoms = model.selectedAtoms({}).filter(a => !a.hetflag && a.elem !== 'H');
    const c2 = cutoff * cutoff, grid = new Map();
    const cellOf = v => Math.floor(v / cutoff);
    const key = (x, y, z) => `${x},${y},${z}`;
    for (const a of atoms) {
      if (a.chain !== 'B') continue;
      const k = key(cellOf(a.x), cellOf(a.y), cellOf(a.z));
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(a);
    }
    const hitA = new Set(), hitB = new Set();
    for (const a of atoms) {
      if (a.chain !== 'A') continue;
      const cx = cellOf(a.x), cy = cellOf(a.y), cz = cellOf(a.z);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
        const bucket = grid.get(key(cx + dx, cy + dy, cz + dz));
        if (!bucket) continue;
        for (const b of bucket) {
          if ((a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2 <= c2) { hitA.add(a.resi); hitB.add(b.resi); }
        }
      }
    }
    return { A: [...hitA].sort((x, y) => x - y), B: [...hitB].sort((x, y) => x - y) };
  }

  function computeInterfaces() {
    ifaceByFile = {};
    for (const d of drawn) {
      if (d.file === 'experimental' || d.file.startsWith('complex_')) ifaceByFile[d.file] = interfaceOf(d.model, ifaceCutoff);
    }
  }

  // Interface residues as cartoon plus sticks in the chain's interface shade,
  // as in the PPI viewer. The experimental complex uses the far end of its
  // grey scale so it stays neutral.
  function applyInterfaceOverlay(legend) {
    if (mode !== 'complex' || !ifaceOn) return;
    const pal = PALETTES[themeMode];
    const expIface = themeMode === 'dark' ? { A: '#FFFFFF', B: '#E2E6EA' } : { A: '#1E2226', B: '#0E1013' };
    for (const d of drawn) {
      const res = ifaceByFile[d.file];
      if (!res) continue;
      for (const ch of ['A', 'B']) {
        if (!res[ch].length) continue;
        const sel = { chain: ch, resi: res[ch] };
        const col = d.file === 'experimental' ? expIface[ch] : pal[`color-${ch}-iface`];
        if (plddt && d.file !== 'experimental') {
          d.model.setStyle(sel, { stick: { colorfunc: plddtColor, radius: 0.18 } }, true);
        } else {
          d.model.setStyle(sel, { cartoon: { color: col } }, true);
          d.model.setStyle(sel, { stick: { color: col, radius: 0.18 } }, true);
        }
      }
    }
    if (legend && !plddt) {
      if (drawn.some(d => d.file.startsWith('complex_'))) legend.push([pal['color-A-iface'], 'Interface (prediction)']);
      if (drawn.some(d => d.file === 'experimental')) legend.push([expIface.A, 'Interface (experimental)']);
    }
  }

  function setInterface(on) {
    ifaceCutoff = Math.min(Math.max(parseFloat($('bench-cutoff').value) || 10, 1), 30);
    ifaceOn = on;
    if (!on) ifaceByFile = {};
    draw(true);
  }

  function renderInterfaceStatus() {
    const el = $('bench-iface-status');
    if (!el) return;
    if (mode !== 'complex' || !ifaceOn) { el.textContent = ''; return; }
    const lines = [`Cutoff: ${ifaceCutoff} Å`];
    for (const d of drawn) {
      const r = ifaceByFile[d.file];
      if (!r) continue;
      lines.push(`${d.name}: effector ${r.A.length}, host ${r.B.length} residues`);
      if (r.A.length) lines.push(`  Effector: ${r.A.join(', ')}`);
      if (r.B.length) lines.push(`  Host: ${r.B.join(', ')}`);
    }
    if (lines.length === 1) lines.push('Show a complex to compute its interface.');
    el.textContent = lines.join('\n');
  }

  function pickColor(pk) {
    const pal = PALETTES[themeMode];
    if (pk.file === 'experimental') return EXP_GREY[themeMode][pk.chain] || '#999';
    if (pk.file.startsWith('complex_')) return pal[`color-${pk.chain}-base`];
    return layerColor(pk.file.startsWith('effector_') ? 'afm' : pk.file.split('_')[1]);
  }

  function addPickLabel(pk) {
    const d = drawn.find(x => x.file === pk.file);
    if (!d) return null;
    const a = d.model.selectedAtoms({ chain: pk.chain, resi: pk.resi, atom: 'CA' })[0]
           || d.model.selectedAtoms({ chain: pk.chain, resi: pk.resi })[0];
    if (!a) return null;
    const col = pickColor(pk);
    return viewer.addLabel(`${pk.resn} ${pk.resi} · ${ROLE[pk.chain] || pk.chain} · ${d.name}`, {
      position: { x: a.x, y: a.y, z: a.z }, backgroundColor: 'black', backgroundOpacity: 0.75,
      fontColor: col, fontSize: 12, padding: 4, borderThickness: 1, borderColor: col, inFront: true, showBackground: true,
    });
  }

  // 3Dmol gives the clicked atom its model's index in `atom.model`.
  function onAtomClick(atom) {
    const d = drawn.find(x => x.model.getID() === atom.model);
    if (!d) return;
    const k = `${d.file}|${atom.chain}|${atom.resi}`;
    if (picks[k]) {
      if (picks[k].label) viewer.removeLabel(picks[k].label);
      delete picks[k];
    } else {
      const pk = { file: d.file, chain: atom.chain, resi: atom.resi, resn: atom.resn };
      pk.label = addPickLabel(pk);
      picks[k] = pk;
    }
    viewer.render();
    renderPicks();
  }

  function removePick(k) {
    if (!picks[k]) return;
    if (picks[k].label) viewer.removeLabel(picks[k].label);
    delete picks[k];
    viewer.render(); renderPicks();
  }

  function clearPicks(render = true) {
    for (const pk of Object.values(picks)) if (pk.label && viewer) viewer.removeLabel(pk.label);
    picks = {};
    if (render && viewer) viewer.render();
    renderPicks();
  }

  function renderPicks() {
    const panel = $('bench-selection-panel'), list = $('bench-selection-list');
    const keys = Object.keys(picks);
    panel.style.display = keys.length ? 'flex' : 'none';
    if (!keys.length) { list.innerHTML = ''; return; }
    const groups = {};
    for (const k of keys) {
      const pk = picks[k], d = drawn.find(x => x.file === pk.file);
      const g = `${pk.file}|${pk.chain}`;
      if (!groups[g]) groups[g] = { name: `${d ? d.name : pk.file} · ${ROLE[pk.chain] || pk.chain}`, col: pickColor(pk), items: [] };
      groups[g].items.push([k, pk]);
    }
    list.innerHTML = Object.values(groups).map(g => {
      g.items.sort((a, b) => a[1].resi - b[1].resi);
      return `<div style="margin-bottom:10px">
        <div class="bench-pick-head" style="color:${g.col}">${esc(g.name)} · ${g.items.length}</div>
        ${g.items.map(([k, pk]) => `<div class="bench-pick" onclick="BENCH.removePick('${esc(k)}')" title="Click to remove label">
          <span><b>${pk.resi}</b> ${esc(pk.resn)}</span><span class="x">✕</span></div>`).join('')}</div>`;
    }).join('');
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
    setInterface, removePick, clearPicks,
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
