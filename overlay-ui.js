/* =====================================================================
 * overlay-ui.js — Surcouche du Générateur SMEPP (2/3)
 * Ergonomie mobile : barre de navigation basse, progression, menu Outils,
 * tableau d'articulation lisible, thèmes (sombre / clair / nuit),
 * saisies en feuille modale.
 * ===================================================================== */
(function () {
  'use strict';
  if (!window.OV || window.OV.ui) return;
  const OV = window.OV; OV.ui = true;
  const { $, $$, esc } = OV;
  const TAB_NAMES = ['Garde', 'Mission', 'Terrain', 'Rame · AO', 'CAT · Log.'];
  const THEMES = ['dark', 'light', 'night'];
  const THEME_META = {
    dark: { ico: '🌑', label: 'Mode sombre', sub: 'Défaut intérieur / véhicule' },
    light: { ico: '☀️', label: 'Mode clair', sub: 'Fond blanc, fort contraste en plein jour' },
    night: { ico: '🌙', label: 'Mode basse visibilité (rouge)', sub: 'Préserve la vision nocturne' }
  };

  let currentTheme = 'dark';

  /* ---------- Thèmes : sombre / clair / basse visibilité (rouge) ---------- */
  function readSavedTheme() {
    try {
      const saved = localStorage.getItem('smepp_ov_theme');
      if (saved && THEMES.indexOf(saved) >= 0) return saved;
      if (localStorage.getItem('smepp_ov_night') === '1') return 'night';
    } catch (e) {}
    return 'dark';
  }

  function setTheme(theme) {
    currentTheme = THEMES.indexOf(theme) >= 0 ? theme : 'dark';
    const isLight = currentTheme === 'light';
    const isNight = currentTheme === 'night';

    document.documentElement.classList.toggle('ov-light', isLight);
    document.documentElement.classList.toggle('ov-night', isNight);

    let veil = $('#ov-night-veil');
    if (isNight && !veil) {
      veil = document.createElement('div');
      veil.id = 'ov-night-veil';
      document.body.appendChild(veil);
    } else if (!isNight && veil) {
      veil.remove();
    }

    try {
      localStorage.setItem('smepp_ov_theme', currentTheme);
      localStorage.setItem('smepp_ov_night', isNight ? '1' : '0');
    } catch (e) {}

    const meta = $('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', isNight ? '#1a0000' : (isLight ? '#f8fafc' : '#0f172a'));
    }
  }

  function cycleTheme() {
    const idx = THEMES.indexOf(currentTheme);
    setTheme(THEMES[(idx + 1) % THEMES.length]);
    OV.toast(THEME_META[currentTheme].label + ' activé');
  }

  OV.setTheme = setTheme;
  OV.getTheme = () => currentTheme;
  OV.cycleTheme = cycleTheme;
  OV.toggleNight = () => setTheme(currentTheme === 'night' ? 'dark' : 'night');

  setTheme(readSavedTheme());

  /* ---------- Barre basse + progression ---------- */
  function buildBar() {
    if ($('#ov-bar')) return;
    const bar = document.createElement('div');
    bar.id = 'ov-bar';
    bar.innerHTML =
      '<div id="ov-progress" role="tablist" aria-label="Étapes"></div>' +
      '<div id="ov-bar-row">' +
      '<button type="button" id="ov-prev" class="ov-btn">‹ Précédent</button>' +
      '<button type="button" id="ov-tools" class="ov-btn ov-icon" aria-label="Outils">☰</button>' +
      '<button type="button" id="ov-next" class="ov-btn primary">Suivant ›</button>' +
      '</div>';
    document.body.appendChild(bar);
    const prog = $('#ov-progress');
    TAB_NAMES.forEach((n, i) => {
      const s = document.createElement('button');
      s.type = 'button'; s.className = 'ov-seg'; s.dataset.i = i; s.setAttribute('role', 'tab');
      s.innerHTML = '<i></i><span>' + (i + 1) + '. ' + esc(n) + '</span>';
      s.addEventListener('click', () => { if (!OV.isPreviewVisible()) showTab(i); });
      prog.appendChild(s);
    });
    $('#ov-prev').addEventListener('click', () => {
      if (OV.isPreviewVisible()) { stepSlide(-1); return; }
      const t = currentNavState.tab || 0;
      if (t > 0) showTab(t - 1);
    });
    $('#ov-next').addEventListener('click', () => {
      if (OV.isPreviewVisible()) { stepSlide(1); return; }
      const t = currentNavState.tab || 0;
      if (t < TAB_NAMES.length - 1) showTab(t + 1); else switchMode('preview');
    });
    $('#ov-tools').addEventListener('click', openTools);
  }
  function updateBar() {
    const bar = $('#ov-bar'); if (!bar) return;
    const prev = OV.isPreviewVisible();
    bar.classList.toggle('is-preview', prev);
    document.documentElement.classList.toggle('ov-in-preview', prev);
    const t = currentNavState.tab || 0;
    $$('.ov-seg', bar).forEach((s, i) => {
      s.classList.toggle('active', !prev && i === t);
      s.classList.toggle('done', !prev && i < t);
    });
    const p = $('#ov-prev'), n = $('#ov-next');
    if (prev) { p.textContent = '‹ Slide'; n.textContent = 'Slide ›'; p.disabled = n.disabled = false; }
    else {
      p.textContent = '‹ Précédent'; p.disabled = t === 0;
      n.textContent = t >= TAB_NAMES.length - 1 ? 'Aperçu ›' : 'Suivant ›';
    }
  }
  OV.updateBar = updateBar;

  const wrapAfter = (name, after) => {
    const orig = window[name];
    window[name] = function () { const r = orig.apply(this, arguments); try { after.apply(this, arguments); } catch (e) { console.error('[overlay]', name, e); } return r; };
  };
  wrapAfter('applyTabInternal', updateBar);
  wrapAfter('applyModeInternal', updateBar);

  /* ---------- Menu Outils ---------- */
  let toolsModal = null;
  function toolBtn(icon, label, sub, fn, id) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'ov-tool'; if (id) b.id = id;
    b.innerHTML = '<span class="ov-tool-ico">' + icon + '</span><span><b>' + esc(label) + '</b><small>' + esc(sub) + '</small></span>';
    b.addEventListener('click', () => { if (toolsModal) toolsModal.close(); setTimeout(fn, 60); });
    return b;
  }
  function openTools() {
    const wrap = document.createElement('div'); wrap.className = 'ov-tools-grid';
    const nextTheme = THEMES[(THEMES.indexOf(currentTheme) + 1) % THEMES.length];
    const call = (n) => () => (OV[n] ? OV[n]() : OV.toast('Fonction indisponible', 'err'));

    const themeBox = document.createElement('div');
    themeBox.className = 'ov-theme-picker';
    themeBox.setAttribute('role', 'group');
    themeBox.setAttribute('aria-label', 'Mode d\'affichage');
    THEMES.forEach((mode) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ov-theme-opt' + (currentTheme === mode ? ' on' : '');
      b.innerHTML = '<span>' + THEME_META[mode].ico + '</span><b>' + (mode === 'dark' ? 'Sombre' : mode === 'light' ? 'Clair' : 'Rouge') + '</b>';
      b.addEventListener('click', () => {
        setTheme(mode);
        $$('.ov-theme-opt', themeBox).forEach((el, k) => el.classList.toggle('on', THEMES[k] === mode));
        OV.toast(THEME_META[mode].label + ' activé');
      });
      themeBox.appendChild(b);
    });
    wrap.appendChild(themeBox);

    wrap.append(
      toolBtn('✅', 'Contrôle avant génération', 'Champs vides, doublons, valeurs à remplacer', call('openChecks')),
      toolBtn('▶', 'Mode briefing', 'Plein écran, balayage, écran maintenu allumé', call('openBriefing')),
      toolBtn('📚', 'Bibliothèque d\'ordres', 'Enregistrer, rouvrir, dupliquer en modèle', call('openLibrary')),
      toolBtn('📄', 'Exporter en PDF', 'Fichier PDF 16:9 fiable sur iPhone et Android', () => OV.exportPdf && OV.exportPdf(false)),
      toolBtn('📤', 'Partager le PDF', 'Feuille de partage native du téléphone', () => OV.exportPdf && OV.exportPdf(true)),
      toolBtn(THEME_META[nextTheme].ico, 'Passer en ' + THEME_META[nextTheme].label.toLowerCase(), THEME_META[nextTheme].sub, () => setTheme(nextTheme), 'ov-theme-cycle-btn'),
      toolBtn('🧹', 'Tout effacer', 'Purge ordre, bibliothèque et copies locales', call('purgeAll'))
    );
    toolsModal = OV.modal({ title: 'Outils', body: wrap, buttons: [{ label: 'Fermer' }], onClose: () => { toolsModal = null; } });
  }
  OV.openTools = openTools;

  /* ---------- Articulation : résumé d'ensemble + lisibilité du tableau ---------- */
  const TYPE_LABEL = { INTER: 'Bleu', EFFRAC: 'Gris', AO: 'Vert', AUTRE: 'Ambre' };
  function ensureSummary() {
    const tb = $('#articulation-tbody'); if (!tb) return null;
    const wrap = tb.closest('.overflow-x-auto');
    if (wrap && !wrap.classList.contains('ov-tablewrap')) wrap.classList.add('ov-tablewrap');
    const veh = $('#vehicles-tbody'); const vw = veh && veh.closest('.overflow-x-auto');
    if (vw) vw.classList.add('ov-tablewrap');
    let s = $('#ov-art-summary');
    if (!s && wrap) { s = document.createElement('div'); s.id = 'ov-art-summary'; wrap.parentNode.insertBefore(s, wrap); }
    return s;
  }
  function colorRows() {
    const rows = $$('#articulation-tbody tr');
    rows.forEach((tr, i) => {
      const p = state.personnelArticulation[i]; if (!p) return;
      tr.dataset.ovType = p.type || 'AUTRE';
    });
    const hdr = $$('#articulation-tbody tr td:nth-child(2) input');
    hdr.forEach((el) => { el.setAttribute('autocapitalize', 'characters'); el.setAttribute('autocomplete', 'off'); });
  }
  function renderSummary() {
    const s = ensureSummary(); if (!s) return;
    const list = state.personnelArticulation || [];
    const cells = {};
    list.forEach((p) => { const c = (p.cellMode === 'AUTRE' ? (p.cell || 'AUTRE') : (p.cellMode || p.cell || '—')); cells[c] = (cells[c] || 0) + 1; });
    const veh = (state.vehicles || []).map((v) => v.indicatif).filter(Boolean);
    const known = new Set(veh);
    const groups = veh.map((vn) => ({ vn, model: (state.vehicles.find((v) => v.indicatif === vn) || {}).modele || '', ppl: list.filter((p) => p.vl === vn) }));
    const orphan = list.filter((p) => !p.vl || !known.has(p.vl));
    const chip = (p) => '<span class="ov-chip t-' + esc(p.type || 'AUTRE') + '">' + esc((p.trig || 'TRI').toUpperCase()) + (p.driver ? '<em title="Conducteur">⚑</em>' : '') + '</span>';
    let html = '<div class="ov-sum-head"><b>Effectif : ' + list.length + '</b><span>' +
      Object.keys(cells).map((c) => esc(c) + ' ' + cells[c]).join(' · ') + '</span></div><div class="ov-sum-grid">';
    groups.forEach((g) => {
      const drivers = g.ppl.filter((p) => p.driver).length;
      const warn = g.ppl.length && drivers !== 1;
      html += '<div class="ov-vl' + (warn ? ' warn' : '') + '"><div class="ov-vl-h"><b>' + esc(g.vn) + '</b>' + (g.model ? ' <small>' + esc(g.model) + '</small>' : '') +
        '<span>' + g.ppl.length + '</span></div><div class="ov-vl-b">' + (g.ppl.length ? g.ppl.map(chip).join('') : '<i>vide</i>') + '</div>' +
        (warn ? '<div class="ov-vl-w">' + (drivers === 0 ? '⚠ Aucun conducteur' : '⚠ ' + drivers + ' conducteurs') + '</div>' : '') + '</div>';
    });
    if (orphan.length) html += '<div class="ov-vl warn"><div class="ov-vl-h"><b>Sans véhicule</b><span>' + orphan.length + '</span></div><div class="ov-vl-b">' + orphan.map(chip).join('') + '</div></div>';
    s.innerHTML = html + '</div><div class="ov-legend">' + Object.keys(TYPE_LABEL).map((k) => '<span class="ov-chip t-' + k + '">' + TYPE_LABEL[k] + '</span>').join('') + '<span class="ov-legend-note">⚑ = conducteur</span></div>';
  }
  const refreshTable = OV.debounce(() => { colorRows(); renderSummary(); }, 30);
  ['renderArticulationTable', 'renderRameLivePreview', 'renderVehiclesTable', 'updatePersonnel', 'updateVehicle'].forEach((n) => { if (typeof window[n] === 'function') wrapAfter(n, refreshTable); });

  /* ---------- Saisies en feuille modale (remplacent prompt) ---------- */
  window.editSelectedText = async function (group) {
    const ed = editors[group]; const key = ed.currentKey; const shapes = state.canvases[key].shapes;
    if (ed.selectedShapeIdx < 0 || ed.selectedShapeIdx >= shapes.length) { alert("Sélectionnez d'abord un élément."); return; }
    const s = shapes[ed.selectedShapeIdx];
    const updated = await OV.prompt('Modifier le libellé', 'Libellé', s.text || '');
    if (updated !== null && updated.trim()) { s.text = updated.trim(); redrawCanvas(group); saveDraftToStorage(); }
  };
  window.cropSelectedPreviewMedia = async function () {
    const el = selectedPreviewMediaEl;
    if (!el) { alert("Cliquez d'abord sur une image dans une slide pour la rogner."); return; }
    const val = await OV.prompt('Rogner l\'image', 'Pourcentages haut, droite, bas, gauche (ex. 10, 0, 10, 0)',
      (el.dataset.ctop || 0) + ', ' + (el.dataset.cright || 0) + ', ' + (el.dataset.cbottom || 0) + ', ' + (el.dataset.cleft || 0));
    if (val === null) return;
    const parts = val.split(',').map((s) => Math.max(0, Math.min(45, parseFloat(s.trim()) || 0)));
    el.dataset.ctop = String(parts[0] || 0); el.dataset.cright = String(parts[1] || 0);
    el.dataset.cbottom = String(parts[2] || 0); el.dataset.cleft = String(parts[3] || 0);
    applyPreviewMediaTransform(el);
  };
  window.placeRolePinsOnCanvas = async function (group, role) {
    let trigs = getTrigramsByRole(role);
    if (!trigs.length) {
      const manual = await OV.prompt('Pions ' + role, 'Aucun trigramme ' + role + ' dans l\'articulation. Saisir les trigrammes (séparés par un espace)', '');
      if (!manual) return;
      trigs = manual.split(/[\s,;]+/).map((s) => s.trim().toUpperCase()).filter(Boolean);
      if (!trigs.length) return;
    }
    const key = editors[group].currentKey; const cData = state.canvases[key];
    const pinColor = role === 'EFFRAC' ? '#4b5563' : role === 'ASSAUT' ? '#1d4ed8' : '#15803d';
    const baseY = role === 'EFFRAC' ? 90 : role === 'ASSAUT' ? 160 : 230;
    trigs.forEach((tri, idx) => { cData.shapes.push({ type: 'role_pin', role, pinColor, text: tri, x: 110 + idx * 92, y: baseY, rotation: 0 }); });
    editors[group].selectedShapeIdx = cData.shapes.length - 1;
    redrawCanvas(group); buildToolbar(group); saveDraftToStorage();
  };

  /* ---------- Initialisation ---------- */
  buildBar();
  updateBar();
  refreshTable();
  window.addEventListener('popstate', () => setTimeout(updateBar, 0));
})();
