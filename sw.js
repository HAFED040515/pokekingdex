// 网络优先策略：在线时始终获取最新资源并写入缓存，离线时回退到缓存。
const CACHE_NAME = 'pokeking-dex-v7';
// 只预缓存核心壳（轻量、安装快且稳定）；天王/地区大图改由 fetch 处理在首次使用时按需缓存。
const ASSETS = ['./', './index.html', './styles.css', './app.js', './pokemon-data.js', './all-pokemon-data.js', './evolution-data.js', './king-data.js', './tools-data.js', './manifest.json'];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // 逐个预缓存：单个资源失败（如地区大图偶尔超时 404）不再导致整个 SW 安装失败，
    // 否则页面无法被 SW 接管，Chrome 会拒绝安装 PWA（报“无法安装此应用”）。
    await Promise.all(ASSETS.map((url) =>
      cache.add(url).catch((err) => console.warn('[SW] 预缓存跳过:', url, err))
    ));
  })());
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