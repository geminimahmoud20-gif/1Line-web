// =============================================================
//  1LINE SOLUTIONS SOHAG - SERVICE WORKER (PWA & OFFLINE RESILIENCE)
// =============================================================

// Bumping the name drops every older cache on activate, including an app shell saved by an old
// worker: that stale '/' pointed at a bundle from before the deploy and crashed with
// «Cannot read properties of undefined (reading 'default')» once its chunks were gone.
const CACHE_NAME = 'oneline-sohag-v17';
const SHELL_URL = '/';
const STATIC_ASSETS = [
  '/',
  '/manifest.json',
  '/favicon.svg',
  '/icon-192.png',
  '/icon-512.png',
  '/icon-maskable-512.png',
  '/apple-touch-icon.png'
];

// The CRM's own files, saved after a team member signs in (src/utils/offlineShell.js), one cache per build. The page is
// stored last, so a build is used only when all of its files are here.
const CRM_CACHE = 'oneline-crm-';
const CRM_SHELL = '/__crm-shell';
const CRM_SLOW_MS = 8000;

const saveCrm = async () => {
  const list = await (await fetch('/crm-offline.json', { cache: 'no-store' })).json();
  const name = CRM_CACHE + list.id;
  const cache = await caches.open(name);
  if (!(await cache.match(CRM_SHELL, { ignoreVary: true }))) {
    const page = await fetch('/crm', { cache: 'no-store' });
    const html = await page.clone().text();
    // Mid-deploy the page and the list can come from two builds: try again next time
    if (!page.ok || !html.includes(list.entry)) { await caches.delete(name); throw new Error('two builds'); }
    const queue = [...list.files];
    const worker = async () => {
      for (let file = queue.shift(); file; file = queue.shift()) {
        if (await cache.match(file, { ignoreVary: true })) continue;
        const known = file.startsWith('/assets/') ? await caches.match(file, { ignoreVary: true }) : null; // built files never change
        const response = known || await fetch(file);
        if (!response.ok || response.redirected) throw new Error(file);
        // A removed file can be answered with the site's page: never save that as a script
        if (/\.(js|css)$/.test(file) && (response.headers.get('content-type') || '').includes('html')) throw new Error(file);
        await cache.put(file, response);
      }
    };
    await Promise.all([1, 2, 3, 4].map(worker));
    await cache.put(CRM_SHELL, page);
  }
  const names = await caches.keys();
  await Promise.all(names.filter((k) => k.startsWith(CRM_CACHE) && k !== name).map((k) => caches.delete(k)));
};

/** The CRM page: always the network's when it answers, the saved one when it doesn't */
const crmPage = async (request) => {
  const network = fetch(request);
  const saved = await caches.match(CRM_SHELL, { ignoreVary: true });
  if (!saved) return network;
  return Promise.race([
    network.catch(() => saved),
    new Promise((resolve) => { setTimeout(resolve, CRM_SLOW_MS, saved); })
  ]);
};

self.addEventListener('message', (event) => {
  if (event.data?.type !== 'oneline_crm_offline') return;
  const reply = (ok) => event.ports?.[0]?.postMessage({ ok });
  event.waitUntil(saveCrm().then(() => reply(true), () => caches.match(CRM_SHELL, { ignoreVary: true }).then((s) => reply(Boolean(s)))));
});

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(STATIC_ASSETS);
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME && !key.startsWith(CRM_CACHE)) {
            return caches.delete(key);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

// Built files (/assets/*) are cached by the browser for a year, and so is a 404 one of them answered for a moment
// during a deploy: every later load got the same 404 and the site stayed blank on that phone. A 404 there is asked
// again past the browser cache (cache: 'reload'), which also replaces the saved answer.
const fetchAsset = (request) => fetch(request).then((response) => {
  if (response && response.status === 404 && new URL(request.url).pathname.startsWith('/assets/')) {
    return fetch(request, { cache: 'reload' }).catch(() => response);
  }
  return response;
});

self.addEventListener('fetch', (event) => {
  // Only handle GET requests and skip Firebase/external APIs
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);

  // Same-origin only. Cross-origin responses (Firebase, images, fonts, analytics, reCAPTCHA) are
  // never cached below anyway (type !== 'basic'), and proxying them through the worker would put
  // them under the worker's own fetch policy instead of the page's.
  if (url.origin !== self.location.origin) return;

  // The CRM's page: kept only for opening without internet (never in the site's own cache)
  if (event.request.mode === 'navigate' && /^\/crm($|\/)/.test(url.pathname)) {
    event.respondWith(crmPage(event.request));
    return;
  }

  // Server functions and the CRM's other addresses: never cache or intercept them
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/crm')) return;

  // Pages: always the network. Each good response refreshes the offline copy of the app shell,
  // so the copy shown on a dropped connection is the latest deploy, never the one from install day.
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request).then((response) => {
        if (response && response.ok && response.type === 'basic') {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(SHELL_URL, copy)).catch(() => {});
        }
        return response;
      }).catch(() => caches.match(SHELL_URL))
    );
    return;
  }

  event.respondWith(
    // ignoreVary: a page's scripts are asked for with an Origin header the saved copy was fetched without
    caches.match(event.request, { ignoreVary: true }).then((cachedResponse) => {
      if (cachedResponse) {
        // Fetch fresh copy in background to keep cache up-to-date
        fetch(event.request).then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
            const clone = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
        }).catch(() => {});
        return cachedResponse;
      }

      return fetchAsset(event.request).then((networkResponse) => {
        if (!networkResponse || networkResponse.status !== 200 || networkResponse.type !== 'basic') {
          return networkResponse;
        }
        const responseToCache = networkResponse.clone();
        caches.open(CACHE_NAME).then((cache) => {
          cache.put(event.request, responseToCache);
        });
        return networkResponse;
      });
    })
  );
});

// Phone reminder from the hourly job (api/_job-reminders.js): a short digest of late
// replies and follow-ups due; also a team @mention (api/_job-mentions.js), a new client (api/_push-core.js)… Tapping it opens what it is about (notificationclick below).
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { /* plain text or empty */ }
  event.waitUntil(self.registration.showNotification(String(data.title || '1Line'), {
    body: String(data.body || ''),
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    // Only a message about the same thing replaces an earlier one; the browser refuses renotify without a tag
    ...(typeof data.tag === 'string' && data.tag ? { tag: data.tag, renotify: true } : {}),
    data: { url: typeof data.url === 'string' ? data.url : '/crm?tab=leads', leadId: typeof data.leadId === 'string' ? data.leadId : '' }
  }));
});

// CRM alerts (src/utils/newLeadAlerts.js → showSystemAlert): tapping one brings the CRM forward on
// the record it is about — the open CRM tab if there is one, else a new one at data.url.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const target = new URL(typeof data.url === 'string' && data.url.startsWith('/') ? data.url : '/crm', self.location.origin);
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const crm = windows.find((w) => new URL(w.url).pathname.startsWith('/crm'));
      if (crm) {
        crm.postMessage({ type: 'oneline_open', url: target.pathname + target.search, leadId: data.leadId || '' });
        return crm.focus();
      }
      return self.clients.openWindow(target.href);
    })
  );
});
