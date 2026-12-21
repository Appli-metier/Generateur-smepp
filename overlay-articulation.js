/* =====================================================================
 * overlay-articulation.js — Surcouche du Générateur SMEPP (5/5)
 * Éditeur d'articulation pour téléphone : véhicules + personnels.
 *  - vue « Par véhicule » (rame), vue « Par cellule », ou tableau classique
 *  - cartes compactes sans défilement horizontal
 *  - conducteur en un tap (un seul par véhicule), déplacement entre véhicules
 *  - ajout rapide de plusieurs trigrammes, duplication, annulation
 * Les slides finales (tableau) ne sont pas modifiées : l'éditeur lit et
 * écrit le même état (state.vehicles / state.personnelArticulation).
 * ===================================================================== */
(function () {
  'use strict';
  if (!window.OV || window.OV.studio) return;
  const OV = window.OV; OV.studio = true;
  const { $, $$, esc } = OV;

  const CELLS = ['INTER/ASSAUT', 'EFFRAC', 'AO', 'AUTRE'];
  const TYPE_BY_CELL = { 'INTER/ASSAUT': 'INTER', EFFRAC: 'EFFRAC', AO: 'AO', AUTRE: 'AUTRE' };
  const TYPE_LABEL = { INTER: 'Bleu', EFFRAC: 'Gris', AO: 'Vert', AUTRE: 'Ambre' };
  let view = 'vl';
  try { view = localStorage.getItem('smepp_ov_artview') || 'vl'; } catch (e) {}
  if (['vl', 'cell', 'table'].indexOf(view) < 0) view = 'vl';
  const collapsed = new Set();
  let root = null, body = null, dirty = false, tm = null;

  const P = () => state.personnelArticulation;
  const V = () => state.vehicles;
  const cellKey = (p) => { const m = p.cellMode || 'INTER/ASSAUT'; return m === 'AUTRE' ? (String(p.cell || '').trim() || 'AUTRE') : m; };
  const trigOf = (p) => String(p.trig || '').trim().toUpperCase();

  /* ---------- Montage dans l'onglet 2 ---------- */
  function mount() {
    const vt = $('#vehicles-tbody'), at = $('#articulation-tbody');
    if (!vt || !at) return false;
    const vCard = vt.closest('div.rounded-xl'), aCard = at.closest('div.rounded-xl');
    if (!vCard || !aCard) return false;
    vCard.classList.add('ov-legacy');
    if (aCard.firstElementChild) aCard.firstElementChild.classList.add('ov-legacy');
    const aw = at.closest('.overflow-x-auto'); if (aw) aw.classList.add('ov-legacy');
    const at2 = at.closest('table'); if (at2) at2.classList.add('ov-art-table');
    const vt2 = vt.closest('table'); if (vt2) vt2.classList.add('ov-veh-table');
    root = document.createElement('section');
    root.id = 'ov-studio';
    root.innerHTML =
      '<div class="ov-st-title"><b>Articulation</b><span id="ov-st-count"></span><button type="button" id="ov-st-warn" class="ov-st-warn" data-act="warn" hidden></button></div>' +
      '<div class="ov-seg3" role="tablist" aria-label="Affichage">' +
      '<button type="button" data-view="vl">Par véhicule</button>' +
      '<button type="button" data-view="cell">Par cellule</button>' +
      '<button type="button" data-view="table">Tableau</button></div>' +
      '<div class="ov-st-actions">' +
      '<button type="button" class="ov-btn primary" data-act="addp">+ Personnel</button>' +
      '<button type="button" class="ov-btn" data-act="quick">⚡ Ajout rapide</button>' +
      '<button type="button" class="ov-btn" data-act="addv">+ Véhicule</button></div>' +
      '<div class="ov-studio-body" id="ov-st-body"></div>';
    vCard.parentNode.insertBefore(root, vCard);
    body = $('#ov-st-body', root);
    bind();
    return true;
  }

  /* ---------- Regroupement ---------- */
  function groups() {
    const people = P(), veh = V();
    if (view === 'vl') {
      const gs = veh.map((v, vi) => ({ key: 'v:' + vi, kind: 'vl', vi, v, items: [] }));
      const orphan = { key: 'v:none', kind: 'orphan', items: [] };
      people.forEach((p, i) => {
        const k = String(p.vl || '').trim();
        const j = k ? veh.findIndex((v) => String(v.indicatif || '').trim() === k) : -1;
        (j >= 0 ? gs[j] : orphan).items.push(i);
      });
      if (orphan.items.length) gs.push(orphan);
      return gs;
    }
    const map = new Map();
    ['INTER/ASSAUT', 'EFFRAC', 'AO'].forEach((k) => map.set(k, { key: 'c:' + k, kind: 'cell', cell: k, items: [] }));
    people.forEach((p, i) => { const k = cellKey(p); if (!map.has(k)) map.set(k, { key: 'c:' + k, kind: 'cell', cell: k, items: [] }); map.get(k).items.push(i); });
    return Array.from(map.values());
  }

  /* ---------- Rendu ---------- */
  function cardHtml(i, dupSet) {
    const p = P()[i];
    const t = trigOf(p);
    const bad = !t || dupSet.has(t);
    const mode = p.cellMode || 'INTER/ASSAUT';
    let sel;
    if (view === 'vl') {
      sel = '<select class="ov-sel" data-f="cellMode" aria-label="Cellule">' + CELLS.map((c) => '<option value="' + c + '"' + (c === mode ? ' selected' : '') + '>' + c + '</option>').join('') + '</select>';
    } else {
      const names = V().map((v) => v.indicatif).filter(Boolean);
      sel = '<select class="ov-sel" data-f="vl" aria-label="Véhicule"><option value="">— VL</option>' + names.map((n) => '<option value="' + esc(n) + '"' + (n === p.vl ? ' selected' : '') + '>' + esc(n) + '</option>').join('') + '</select>';
    }
    return '<div class="ov-pc t-' + esc(p.type || 'AUTRE') + '" data-i="' + i + '">' +
      '<div class="ov-pc-a">' +
      '<input class="ov-trig' + (bad ? ' bad' : '') + '" data-f="trig" value="' + esc(p.trig || '') + '" placeholder="TRI" maxlength="8" autocapitalize="characters" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="next" aria-label="Trigramme"/>' +
      sel +
      '<button type="button" class="ov-drv' + (p.driver ? ' on' : '') + '" data-act="drv" aria-pressed="' + (p.driver ? 'true' : 'false') + '" aria-label="Conducteur" title="Conducteur">⚑</button>' +
      '<button type="button" class="ov-more" data-act="more" aria-label="Plus d\'actions">⋯</button></div>' +
      (view === 'vl' && mode === 'AUTRE' ? '<input class="ov-in" data-f="cell" value="' + esc(p.cell || '') + '" placeholder="Nom de la cellule" enterkeyhint="next"/>' : '') +
      '<div class="ov-pc-b">' +
      '<input class="ov-in" data-f="func" list="ov-dl-func" value="' + esc(p.func || '') + '" placeholder="Fonction / rôle" enterkeyhint="next" autocomplete="off"/>' +
      '<input class="ov-in" data-f="equip" list="ov-dl-equip" value="' + esc(p.equip || '') + '" placeholder="Équipement" enterkeyhint="done" autocomplete="off"/></div></div>';
  }

  function stats() {
    const people = P(), veh = V();
    const seen = {}; let dups = 0, empty = 0;
    people.forEach((p) => { const t = trigOf(p); if (!t) empty++; else { if (seen[t]) dups++; seen[t] = 1; } });
    let noDrv = 0, multi = 0;
    veh.forEach((v) => {
      const m = people.filter((p) => String(p.vl || '').trim() === String(v.indicatif || '').trim());
      if (!m.length) return; const d = m.filter((p) => p.driver).length;
      if (d === 0) noDrv++; else if (d > 1) multi++;
    });
    const names = veh.map((v) => String(v.indicatif || '').trim());
    const orphan = people.filter((p) => names.indexOf(String(p.vl || '').trim()) < 0).length;
    return { dups, empty, noDrv, multi, orphan, total: dups + empty + noDrv + multi + orphan };
  }

  function dupTrigs() {
    const c = {}; const s = new Set();
    P().forEach((p) => { const t = trigOf(p); if (t) { c[t] = (c[t] || 0) + 1; if (c[t] > 1) s.add(t); } });
    return s;
  }

  function groupHtml(g, dupSet) {
    const isC = collapsed.has(g.key);
    let head = '', stat = '';
    const members = g.items.map((i) => P()[i]);
    if (g.kind === 'vl') {
      const drivers = members.filter((m) => m.driver);
      stat = !members.length ? '<span class="mute">Véhicule vide</span>' :
        drivers.length === 1 ? '<span class="ok">⚑ Conducteur : ' + esc(trigOf(drivers[0]) || '?') + '</span>' :
        drivers.length === 0 ? '<span class="warn">⚠ Aucun conducteur</span>' : '<span class="warn">⚠ ' + drivers.length + ' conducteurs</span>';
      head = '<button type="button" class="ov-gtog" data-act="tog" data-key="' + g.key + '" aria-label="Replier">' + (isC ? '▸' : '▾') + '</button>' +
        '<input class="ov-vname" data-vf="indicatif" data-vi="' + g.vi + '" value="' + esc(g.v.indicatif || '') + '" aria-label="Nom du véhicule" autocomplete="off"/>' +
        '<input class="ov-vmod" data-vf="modele" data-vi="' + g.vi + '" value="' + esc(g.v.modele || '') + '" placeholder="Modèle (5008)" aria-label="Modèle" autocomplete="off"/>' +
        '<button type="button" class="ov-more" data-act="vmenu" data-vi="' + g.vi + '" aria-label="Actions du véhicule">⋯</button>';
    } else if (g.kind === 'orphan') {
      stat = '<span class="warn">⚠ Personnels sans véhicule valide</span>';
      head = '<button type="button" class="ov-gtog" data-act="tog" data-key="' + g.key + '">' + (isC ? '▸' : '▾') + '</button><span class="ov-gtitle">Sans véhicule</span>';
    } else {
      const first = members[0]; const ty = first ? first.type : TYPE_BY_CELL[g.cell] || 'AUTRE';
      stat = '<span class="mute">' + members.length + ' personnel' + (members.length > 1 ? 's' : '') + '</span>';
      head = '<button type="button" class="ov-gtog" data-act="tog" data-key="' + g.key + '">' + (isC ? '▸' : '▾') + '</button><span class="ov-gtitle t-' + esc(ty) + '">' + esc(g.cell) + '</span>';
    }
    const addAttr = g.kind === 'vl' ? ' data-vl="' + esc(g.v.indicatif || '') + '"' : g.kind === 'cell' ? ' data-cell="' + esc(g.cell) + '"' : ' data-vl=""';
    const addLabel = g.kind === 'vl' ? '+ Personnel dans ' + esc(g.v.indicatif || 'ce VL') : g.kind === 'cell' ? '+ Personnel en ' + esc(g.cell) : '+ Personnel';
    return '<section class="ov-g' + (isC ? ' closed' : '') + '"><header class="ov-gh ' + g.kind + '">' + head + '<span class="ov-gcount">' + g.items.length + '</span></header>' +
      '<div class="ov-gstat">' + stat + '</div>' +
      (isC ? '' : '<div class="ov-gbody">' + g.items.map((i) => cardHtml(i, dupSet)).join('') +
        (g.kind === 'orphan' ? '' : '<button type="button" class="ov-add" data-act="addp"' + addAttr + '>' + addLabel + '</button>') + '</div>') + '</section>';
  }

  function renderStudio() {
    if (!root) return;
    const st = stats();
    root.querySelectorAll('.ov-seg3 button').forEach((b) => b.classList.toggle('on', b.dataset.view === view));
    document.documentElement.classList.toggle('ov-art-studio', view !== 'table');
    const cells = {};
    P().forEach((p) => { const k = cellKey(p); cells[k] = (cells[k] || 0) + 1; });
    $('#ov-st-count', root).textContent = P().length + ' pers. · ' + V().length + ' VL' + (P().length ? ' · ' + Object.keys(cells).map((k) => k + ' ' + cells[k]).join(' · ') : '');
    const w = $('#ov-st-warn', root);
    w.hidden = !st.total; w.textContent = '⚠ ' + st.total;
    if (view === 'table') { body.innerHTML = ''; return; }
    const dupSet = dupTrigs();
    const gs = groups();
    body.innerHTML = (gs.length ? gs.map((g) => groupHtml(g, dupSet)).join('') : '<p class="ov-note">Aucun véhicule. Ajoutez un véhicule puis des personnels.</p>') +
      '<div class="ov-legend">' + Object.keys(TYPE_LABEL).map((k) => '<span class="ov-chip t-' + k + '">' + TYPE_LABEL[k] + '</span>').join('') + '<span class="ov-legend-note">⚑ = conducteur · ⋯ = plus d\'actions</span></div>';
  }
  OV.renderStudio = renderStudio;

  function schedule() { clearTimeout(tm); tm = setTimeout(flush, 120); }
  function flush() {
    const a = document.activeElement;
    if (root && a && root.contains(a) && /^(INPUT|TEXTAREA)$/.test(a.tagName)) { dirty = true; return; }
    dirty = false; renderStudio();
  }

  /* ---------- Données ---------- */
  function newPerson(o) {
    o = o || {};
    const cm = o.cellMode || 'INTER/ASSAUT';
    return {
      trig: o.trig || '', cellMode: cm, cell: cm === 'AUTRE' ? (o.cell || 'AUTRE') : cm, type: o.type || TYPE_BY_CELL[cm],
      func: o.func || '', equip: o.equip || '', vl: o.vl != null ? o.vl : (V()[0] ? V()[0].indicatif : ''), driver: !!o.driver, secteur: '', pointsPart: ''
    };
  }
  function commit(focusIdx) {
    try { renderArticulationTable(); } catch (e) {}
    try { renderRameLivePreview(); } catch (e) {}
    saveDraftToStorage();
    renderStudio();
    if (focusIdx != null) focusTrig(focusIdx);
  }
  function focusTrig(i) {
    const el = $('.ov-pc[data-i="' + i + '"] .ov-trig', root);
    if (el) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); setTimeout(() => { try { el.focus({ preventScroll: true }); el.select(); } catch (e) {} }, 250); }
  }
  const snap = () => JSON.stringify({ v: V(), p: P() });
  function restore(s) {
    const o = JSON.parse(s); state.vehicles = o.v; state.personnelArticulation = o.p;
    try { renderVehiclesTable(); } catch (e) {}
    commit();
  }
  function toastUndo(msg, s) {
    let box = $('#ov-toasts');
    if (!box) { box = document.createElement('div'); box.id = 'ov-toasts'; document.body.appendChild(box); }
    const t = document.createElement('div'); t.className = 'ov-toast act';
    const sp = document.createElement('span'); sp.textContent = msg;
    const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Annuler';
    b.addEventListener('click', () => { restore(s); t.remove(); });
    t.append(sp, b); box.appendChild(t);
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 300); }, 7000);
  }
  function swapInGroup(i, dir) {
    const arr = P(); const k = view === 'vl' ? String(arr[i].vl || '').trim() : cellKey(arr[i]);
    const same = (p) => (view === 'vl' ? String(p.vl || '').trim() : cellKey(p)) === k;
    let j = i + dir;
    while (j >= 0 && j < arr.length && !same(arr[j])) j += dir;
    if (j < 0 || j >= arr.length) return false;
    const tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp; return true;
  }
  function setDriver(i, on) {
    const p = P()[i]; let changed = '';
    if (on && String(p.vl || '').trim()) {
      P().forEach((q, j) => { if (j !== i && q.driver && String(q.vl || '').trim() === String(p.vl).trim()) { q.driver = false; changed = trigOf(q); } });
    }
    p.driver = on;
    if (changed) OV.toast('Conducteur ' + p.vl + ' : ' + (trigOf(p) || '?') + ' (à la place de ' + changed + ')');
  }

  /* ---------- Actions ---------- */
  function addPerson(el) {
    const people = P(); let o = {};
    const vl = el && el.dataset ? el.dataset.vl : undefined, cell = el && el.dataset ? el.dataset.cell : undefined;
    if (vl !== undefined && view === 'vl') {
      const last = people.filter((p) => String(p.vl || '').trim() === String(vl).trim()).pop();
      o = { vl: vl, cellMode: last ? last.cellMode : undefined, cell: last ? last.cell : undefined, type: last ? last.type : undefined, func: '', equip: last ? last.equip : '' };
    } else if (cell !== undefined) {
      const last = people.filter((p) => cellKey(p) === cell).pop();
      const mode = CELLS.indexOf(cell) >= 0 ? cell : 'AUTRE';
      o = { cellMode: mode, cell: mode === 'AUTRE' ? cell : undefined, vl: last ? last.vl : undefined, equip: last ? last.equip : '' };
    } else if (view === 'vl' && V()[0]) { o = { vl: V()[0].indicatif }; }
    people.push(newPerson(o));
    commit(people.length - 1);
  }
  function addVehicle() {
    addVehicleRow();
    renderStudio();
    const vi = V().length - 1;
    const el = $('.ov-vname[data-vi="' + vi + '"]', root);
    if (el) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); setTimeout(() => { try { el.focus({ preventScroll: true }); el.select(); } catch (e) {} }, 250); }
  }

  function openPersonMenu(i) {
    const p = P()[i]; if (!p) return;
    const wrap = document.createElement('div');
    const names = V().map((v) => v.indicatif).filter(Boolean);
    wrap.innerHTML =
      '<label class="ov-label">Véhicule</label><select class="ov-input" id="ov-pm-vl"><option value="">— Aucun —</option>' + names.map((n) => '<option value="' + esc(n) + '"' + (n === p.vl ? ' selected' : '') + '>' + esc(n) + '</option>').join('') + '</select>' +
      '<label class="ov-label">Cellule</label><select class="ov-input" id="ov-pm-cell">' + CELLS.map((c) => '<option value="' + c + '"' + (c === (p.cellMode || 'INTER/ASSAUT') ? ' selected' : '') + '>' + c + '</option>').join('') + '</select>' +
      '<div id="ov-pm-other"' + ((p.cellMode || '') === 'AUTRE' ? '' : ' hidden') + '><label class="ov-label">Nom de la cellule</label><input class="ov-input" id="ov-pm-name" value="' + esc(p.cell || '') + '"/></div>' +
      '<label class="ov-label">Couleur sur la slide</label><div class="ov-colors" id="ov-pm-colors">' + Object.keys(TYPE_LABEL).map((k) => '<button type="button" class="ov-chip t-' + k + (p.type === k ? ' sel' : '') + '" data-ty="' + k + '">' + TYPE_LABEL[k] + '</button>').join('') + '</div>';
    const acts = document.createElement('div'); acts.className = 'ov-row';
    const mk = (label, cls, fn) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'ov-btn ' + (cls || ''); b.textContent = label; b.addEventListener('click', () => { m.close(); fn(); }); acts.appendChild(b); };
    mk('▲ Monter', '', () => { if (swapInGroup(i, -1)) commit(); });
    mk('▼ Descendre', '', () => { if (swapInGroup(i, 1)) commit(); });
    mk('Dupliquer', '', () => { const c = JSON.parse(JSON.stringify(p)); c.trig = ''; c.driver = false; P().splice(i + 1, 0, c); commit(i + 1); });
    mk('Copier fonction + équipement à toute la cellule', '', () => {
      const k = cellKey(p); let n = 0;
      P().forEach((q) => { if (q !== p && cellKey(q) === k) { if (p.func) q.func = p.func; if (p.equip) q.equip = p.equip; n++; } });
      commit(); OV.toast(n + ' personnel(s) mis à jour');
    });
    mk('Supprimer', 'danger', () => { const s = snap(); P().splice(i, 1); commit(); toastUndo('« ' + (trigOf(p) || 'Personnel') + ' » supprimé', s); });
    wrap.appendChild(acts);
    const m = OV.modal({ title: (trigOf(p) || 'Personnel') + ' — actions', body: wrap, buttons: [{ label: 'Fermer' }] });
    $('#ov-pm-vl', wrap).addEventListener('change', (e) => { const old = p.vl; p.vl = e.target.value; if (p.driver && p.vl) { setDriver(i, true); } if (old !== p.vl) commit(); });
    $('#ov-pm-cell', wrap).addEventListener('change', (e) => {
      handleCellModeChange(i, e.target.value); $('#ov-pm-other', wrap).hidden = e.target.value !== 'AUTRE';
      $$('#ov-pm-colors .ov-chip', wrap).forEach((c) => c.classList.toggle('sel', c.dataset.ty === p.type)); renderStudio();
    });
    $('#ov-pm-name', wrap).addEventListener('change', (e) => { updatePersonnel(i, 'cell', e.target.value.trim() || 'AUTRE'); renderStudio(); });
    $('#ov-pm-colors', wrap).addEventListener('click', (e) => {
      const ty = e.target.dataset && e.target.dataset.ty; if (!ty) return;
      updatePersonnel(i, 'type', ty); $$('#ov-pm-colors .ov-chip', wrap).forEach((c) => c.classList.toggle('sel', c.dataset.ty === ty)); renderStudio();
    });
  }

  function openVehicleMenu(vi) {
    const v = V()[vi]; if (!v) return;
    const wrap = document.createElement('div'); wrap.className = 'ov-row';
    const mk = (label, cls, fn) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'ov-btn ' + (cls || ''); b.textContent = label; b.addEventListener('click', () => { m.close(); fn(); }); wrap.appendChild(b); };
    mk('▲ Monter', '', () => { moveVehicle(vi, -1); renderStudio(); });
    mk('▼ Descendre', '', () => { moveVehicle(vi, 1); renderStudio(); });
    mk('Supprimer le véhicule', 'danger', () => { const s = snap(); removeVehicleRow(vi); renderStudio(); toastUndo('« ' + (v.indicatif || 'VL') + ' » supprimé', s); });
    const m = OV.modal({ title: (v.indicatif || 'Véhicule') + ' — actions', body: wrap, buttons: [{ label: 'Fermer' }] });
  }

  function openQuickAdd() {
    const wrap = document.createElement('div');
    const names = V().map((v) => v.indicatif).filter(Boolean);
    wrap.innerHTML =
      '<label class="ov-label">Trigrammes (séparés par un espace, une virgule ou un retour à la ligne)</label>' +
      '<textarea class="ov-input" id="ov-qa-t" rows="3" placeholder="CDG DUF MAR LEB PET" autocapitalize="characters" autocomplete="off" spellcheck="false"></textarea>' +
      '<label class="ov-label">Cellule</label><select class="ov-input" id="ov-qa-c">' + CELLS.map((c) => '<option>' + c + '</option>').join('') + '</select>' +
      '<div id="ov-qa-o" hidden><label class="ov-label">Nom de la cellule</label><input class="ov-input" id="ov-qa-n" placeholder="AUTRE"/></div>' +
      '<label class="ov-label">Véhicule</label><select class="ov-input" id="ov-qa-v"><option value="__auto">Répartir automatiquement</option>' + names.map((n) => '<option value="' + esc(n) + '">' + esc(n) + '</option>').join('') + '</select>' +
      '<div id="ov-qa-cap"><label class="ov-label">Places par véhicule</label><input class="ov-input" id="ov-qa-k" type="number" min="1" max="12" value="4" inputmode="numeric"/></div>' +
      '<label class="ov-check"><input type="checkbox" id="ov-qa-d" checked/> Le premier de chaque véhicule est conducteur</label>';
    const m = OV.modal({
      title: 'Ajout rapide', body: wrap,
      buttons: [{ label: 'Annuler' }, { label: 'Ajouter', cls: 'primary', onClick: () => {
        const raw = $('#ov-qa-t', wrap).value.toUpperCase().split(/[\s,;]+/).map((s) => s.replace(/[^A-Z0-9ÀÂÄÇÉÈÊËÎÏÔÖÙÛÜ]/g, '')).filter(Boolean);
        if (!raw.length) { OV.toast('Saisissez au moins un trigramme', 'err'); return false; }
        const exist = new Set(P().map(trigOf)); const list = []; let skipped = 0;
        raw.forEach((t) => { if (exist.has(t)) skipped++; else { exist.add(t); list.push(t); } });
        const cellMode = $('#ov-qa-c', wrap).value; const cname = ($('#ov-qa-n', wrap).value || '').trim() || 'AUTRE';
        const vSel = $('#ov-qa-v', wrap).value; const cap = Math.max(1, parseInt($('#ov-qa-k', wrap).value, 10) || 4);
        const wantDrv = $('#ov-qa-d', wrap).checked;
        if (!V().length) { V().push({ indicatif: 'VL 1', modele: '' }); try { renderVehiclesTable(); } catch (e) {} }
        const counts = V().map((v) => P().filter((p) => String(p.vl || '').trim() === String(v.indicatif).trim()).length);
        list.forEach((t) => {
          let vi = vSel === '__auto' ? counts.findIndex((c) => c < cap) : V().findIndex((v) => v.indicatif === vSel);
          if (vi < 0) vi = V().length - 1;
          const vn = V()[vi].indicatif; counts[vi]++;
          const hasD = P().some((p) => p.driver && String(p.vl || '').trim() === String(vn).trim());
          P().push(newPerson({ trig: t, cellMode, cell: cellMode === 'AUTRE' ? cname : undefined, vl: vn, driver: wantDrv && !hasD }));
        });
        commit();
        OV.toast(list.length + ' personnel(s) ajouté(s)' + (skipped ? ' · ' + skipped + ' doublon(s) ignoré(s)' : ''));
      } }]
    });
    $('#ov-qa-c', wrap).addEventListener('change', (e) => { $('#ov-qa-o', wrap).hidden = e.target.value !== 'AUTRE'; });
    $('#ov-qa-v', wrap).addEventListener('change', (e) => { $('#ov-qa-cap', wrap).hidden = e.target.value !== '__auto'; });
    setTimeout(() => $('#ov-qa-t', wrap).focus(), 80);
  }

  function setView(v) {
    view = v; try { localStorage.setItem('smepp_ov_artview', v); } catch (e) {}
    renderStudio();
  }

  /* ---------- Événements (délégation) ---------- */
  function bind() {
    root.addEventListener('click', (e) => {
      const vb = e.target.closest('[data-view]'); if (vb) { setView(vb.dataset.view); return; }
      const b = e.target.closest('[data-act]'); if (!b) return;
      const card = b.closest('.ov-pc'); const i = card ? +card.dataset.i : -1;
      switch (b.dataset.act) {
        case 'addp': addPerson(b.dataset.vl !== undefined || b.dataset.cell !== undefined ? b : null); break;
        case 'quick': openQuickAdd(); break;
        case 'addv': addVehicle(); break;
        case 'drv': { const on = !P()[i].driver; setDriver(i, on); commit(); break; }
        case 'more': openPersonMenu(i); break;
        case 'vmenu': openVehicleMenu(+b.dataset.vi); break;
        case 'tog': { const k = b.dataset.key; if (collapsed.has(k)) collapsed.delete(k); else collapsed.add(k); renderStudio(); break; }
        case 'warn': OV.openChecks(); break;
      }
    });
    root.addEventListener('change', (e) => {
      const el = e.target;
      if (el.dataset.vf) {
        const vi = +el.dataset.vi; let val = el.value.trim();
        if (el.dataset.vf === 'indicatif' && !val) { el.value = V()[vi].indicatif; return; }
        if (el.dataset.vf === 'indicatif' && V().some((v, k) => k !== vi && String(v.indicatif).trim() === val)) { OV.toast('Ce nom de véhicule existe déjà', 'err'); el.value = V()[vi].indicatif; return; }
        updateVehicle(vi, el.dataset.vf, val); return;
      }
      const card = el.closest('.ov-pc'); if (!card || !el.dataset.f) return;
      const i = +card.dataset.i; const f = el.dataset.f;
      if (f === 'trig') { const v = el.value.toUpperCase().replace(/\s+/g, ''); el.value = v; updatePersonnel(i, 'trig', v); }
      else if (f === 'cellMode') { handleCellModeChange(i, el.value); renderStudio(); }
      else if (f === 'vl') { updatePersonnel(i, 'vl', el.value); if (P()[i].driver) setDriver(i, true); commit(); }
      else updatePersonnel(i, f, el.value);
    });
    root.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || !e.target.dataset || !e.target.dataset.f) return;
      const card = e.target.closest('.ov-pc'); if (!card) return;
      e.preventDefault();
      const order = ['trig', 'cell', 'func', 'equip'].map((f) => $('[data-f="' + f + '"]', card)).filter((x) => x && x.tagName === 'INPUT');
      const k = order.indexOf(e.target);
      if (k >= 0 && k < order.length - 1) order[k + 1].focus(); else e.target.blur();
    });
    root.addEventListener('focusout', () => { if (dirty) schedule(); });
  }

  /* ---------- Synchronisation avec l'application d'origine ---------- */
  ['renderArticulationTable', 'renderVehiclesTable', 'renderRameLivePreview', 'updatePersonnel', 'updateVehicle', 'handleCellModeChange',
    'movePersonnel', 'addArticulationRow', 'removePersonnelRow', 'addVehicleRow', 'removeVehicleRow', 'moveVehicle'].forEach((n) => {
    const orig = window[n]; if (typeof orig !== 'function') return;
    window[n] = function () { const r = orig.apply(this, arguments); schedule(); return r; };
  });

  if (mount()) renderStudio();
})();
