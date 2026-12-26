// The service worker. The browser runs it beside the page, and every request of
// the page passes through it. It keeps one copy of the website on the phone, so
// the app opens without internet. The score itself is saved by savedMatch.ts.
//
// The danger of a service worker is an old page that never goes away. So we
// always ask the server for the page first, and use the copy only if that fails.

const CACHE = 'krikbuzz-website';
const PAGE = '/';
const EXTRAS = ['/favicon.svg', '/manifest.webmanifest', '/icon-192.png'];
const WAIT_FOR_NETWORK_MS = 4000;

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      await savePage(await fetch(PAGE, { cache: 'no-cache' }));
      await self.skipWaiting(); // do not wait until all tabs are closed
    })(),
  );
});
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return;
  if (request.mode === 'navigate' && url.pathname === PAGE) event.respondWith(openPage(event));
  // File names in /assets change with their content, so a copy is never old.
  else if (url.pathname.startsWith('/assets/')) event.respondWith(copyFirst(request));
  else if (EXTRAS.includes(url.pathname)) event.respondWith(networkFirst(request));
  // Everything else, such as /api, goes to the server as usual. We never keep it.
});

// A wicket, sent by server/src/push.ts. This runs also when no page is open.
self.addEventListener('push', (event) => {
  const { title, body } = event.data.json();
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/icon-192.png',
      tag: 'wicket', // a new one replaces the old one, so they never pile up
      renotify: true,
    }),
  );
});

// A tap opens the match, in the tab that is already there if possible.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const [page] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      await (page ? page.focus() : self.clients.openWindow('/'));
    })(),
  );
});

async function openPage(event) {
  const fresh = fetch(event.request);
  // Also when the answer comes too late for this visit, keep it for the next one.
  event.waitUntil(fresh.then((response) => savePage(response.clone())).catch(() => {}));
  const tooSlow = new Promise((_, stop) => setTimeout(() => stop(new Error('slow')), WAIT_FOR_NETWORK_MS));
  try {
    const response = await Promise.race([fresh, tooSlow]);
    if (response.ok) return response;
  } catch {
    // no network, or a very slow one
  }
  return (await caches.match(PAGE)) ?? fresh;
}

async function copyFirst(request) {
  return (await caches.match(request)) ?? fetch(request);
}

async function networkFirst(request) {
  try {
    return await fetch(request);
  } catch {
    return (await caches.match(request)) ?? Response.error();
  }
}

// Keeps a page together with all files it needs: scripts, styles and fonts.
async function savePage(response) {
  if (!response.ok) throw new Error(`The page answered ${response.status}`);
  const cache = await caches.open(CACHE);
  const html = await response.clone().text();
  const old = await cache.match(PAGE);
  if (old && (await old.text()) === html) return; // nothing new

  const files = new Set(html.match(/\/assets\/[\w.-]+/g) ?? []);
  for (const file of [...files].filter((name) => name.endsWith('.css'))) {
    const css = await (await fetch(file)).text();
    for (const font of css.match(/\/assets\/[\w.-]+\.woff2/g) ?? []) files.add(font);
  }
  // The files first and the page last. If the network stops in between, the old
  // page with its old files still works.
  await cache.addAll([...files, ...EXTRAS]);
  await cache.put(PAGE, response);
  for (const request of await cache.keys()) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith('/assets/') && !files.has(pathname)) await cache.delete(request);
  }
}
