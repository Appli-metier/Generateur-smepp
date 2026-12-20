/* =====================================================================
 * overlay-features.js — Surcouche du Générateur SMEPP (3/4)
 * Contrôle avant génération, bibliothèque d'ordres, listes réutilisables,
 * purge des données locales.
 * ===================================================================== */
(function () {
  'use strict';
  if (!window.OV || window.OV.features) return;
  const OV = window.OV; OV.features = true;
  const { $, $$, esc } = OV;

  /* =================== CONTRÔLE AVANT GÉNÉRATION =================== */
  const REQ = [
    ['typeInter', "Type d'intervention", 'err'], ['dateOp', "Date de l'opération", 'err'],
    ['adresseTO', 'Adresse du TO', 'err'], ['targetNom', 'Nom du target', 'err'],
    ['targetPrenom', 'Prénom du target', 'warn'], ['sitGen', 'Situation générale', 'warn'],
    ['sitPart', 'Situation particulière', 'warn'], ['me1', 'ME 1', 'warn'],
    ['missionText', 'Mission', 'err'], ['t1', 'Tâche T1', 'warn']
  ];
  const PLACEHOLDER = /\bXX\b|JJ\/MM\/AAAA|JJ mois AAAA/;

  function goField(key, tabFallback) {
    const go = () => {
      const el = key ? $('[data-bind="' + key + '"]') : null;
      let idx = tabFallback;
      if (el) { const panels = $$('.tab-panel'); const i = panels.findIndex((p) => p.contains(el)); if (i >= 0) idx = i; }
      if (OV.isPreviewVisible()) { OV.__force = true; switchMode('edit'); OV.__force = false; }
      if (idx != null) showTab(idx);
      if (el) setTimeout(() => { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); try { el.focus({ preventScroll: true }); } catch (e) {} el.classList.add('ov-flash'); setTimeout(() => el.classList.remove('ov-flash'), 2200); }, 380);
    };
    return go;
  }

  OV.runChecks = function () {
    const out = []; const s = state;
    REQ.forEach(([k, label, sev]) => { if (!String(s[k] || '').trim()) out.push({ sev, msg: label + ' non renseigné', go: goField(k, 0) }); });
    if (!(s.targetPhotos || []).length) out.push({ sev: 'warn', msg: 'Aucune photo du target', go: goField('targetNom', 0) });
    const ppl = s.personnelArticulation || [];
    if (!ppl.length) out.push({ sev: 'err', msg: "Aucun personnel dans l'articulation", go: goField(null, 1) });
    const seen = {};
    ppl.forEach((p) => {
      const t = String(p.trig || '').trim().toUpperCase();
      if (!t || t === 'TRI') out.push({ sev: 'err', msg: 'Trigramme à renseigner (« ' + (t || 'vide') + ' »)', go: goField(null, 1) });
      else if (seen[t]) out.push({ sev: 'err', msg: 'Trigramme en double : ' + t, go: goField(null, 1) });
      seen[t] = 1;
      if (!p.vl) out.push({ sev: 'warn', msg: (t || '?') + ' : aucun véhicule affecté', go: goField(null, 1) });
      if (!String(p.func || '').trim()) out.push({ sev: 'warn', msg: (t || '?') + ' : fonction vide', go: goField(null, 1) });
    });
    (s.vehicles || []).forEach((v) => {
      const mine = ppl.filter((p) => p.vl === v.indicatif);
      if (!mine.length) return;
      const d = mine.filter((p) => p.driver).length;
      if (d === 0) out.push({ sev: 'warn', msg: v.indicatif + ' : aucun conducteur désigné', go: goField(null, 1) });
      if (d > 1) out.push({ sev: 'err', msg: v.indicatif + ' : ' + d + ' conducteurs', go: goField(null, 1) });
    });
    if (String(s.radioSpareVal || '').replace(/\D/g, '') === '00000' || /^0+$/.test(String(s.radioSpareVal || '').trim())) out.push({ sev: 'warn', msg: 'Moyen radio secondaire : valeur par défaut (00000)', go: goField(null, 1) });
    if (PLACEHOLDER.test(s.logistiqueSan || '')) out.push({ sev: 'warn', msg: 'Santé : « XX min / XX km » à remplacer', go: goField('logistiqueSan', 4) });
    const aoPpl = ppl.filter((p) => p.type === 'AO' || p.cellMode === 'AO');
    if (aoPpl.length && !String(s.aoMission || '').trim()) out.push({ sev: 'warn', msg: 'Cellule AO : mission non renseignée', go: goField('aoMission', 3) });
    aoPpl.forEach((p) => { if (!String(p.secteur || '').trim()) out.push({ sev: 'warn', msg: 'AO ' + (p.trig || '?') + ' : secteur de surveillance vide', go: goField('aoMission', 3) }); });
    if (ppl.some((p) => p.cellMode === 'INTER/ASSAUT') && !String(s.assautMission || '').trim()) out.push({ sev: 'warn', msg: 'Assaut : mission / objectif non renseigné', go: goField('assautMission', 3) });
    if (ppl.some((p) => p.cellMode === 'EFFRAC') && !String(s.effracH1 || '').trim()) out.push({ sev: 'warn', msg: 'Effraction : hypothèse H1 non renseignée', go: goField('effracH1', 3) });
    return out.sort((a, b) => (a.sev === b.sev ? 0 : a.sev === 'err' ? -1 : 1));
  };

  OV.openChecks = function (onForce, forceLabel) {
    const issues = OV.runChecks();
    const wrap = document.createElement('div');
    if (!issues.length) wrap.innerHTML = '<p class="ov-ok">✓ Tout est en ordre : aucun champ vide ni doublon détecté.</p>';
    else {
      const errs = issues.filter((i) => i.sev === 'err').length;
      const head = document.createElement('p'); head.className = 'ov-note';
      head.textContent = errs + ' point(s) bloquant(s) · ' + (issues.length - errs) + ' à vérifier. Touchez une ligne pour y aller.';
      wrap.appendChild(head);
      const ul = document.createElement('ul'); ul.className = 'ov-issues';
      issues.forEach((it) => {
        const li = document.createElement('li'); li.className = it.sev;
        li.innerHTML = '<span>' + (it.sev === 'err' ? '⛔' : '⚠') + '</span><span>' + esc(it.msg) + '</span><em>›</em>';
        li.addEventListener('click', () => { m.close(); setTimeout(it.go, 80); });
        ul.appendChild(li);
      });
      wrap.appendChild(ul);
    }
    const btns = [{ label: issues.length ? 'Corriger' : 'Fermer', cls: issues.length ? 'primary' : '' }];
    if (onForce && issues.length) btns.unshift({ label: forceLabel || 'Continuer quand même', onClick: () => { setTimeout(onForce, 60); } });
    const m = OV.modal({ title: issues.length ? 'Contrôle avant génération' : 'Contrôle : OK', body: wrap, buttons: btns });
    return issues;
  };

  const origSwitch = window.switchMode;
  window.switchMode = function (mode) {
    if (mode === 'preview' && !OV.isPreviewVisible() && !OV.__force) {
      const n = OV.runChecks().length;
      if (n) { OV.openChecks(() => { OV.__force = true; try { origSwitch('preview'); } finally { OV.__force = false; } }, 'Générer quand même'); return; }
    }
    return origSwitch.apply(this, arguments);
  };
  const origPrint = window.triggerPrintPDF;
  window.triggerPrintPDF = function () {
    if (!OV.isPreviewVisible() && !OV.__force && OV.runChecks().length) {
      OV.openChecks(() => { OV.__force = true; try { origPrint(); } finally { setTimeout(() => { OV.__force = false; }, 600); } }, 'Imprimer quand même');
      return;
    }
    return origPrint.apply(this, arguments);
  };

  /* =================== LISTES RÉUTILISABLES (fonctions / équipements) =================== */
  const DEF_FUNC = ['Chef de groupe / Assaut', 'Assaut / Interpellation', 'Chef effraction', 'Effraction / Appui', 'Observation / Appui', 'Conducteur', 'Appui / Sécurité', 'Négociateur', 'Opérateur CAM', 'Chef de dispositif'];
  const DEF_EQUIP = ['Bouc. + Dot. ind.', 'LBD + Dot. ind.', 'Bélier + Halligan', 'Masse + Dot. ind.', 'Jumelles + Dot. ind.', 'Bouclier + Dot. ind.', 'Lampe + Dot. ind.', 'Dot. ind.'];
  const lists = { func: DEF_FUNC.slice(), equip: DEF_EQUIP.slice() };
  const uniq = (a) => Array.from(new Set(a.map((x) => String(x).trim()).filter(Boolean))).slice(0, 120);

  function fillDatalists() {
    [['func', 'ov-dl-func'], ['equip', 'ov-dl-equip']].forEach(([k, id]) => {
      let dl = document.getElementById(id);
      if (!dl) { dl = document.createElement('datalist'); dl.id = id; document.body.appendChild(dl); }
      dl.innerHTML = lists[k].map((v) => '<option value="' + esc(v) + '"></option>').join('');
    });
  }
  function attachLists() {
    $$('#articulation-tbody input[type="text"]').forEach((inp) => {
      const oc = inp.getAttribute('onchange') || '';
      if (oc.indexOf("'func'") >= 0) inp.setAttribute('list', 'ov-dl-func');
      else if (oc.indexOf("'equip'") >= 0) inp.setAttribute('list', 'ov-dl-equip');
    });
  }
  let listDirty = false;
  function learnLists() {
    const p = (state.personnelArticulation || []);
    const nf = uniq(lists.func.concat(p.map((x) => x.func))), ne = uniq(lists.equip.concat(p.map((x) => x.equip)));
    if (nf.length !== lists.func.length || ne.length !== lists.equip.length) {
      lists.func = nf; lists.equip = ne; fillDatalists(); listDirty = true;
    }
    if (listDirty) { listDirty = false; OV.idb.put('kv', { id: 'lists', func: lists.func, equip: lists.equip }).catch(() => {}); }
  }
  OV.afterSave = learnLists;
  const origArt = window.renderArticulationTable;
  window.renderArticulationTable = function () { const r = origArt.apply(this, arguments); attachLists(); return r; };
  OV.idb.get('kv', 'lists').then((rec) => {
    if (rec) { lists.func = uniq(rec.func || []).length ? uniq(DEF_FUNC.concat(rec.func || [])) : lists.func; lists.equip = uniq(DEF_EQUIP.concat(rec.equip || [])); }
    fillDatalists(); attachLists();
  }).catch(() => { fillDatalists(); attachLists(); });
  fillDatalists(); attachLists();

  /* =================== BIBLIOTHÈQUE D'ORDRES =================== */
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const fmtDate = (ts) => new Date(ts).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
  function defaultName() {
    const bits = [state.typeInter, state.targetNom && String(state.targetNom).toUpperCase(), state.dateOp].filter((x) => x && String(x).trim());
    return bits.length ? bits.join(' — ') : 'Ordre du ' + new Date().toLocaleDateString('fr-FR');
  }
  function makeTemplate(src) {
    const t = createInitialState();
    ['defaultUnit', 'uniteHeader', 'crestImg', 'radioMainType', 'radioX', 'radioSpareType', 'radioSpareVal', 'cadreEnquete', 'effractionLegal',
      'effracAnnonceH1', 'effracAnnonceH2', 'logistiqueSan'].forEach((k) => { if (src[k] !== undefined) t[k] = clone(src[k]); });
    if (Array.isArray(src.vehicles)) t.vehicles = clone(src.vehicles);
    if (Array.isArray(src.catList)) t.catList = clone(src.catList);
    if (Array.isArray(src.cncList)) t.cncList = clone(src.cncList);
    if (Array.isArray(src.personnelArticulation)) t.personnelArticulation = clone(src.personnelArticulation).map((p) => { p.secteur = ''; p.pointsPart = ''; return p; });
    t.slideEdits = {};
    return t;
  }
  async function loadEntry(e) {
    if (!confirm('Remplacer l\'ordre en cours par « ' + e.name + ' » ? (l\'ordre en cours reste récupérable si vous l\'avez enregistré)')) return false;
    applyImportedStateObject(clone(e.state));
    saveDraftToStorage(); refreshAllUI();
    if (OV.isPreviewVisible()) generateAllSlides(); else { try { showTab(0); } catch (x) {} }
    OV.toast('« ' + e.name + ' » ouvert');
    return true;
  }
  OV.openLibrary = async function () {
    let entries = [];
    try { entries = (await OV.idb.all('library')) || []; } catch (e) { OV.toast('Bibliothèque indisponible sur ce navigateur', 'err'); return; }
    entries.sort((a, b) => b.ts - a.ts);
    const wrap = document.createElement('div');
    const save = document.createElement('div'); save.className = 'ov-savebox';
    save.innerHTML = '<label class="ov-label">Enregistrer l\'ordre en cours</label><input class="ov-input" id="ov-lib-name" value="' + esc(defaultName()) + '"/>';
    const row = document.createElement('div'); row.className = 'ov-row';
    const mk = (label, cls, fn) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'ov-btn ' + (cls || ''); b.textContent = label; b.addEventListener('click', fn); return b; };
    const doSave = (tpl) => async () => {
      const name = ($('#ov-lib-name').value || '').trim() || defaultName();
      const st = tpl ? makeTemplate(state) : clone(state);
      await OV.idb.put('library', { id: 'o_' + Date.now() + '_' + Math.floor(Math.random() * 1e4), name: tpl ? 'Modèle — ' + name : name, ts: Date.now(), tpl: !!tpl, state: st });
      OV.toast(tpl ? 'Modèle enregistré' : 'Ordre enregistré'); modal.close(); OV.openLibrary();
    };
    row.append(mk('Enregistrer', 'primary', doSave(false)), mk('Enregistrer comme modèle', '', doSave(true)));
    save.appendChild(row); wrap.appendChild(save);
    const list = document.createElement('div'); list.className = 'ov-lib';
    if (!entries.length) list.innerHTML = '<p class="ov-note">Aucun ordre enregistré. Un modèle conserve l\'articulation, les véhicules, la radio et les CAT, et vide tout le reste.</p>';
    entries.forEach((e) => {
      const card = document.createElement('div'); card.className = 'ov-lib-item';
      card.innerHTML = '<div class="ov-lib-t"><b>' + esc(e.name) + '</b>' + (e.tpl ? '<span class="ov-tag">Modèle</span>' : '') + '<small>' + fmtDate(e.ts) + '</small></div>';
      const acts = document.createElement('div'); acts.className = 'ov-row';
      acts.append(
        mk(e.tpl ? 'Nouvel ordre' : 'Ouvrir', 'primary', async () => { if (await loadEntry(e)) modal.close(); }),
        mk('Dupliquer en modèle', '', async () => { await OV.idb.put('library', { id: 'o_' + Date.now(), name: 'Modèle — ' + e.name.replace(/^Modèle — /, ''), ts: Date.now(), tpl: true, state: makeTemplate(e.state) }); modal.close(); OV.openLibrary(); }),
        mk('Renommer', '', async () => { const n = await OV.prompt('Renommer', 'Nom', e.name); if (n && n.trim()) { e.name = n.trim(); await OV.idb.put('library', e); modal.close(); OV.openLibrary(); } }),
        mk('Supprimer', 'danger', async () => { if (confirm('Supprimer « ' + e.name + ' » ?')) { await OV.idb.del('library', e.id); modal.close(); OV.openLibrary(); } })
      );
      card.appendChild(acts); list.appendChild(card);
    });
    wrap.appendChild(list);
    const modal = OV.modal({ title: 'Bibliothèque d\'ordres', body: wrap, buttons: [{ label: 'Fermer' }] });
  };

  /* =================== PURGE =================== */
  OV.purgeAll = async function () {
    if (!confirm('Effacer définitivement l\'ordre en cours, la bibliothèque et toutes les copies locales de cet appareil ?')) return;
    if (!confirm('Dernière confirmation : cette action est irréversible.')) return;
    try {
      const all = (await OV.idb.all('library')) || [];
      for (const e of all) await OV.idb.del('library', e.id);
      await OV.idb.del('kv', 'draft'); await OV.idb.del('kv', 'lists');
    } catch (e) {}
    try { localStorage.removeItem(STORAGE_KEY); } catch (e) {}
    lists.func = DEF_FUNC.slice(); lists.equip = DEF_EQUIP.slice(); fillDatalists();
    state = createInitialState();
    saveDraftToStorage(); refreshAllUI();
    OV.__force = true; try { switchMode('edit'); showTab(0); } finally { OV.__force = false; }
    OV.toast('Données locales effacées');
  };
})();
