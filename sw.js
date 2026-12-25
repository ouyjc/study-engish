/* ===== sw.js：三缓存桶 Service Worker（代码 / 词库 / 词塔素材分离） =====
   三个独立缓存桶：
   - STATIC_CACHE：HTML/CSS/核心 JS（界面或 Bug 修复时只递增此版本号）；
   - BOOKS_CACHE = 'vocab-books-v1'：专存 /js/books/ 词书与 /js/lemma-map.js；
   - TOWER_ASSETS_CACHE = 'tower-assets-v1'：专存 /assets/tower/ 词塔立绘与背景，
     不进 STATIC_PRECACHE 预缓存列表，按需 Cache-First，保证主站首屏零额外流量。
   策略：
   - install：分别预缓存静态资源与词库，单个失败不阻塞整体；
   - fetch：词库与词塔素材纯 Cache-First（命中直接返回，绝不发后台网络重下），
     未命中才走网络并存入对应桶；静态资源走 Stale-While-Revalidate；
   - activate：只删旧版 STATIC_CACHE，明确保留 BOOKS_CACHE 与 TOWER_ASSETS_CACHE——
     以后改界面时手机本地已缓存的词库与词塔素材绝不会被清空重下；
   - skipWaiting + clients.claim 让新 SW 立即接管。
   约定：不使用 ES6 import/export。 */
(function () {
  var STATIC_CACHE = 'study-english-v15'; // 改界面/修 Bug 时递增这里
  var BOOKS_CACHE = 'vocab-books-v1';     // 词库专用桶，保持不变直到词库结构变化
  var TOWER_ASSETS_CACHE = 'tower-assets-v1'; // 词塔素材专用桶（按需缓存，不预缓存）

  /* 核心静态资源（不含词库；词库单独进 BOOKS_CACHE） */
  var STATIC_PRECACHE = [
    './',
    'index.html',
    'css/base.css?v=9',
    'css/portal.css?v=9',
    'css/sky-theme.css?v=3',
    'css/desktop.css?v=3',
    'css/mobile.css?v=5',
    'js/app.bundle.js?v=8',
    'js/sky-theme.js?v=4'
  ];

  /* 词库数据（约 3MB），带 ?v=2 与 words.js 注入一致 */
  var BOOKS_PRECACHE = [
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

  /* 判断请求是否属于词库桶：/js/books/ 下任意文件或 /js/lemma-map.js */
  function isBooksReq(pathname) {
    return pathname.indexOf('/js/books/') !== -1 ||
           /\/js\/lemma-map\.js$/.test(pathname);
  }

  /* 判断请求是否属于词塔素材桶：路径包含 /assets/tower/ */
  function isTowerReq(pathname) {
    return pathname.indexOf('/assets/tower/') !== -1;
  }

  self.addEventListener('install', function (e) {
    e.waitUntil(
      Promise.all([
        caches.open(STATIC_CACHE).then(function (cache) {
          return Promise.all(STATIC_PRECACHE.map(function (url) {
            return cache.add(url).catch(function () { /* 单个失败不阻塞 */ });
          }));
        }),
        caches.open(BOOKS_CACHE).then(function (cache) {
          return Promise.all(BOOKS_PRECACHE.map(function (url) {
            return cache.add(url).catch(function () { /* 单个失败不阻塞 */ });
          }));
        })
      ]).then(function () { return self.skipWaiting(); })
    );
  });

  self.addEventListener('activate', function (e) {
    e.waitUntil(
      caches.keys().then(function (keys) {
        return Promise.all(keys.map(function (k) {
          /* 明确保留 BOOKS_CACHE 与 TOWER_ASSETS_CACHE：只清旧版静态缓存，词库与词塔素材永不重下 */
          if (k !== STATIC_CACHE && k !== BOOKS_CACHE && k !== TOWER_ASSETS_CACHE) return caches.delete(k);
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

    /* 词库请求：纯 Cache-First——命中缓存直接返回，绝不再发后台网络请求重下；
       未命中才走网络并写入 BOOKS_CACHE */
    if (isBooksReq(url.pathname)) {
      e.respondWith(
        caches.match(req).then(function (hit) {
          if (hit) return hit;
          return fetch(req).then(function (res) {
            if (res && res.ok) {
              var copy = res.clone();
              caches.open(BOOKS_CACHE).then(function (cache) { cache.put(req, copy); });
            }
            return res;
          });
        })
      );
      return;
    }

    /* 词塔素材请求：纯 Cache-First 按需缓存——命中直接返回；
       未命中才走网络并写入 TOWER_ASSETS_CACHE（不进预缓存列表） */
    if (isTowerReq(url.pathname)) {
      e.respondWith(
        caches.match(req).then(function (hit) {
          if (hit) return hit;
          return fetch(req).then(function (res) {
            if (res && res.ok) {
              var copy = res.clone();
              caches.open(TOWER_ASSETS_CACHE).then(function (cache) { cache.put(req, copy); });
            }
            return res;
          });
        })
      );
      return;
    }

    /* 静态资源：Stale-While-Revalidate——缓存命中立即返回（秒开），
       同时后台静默 fetch 网络更新缓存；未命中才走网络并写入缓存。 */
    e.respondWith(
      caches.match(req).then(function (hit) {
        var network = fetch(req).then(function (res) {
          if (res && res.ok) {
            var copy = res.clone();
            caches.open(STATIC_CACHE).then(function (cache) { cache.put(req, copy); });
          }
          return res;
        }).catch(function () { return hit; }); // 离线且网络失败时兜底用旧缓存
        return hit || network;
      })
    );
  });
})();