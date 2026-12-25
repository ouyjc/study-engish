/* ===== app.js：主外壳，页面注册表 + 导航渲染 + 内容区切换 =====
   新增子页面只需：新建 js/xxx.js 自注册 + index.html 加一行 script。 */
(function () {
  window.App = window.App || {};

  var pages = {};
  var order = [];

  /* 全局渲染版本号：每次切换页面递增。各页异步回调在操作 DOM 前对比
     自己的快照 seq 与 App._renderSeq，不一致即丢弃，杜绝快速点击导航
     导致的旧回调覆盖新页面 / 同页重复叠加渲染。 */
  App._renderSeq = 0;

  App.pages = {
    /* 路由别名：原 home 页映射为 progress，导航名称显示为「进度对比」 */
    aliases: {
      home: { id: 'progress', title: '进度对比' }
    },

    /* 默认首页路由（portal.js 注册后生效） */
    defaultId: 'portal',

    current: null,

    /* 子页面调用此方法自注册 */
    register: function (cfg) {
      var alias = App.pages.aliases[cfg.id];
      if (alias) {
        cfg.id = alias.id;
        if (alias.title) cfg.title = alias.title;
      }
      pages[cfg.id] = cfg;
      order.push(cfg.id);
      App.pages.renderNav();
      App.pages.refreshBadges();
    },

    /* 切换页面：清空内容区并调用该页 render，同时高亮导航；
       主页（portal）给 .shell 加 is-portal（CSS 隐藏导航栏、全屏居中），子页面移除 */
    go: function (id) {
      var page = pages[id];
      if (!page) return;
      App._renderSeq++; /* 递增版本号：让所有在途异步回调立即失效 */
      App.pages.current = id;
      var shell = document.querySelector('.shell');
      if (shell) shell.classList.toggle('is-portal', id === 'portal');
      document.body.classList.toggle('is-portal', id === 'portal');
      var main = document.getElementById('main-content');
      main.innerHTML = ''; /* 立即清空内容区，防止旧页 DOM 残留叠层 */
      App.pages.highlight(id); /* 先同步高亮导航，再渲染，避免停留在旧 tab */
      page.render(main);
    },

    highlight: function (id) {
      var items = document.querySelectorAll('.nav-item');
      for (var i = 0; i < items.length; i++) {
        var active = items[i].getAttribute('data-page') === id;
        items[i].classList.toggle('is-active', active);
      }
    },

    /* 导航栏由注册表自动生成；「主页」(portal) 固定排在最前 */
    renderNav: function () {
      var nav = document.getElementById('nav-list');
      nav.innerHTML = '';
      var list = order.slice();
      var pi = list.indexOf('portal');
      if (pi > 0) { list.splice(pi, 1); list.unshift('portal'); }
      list.forEach(function (id) {
        var page = pages[id];
        if (page.hidden) return; /* hidden 页不进导航栏 */
        var btn = document.createElement('button');
        btn.className = 'nav-item';
        btn.setAttribute('data-page', id);
        btn.textContent = page.icon + ' ' + page.title;
        if (typeof page.badge === 'function') {
          var badge = document.createElement('span');
          badge.className = 'nav-badge';
          badge.id = 'nav-badge-' + id;
          badge.hidden = true;
          btn.appendChild(badge);
        }
        btn.addEventListener('click', function () {
          App.pages.go(id);
        });
        nav.appendChild(btn);
      });
      App.pages.highlight(App.pages.current);
    },

    /* 设置角标：n > 0 显示数字，否则隐藏 */
    setBadge: function (el, n) {
      if (!el) return;
      if (n > 0) { el.textContent = n; el.hidden = false; }
      else { el.textContent = ''; el.hidden = true; }
    },

    /* 刷新所有带 badge 函数的导航项角标（如复习页的今日待复习数） */
    refreshBadges: function () {
      order.forEach(function (id) {
        var page = pages[id];
        if (!page || typeof page.badge !== 'function') return;
        var el = document.getElementById('nav-badge-' + id);
        if (!el) return;
        var r = page.badge();
        if (r && r.then) {
          r.then(function (n) { App.pages.setBadge(el, n); });
        } else {
          App.pages.setBadge(el, r);
        }
      });
    },

    /* 导航栏顶部的当前登录人显示 + 退出登录按钮 */
    refreshLogin: function () {
      var el = document.getElementById('nav-user');
      var user = App.storage.getLogin();

      /* 先移除旧的退出按钮，避免重复 */
      var old = document.getElementById('nav-logout');
      if (old && old.parentNode) old.parentNode.removeChild(old);

      if (user) {
        /* 一律显示注册昵称，绝不显示底层随机 id */
        el.textContent = '当前登录：' + App.storage.getCurrentUserName();
        el.classList.add('is-logged');

        var btn = document.createElement('button');
        btn.id = 'nav-logout';
        btn.className = 'btn btn-ghost nav-logout';
        btn.textContent = '退出登录';
        btn.addEventListener('click', function () {
          App.storage.setLogin(null).then(function () {
            App.pages.refreshLogin();
            if (App.pages.current === 'progress') App.pages.go('progress');
          });
        });
        el.parentNode.insertBefore(btn, el.nextSibling);
      } else {
        el.textContent = '未登录';
        el.classList.remove('is-logged');
      }
      App.pages.refreshBadges();
    }
  };

    /* 公共刷新：登录/注册/退出后调用，同步侧边栏用户名、角标与当前页面内容 */
    App.pages.refreshAll = function () {
      App.pages.refreshLogin();
      if (App.pages.current) App.pages.go(App.pages.current); // 重渲染当前页（含主页右上角胶囊）
    };

  App.pages.renderNav();
  App.pages.refreshLogin();

  /* ============ 游戏页懒加载：点击 #games 时按需加载 tower 资源 ============ */
  var _gamesLoaded = false;
  var _gamesLoading = false;

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = reject;
      document.head.appendChild(s);
    });
  }

  function loadCss(href) {
    return new Promise(function (resolve, reject) {
      var l = document.createElement('link');
      l.rel = 'stylesheet';
      l.href = href;
      l.onload = resolve;
      l.onerror = reject;
      document.head.appendChild(l);
    });
  }

  /* 串行按依赖顺序加载：data → audio → engine → ui（严禁 Promise.all 并行，
     否则 tower-ui.js 顶层缓存 window.TowerEngine 时 engine 可能尚未挂载，
     导致 getStats 报 undefined）。任一失败即清掉缓存 Promise，
     避免后续点击永久卡在失败状态。 */
  function ensureGamesLoaded() {
    if (_gamesLoaded) return Promise.resolve();
    if (_gamesLoading) return _gamesLoading;
    _gamesLoading = loadCss('css/tower.css?v=1')
      .then(function () { return loadScript('js/tower/tower-data.js?v=1'); })
      .then(function () { return loadScript('js/tower/tower-audio.js?v=1'); })
      .then(function () { return loadScript('js/tower/tower-engine.js?v=1'); })
      .then(function () { return loadScript('js/tower/tower-ui.js?v=1'); })
      .then(function () {
        /* 四个模块必须全部挂载成功才算加载完成 */
        if (!window.TowerData || !window.TowerEngine || !window.TowerUI) {
          throw new Error('Tower 模块未挂载');
        }
        _gamesLoaded = true;
      })
      ['catch'](function (e) {
        _gamesLoading = null; /* 清除失败缓存，允许下次点击重试 */
        throw e;
      });
    return _gamesLoading;
  }

  App.pages.register({
    id: 'games',
    title: '英语小游戏',
    icon: '🎮',
    hidden: true, /* 不在侧边栏/手机底部导航显示，仅首页第 4 个泡泡进入 */
    render: function (main) {
      main.innerHTML = '<p style="padding:24px;text-align:center;color:#999">游戏加载中...</p>';
      var seq = App._renderSeq;
      ensureGamesLoaded().then(function () {
        if (seq !== App._renderSeq) return; // 页面已切走，丢弃
        if (window.TowerUI && TowerUI.render) {
          TowerUI.render(main);
        } else {
          main.innerHTML = '<p style="padding:24px;text-align:center;color:#f00">TowerUI 未加载</p>';
        }
      })['catch'](function (e) {
        main.innerHTML = '<p style="padding:24px;text-align:center;color:#f00">加载失败: ' + (e.message || e) + '</p>';
      });
    }
  });

  /* 点击侧边栏用户栏：打开登录/注册小弹窗 */
  var navUserEl = document.getElementById('nav-user');
  if (navUserEl) {
    navUserEl.addEventListener('click', function () {
      if (App.authModal) App.authModal.open();
    });
  }

  /* 所有脚本加载完成后（DOMContentLoaded）再确定默认页：
     优先 defaultId（portal），未注册则退回第一个注册的页面 */
  function pickDefault() {
    if (App.pages.current) return;
    var d = App.pages.defaultId;
    App.pages.go(pages[d] ? d : order[0]);
    /* 首屏（泡泡主页）渲染完成后，延迟 1.5 秒再后台静默加载大体积
       词库/lemma-map，不与首屏抢带宽；加载完成前各页自行显示「加载中」提示。
       若用户提前点击/输入（词书、查词等），下方一次性监听会立刻触发加载；
       review/study/study-setup 页也各自会在词库为空时立即调 ensureBooks()。 */
    if (App.words && App.words.ensureBooks) {
      setTimeout(function () { App.words.ensureBooks(); }, 1500);
      var kick = function () {
        document.removeEventListener('pointerdown', kick, true);
        document.removeEventListener('keydown', kick, true);
        App.words.ensureBooks();
      };
      document.addEventListener('pointerdown', kick, true);
      document.addEventListener('keydown', kick, true);
    }
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', pickDefault);
  } else {
    pickDefault();
  }

  /* 页面初始化时后台静默拉取一次云端：拉到新数据则自动刷新
     侧边栏用户名、复习角标和当前页面，失败不报错不打断。 */
  if (App.cloud && App.storage && App.storage.syncFromCloud) {
    App.storage.syncFromCloud().then(function (changed) {
      if (changed) App.pages.refreshAll();
    });
  }

  /* ============ 随时间变化的动态背景主题 ============
     按本地小时数给 <body> 设 data-time-theme（CSS 变量驱动）：
     morning 6-10 点 / afternoon 11-16 点 / evening 17-19 点 / night 20-5 点。
     侧边栏底部小按钮可在「自动/清晨/午后/傍晚/深夜」间切换预览，
     选择存 localStorage；每 5 分钟自动重查一次时间。 */
  var THEME_KEY = 'timeThemePref';
  var THEME_ORDER = ['auto', 'morning', 'afternoon', 'evening', 'night'];
  var THEME_LABEL = { auto: '自动', morning: '清晨', afternoon: '午后', evening: '傍晚', night: '深夜' };

  function autoTheme() {
    var h = new Date().getHours();
    if (h >= 6 && h <= 10) return 'morning';
    if (h >= 11 && h <= 16) return 'afternoon';
    if (h >= 17 && h <= 19) return 'evening';
    return 'night';
  }

  function themePref() {
    var pref = 'auto';
    try { pref = localStorage.getItem(THEME_KEY) || 'auto'; } catch (e) {}
    return THEME_ORDER.indexOf(pref) === -1 ? 'auto' : pref;
  }

  function applyTheme() {
    var pref = themePref();
    var t = pref === 'auto' ? autoTheme() : pref;
    document.body.setAttribute('data-time-theme', t);
    var btn = document.getElementById('theme-toggle');
    if (btn) btn.textContent = '◐ ' + THEME_LABEL[pref];
  }
  applyTheme();
  /* 每 5 分钟检查一次时间，配合 CSS transition: background 1.2s ease 平滑过渡 */
  setInterval(applyTheme, 5 * 60 * 1000);

  /* 侧边栏底部主题切换小按钮：点击循环 自动→清晨→午后→傍晚→深夜→自动 */
  var themeBtn = document.createElement('button');
  themeBtn.id = 'theme-toggle';
  themeBtn.type = 'button';
  themeBtn.className = 'theme-toggle';
  themeBtn.addEventListener('click', function () {
    var i = THEME_ORDER.indexOf(themePref());
    try { localStorage.setItem(THEME_KEY, THEME_ORDER[(i + 1) % THEME_ORDER.length]); } catch (e) {}
    applyTheme();
  });
  var sideNavEl = document.getElementById('side-nav');
  if (sideNavEl) sideNavEl.appendChild(themeBtn);

  /* 页面最底层的环境光斑泡泡（样式见 css/base.css .ambient-bg） */
  var ambientEl = document.createElement('div');
  ambientEl.className = 'ambient-bg';
  ambientEl.setAttribute('aria-hidden', 'true');
  ambientEl.innerHTML =
    '<span class="ambient-orb ambient-orb-1"></span>' +
    '<span class="ambient-orb ambient-orb-2"></span>' +
    '<span class="ambient-orb ambient-orb-3"></span>';
  document.body.insertBefore(ambientEl, document.body.firstChild);
})();