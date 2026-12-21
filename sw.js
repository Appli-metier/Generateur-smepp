/* =====================================================================
 * sw.js — Service worker du Générateur SMEPP (remplace l'ancien sw.js)
 *
 * Rôles :
 *  1. Précache toute l'application (index.html, manifest, logo, surcouche,
 *     et le script Tailwind) pour un fonctionnement 100 % hors ligne.
 *  2. Injecte à la volée overlay.css / overlay.js dans index.html, ce qui
 *     permet d'ajouter les correctifs et fonctions SANS modifier index.html.
 *  3. Aucune donnée n'est envoyée : le SW ne fait que servir des fichiers.
 * ===================================================================== */
const VERSION = 'smepp-v1.1.1';
const CACHE = VERSION;
const TAILWIND_URL = 'https://cdn.tailwindcss.com';

// Fichiers locaux à précacher (les absents sont simplement ignorés).
const LOCAL_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './logo_smepp_editeur.png',
  './overlay.css',
  './overlay-core.js',
  './overlay-ui.js',
  './overlay-features.js',
  './overlay-export.js',
  './overlay-articulation.js'
];

const INJECT_CSS = '<link rel="stylesheet" href="./overlay.css">';
const INJECT_JS = ['overlay-core.js', 'overlay-ui.js', 'overlay-features.js', 'overlay-export.js', 'overlay-articulation.js']
  .map((f) => '<script src="./' + f + '"></script>').join('\n');

// Verrou réseau : le navigateur refuse toute requête sortante (fetch/XHR/WebSocket)
// et tout chargement externe hors script Tailwind.
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://cdn.tailwindcss.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "media-src 'self' data: blob:",
  "connect-src 'none'",
  "frame-src 'none'",
  "object-src 'none'",
  "form-action 'none'"
].join('; ');

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const existing = (await caches.keys()).filter((k) => k.startsWith('smepp-'));
    const cache = await caches.open(CACHE);

    await Promise.all(LOCAL_ASSETS.map(async (url) => {
      try {
        const res = await fetch(new Request(url, { cache: 'reload' }));
        if (res && res.ok) await cache.put(url, res);
      } catch (e) { /* fichier absent ou hors ligne : on continue */ }
    }));

    // Tailwind (script tiers) : mis en cache une fois pour l'usage hors ligne.
    try {
      const res = await fetch(new Request(TAILWIND_URL, { mode: 'no-cors' }));
      if (res) await cache.put(TAILWIND_URL, res);
    } catch (e) { /* sera mis en cache à la première utilisation en ligne */ }

    // Mémorise s'il s'agit de la toute première installation.
    await cache.put('./__meta', new Response(JSON.stringify({ first: existing.length === 0 }), {
      headers: { 'Content-Type': 'application/json' }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('smepp-') && k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();

    // Première installation : la page ouverte n'a pas encore la surcouche.
    // On la recharge une seule fois (le brouillon est sauvegardé en continu).
    try {
      const cache = await caches.open(CACHE);
      const metaRes = await cache.match('./__meta');
      const meta = metaRes ? await metaRes.json() : { first: false };
      if (meta.first) {
        await cache.put('./__meta', new Response(JSON.stringify({ first: false }), {
          headers: { 'Content-Type': 'application/json' }
        }));
        const wins = await self.clients.matchAll({ type: 'window' });
        wins.forEach((c) => { try { c.navigate(c.url); } catch (e) {} });
      }
    } catch (e) {}
  })());
});

function injectOverlay(html) {
  if (html.indexOf('overlay-core.js') !== -1) return html;
  let out = html;
  out = /<\/head>/i.test(out) ? out.replace(/<\/head>/i, INJECT_CSS + '\n</head>') : INJECT_CSS + out;
  out = /<\/body>/i.test(out) ? out.replace(/<\/body>/i, INJECT_JS + '\n</body>') : out + INJECT_JS;
  return out;
}

async function buildDocumentResponse(rawRes) {
  const html = await rawRes.text();
  return new Response(injectOverlay(html), {
    status: 200,
    statusText: 'OK',
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': CSP
    }
  });
}

function stripQuery(url) {
  const u = new URL(url);
  u.search = '';
  u.hash = '';
  return u.toString();
}

async function handleNavigation(request) {
  const cache = await caches.open(CACHE);
  const key = stripQuery(request.url);

  // Mise à jour en arrière-plan (stale-while-revalidate).
  const refresh = fetch(request.url, { cache: 'no-cache' }).then(async (res) => {
    if (res && res.ok) await cache.put(key, res.clone());
    return res;
  }).catch(() => null);

  let cached = await cache.match(key);
  if (!cached) cached = await cache.match('./index.html');
  if (!cached) cached = await cache.match('./');

  if (cached) {
    refresh.catch(() => {});
    return buildDocumentResponse(cached.clone());
  }
  const fresh = await refresh;
  if (fresh && fresh.ok) return buildDocumentResponse(fresh);
  return new Response('Application indisponible hors ligne (première ouverture à faire en ligne).', {
    status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' }
  });
}

async function handleAsset(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request, { ignoreSearch: true });
  const refresh = fetch(request).then(async (res) => {
    if (res && (res.ok || res.type === 'opaque')) await cache.put(request, res.clone());
    return res;
  }).catch(() => null);
  if (cached) { refresh.catch(() => {}); return cached; }
  const fresh = await refresh;
  return fresh || new Response('', { status: 504 });
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (req.mode === 'navigate') {
    event.respondWith(handleNavigation(req));
    return;
  }
  // Script Tailwind : cache d'abord (hors ligne), mise à jour discrète.
  if (req.url.startsWith(TAILWIND_URL)) {
    event.respondWith(handleAsset(req));
    return;
  }
  // Fichiers locaux de l'application.
  if (url.origin === self.location.origin) {
    event.respondWith(handleAsset(req));
  }
});
