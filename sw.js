// 网络优先策略：在线时始终获取最新资源并写入缓存，离线时回退到缓存。
const CACHE_NAME = 'pokemon-dex-v4';
const ASSETS = ['./', './index.html', './styles.css', './app.js', './pokemon-data.js', './all-pokemon-data.js', './evolution-data.js', './manifest.json'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // 逐个清理旧版本缓存：检查删除结果并容错，避免单个失败阻塞激活。
    const stale = (await caches.keys()).filter((name) => name !== CACHE_NAME);
    await Promise.all(stale.map((name) => caches.delete(name).then((removed) => {
      if (!removed) console.warn('[SW] 删除旧缓存失败:', name);
      else console.log('[SW] 已删除旧缓存:', name);
    }).catch((err) => console.warn('[SW] 删除旧缓存出错:', name, err))));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const sameOrigin = new URL(request.url).origin === self.location.origin;
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.ok) {
          // 仅缓存同源成功响应（本地资源），离线可用；跨域备用图不缓存。
          if (sameOrigin) {
            const copy = response.clone();
            return caches.open(CACHE_NAME)
              .then((cache) => cache.put(request, copy))
              .then(() => response)
              .catch(() => response);
          }
        }
        return response;
      })
      .catch(() => caches.match(request))
  );
});