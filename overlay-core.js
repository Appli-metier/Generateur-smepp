/* =====================================================================
 * overlay-core.js — Surcouche du Générateur SMEPP (1/3)
 * Socle : outils communs, stockage IndexedDB, correctifs de bugs.
 * Aucune donnée ne quitte l'appareil. index.html n'est pas modifié.
 * ===================================================================== */
(function () {
  'use strict';
  if (window.OV) return;
  const OV = (window.OV = { version: '1.0.0' });

  /* ---------- Outils communs ---------- */
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  OV.$ = $; OV.$$ = $$;
  OV.debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  OV.hash = (str) => { let h = 5381; str = String(str); for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0; return String(h); };
  OV.esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  OV.isPreviewVisible = () => { const p = $('#preview-section'); return !!p && !p.classList.contains('hidden'); };

  /* ---------- Notifications (remplacent alert) ---------- */
  OV.toast = function (msg, kind) {
    let box = $('#ov-toasts');
    if (!box) { box = document.createElement('div'); box.id = 'ov-toasts'; box.setAttribute('role', 'status'); box.setAttribute('aria-live', 'polite'); document.body.appendChild(box); }
    const t = document.createElement('div');
    t.className = 'ov-toast ' + (kind || '');
    t.textContent = msg;
    box.appendChild(t);
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 300); }, kind === 'err' ? 5200 : 3200);
  };
  window.alert = function (msg) { OV.toast(String(msg), /erreur|impossible|invalide/i.test(msg) ? 'err' : ''); };

  /* ---------- Feuille modale (remplace prompt) ---------- */
  OV.modal = function (opts) {
    const back = document.createElement('div');
    back.className = 'ov-modal-back';
    const sheet = document.createElement('div');
    sheet.className = 'ov-sheet';
    sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-modal', 'true');
    const h = document.createElement('div'); h.className = 'ov-sheet-title'; h.textContent = opts.title || '';
    const body = document.createElement('div'); body.className = 'ov-sheet-body';
    if (typeof opts.body === 'string') body.innerHTML = opts.body; else if (opts.body) body.appendChild(opts.body);
    const foot = document.createElement('div'); foot.className = 'ov-sheet-foot';
    sheet.append(h, body, foot); back.appendChild(sheet);
    const api = { el: sheet, body, close: () => { back.remove(); document.documentElement.classList.remove('ov-modal-open'); if (opts.onClose) opts.onClose(); } };
    (opts.buttons || [{ label: 'Fermer' }]).forEach((b) => {
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'ov-btn ' + (b.cls || ''); btn.textContent = b.label;
      btn.addEventListener('click', () => { const keep = b.onClick ? b.onClick(api) : undefined; if (keep !== false) api.close(); });
      foot.appendChild(btn);
    });
    back.addEventListener('click', (e) => { if (e.target === back && !opts.persistent) api.close(); });
    document.documentElement.classList.add('ov-modal-open');
    document.body.appendChild(back);
    return api;
  };
  OV.prompt = function (title, label, def, opts) {
    opts = opts || {};
    return new Promise((resolve) => {
      const wrap = document.createElement('div');
      const lab = document.createElement('label'); lab.className = 'ov-label'; lab.textContent = label || '';
      const inp = document.createElement(opts.multiline ? 'textarea' : 'input');
      inp.className = 'ov-input'; inp.value = def || '';
      if (!opts.multiline) inp.type = 'text'; else inp.rows = 4;
      if (opts.placeholder) inp.placeholder = opts.placeholder;
      wrap.append(lab, inp);
      let done = false;
      const finish = (v) => { if (!done) { done = true; resolve(v); } };
      const m = OV.modal({
        title, body: wrap, onClose: () => finish(null),
        buttons: [
          { label: 'Annuler', onClick: () => finish(null) },
          { label: 'Valider', cls: 'primary', onClick: () => finish(inp.value) }
        ]
      });
      setTimeout(() => { inp.focus(); inp.select && inp.select(); }, 60);
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !opts.multiline) { finish(inp.value); m.close(); } });
    });
  };

  /* ---------- IndexedDB ---------- */
  function idbOpen() {
    return new Promise((res, rej) => {
      if (!window.indexedDB) return rej(new Error('IndexedDB indisponible'));
      const r = indexedDB.open('smepp-ov', 1);
      r.onupgradeneeded = () => { const d = r.result; ['kv', 'library'].forEach((n) => { if (!d.objectStoreNames.contains(n)) d.createObjectStore(n, { keyPath: 'id' }); }); };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
      r.onblocked = () => rej(new Error('IndexedDB bloquée'));
    });
  }
  let dbP = null;
  const getDb = () => dbP || (dbP = idbOpen());
  function tx(store, mode, fn) {
    return getDb().then((db) => new Promise((res, rej) => {
      const t = db.transaction(store, mode); const st = t.objectStore(store);
      const rq = fn(st);
      t.oncomplete = () => res(rq ? rq.result : undefined);
      t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
    }));
  }
  OV.idb = {
    get: (s, id) => tx(s, 'readonly', (st) => st.get(id)),
    put: (s, obj) => tx(s, 'readwrite', (st) => st.put(obj)),
    del: (s, id) => tx(s, 'readwrite', (st) => st.delete(id)),
    all: (s) => tx(s, 'readonly', (st) => st.getAll())
  };

  /* ---------- Assainissement (import JSON piégé) ---------- */
  const IMG_RE = /^data:image\/(png|jpe?g|gif|webp|bmp|svg\+xml)[;,][^"'<>\s]*$/i;
  const isImg = (v) => typeof v === 'string' && v.length < 40e6 && IMG_RE.test(v);
  OV.isImg = isImg;

  function sanitizeState(o) {
    if (!o || typeof o !== 'object') return o;
    if (!isImg(o.crestImg)) o.crestImg = (typeof DEFAULT_CREST_SVG !== 'undefined') ? DEFAULT_CREST_SVG : '';
    if (Array.isArray(o.targetPhotos)) o.targetPhotos = o.targetPhotos.filter(isImg); else if ('targetPhotos' in o) o.targetPhotos = [];
    ['effracH1Photos', 'effracH2Photos'].forEach((k) => {
      if (k in o) o[k] = [Array.isArray(o[k]) && isImg(o[k][0]) ? o[k][0] : null];
    });
    if ('extraPhotoSlides' in o) {
      o.extraPhotoSlides = (Array.isArray(o.extraPhotoSlides) ? o.extraPhotoSlides : [])
        .filter((it) => it && typeof it === 'object')
        .map((it) => { it.photo = isImg(it.photo) ? it.photo : null; return it; });
    }
    if (o.canvases && typeof o.canvases === 'object') {
      Object.keys(o.canvases).forEach((k) => {
        const c = o.canvases[k];
        if (!c || typeof c !== 'object') { delete o.canvases[k]; return; }
        if (c.bg != null && !isImg(c.bg)) c.bg = null;
        if (!Array.isArray(c.shapes)) c.shapes = [];
      });
    }
    if (o.slideEdits && typeof o.slideEdits === 'object') {
      Object.keys(o.slideEdits).forEach((k) => {
        const e = o.slideEdits[k];
        if (!e || typeof e.html !== 'string' || typeof e.h !== 'string') delete o.slideEdits[k];
        else e.html = OV.sanitizeHtml(e.html);
      });
    } else if ('slideEdits' in o) { o.slideEdits = {}; }
    return o;
  }
  OV.sanitizeState = sanitizeState;

  OV.sanitizeHtml = function (html) {
    const t = document.createElement('template');
    t.innerHTML = String(html || '').slice(0, 20000);
    const OK = { STRONG: 1, B: 1, I: 1, EM: 1, U: 1, BR: 1, DIV: 1, SPAN: 1, P: 1 };
    (function walk(node) {
      Array.from(node.childNodes).forEach((ch) => {
        if (ch.nodeType === 3) return;
        if (ch.nodeType !== 1) { ch.remove(); return; }
        if (!OK[ch.tagName]) { walk(ch); ch.replaceWith(...Array.from(ch.childNodes)); return; }
        Array.from(ch.attributes).forEach((a) => ch.removeAttribute(a.name));
        walk(ch);
      });
    })(t.content);
    return t.innerHTML;
  };

  const origApply = window.applyImportedStateObject;
  window.applyImportedStateObject = function (obj) {
    sanitizeState(obj);
    origApply(obj);
    if (!state.slideEdits || typeof state.slideEdits !== 'object') state.slideEdits = {};
  };

  /* ---------- Sauvegarde : IndexedDB (remplace localStorage saturé) ---------- */
  const origSave = window.saveDraftToStorage;
  const origLoad = window.loadDraftFromStorage;
  let ready = false, idbOk = true, timer = null, lastErr = false;

  function badge(text, cls) {
    const b = $('#autosave-indicator'); if (!b) return;
    b.textContent = text;
    b.className = 'text-[10px] font-semibold px-2 py-0.5 rounded-full ' + (cls || 'text-emerald-400 bg-emerald-950/70 border border-emerald-700/50');
  }
  const BAD = 'text-amber-300 bg-amber-950/80 border border-amber-600/60';

  async function flush() {
    if (!ready) { timer = setTimeout(flush, 200); return; }
    timer = null;
    if (idbOk) {
      try {
        await OV.idb.put('kv', { id: 'draft', ts: Date.now(), state: state });
        // Copie légère dans localStorage (secours) uniquement si elle reste petite.
        try {
          const s = JSON.stringify(state);
          if (s.length < 900000) localStorage.setItem(STORAGE_KEY, s); else localStorage.removeItem(STORAGE_KEY);
        } catch (e) { try { localStorage.removeItem(STORAGE_KEY); } catch (e2) {} }
        lastErr = false;
        badge('Enregistré'); setTimeout(() => { if (!timer && !lastErr) badge('Sauvegarde auto active'); }, 1200);
        if (OV.afterSave) OV.afterSave();
        return;
      } catch (e) { idbOk = false; }
    }
    try { origSave(); } catch (e) { lastErr = true; badge('Quota local plein', BAD); }
  }
  window.saveDraftToStorage = function () {
    badge('Enregistrement…', 'text-sky-300 bg-sky-950/70 border border-sky-700/50');
    clearTimeout(timer); timer = setTimeout(flush, 350);
  };
  OV.flushSave = function () { clearTimeout(timer); return flush(); };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && timer) OV.flushSave(); });
  window.addEventListener('pagehide', () => { if (timer) OV.flushSave(); });

  window.loadDraftFromStorage = function () {
    try { origLoad(); } catch (e) {}
    if (!state.slideEdits) state.slideEdits = {};
    OV.idb.get('kv', 'draft').then((rec) => {
      if (rec && rec.state && typeof rec.state === 'object') {
        window.applyImportedStateObject(rec.state);
        try { refreshAllUI(); } catch (e) {}
        if (OV.isPreviewVisible()) { try { generateAllSlides(); } catch (e) {} }
      } else {
        // Première utilisation de la surcouche : on migre le brouillon existant.
        ready = true; flush();
      }
      ready = true;
    }).catch(() => { idbOk = false; ready = true; });
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {}
  };
  // Si le DOM est déjà prêt (rechargement tardif), on évite d'attendre indéfiniment.
  setTimeout(() => { if (!ready && document.readyState === 'complete') { ready = true; } }, 4000);

  /* ---------- Correctif : texte dupliqué (« ME 1 : ») & valeurs fantômes ---------- */
  const PH_FIELD = /^\s*(\.\.\.|…|Non renseigné|Renseigner la situation (générale|particulière)\.\.\.)\s*$/i;
  function cleanValue(el) {
    const strong = el.firstElementChild && el.firstElementChild.tagName === 'STRONG' ? el.firstElementChild : null;
    const hidden = [];
    if (strong) {
      hidden.push(strong);
      const nx = strong.nextElementSibling;
      if (nx && nx.tagName === 'BR') hidden.push(nx);
    }
    const prev = hidden.map((n) => n.style.display);
    hidden.forEach((n) => { n.style.display = 'none'; });
    const val = (el.innerText || '').replace(/\u00a0/g, ' ').trim();
    hidden.forEach((n, i) => { n.style.display = prev[i]; });
    return val;
  }
  function fixStateKey(el) {
    const k = el.getAttribute('data-state-key');
    const val = cleanValue(el);
    state[k] = PH_FIELD.test(val) ? '' : val;
    saveDraftToStorage();
  }

  /* ---------- Correctif : retouches de l'aperçu conservées ---------- */
  function slideId(slot, idx, counts) {
    const h = slot.querySelector('.slide-header span');
    const base = h ? h.textContent.trim() : (idx === 0 ? 'GARDE' : 'SLIDE');
    counts[base] = (counts[base] || 0) + 1;
    return base + '~' + counts[base];
  }
  function postGenerate() {
    if (!state.slideEdits || typeof state.slideEdits !== 'object') state.slideEdits = {};
    const counts = {};
    $$('#slides-container .slide-slot').forEach((slot, si) => {
      const sid = slideId(slot, si, counts);
      slot.dataset.ovSid = sid;
      let fi = 0;
      $$('[contenteditable="true"]', slot).forEach((el) => {
        if (el.hasAttribute('data-state-key')) return;
        const key = sid + '#' + (fi++);
        el.dataset.ovKey = key;
        el.dataset.ovH = OV.hash(el.innerHTML);
        const e = state.slideEdits[key];
        if (e && e.h === el.dataset.ovH) el.innerHTML = OV.sanitizeHtml(e.html);
      });
    });
    OV.markPlaceholders();
    OV.scheduleFit();
    if (OV.afterGenerate) OV.afterGenerate();
  }
  const origGen = window.generateAllSlides;
  window.generateAllSlides = function () {
    const r = origGen.apply(this, arguments);
    try { postGenerate(); } catch (e) { console.error('[overlay] postGenerate', e); }
    return r;
  };

  const container = $('#slides-container');
  if (container) {
    container.addEventListener('focusout', (ev) => {
      const el = ev.target;
      if (!el || !el.matches || !el.matches('[contenteditable="true"]')) return;
      if (el.hasAttribute('data-state-key')) fixStateKey(el);
      else if (el.dataset.ovKey) {
        if (!state.slideEdits) state.slideEdits = {};
        if (OV.hash(el.innerHTML) === el.dataset.ovH) delete state.slideEdits[el.dataset.ovKey];
        else state.slideEdits[el.dataset.ovKey] = { h: el.dataset.ovH, html: OV.sanitizeHtml(el.innerHTML) };
        saveDraftToStorage();
      }
      const slot = el.closest('.slide-slot');
      OV.markPlaceholders(slot);
      OV.scheduleFit(slot);
    });
    container.addEventListener('input', (ev) => {
      const slot = ev.target && ev.target.closest && ev.target.closest('.slide-slot');
      if (slot) OV.scheduleFit(slot);
    });
  }

  /* ---------- Repères rouges des champs à compléter (écran uniquement) ---------- */
  const PH_RE = /^\s*(\.\.\.|…|Non renseigné|Renseigner[^]*\.\.\.)\s*$|JJ\/MM\/AAAA|JJ mois AAAA|LIEU \(CP\)|Adresse - VILLE|TYPE D'INTERVENTION|\bXX\b|\bTRI\b/;
  OV.markPlaceholders = function (scope) {
    const root = scope || $('#slides-container'); if (!root) return;
    $$('[contenteditable="true"], .slide-body li', root).forEach((el) => {
      let t = el.textContent || '';
      const s = el.firstElementChild && el.firstElementChild.tagName === 'STRONG' ? el.firstElementChild : null;
      if (s) t = t.replace(s.textContent, '');
      el.classList.toggle('ov-ph', PH_RE.test(t));
    });
  };

  /* ---------- Correctif : texte coupé -> auto-ajustement + alerte ---------- */
  OV.fitSlot = function (slot) {
    const body = slot && slot.querySelector('.slide-body');
    if (!body || !body.clientHeight) return;
    const kids = Array.from(body.children).filter((c) => !c.classList.contains('slide-num-badge'));
    const over = () => body.scrollHeight > body.clientHeight + 2 || body.scrollWidth > body.clientWidth + 2;
    kids.forEach((k) => { k.style.zoom = ''; });
    body.classList.remove('ov-overflow');
    slot.dataset.ovZoom = '1';
    if (!over()) return;
    let z = 1;
    while (over() && z > 0.62) { z = Math.round((z - 0.04) * 100) / 100; kids.forEach((k) => { k.style.zoom = String(z); }); }
    slot.dataset.ovZoom = String(z);
    if (over()) body.classList.add('ov-overflow');
  };
  OV.fitAll = function () { $$('#slides-container .slide-slot').forEach(OV.fitSlot); };
  const fitTimers = new WeakMap();
  OV.scheduleFit = function (slot) {
    if (!OV.isPreviewVisible()) return;
    if (!slot) { [60, 350, 1000].forEach((ms) => setTimeout(OV.fitAll, ms)); return; }
    clearTimeout(fitTimers.get(slot));
    fitTimers.set(slot, setTimeout(() => OV.fitSlot(slot), 200));
  };
  window.addEventListener('resize', OV.debounce(() => OV.scheduleFit(), 300));
  window.addEventListener('beforeprint', () => { OV.fitAll(); });

  /* ---------- Correctif : transparence PNG + taille de l'écusson ---------- */
  function hasAlphaChannel(img) {
    const c = document.createElement('canvas');
    const w = Math.min(img.naturalWidth || 1, 128);
    const h = Math.min(img.naturalHeight || 1, 128);
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, w, h);
    const d = ctx.getImageData(0, 0, w, h).data;
    for (let i = 3; i < d.length; i += 4) {
      if (d[i] < 254) return true;
    }
    return false;
  }

  function resizeTransparentPng(dataUrl, maxSide) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;
        if (w > maxSide || h > maxSide) {
          if (w >= h) { h = Math.round((h * maxSide) / w); w = maxSide; }
          else { w = Math.round((w * maxSide) / h); h = maxSide; }
        }
        const c = document.createElement('canvas');
        c.width = Math.max(1, w); c.height = Math.max(1, h);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/png'));
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    });
  }

  document.addEventListener('change', (e) => {
    const inp = e.target;
    if (!inp || inp.type !== 'file' || !inp.closest('#settings-crest-box')?.parentElement && !$('#settings-crest-box')?.parentElement?.contains(inp)) return;
    const file = inp.files && inp.files[0];
    if (!file || !/png|webp|svg/i.test(file.type)) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      const raw = ev.target.result;
      const img = new Image();
      img.onload = async () => {
        if (!hasAlphaChannel(img)) return;
        const cleanPng = await resizeTransparentPng(raw, 512);
        setTimeout(() => {
          if (typeof state !== 'undefined' && isImg(cleanPng)) {
            state.crestImg = cleanPng;
            if (typeof renderCrestPreviews === 'function') renderCrestPreviews();
            saveDraftToStorage();
          }
        }, 120);
      };
      img.src = raw;
    };
    reader.readAsDataURL(file);
  }, true);

  const prevAfterGen = OV.afterGenerate;
  OV.afterGenerate = function () {
    const crest = $('#slides-container .slide-slot:first-child .slide-wrapper img.preview-media-item');
    if (crest) {
      crest.classList.remove('w-36', 'h-36', 'w-52', 'h-52');
      crest.style.width = '240px';
      crest.style.height = '240px';
      crest.style.background = 'transparent';
    }
    if (prevAfterGen) prevAfterGen.apply(this, arguments);
  };
})();
