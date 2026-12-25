const CACHE = 'closeen-v1.3.0';
const VERSION = CACHE.slice('closeen-v'.length);
// v1.3.0: محتوای HTML پیش از ذخیره کنترل می‌شود (پاسخ 200 با محتوای اشتباه یا نسخهٔ قدیمی کش را خراب نکند)
const htmlVersion = t => /<\/html>\s*$/.test(t) ? (t.match(/CURRENT_VERSION = '(\d+\.\d+\.\d+)'/) || [])[1] || null : null;
const older = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i]; return false; };
const NET_TIMEOUT_MS = 4000;   // حداکثر انتظار برای شبکه پیش از نشان دادن نسخهٔ کش‌شده
const FILES = [
  './manifest.json',
  './icon.svg',
  './icon-192.png',
  './icon-512.png',
  './apple-touch-icon.png',
  './fonts/vazirmatn.woff2'
];

self.addEventListener('install', e => {
  e.waitUntil(
    // v1.2.1: صفحه اجباری است؛ اگر نرسد نصب ناموفق می‌شود و نسخهٔ قبلی با کش سالمش می‌ماند.
    // بقیه (آیکون، فونت) اختیاری‌اند. skipWaiting فقط بعد از کامل شدن کش.
    fetch(new Request('./index.html', {cache: 'reload'})).then(res => {
      if (!res.ok) throw new Error('index.html ' + res.status);
      return res.clone().text().then(t => {
        if (htmlVersion(t) !== VERSION) throw new Error('index.html: ' + htmlVersion(t));   // نسخهٔ قبلی می‌ماند و بعداً دوباره تلاش می‌شود
        return caches.open(CACHE);
      }).then(cache => Promise.all([cache.put('./', res.clone()), cache.put('./index.html', res)])
        .then(() => Promise.all(FILES.map(f => cache.add(new Request(f, {cache: 'reload'})).catch(() => null)))));
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('closeen-') && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  // فقط فایل‌های خود اپ؛ version.json هرگز کش نمی‌شود
  if (url.origin !== self.location.origin || url.pathname.endsWith('/version.json')) return;
  if (url.search.startsWith('?u=')) return;   // دریافت نسخهٔ تازه (doUpdate): همیشه مستقیم از شبکه

  // Network-first برای HTML تا آپدیت فوراً دیده شود؛ آفلاین از کش
  // اینترنت مختل (درس PFM v1.38.2): اگر اینترنت وصل باشد ولی سایت جواب ندهد، قبلاً صفحه تا ابد سفید
  // می‌ماند. حالا حداکثر NET_TIMEOUT_MS منتظر شبکه می‌مانیم و بعد نسخهٔ کش‌شده؛ شبکه در پس‌زمینه کش را به‌روز می‌کند.
  if (e.request.mode === 'navigate' || e.request.destination === 'document') {
    const net = fetch(e.request).then(res => {
      if (res && res.status === 200) {
        const copy = res.clone();
        res.clone().text().then(t => { const v = htmlVersion(t); if (v && !older(v, VERSION)) return caches.open(CACHE).then(c => c.put('./index.html', copy)); }).catch(() => {});
      }
      return res;
    });
    const fromCache = () => caches.match('./index.html').then(r => r || caches.match('./'));
    e.respondWith(new Promise(resolve => {
      let settled = false;
      net.then(r => {
                 if (settled) return;
                 if (r.status < 400) { settled = true; resolve(r); return; }
                 // v1.2.2: خطای سرور (مثل 503) هم مثل قطع شبکه است؛ اگر کش سالم هست همان باز شود
                 fromCache().then(c => { if (!settled) { settled = true; resolve(c || r); } });
               },
               () => fromCache().then(c => { if (!settled) { settled = true; resolve(c || Response.error()); } }));
      setTimeout(() => {
        if (settled) return;
        fromCache().then(c => { if (c && !settled) { settled = true; resolve(c); } });
      }, NET_TIMEOUT_MS);
    }));
    e.waitUntil(net.catch(() => {}));
    return;
  }

  // Cache-first برای بقیه (آیکون، فونت، manifest)
  e.respondWith(
    caches.match(e.request).then(cached => cached || fetch(e.request).then(res => {
      if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
      return res;
    }))
  );
});
