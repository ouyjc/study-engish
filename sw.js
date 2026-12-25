/* ===== sw.js：极简 Service Worker，缓存词库/例句与核心静态资源 =====
   策略（Stale-While-Revalidate，缓存优先 + 后台静默更新）：
   - install：预缓存核心静态资源 + 全部词库/lemma-map（约 3MB），
     单个失败不阻塞整体（循环逐个 catch）；
   - fetch：仅拦截同源 GET；命中缓存则立即返回（秒开），同时后台异步
     fetch 网络并静默写回缓存（绝不死等网络）；未命中才走网络并写入缓存；
     Supabase / 有道发音 / mymemory 翻译等 API 请求一律放行不缓存；
   - activate：删除旧版本缓存（缓存名含 VERSION，改版本号即自动清旧）；
     skipWaiting + clients.claim 让新 SW 立即接管，更新后无需手动刷新。
   约定：不使用 ES6 import/export。 */
(function () {
  var VERSION = 'v10'; // 改这里即可强制刷新全部缓存
  var CACHE_NAME = 'study-english-' + VERSION;

  /* 核心静态资源 + 词库数据（词库带 ?v=2，与 words.js ensureBooks 注入一致；
     首屏 14 个 JS 已合并为 js/app.bundle.js，只预缓存合并文件） */
  var PRECACHE = [
    './',
    'index.html',
    'css/base.css?v=9',
    'css/portal.css?v=8',
    'css/sky-theme.css?v=3',
    'css/desktop.css?v=3',
    'css/mobile.css?v=5',
    'js/app.bundle.js?v=5',
    'js/sky-theme.js?v=4',
    'js/lemma-map.js?v=2',
    'js/books/core.js?v=2',
    'js/books/daily.js?v=2',
    'js/books/scene.js?v=2',
    'js/books/advanced_spoken.js?v=2',
    'js/books/reading.js?v=2',
    'js/books/slang.js?v=1'
  ];

  /* 不缓存的外部 API 域名（Supabase 云端 / 有道发音 / mymemory 翻译） */
  var SKIP_HOSTS = ['supabase.co', 'dict.youdao.com', 'mymemory.translated.net'];

  self.addEventListener('install', function (e) {
    e.waitUntil(
      caches.open(CACHE_NAME).then(function (cache) {
        var tasks = PRECACHE.map(function (url) {
          return cache.add(url).catch(function () { /* 单个失败不阻塞 */ });
        });
        return Promise.all(tasks);
      }).then(function () { return self.skipWaiting(); })
    );
  });

  self.addEventListener('activate', function (e) {
    e.waitUntil(
      caches.keys().then(function (keys) {
        return Promise.all(keys.map(function (k) {
          if (k !== CACHE_NAME) return caches.delete(k);
        }));
      }).then(function () { return self.clients.claim(); })
    );
  });

  self.addEventListener('fetch', function (e) {
    var req = e.request;
    if (req.method !== 'GET') return; // 只缓存 GET
    var url;
    try { url = new URL(req.url); } catch (err) { return; }
    if (url.origin !== self.location.origin) {
      for (var i = 0; i < SKIP_HOSTS.length; i++) {
        if (url.hostname.indexOf(SKIP_HOSTS[i]) !== -1) return; // API 放行不缓存
      }
      return; // 其他外链也不拦截
    }
    /* 同源 GET：Stale-While-Revalidate——缓存命中立即返回（秒开），
       同时后台静默 fetch 网络更新缓存；未命中才走网络并写入缓存。 */
    e.respondWith(
      caches.match(req).then(function (hit) {
        var network = fetch(req).then(function (res) {
          if (res && res.ok) {
            var copy = res.clone();
            caches.open(CACHE_NAME).then(function (cache) { cache.put(req, copy); });
          }
          return res;
        }).catch(function () { return hit; }); // 离线且网络失败时兜底用旧缓存
        return hit || network;
      })
    );
  });
})();