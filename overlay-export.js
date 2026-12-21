/* =====================================================================
 * overlay-export.js — Surcouche du Générateur SMEPP (4/4)
 * Mode briefing (plein écran, balayage, pincement, écran maintenu allumé)
 * et export PDF fiable (sans dépendance, 100 % local) + partage natif.
 * ===================================================================== */
(function () {
  'use strict';
  if (!window.OV || window.OV.exporter) return;
  const OV = window.OV; OV.exporter = true;
  const { $, $$ } = OV;
  const SW = 1120, SH = 630;

  function ensureSlides() {
    if (!$$('#slides-container .slide-slot > .slide-wrapper').length) { generateAllSlides(); return true; }
    return false;
  }
  const waitFrames = (ms) => new Promise((r) => setTimeout(r, ms));

  /* Copie "propre" d'une slide (canvas recopiés, sélections retirées). */
  function cloneSlide(wrapper) {
    const c = wrapper.cloneNode(true);
    c.style.transform = ''; c.style.transformOrigin = 'top left';
    const srcCv = $$('canvas', wrapper), dstCv = $$('canvas', c);
    dstCv.forEach((d, i) => {
      const s = srcCv[i]; if (!s) return;
      d.width = s.width; d.height = s.height;
      try { d.getContext('2d').drawImage(s, 0, 0); } catch (e) {}
    });
    $$('[contenteditable]', c).forEach((e) => e.removeAttribute('contenteditable'));
    $$('.ov-ph, .preview-text-selected, .preview-media-selected, .ov-overflow', c).forEach((e) => e.classList.remove('ov-ph', 'preview-text-selected', 'preview-media-selected', 'ov-overflow'));
    return c;
  }

  /* =================== MODE BRIEFING =================== */
  let wake = null;
  async function lockScreen() { try { if (navigator.wakeLock) wake = await navigator.wakeLock.request('screen'); } catch (e) { wake = null; } }
  function unlockScreen() { try { if (wake) wake.release(); } catch (e) {} wake = null; }

  OV.openBriefing = async function (startIdx) {
    if ($('#ov-brief')) return;
    const fresh = ensureSlides();
    if (fresh) await waitFrames(450);
    const srcs = $$('#slides-container .slide-slot > .slide-wrapper');
    if (!srcs.length) { OV.toast('Aucune slide à afficher', 'err'); return; }
    let cur = Math.max(0, Math.min(srcs.length - 1, startIdx || 0));
    let z = 1, px = 0, py = 0, base = 1, ox = 0, oy = 0;

    const root = document.createElement('div'); root.id = 'ov-brief';
    root.innerHTML = '<div class="ov-b-top"><span id="ov-b-count"></span><span class="sp"></span>' +
      '<button type="button" id="ov-b-night" class="ov-b-btn" aria-label="Mode nuit">🌙</button>' +
      '<button type="button" id="ov-b-reset" class="ov-b-btn" aria-label="Réinitialiser le zoom">⤢</button>' +
      '<button type="button" id="ov-b-close" class="ov-b-btn" aria-label="Fermer">✕</button></div>' +
      '<div class="ov-b-stage" id="ov-b-stage"></div>' +
      '<button type="button" id="ov-b-prev" class="ov-b-nav l" aria-label="Précédente">‹</button>' +
      '<button type="button" id="ov-b-next" class="ov-b-nav r" aria-label="Suivante">›</button>' +
      '<div class="ov-b-dots" id="ov-b-dots"></div>';
    document.body.appendChild(root);
    document.documentElement.classList.add('ov-briefing');
    const stage = $('#ov-b-stage', root);
    let holder = null;

    const apply = () => { if (holder) holder.style.transform = 'translate(' + (ox + px) + 'px,' + (oy + py) + 'px) scale(' + (base * z) + ')'; };
    const clamp = () => {
      const W = stage.clientWidth, H = stage.clientHeight, s = base * z;
      const cw = SW * s, ch = SH * s;

      if (cw <= W) {
        px = (W - cw) / 2 - ox;
      } else {
        const minX = W - cw - ox;
        const maxX = -ox;
        px = Math.max(minX, Math.min(maxX, px));
      }

      if (ch <= H) {
        py = (H - ch) / 2 - oy;
      } else {
        const minY = H - ch - oy;
        const maxY = -oy;
        py = Math.max(minY, Math.min(maxY, py));
      }
    };
    const layout = () => {
      const W = stage.clientWidth, H = stage.clientHeight;
      base = Math.min(W / SW, H / SH);
      ox = (W - SW * base) / 2; oy = (H - SH * base) / 2;
      clamp(); apply();
    };
    const show = (i) => {
      cur = Math.max(0, Math.min(srcs.length - 1, i));
      stage.innerHTML = '';
      holder = document.createElement('div'); holder.className = 'ov-b-slide';
      const c = cloneSlide(srcs[cur]); const badge = $('.slide-num-badge', c); if (badge) badge.style.display = '';
      holder.appendChild(c); stage.appendChild(holder);
      z = 1; px = 0; py = 0; layout();
      OV.fitSlot(c);
      $('#ov-b-count', root).textContent = (cur + 1) + ' / ' + srcs.length;
      $('#ov-b-prev', root).disabled = cur === 0; $('#ov-b-next', root).disabled = cur === srcs.length - 1;
      const dots = $('#ov-b-dots', root);
      dots.innerHTML = srcs.map((_, k) => '<i class="' + (k === cur ? 'on' : '') + '"></i>').join('');
    };
    const step = (d) => { if (z <= 1.02) show(cur + d); };

    /* Gestes : balayage, pincement, déplacement, double-tap. */
    const ptrs = new Map(); let g = null, lastTap = 0, swipe = null;
    stage.addEventListener('pointerdown', (e) => {
      stage.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const rect = stage.getBoundingClientRect();
      if (ptrs.size === 2) {
        const [a, b] = Array.from(ptrs.values());
        const cx = (a.x + b.x) / 2 - rect.left, cy = (a.y + b.y) / 2 - rect.top;
        g = { d: Math.hypot(a.x - b.x, a.y - b.y), z0: z, wx: (cx - ox - px) / (base * z), wy: (cy - oy - py) / (base * z) };
        swipe = null;
      } else if (ptrs.size === 1) { swipe = { x: e.clientX, y: e.clientY, px, py, t: Date.now(), moved: false }; }
    });
    stage.addEventListener('pointermove', (e) => {
      if (!ptrs.has(e.pointerId)) return;
      const rect = stage.getBoundingClientRect();
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (ptrs.size === 2 && g) {
        const [a, b] = Array.from(ptrs.values());
        z = Math.max(1, Math.min(5, g.z0 * Math.hypot(a.x - b.x, a.y - b.y) / g.d));
        const cx = (a.x + b.x) / 2 - rect.left, cy = (a.y + b.y) / 2 - rect.top;
        px = cx - ox - g.wx * base * z; py = cy - oy - g.wy * base * z; clamp(); apply();
      } else if (ptrs.size === 1 && swipe && z > 1.02) {
        px = swipe.px + (e.clientX - swipe.x); py = swipe.py + (e.clientY - swipe.y); clamp(); apply();
        swipe.moved = true;
      } else if (swipe && Math.abs(e.clientX - swipe.x) > 8) swipe.moved = true;
    });
    const end = (e) => {
      if (!ptrs.has(e.pointerId)) return;
      const wasSingle = ptrs.size === 1; ptrs.delete(e.pointerId);
      if (ptrs.size < 2) g = null;
      if (wasSingle && swipe) {
        const dx = e.clientX - swipe.x, dy = e.clientY - swipe.y;
        if (z <= 1.02 && Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.5) { step(dx < 0 ? 1 : -1); }
        else if (!swipe.moved && Date.now() - swipe.t < 300) {
          const now = Date.now();
          if (now - lastTap < 320) {
            const rect = stage.getBoundingClientRect(); const cx = e.clientX - rect.left, cy = e.clientY - rect.top;
            if (z > 1.02) { z = 1; px = 0; py = 0; } else {
              const wx = (cx - ox - px) / (base * z), wy = (cy - oy - py) / (base * z); z = 2.5;
              px = cx - ox - wx * base * z; py = cy - oy - wy * base * z;
            }
            clamp(); apply(); lastTap = 0;
          } else lastTap = now;
        }
        swipe = null;
      }
    };
    stage.addEventListener('pointerup', end); stage.addEventListener('pointercancel', end);

    /* Fermeture : le bouton Retour du téléphone ferme le briefing. */
    let pushed = false;
    try { history.pushState({ mode: currentNavState.mode, tab: currentNavState.tab, ov: 1 }, '', ''); pushed = true; } catch (e) {}
    const onPop = () => close(true);
    const onKey = (e) => { if (e.key === 'Escape') requestClose(); else if (e.key === 'ArrowRight') step(1); else if (e.key === 'ArrowLeft') step(-1); };
    const onVis = () => { if (document.visibilityState === 'visible') lockScreen(); };
    const onResize = () => layout();
    function close(fromPop) {
      window.removeEventListener('popstate', onPop); document.removeEventListener('keydown', onKey);
      document.removeEventListener('visibilitychange', onVis); window.removeEventListener('resize', onResize);
      unlockScreen(); root.remove(); document.documentElement.classList.remove('ov-briefing');
      try { if (document.fullscreenElement) document.exitFullscreen(); } catch (e) {}
      if (!fromPop) pushed = false;
    }
    function requestClose() { if (pushed) { try { history.back(); return; } catch (e) {} } close(); }
    window.addEventListener('popstate', onPop); document.addEventListener('keydown', onKey);
    document.addEventListener('visibilitychange', onVis); window.addEventListener('resize', onResize);
    $('#ov-b-close', root).addEventListener('click', requestClose);
    $('#ov-b-prev', root).addEventListener('click', () => step(-1));
    $('#ov-b-next', root).addEventListener('click', () => step(1));
    $('#ov-b-reset', root).addEventListener('click', () => { z = 1; px = 0; py = 0; layout(); });
    $('#ov-b-night', root).addEventListener('click', () => OV.toggleNight());
    lockScreen();
    try { if (root.requestFullscreen) root.requestFullscreen({ navigationUI: 'hide' }).catch(() => {}); } catch (e) {}
    show(cur);
  };

  /* Boutons « plein écran » sur chaque slide de l'aperçu + bouton ▶ dans la barre. */
  OV.afterGenerate = function () {
    $$('#slides-container .slide-slot').forEach((slot, i) => {
      if ($('.ov-expand', slot)) return;
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'ov-expand no-print'; b.setAttribute('aria-label', 'Afficher en plein écran'); b.textContent = '⛶';
      b.addEventListener('click', (ev) => { ev.stopPropagation(); OV.openBriefing(i); });
      slot.appendChild(b);
    });
  };
  (function addPlay() {
    const row = $('#ov-bar-row'); if (!row || $('#ov-play')) return;
    const b = document.createElement('button');
    b.type = 'button'; b.id = 'ov-play'; b.className = 'ov-btn ov-icon'; b.setAttribute('aria-label', 'Mode briefing'); b.textContent = '▶';
    b.addEventListener('click', () => OV.openBriefing(0));
    row.insertBefore(b, $('#ov-tools'));
  })();

  /* =================== EXPORT PDF (sans dépendance) =================== */
  function collectCss() {
    let css = '';
    Array.from(document.styleSheets).forEach((sh) => {
      try { Array.from(sh.cssRules).forEach((r) => { css += r.cssText + '\n'; }); } catch (e) {}
    });
    return css.replace(/\]\]>/g, '');
  }
  function toImage(url) {
    return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('rendu impossible')); im.src = url; });
  }
  async function rasterize(clone, css, scale) {
    const xhtml = new XMLSerializer().serializeToString(clone);
    const font = getComputedStyle(document.body).fontFamily.replace(/"/g, "'");
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + SW + '" height="' + SH + '" viewBox="0 0 ' + SW + ' ' + SH + '">' +
      '<foreignObject x="0" y="0" width="' + SW + '" height="' + SH + '">' +
      '<div xmlns="http://www.w3.org/1999/xhtml" style="width:' + SW + 'px;height:' + SH + 'px;font-family:' + font + ';line-height:1.5;color:#000;background:#fff">' +
      '<style><![CDATA[' + css + ']]></style>' + xhtml + '</div></foreignObject></svg>';
    const img = await toImage('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg));
    const cv = document.createElement('canvas'); cv.width = SW * scale; cv.height = SH * scale;
    const ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.drawImage(img, 0, 0, cv.width, cv.height);
    const blob = await new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.9));
    if (!blob) throw new Error('jpeg');
    return { bytes: new Uint8Array(await blob.arrayBuffer()), w: cv.width, h: cv.height };
  }
  function buildPdf(pages) {
    const PW = 841.89, PH = 473.39; const enc = new TextEncoder(); const parts = []; const offs = []; let len = 0;
    const push = (d) => { const u = typeof d === 'string' ? enc.encode(d) : d; parts.push(u); len += u.length; };
    const obj = (n, body) => { offs[n] = len; push(n + ' 0 obj\n'); if (typeof body === 'string') push(body); else body.forEach(push); push('\nendobj\n'); };
    const N = pages.length; const total = 2 + N * 3;
    push('%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n');
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, '<< /Type /Pages /Count ' + N + ' /Kids [' + pages.map((_, i) => (3 + i * 3) + ' 0 R').join(' ') + '] >>');
    pages.forEach((p, i) => {
      const pg = 3 + i * 3, ct = pg + 1, im = pg + 2; const content = 'q ' + PW + ' 0 0 ' + PH + ' 0 0 cm /Im0 Do Q';
      obj(pg, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + PW + ' ' + PH + '] /Resources << /XObject << /Im0 ' + im + ' 0 R >> >> /Contents ' + ct + ' 0 R >>');
      obj(ct, '<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream');
      obj(im, ['<< /Type /XObject /Subtype /Image /Width ' + p.w + ' /Height ' + p.h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + p.bytes.length + ' >>\nstream\n', p.bytes, '\nendstream']);
    });
    const xref = len; let x = 'xref\n0 ' + (total + 1) + '\n0000000000 65535 f \n';
    for (let n = 1; n <= total; n++) x += String(offs[n]).padStart(10, '0') + ' 00000 n \n';
    push(x + 'trailer\n<< /Size ' + (total + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF');
    return new Blob(parts, { type: 'application/pdf' });
  }
  function fileName() {
    const slug = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '');
    return 'OI_' + (slug(state.targetNom) || 'ordre') + '_' + new Date().toISOString().slice(0, 10) + '.pdf';
  }

  OV.exportPdf = async function (share) {
    const issues = OV.runChecks().filter((i) => i.sev === 'err').length;
    if (issues && !OV.__pdfForce) {
      OV.openChecks(() => { OV.__pdfForce = true; OV.exportPdf(share).finally(() => { OV.__pdfForce = false; }); }, 'Exporter quand même');
      return;
    }
    const prog = document.createElement('div'); prog.className = 'ov-note'; prog.textContent = 'Préparation…';
    const bar = document.createElement('div'); bar.className = 'ov-bar-prog'; bar.innerHTML = '<i></i>';
    const wrap = document.createElement('div'); wrap.append(prog, bar);
    let cancelled = false;
    const m = OV.modal({ title: 'Génération du PDF', body: wrap, persistent: true, buttons: [{ label: 'Annuler', onClick: () => { cancelled = true; } }] });
    let stage = null;
    try {
      const fresh = ensureSlides(); if (fresh) await waitFrames(450);
      const srcs = $$('#slides-container .slide-slot > .slide-wrapper');
      if (!srcs.length) throw new Error('Aucune slide');
      stage = document.createElement('div'); stage.id = 'ov-render-stage'; document.body.appendChild(stage);
      const css = collectCss(); const pages = [];
      for (let i = 0; i < srcs.length; i++) {
        if (cancelled) throw new Error('cancel');
        prog.textContent = 'Slide ' + (i + 1) + ' / ' + srcs.length;
        $('i', bar).style.width = Math.round((i / srcs.length) * 100) + '%';
        const c = cloneSlide(srcs[i]); const b = $('.slide-num-badge', c); if (b) b.remove();
        stage.innerHTML = ''; stage.appendChild(c); await waitFrames(30);
        OV.fitSlot(c);
        pages.push(await rasterize(c, css, 2));
      }
      $('i', bar).style.width = '100%';
      const blob = buildPdf(pages); const name = fileName();
      const file = new File([blob], name, { type: 'application/pdf' });
      m.close();
      if (share && navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: name }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
      }
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      OV.toast(share ? 'Partage indisponible : PDF enregistré' : 'PDF enregistré (' + Math.round(blob.size / 1024) + ' Ko)');
    } catch (e) {
      m.close();
      if (!cancelled) {
        console.error('[overlay] PDF', e);
        OV.toast('Export PDF impossible ici : ouverture de l\'impression du navigateur', 'err');
        setTimeout(() => { try { window.print(); } catch (x) {} }, 600);
      }
    } finally { if (stage) stage.remove(); }
  };
})();
