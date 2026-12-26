/* app.bundle.js：由 tools/build_bundle.py 自动生成，请勿手改。
   合并顺序（与 index.html 原 <script> 顺序一致）：
    1. js/cloud.js
    2. js/storage.js
    3. js/app.js
    4. js/auth-modal.js
    5. js/home.js
    6. js/words.js
    7. js/srs.js
    8. js/speech.js
    9. js/search.js
   10. js/translate.js
   11. js/portal.js
   12. js/review.js
   13. js/study-setup.js
   14. js/study.js
   */

/* ===== js/cloud.js ===== */
/* ===== cloud.js：Supabase 云端同步层（原生 fetch 调 REST API，无外部 SDK） =====
   挂载到 window.App.cloud，供 storage.js 静默同步调用。
   数据表：public.app_users（id text 主键、name text 唯一、password text 唯一、
   data jsonb、updated_at timestamptz）。
   约定：不使用 ES6 import/export，不使用 element.style 内联样式；
   所有方法均带 try/catch 容错，网络异常时返回空结果而不崩溃。 */
(function () {
  window.App = window.App || {};

  var BASE = 'https://nokkmzgtbzdeanysfptt.supabase.co'.trim()
    .replace(/\/+$/, '');
  var SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5va2ttemd0YnpkZWFueXNmcHR0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTgwNDMzNDEsImV4cCI6MjExMzYxOTM0MX0.Orl3AgAwjeIJawl-57GiBRVvQqIQjXmHHTkkKYHOmXM'.trim();

  /* 统一请求头：所有请求都必须显式携带 apikey + Authorization + Accept；
     写请求（POST / PATCH）额外携带 Content-Type: application/json。 */
  function headers(extra) {
    var h = {
      'apikey': SUPABASE_KEY,
      'Authorization': 'Bearer ' + SUPABASE_KEY,
      'Accept': 'application/json'
    };
    if (extra) {
      for (var k in extra) {
        if (Object.prototype.hasOwnProperty.call(extra, k)) h[k] = extra[k];
      }
    }
    return h;
  }

  /* 合并两个 headers 对象（后者优先） */
  function mergeHeaders(a, b) {
    var out = {};
    var k;
    for (k in a) { if (Object.prototype.hasOwnProperty.call(a, k)) out[k] = a[k]; }
    for (k in b) { if (Object.prototype.hasOwnProperty.call(b, k)) out[k] = b[k]; }
    return out;
  }

  /* 通用请求：返回解析后的 JSON；网络异常或非 2xx 返回 null */
  function request(path, opts) {
    return fetch(BASE + '/rest/v1' + path, opts || {})
      .then(function (res) {
        if (!res.ok) {
          return res.text().then(function (body) {
            return { __status: res.status, __body: body };
          });
        }
        if (res.status === 204) return null;
        return res.json();
      })
      .catch(function () { return null; });
  }

  App.cloud = {

    /* 拉取所有已注册用户的进度摘要（不含密码），供进度对比页展示 */
    fetchAllUsersSummary: function () {
      return request('/app_users?select=id,name,data,updated_at', {
        method: 'GET',
        headers: headers()
      })
        .then(function (rows) {
          return (rows && Array.isArray(rows)) ? rows : [];
        })
        .catch(function () { return []; });
    },

    /* 按密码精确匹配云端账号，成功返回 { ok: true, user }，失败返回 { ok: false, error } */
    loginByPassword: function (password) {
      var p = String(password == null ? '' : password);
      return request('/app_users?password=eq.' + encodeURIComponent(p) +
          '&select=id,name,password,data,updated_at&limit=1', {
        method: 'GET',
        headers: headers()
      })
        .then(function (rows) {
          if (rows && Array.isArray(rows) && rows.length && rows[0] && rows[0].id) {
            return { ok: true, user: rows[0] };
          }
          return { ok: false, error: '未找到对应密码的账号' };
        })
        .catch(function () {
          return { ok: false, error: '网络异常，登录失败，请稍后再试' };
        });
    },

    /* 注册新账号写入云端；409 冲突时给出友好中文提示 */
    registerUser: function (id, name, password, initialData) {
      return request('/app_users', {
        method: 'POST',
        headers: mergeHeaders({
          'apikey': SUPABASE_KEY,
          'Authorization': 'Bearer ' + SUPABASE_KEY,
          'Accept': 'application/json',
          'Content-Type': 'application/json',
          'Prefer': 'return=representation'
        }),
        body: JSON.stringify({
          id: id,
          name: name,
          password: password,
          data: initialData || null,
          updated_at: new Date().toISOString()
        })
      })
        .then(function (res) {
          if (!res) return { ok: false, error: '网络异常，注册失败，请稍后再试' };
          if (res.__status === 409) {
            return { ok: false, error: '账号 ID 或密码已被占用，请换一个' };
          }
          if (res.__status) return { ok: false, error: '注册失败（' + res.__status + '），请稍后再试' };
          var row = Array.isArray(res) ? res[0] : res;
          if (row && row.id) return { ok: true, user: row };
          return { ok: false, error: '注册失败，请稍后再试' };
        })
        .catch(function () {
          return { ok: false, error: '网络异常，注册失败，请稍后再试' };
        });
    },

    /* 推送某用户完整进度数据到云端（data + updated_at），成功返回 true */
    pushUserData: function (userId, userData) {
      return request('/app_users?id=eq.' + encodeURIComponent(userId), {
        method: 'PATCH',
        headers: mergeHeaders({
          'apikey': SUPABASE_KEY,
          'Authorization': 'Bearer ' + SUPABASE_KEY,
          'Accept': 'application/json',
          'Content-Type': 'application/json',
          'Prefer': 'return=minimal'
        }),
        body: JSON.stringify({
          data: userData,
          updated_at: new Date().toISOString()
        })
      })
        .then(function (res) {
          return !!res && !res.__status;
        })
        .catch(function () { return false; });
    }
  };
})();

/* ===== js/storage.js ===== */
/* ===== storage.js：数据层，动态注册账号 + 专属密码（口令）登录 =====
   底层为 localStorage，所有读写方法均为 async 返回 Promise，
   未来接云数据库只需替换本文件实现，调用方无需改动。
   存储结构：{ users: [{ id, name, password, createdAt }], progress: { <id>: 用户进度 } }
   进度隔离键为用户 id，study/review/srs 等模块沿用 getLogin() 返回值作键，完全兼容。 */
(function () {
  window.App = window.App || {};

  var USERS_KEY = 'engUsers';
  var LOGIN_KEY = 'engLogin';

  function makeId() {
    return 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  /* 本地自然日字符串 YYYY-MM-DD（每日统计与打卡校验的基准日） */
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function todayStr() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  /* 当天统计桶：dailyStats[dateStr] = { learned: [], reviewed: [] }，不存在则创建 */
  function dayBucket(p, kind) {
    p.dailyStats = p.dailyStats || {};
    var t = todayStr();
    var day = p.dailyStats[t];
    if (!day || !Array.isArray(day.learned) || !Array.isArray(day.reviewed)) {
      day = { learned: [], reviewed: [] };
      p.dailyStats[t] = day;
    }
    return day[kind];
  }

  function fresh() {
    return { users: [], progress: {} };
  }

  /* ===== 云端同步（本地缓存优先 + 静默推送） =====
     CLOUD_META_KEY 记录每个用户最近一次已知/推送的云端时间戳，
     syncFromCloud 时按 updated_at 较新者为准，避免跨设备覆盖丢进度。 */
  var CLOUD_META_KEY = 'engCloudMeta';
  var cloudTimer = null;

  function readMeta() {
    try {
      var m = JSON.parse(localStorage.getItem(CLOUD_META_KEY));
      if (m && typeof m === 'object') return m;
    } catch (e) { /* 损坏则重置 */ }
    return {};
  }

  function writeMeta(m) {
    try { localStorage.setItem(CLOUD_META_KEY, JSON.stringify(m)); } catch (e) { /* 忽略 */ }
  }

  function cloudReady() {
    return !!(window.App && App.cloud && App.cloud.pushUserData);
  }

  /* 立即推送当前登录用户完整数据到云端 */
  function pushNow(id) {
    var data = read();
    var p = data.progress[id];
    if (!p) return;
    App.cloud.pushUserData(id, p).then(function (ok) {
      if (ok) {
        var meta = readMeta();
        meta[id] = Date.now();
        writeMeta(meta);
      }
    });
  }

  /* 防抖约 1.2 秒静默推送；immediate=true 时立即推送（打卡 / 清空进度用） */
  function scheduleCloudSync(immediate) {
    if (!cloudReady()) return;
    var id = localStorage.getItem(LOGIN_KEY);
    if (!id) return;
    if (cloudTimer) { clearTimeout(cloudTimer); cloudTimer = null; }
    if (immediate) { pushNow(id); return; }
    cloudTimer = setTimeout(function () {
      cloudTimer = null;
      pushNow(id);
    }, 1200);
  }

  function read() {
    try {
      var data = JSON.parse(localStorage.getItem(USERS_KEY));
      if (data && Array.isArray(data.users) && data.progress &&
          typeof data.progress === 'object') {
        return data;
      }
    } catch (e) { /* 数据损坏或旧格式则重置 */ }
    var empty = fresh();
    write(empty);
    return empty;
  }

  function write(data) {
    localStorage.setItem(USERS_KEY, JSON.stringify(data));
  }

  App.storage = {

    /* 返回当前已注册的所有用户列表（空数组表示尚未注册） */
    getUsers: function () {
      return Promise.resolve(read().users.slice());
    },

    /* 注册新账号：name/password 去首尾空格且均不为空；
       name 不可重名，password 必须全局唯一（登录只看密码）。
       成功后自动设为当前登录用户。 */
    registerUser: function (name, password) {
      var n = String(name == null ? '' : name).trim();
      var p = String(password == null ? '' : password).trim();
      if (!n || !p) {
        return Promise.resolve({ ok: false, error: '账号名和密码均不能为空' });
      }
      var data = read();
      var i;
      for (i = 0; i < data.users.length; i++) {
        if (data.users[i].name === n) {
          return Promise.resolve({ ok: false, error: '该账号名已被使用，请换一个' });
        }
      }
      for (i = 0; i < data.users.length; i++) {
        if (data.users[i].password === p) {
          return Promise.resolve({ ok: false, error: '该密码/口令已被使用，请换一个' });
        }
      }
      var user = { id: makeId(), name: n, password: p, createdAt: Date.now() };
      data.users.push(user);
      data.progress[user.id] = {
        name: n,
        learnedWords: [],
        total: 100,
        checkedIn: false,
        dailyStats: {}
      };
      write(data);
      localStorage.setItem(LOGIN_KEY, user.id);
      return Promise.resolve({ ok: true, user: user });
    },

    /* 仅根据密码精确匹配已注册账号，成功则设为当前登录用户 */
    loginByPassword: function (password) {
      var data = read();
      for (var i = 0; i < data.users.length; i++) {
        if (data.users[i].password === password) {
          localStorage.setItem(LOGIN_KEY, data.users[i].id);
          return Promise.resolve({ ok: true, user: data.users[i] });
        }
      }
      return Promise.resolve({ ok: false, error: '未找到对应密码的账号' });
    },

    /* 退出当前登录 */
    logout: function () {
      localStorage.removeItem(LOGIN_KEY);
      return Promise.resolve(null);
    },

    /* 返回全部用户进度表 { <id>: 进度对象 }，供首页批量渲染卡片 */
    getAllProgress: function () {
      return Promise.resolve(read().progress);
    },

    getUser: function (id) {
      var data = read();
      return Promise.resolve(data.progress[id] || null);
    },

    /* 向 learnedWords 追加一个已学单词（去重），并记入当天 dailyStats.learned，
       返回最新用户数据 */
    addLearnedWord: function (id, word) {
      var data = read();
      var p = data.progress[id];
      if (p) {
        if (p.learnedWords.indexOf(word) === -1) p.learnedWords.push(word);
        var arr = dayBucket(p, 'learned');
        if (arr.indexOf(word) === -1) arr.push(word);
        write(data);
        scheduleCloudSync(false);
      }
      return Promise.resolve(data.progress[id]);
    },

    /* 复习评分后记入当天 dailyStats.reviewed（去重），供今日复习统计使用 */
    addReviewedWord: function (id, word) {
      var data = read();
      var p = data.progress[id];
      if (p) {
        var arr = dayBucket(p, 'reviewed');
        if (arr.indexOf(word) === -1) arr.push(word);
        write(data);
        scheduleCloudSync(false);
      }
      return Promise.resolve(data.progress[id] || null);
    },

    /* 当天学习/复习统计：{ learnedCount, reviewedCount, totalCount }，
       totalCount = learnedCount + reviewedCount，打卡门槛为 20 */
    getTodayStats: function (id) {
      var data = read();
      var p = data.progress[id];
      var day = p && p.dailyStats ? p.dailyStats[todayStr()] : null;
      var learnedCount = day && Array.isArray(day.learned) ? day.learned.length : 0;
      var reviewedCount = day && Array.isArray(day.reviewed) ? day.reviewed.length : 0;
      return {
        learnedCount: learnedCount,
        reviewedCount: reviewedCount,
        totalCount: learnedCount + reviewedCount
      };
    },

    /* 通用更新：mutator(userObj) 就地修改该用户数据后写回，返回最新用户数据。
       供 srs.js 等模块沿用同一套读写与多用户隔离机制。 */
    updateUser: function (id, mutator) {
      var data = read();
      if (data.progress[id]) {
        mutator(data.progress[id]);
        write(data);
        scheduleCloudSync(false);
      }
      return Promise.resolve(data.progress[id] || null);
    },

    /* 打卡开关：已打卡则取消；未打卡时须当天 totalCount >= 20 才允许，
       否则拒绝并返回 { ok: false, error: '还差 N 词可打卡' }。
       成功返回 { ok: true, progress }。 */
    toggleCheckIn: function (id) {
      var data = read();
      var p = data.progress[id];
      if (!p) return Promise.resolve({ ok: false, error: '账号不存在' });
      if (p.checkedIn) {
        p.checkedIn = false;
        write(data);
        scheduleCloudSync(true); /* 打卡状态变动：立即同步 */
        return Promise.resolve({ ok: true, progress: p });
      }
      var day = p.dailyStats ? p.dailyStats[todayStr()] : null;
      var learned = day && Array.isArray(day.learned) ? day.learned.length : 0;
      var reviewed = day && Array.isArray(day.reviewed) ? day.reviewed.length : 0;
      var total = learned + reviewed;
      if (total < 20) {
        return Promise.resolve({ ok: false, error: '还差 ' + (20 - total) + ' 词可打卡' });
      }
      p.checkedIn = true;
      write(data);
      scheduleCloudSync(true); /* 打卡状态变动：立即同步 */
      return Promise.resolve({ ok: true, progress: p });
    },

    /* 当前登录用户完整对象 { id, name, password, createdAt }；未登录返回 null */
    getCurrentUserInfo: function () {
      var id = App.storage.getLogin();
      if (!id) return null;
      var users = read().users;
      for (var i = 0; i < users.length; i++) {
        if (users[i].id === id) return users[i];
      }
      return null;
    },

    /* 当前登录用户昵称；未登录返回空字符串（所有 UI 展示一律用它，绝不显示底层 id） */
    getCurrentUserName: function () {
      var u = App.storage.getCurrentUserInfo();
      return u && u.name ? u.name : '';
    },

    /* 返回当前登录用户 id；同时校验缓存有效性：
       若缓存的 id 不在当前 users 列表中（如旧版本残留的 A/B/C），
       自动清掉无效缓存并视为未登录。 */
    getLogin: function () {
      var id = localStorage.getItem(LOGIN_KEY);
      if (!id) return null;
      var users = read().users;
      for (var i = 0; i < users.length; i++) {
        if (users[i].id === id) return id;
      }
      localStorage.removeItem(LOGIN_KEY); // 无效旧登录态，自动清理
      return null;
    },

    setLogin: function (id) {
      if (id) localStorage.setItem(LOGIN_KEY, id);
      else localStorage.removeItem(LOGIN_KEY);
      return Promise.resolve(id || null);
    },

    /* 导出整份备份：账号列表 + 全部进度一并打包 */
    exportBackup: function () {
      return Promise.resolve(read());
    },

    /* 导入整份备份：校验 users 数组与 progress 对象结构合法后整体写回 */
    importBackup: function (data) {
      if (!data || !Array.isArray(data.users) ||
          !data.progress || typeof data.progress !== 'object') {
        return Promise.reject(new Error('备份格式不正确'));
      }
      for (var i = 0; i < data.users.length; i++) {
        var u = data.users[i];
        if (!u || typeof u.id !== 'string' || typeof u.name !== 'string' ||
            typeof u.password !== 'string') {
          return Promise.reject(new Error('备份格式不正确'));
        }
      }
      write(data);
      return Promise.resolve(data);
    },

    /* 清空单个用户进度：已学词、SRS 复习档案、打卡状态全部重置，
       仅保留 name/total，其他用户数据不受影响 */
    clearUser: function (id) {
      var data = read();
      if (data.progress[id]) {
        data.progress[id] = {
          name: data.progress[id].name,
          learnedWords: [],
          total: data.progress[id].total,
          checkedIn: false,
          dailyStats: {}
        };
        write(data);
        scheduleCloudSync(true); /* 清空进度：立即同步 */
      }
      return Promise.resolve(data.progress[id] || null);
    },

    /* ===== 云端账号方法（异步，供 auth-modal 调用） ===== */

    /* 云端注册：先校验非空，写云端成功后写本地缓存并设为当前登录用户 */
    registerUserAsync: function (name, password) {
      var n = String(name == null ? '' : name).trim();
      var p = String(password == null ? '' : password).trim();
      if (!n || !p) {
        return Promise.resolve({ ok: false, error: '账号名和密码均不能为空' });
      }
      if (!App.cloud || !App.cloud.registerUser) {
        return Promise.resolve({ ok: false, error: '云端服务未就绪，请稍后再试' });
      }
      var id = makeId();
      var initialData = {
        name: n,
        learnedWords: [],
        total: 100,
        checkedIn: false,
        dailyStats: {}
      };
      return App.cloud.registerUser(id, n, p, initialData).then(function (res) {
        if (!res.ok) return res;
        var data = read();
        data.users.push({ id: id, name: n, password: p, createdAt: Date.now() });
        data.progress[id] = initialData;
        write(data);
        localStorage.setItem(LOGIN_KEY, id);
        var meta = readMeta();
        meta[id] = Date.now();
        writeMeta(meta);
        return { ok: true, user: { id: id, name: n, password: p } };
      });
    },

    /* 云端登录：验证云端账号，成功后用云端最新 data 覆盖本地并设为当前登录用户 */
    loginByPasswordAsync: function (password) {
      if (!App.cloud || !App.cloud.loginByPassword) {
        return Promise.resolve({ ok: false, error: '云端服务未就绪，请稍后再试' });
      }
      return App.cloud.loginByPassword(password).then(function (res) {
        if (!res.ok) return res;
        var row = res.user;
        var data = read();
        var found = null;
        for (var i = 0; i < data.users.length; i++) {
          if (data.users[i].id === row.id) { found = data.users[i]; break; }
        }
        if (!found) {
          data.users.push({ id: row.id, name: row.name, password: row.password, createdAt: Date.now() });
        } else if (row.name) {
          found.name = row.name;
        }
        if (row.data && typeof row.data === 'object') {
          data.progress[row.id] = row.data; /* 云端最新进度覆盖本地 */
        } else if (!data.progress[row.id]) {
          data.progress[row.id] = { name: row.name, learnedWords: [], total: 100, checkedIn: false, dailyStats: {} };
        }
        write(data);
        localStorage.setItem(LOGIN_KEY, row.id);
        var meta = readMeta();
        meta[row.id] = row.updated_at ? Date.parse(row.updated_at) : Date.now();
        writeMeta(meta);
        return { ok: true, user: { id: row.id, name: row.name, password: row.password } };
      });
    },

    /* 云端拉取：更新本地 users 展示列表；当前登录用户按 updated_at 较新者为准，
       避免跨设备覆盖丢进度。返回是否发生了本地变更。 */
    syncFromCloud: function () {
      if (!App.cloud || !App.cloud.fetchAllUsersSummary) {
        return Promise.resolve(false);
      }
      return App.cloud.fetchAllUsersSummary().then(function (rows) {
        if (!rows || !rows.length) return false;
        var data = read();
        var meta = readMeta();
        var cur = localStorage.getItem(LOGIN_KEY);
        var changed = false;
        rows.forEach(function (row) {
          if (!row || !row.id) return;
          var found = null;
          for (var i = 0; i < data.users.length; i++) {
            if (data.users[i].id === row.id) { found = data.users[i]; break; }
          }
          if (!found) {
            data.users.push({ id: row.id, name: row.name, password: row.password || '', createdAt: Date.now() });
            changed = true;
          } else if (row.name && found.name !== row.name) {
            found.name = row.name;
            changed = true;
          }
          var cloudTs = row.updated_at ? Date.parse(row.updated_at) : 0;
          if (cur === row.id && row.data && typeof row.data === 'object') {
            var localTs = meta[row.id] || 0;
            if (cloudTs >= localTs) { /* 云端较新（或持平）：以云端为准 */
              data.progress[row.id] = row.data;
              changed = true;
            }
          }
          meta[row.id] = Math.max(meta[row.id] || 0, cloudTs || 0);
        });
        if (changed) { write(data); writeMeta(meta); }
        return changed;
      }).catch(function () { return false; });
    }
  };
})();

/* ===== js/app.js ===== */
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

/* ===== js/auth-modal.js ===== */
/* ===== auth-modal.js：毛玻璃「账号登录 / 注册」小弹窗 =====
   依赖：js/storage.js（registerUserAsync / loginByPasswordAsync / logout / getLogin）、
         js/app.js（App.pages.refreshAll 或 refreshLogin）。
   用法：App.authModal.open('login' | 'register')，默认 'login'。
   约定：不使用 ES6 import/export，不使用 element.style 内联样式（样式见 css/portal.css）。
   已登录时默认只展示「当前账号状态视图」，点「切换 / 注册其他账号」才展开表单。 */
(function () {
  window.App = window.App || {};

  var overlay = null;   // 当前遮罩节点（关闭时移除）
  var escHandler = null; // Esc 关闭监听（关闭时移除）
  var activeTab = 'login';

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /* 返回当前登录用户完整对象 { id, name, ... }；未登录返回 null */
  function getLoggedUser() {
    try { return App.storage.getCurrentUserInfo(); } catch (e) { return null; }
  }

  /* 登录/注册或退出后刷新全局 UI：侧边栏用户名、复习角标、右上角胶囊、当前页面内容 */
  function refreshAll() {
    if (App.pages && App.pages.refreshAll) { App.pages.refreshAll(); return; }
    if (App.pages && App.pages.refreshLogin) App.pages.refreshLogin();
  }

  function close() {
    if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
    overlay = null;
    if (escHandler) { document.removeEventListener('keydown', escHandler); escHandler = null; }
  }

  function setTitle(text) {
    var el = overlay ? overlay.querySelector('.auth-title') : null;
    if (el) el.textContent = text;
  }

  /* ---------- 各标签页表单 ---------- */
  function loginPaneHtml() {
    return '<form class="auth-form" id="auth-login-form" autocomplete="off">' +
      '<input type="password" class="auth-input" id="auth-login-pwd" ' +
        'placeholder="输入你的专属密码即可登录" autocomplete="current-password">' +
      '<div class="auth-error" id="auth-login-error" hidden></div>' +
      '<button type="submit" class="auth-submit">登 录</button>' +
      '</form>';
  }

  function registerPaneHtml() {
    return '<form class="auth-form" id="auth-register-form" autocomplete="off">' +
      '<input type="text" class="auth-input" id="auth-reg-name" ' +
        'placeholder="账号 ID（昵称）" maxlength="24" autocomplete="username">' +
      '<input type="password" class="auth-input" id="auth-reg-pwd" ' +
        'placeholder="设置专属密码（不限字数）" autocomplete="new-password">' +
      '<div class="auth-hint">登录后仅凭密码识别账号，请勿使用常用私密密码</div>' +
      '<div class="auth-error" id="auth-reg-error" hidden></div>' +
      '<button type="submit" class="auth-submit">注 册</button>' +
      '</form>';
  }

  function showError(id, msg) {
    var el = document.getElementById(id);
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
  }

  function bindPanes() {
    var loginForm = document.getElementById('auth-login-form');
    if (loginForm) {
      loginForm.addEventListener('submit', function (e) {
        e.preventDefault();
        var input = document.getElementById('auth-login-pwd');
        var pwd = input ? input.value : '';
        var btn = loginForm.querySelector('.auth-submit');
        if (btn) { btn.disabled = true; btn.textContent = '登录中...'; } /* 防连点 */
        App.storage.loginByPasswordAsync(pwd).then(function (res) {
          if (!res.ok) {
            showError('auth-login-error', res.error || '登录失败');
            if (btn) { btn.disabled = false; btn.textContent = '登 录'; }
            return;
          }
          close();
          refreshAll();
        });
      });
    }
    var regForm = document.getElementById('auth-register-form');
    if (regForm) {
      regForm.addEventListener('submit', function (e) {
        e.preventDefault();
        var nameEl = document.getElementById('auth-reg-name');
        var pwdEl = document.getElementById('auth-reg-pwd');
        var btn = regForm.querySelector('.auth-submit');
        if (btn) { btn.disabled = true; btn.textContent = '注册中...'; } /* 防连点 */
        App.storage.registerUserAsync(nameEl ? nameEl.value : '', pwdEl ? pwdEl.value : '')
          .then(function (res) {
            if (!res.ok) {
              showError('auth-reg-error', res.error || '注册失败');
              if (btn) { btn.disabled = false; btn.textContent = '注 册'; }
              return;
            }
            close(); // 注册成功已自动登录
            refreshAll();
          });
      });
    }
  }

  function renderPane(tab) {
    activeTab = (tab === 'register') ? 'register' : 'login';
    var tabs = overlay ? overlay.querySelectorAll('.auth-tab') : [];
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].classList.toggle('is-active', tabs[i].getAttribute('data-tab') === activeTab);
    }
    var pane = document.getElementById('auth-pane');
    if (!pane) return;
    pane.innerHTML = activeTab === 'register' ? registerPaneHtml() : loginPaneHtml();
    bindPanes();
    var first = pane.querySelector('.auth-input');
    if (first) first.focus();
  }

  /* ---------- 弹窗主体：已登录状态视图 / 登录注册表单 ---------- */

  /* 已登录：简洁的账号状态视图（账号 ID + 切换/注册其他账号 + 退出登录） */
  function renderStatusView(user) {
    setTitle('账号管理');
    var body = document.getElementById('auth-body');
    if (!body) return;
    body.innerHTML =
      '<div class="auth-status">' +
        '<div class="auth-status-line">当前已登录：<b class="auth-status-name">' + esc(user.name || '') + '</b></div>' +
        '<button type="button" class="auth-switch-btn">切换 / 注册其他账号</button>' +
        '<button type="button" class="auth-logout-btn">退出登录</button>' +
      '</div>';
    body.querySelector('.auth-switch-btn').addEventListener('click', function () {
      renderFormView(true); // 展开表单，顶部带「← 返回」
    });
    body.querySelector('.auth-logout-btn').addEventListener('click', function () {
      App.storage.logout().then(function () {
        refreshAll();          // 立刻刷新页面 UI
        renderFormView(false); // 切换为未登录的登录/注册表单
      });
    });
  }

  /* 表单视图：登录/注册标签页 + 输入框；withBack 为 true 时顶部带「← 返回」小链接 */
  function renderFormView(withBack) {
    setTitle('登录 / 注册');
    var body = document.getElementById('auth-body');
    if (!body) return;
    body.innerHTML =
      (withBack ? '<button type="button" class="auth-back">← 返回</button>' : '') +
      '<div class="auth-tabs">' +
        '<button type="button" class="auth-tab" data-tab="login">登录</button>' +
        '<button type="button" class="auth-tab" data-tab="register">注册</button>' +
      '</div>' +
      '<div class="auth-pane" id="auth-pane"></div>';
    var back = body.querySelector('.auth-back');
    if (back) {
      back.addEventListener('click', function () {
        renderStatusView(getLoggedUser());
      });
    }
    body.querySelector('.auth-tabs').addEventListener('click', function (e) {
      var t = e.target.closest ? e.target.closest('.auth-tab') : null;
      if (t) renderPane(t.getAttribute('data-tab'));
    });
    renderPane(activeTab);
  }

  /* ---------- 打开弹窗 ---------- */
  function open(defaultTab) {
    if (overlay) close(); // 重复打开时先清掉旧弹窗
    activeTab = (defaultTab === 'register') ? 'register' : 'login';
    overlay = document.createElement('div');
    overlay.className = 'auth-overlay';
    overlay.innerHTML =
      '<div class="auth-dialog" role="dialog" aria-modal="true" aria-label="账号登录 / 注册">' +
        '<div class="auth-head">' +
          '<span class="auth-title">登录 / 注册</span>' +
          '<button type="button" class="auth-close" aria-label="关闭">×</button>' +
        '</div>' +
        '<div class="auth-body" id="auth-body"></div>' +
      '</div>';
    document.body.appendChild(overlay);

    overlay.addEventListener('click', function (e) {
      if (e.target === overlay) close(); // 点击空白遮罩关闭
    });
    overlay.querySelector('.auth-close').addEventListener('click', close);

    escHandler = function (e) { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', escHandler);

    var user = getLoggedUser();
    if (user) renderStatusView(user); // 已登录：默认只展示账号状态视图
    else renderFormView(false);       // 未登录：直接显示登录/注册表单
  }

  App.authModal = { open: open, close: close };
})();

/* ===== js/home.js ===== */
/* ===== home.js：首页进度看板，动态账号卡片 + 密码登录 + 实时打卡 ===== */
(function () {
  window.App = window.App || {};

  function pctClass(learned, total) {
    var p = Math.round((learned / total) * 100 / 5) * 5;
    if (p > 100) p = 100;
    return 'pct-' + p;
  }

  /* 全局短提示 */
  function toast(msg) {
    var t = document.createElement('div');
    t.className = 'toast';
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(function () { t.classList.add('is-shown'); }, 20);
    setTimeout(function () {
      t.classList.remove('is-shown');
      setTimeout(function () {
        if (t.parentNode) t.parentNode.removeChild(t);
      }, 300);
    }, 1800);
  }

  /* 全部词书的真实总词数（所有已注册词书 words 长度之和） */
  function totalWords() {
    var books = App.words.getBooks();
    var n = 0;
    for (var i = 0; i < books.length; i++) n += (books[i].words || []).length;
    return n;
  }

  /* 空状态：还没有任何注册账号时的清爽提示 + 注册入口 */
  function buildEmptyState() {
    var wrap = document.createElement('div');
    wrap.className = 'card empty-state';

    var tip = document.createElement('div');
    tip.className = 'empty-state-tip';
    tip.textContent = '还没有账号，点击下方或右上角注册一个吧';
    wrap.appendChild(tip);

    var btn = document.createElement('button');
    btn.className = 'btn btn-primary';
    btn.textContent = '立即注册 / 登录';
    btn.addEventListener('click', function () {
      if (App.authModal && App.authModal.open) App.authModal.open('register');
    });
    wrap.appendChild(btn);
    return wrap;
  }

  function buildCard(user, progress, handlers, total) {
    var learned = progress.learnedWords.length;
    var isMe = App.storage.getLogin() === user.id;
    var stats = App.storage.getTodayStats(user.id); /* 当天新学/复习统计（打卡门槛 20 词） */

    var card = document.createElement('div');
    card.className = 'card';
    if (isMe) card.classList.add('is-logged');

    var name = document.createElement('div');
    name.className = 'card-name';
    name.textContent = '用户 ' + user.name;
    if (isMe) {
      var tag = document.createElement('span');
      tag.className = 'tag-current';
      tag.textContent = '当前登录';
      name.appendChild(tag);
    }

    var counts = document.createElement('div');
    counts.className = 'card-counts';
    counts.innerHTML = '已学 <strong>' + learned + '</strong> / 剩余 <strong>' +
      (total - learned) + '</strong> / 共 ' + total + ' 词';

    /* 今日统计行：新学 + 复习合计，满 20 词才可打卡 */
    var today = document.createElement('div');
    today.className = 'card-today';
    today.innerHTML = '今日已学 <strong>' + stats.learnedCount + '</strong> 词 · 复习 <strong>' +
      stats.reviewedCount + '</strong> 词（合计 ' + stats.totalCount + ' / 20 词）';

    var track = document.createElement('div');
    track.className = 'progress-track';
    var fill = document.createElement('div');
    fill.className = 'progress-fill ' + pctClass(learned, total);
    track.appendChild(fill);

    var status = document.createElement('div');
    status.className = 'card-status';
    var badge = document.createElement('span');
    badge.className = 'badge ' + (progress.checkedIn ? 'badge-ok' : 'badge-off');
    badge.textContent = progress.checkedIn ? '今日已打卡' : '今日未打卡';
    status.appendChild(badge);

    /* 仅当前登录账号卡片保留操作：打卡 / 取消打卡 + 退出登录 */
    if (isMe) {
      var checkBtn = document.createElement('button');
      if (progress.checkedIn) {
        checkBtn.className = 'btn btn-ghost';
        checkBtn.textContent = '取消打卡';
      } else if (stats.totalCount >= 20) {
        checkBtn.className = 'btn btn-checkin'; /* 满 20 词：高亮可点击 */
        checkBtn.textContent = '打卡';
      } else {
        checkBtn.className = 'btn btn-ghost';
        checkBtn.textContent = '打卡';
        checkBtn.disabled = true; /* 未满 20 词：置灰禁用 */
        var hint = document.createElement('span');
        hint.className = 'card-today-hint';
        hint.textContent = '还差 ' + (20 - stats.totalCount) + ' 词可打卡';
        status.appendChild(hint);
      }
      checkBtn.addEventListener('click', async function (e) {
        e.stopPropagation();
        var res = await App.storage.toggleCheckIn(user.id);
        if (res && res.ok === false) toast(res.error || '打卡失败');
        handlers.refresh();
      });
      status.appendChild(checkBtn);

      var logoutBtn = document.createElement('button');
      logoutBtn.className = 'btn btn-ghost';
      logoutBtn.textContent = '退出登录';
      logoutBtn.addEventListener('click', async function (e) {
        e.stopPropagation();
        await App.storage.logout();
        App.pages.refreshLogin();
        handlers.refresh();
        toast('已退出登录');
      });
      status.appendChild(logoutBtn);
    }

    card.appendChild(name);
    card.appendChild(counts);
    card.appendChild(today);
    card.appendChild(track);
    card.appendChild(status);
    return card;
  }

  function renderPage(container, isRefresh) {
    var seq = App._renderSeq; /* 竞态快照：异步回调操作 DOM 前必须比对 */
    container.innerHTML = '';
    var total = totalWords(); /* 动态统计全部词书真实总词数 */
    Promise.all([App.storage.getUsers(), App.storage.getAllProgress()]).then(function (res) {
      if (seq !== App._renderSeq) return; /* 页面已切走/重渲，丢弃本次结果 */
      var users = res[0];
      var progressMap = res[1];
      /* 先组装到 DocumentFragment，验证 seq 后一次性挂入，杜绝两页 DOM 拼接 */
      var frag = document.createDocumentFragment();
      var title = document.createElement('h1');
      title.className = 'page-title';
      title.textContent = '进度看板';
      frag.appendChild(title);

      var handlers = {
        /* 防递归：手动/回调触发的刷新都带 isRefresh=true，
           不再重复触发下方后台自动同步，避免 renderPage→refresh→renderPage 死循环 */
        refresh: function () { renderPage(container, true); }
      };

      /* 顶部小巧的「刷新进度」按钮：手动拉云端并静默重渲染卡片 */
      var refreshBtn = document.createElement('button');
      refreshBtn.className = 'btn btn-ghost cloud-refresh-btn';
      refreshBtn.textContent = '🔄 刷新进度';
      refreshBtn.addEventListener('click', function () {
        refreshBtn.disabled = true;
        App.storage.syncFromCloud().then(function () {
          refreshBtn.disabled = false;
          handlers.refresh();
          toast('已同步云端最新进度');
        });
      });
      frag.appendChild(refreshBtn);

      if (!users.length) {
        /* 0 个账号：清爽空状态 + 注册入口 */
        frag.appendChild(buildEmptyState());
      } else {
        var row = document.createElement('div');
        row.className = 'cards-row';
        users.forEach(function (u) {
          var p = progressMap[u.id] || { learnedWords: [], checkedIn: false };
          row.appendChild(buildCard(u, p, handlers, total));
        });
        frag.appendChild(row);
      }
      frag.appendChild(buildDataManage(renderPage, container));

      /* 验证 seq 后一次性挂入，避免与在途的旧渲染拼接出双份卡片 */
      if (seq !== App._renderSeq) return;
      container.innerHTML = '';
      container.appendChild(frag);

      /* 本地缓存已秒渲染；后台再静默拉一次云端，有新数据则无感刷新卡片，
         确保实时看到朋友最新的背词和打卡进度 */
      if (!isRefresh && App.cloud && App.storage.syncFromCloud) {
        App.storage.syncFromCloud().then(function (changed) {
          if (seq !== App._renderSeq) return;
          if (changed === true) handlers.refresh(); /* 仅首次进入且确有变化时刷新一次 */
        });
      }
    });
  }

  /* 数据管理区：导出备份 / 导入恢复 / 清空当前账号进度 */
  function buildDataManage(rerender, container) {
    var manage = document.createElement('div');
    manage.className = 'data-manage';

    /* 导出：账号列表 + 全部进度打包成带当天日期的 JSON 下载 */
    var exportBtn = document.createElement('button');
    exportBtn.className = 'btn btn-ghost data-manage-btn';
    exportBtn.textContent = '导出进度备份';
    exportBtn.addEventListener('click', function () {
      App.storage.exportBackup().then(function (data) {
        var d = new Date();
        var ds = d.getFullYear() + '-' +
          String(d.getMonth() + 1).padStart(2, '0') + '-' +
          String(d.getDate()).padStart(2, '0');
        var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = 'english-backup-' + ds + '.json';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
        toast('已导出备份 english-backup-' + ds + '.json');
      });
    });

    /* 导入：文件选择器读取 JSON，校验格式 + confirm 二次确认后写回 */
    var fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = '.json,application/json';
    fileInput.className = 'hidden-file-input';
    fileInput.addEventListener('change', function () {
      var f = fileInput.files && fileInput.files[0];
      fileInput.value = '';
      if (!f) return;
      var reader = new FileReader();
      reader.onload = function () {
        var data = null;
        try { data = JSON.parse(reader.result); } catch (e) { data = null; }
        if (!data || !Array.isArray(data.users) ||
            !data.progress || typeof data.progress !== 'object') {
          toast('备份文件格式不正确，导入失败');
          return;
        }
        if (!window.confirm('确认用该备份覆盖当前全部账号与进度？\n（账号列表、已学词、SRS 复习档案、打卡记录都会被替换）')) return;
        App.storage.importBackup(data).then(function () {
          rerender(container, true);
          toast('备份导入成功，进度已恢复');
        });
      };
      reader.readAsText(f);
    });

    var importBtn = document.createElement('button');
    importBtn.className = 'btn btn-ghost data-manage-btn';
    importBtn.textContent = '导入进度恢复';
    importBtn.addEventListener('click', function () { fileInput.click(); });

    /* 清空：仅已登录可用，confirm 明确提示当前用户且不影响其他账号和词库 */
    var clearBtn = document.createElement('button');
    clearBtn.className = 'btn btn-ghost btn-danger-soft data-manage-btn';
    clearBtn.textContent = '清空当前账号进度';
    if (!App.storage.getLogin()) clearBtn.disabled = true;
    clearBtn.addEventListener('click', function () {
      var me = App.storage.getLogin();
      if (!me) return;
      if (!window.confirm('确定清空当前登录账号的进度吗？\n只会清空该账号的已学词、SRS 复习记录和打卡状态，不影响其他账号和词库。')) return;
      App.storage.clearUser(me).then(function () {
        rerender(container, true);
        toast('当前账号进度已清空');
      });
    });

    manage.appendChild(exportBtn);
    manage.appendChild(importBtn);
    manage.appendChild(clearBtn);
    manage.appendChild(fileInput);
    return manage;
  }

  App.pages.register({
    id: 'home',
    title: '首页',
    icon: '🏠',
    render: renderPage
  });
})();

/* ===== js/words.js ===== */
/* ===== words.js：词书注册中心，挂载到 window.App.words =====
   用法：App.words.registerBook(bookObj) 注册一本词书。
   bookObj 结构：{ id, name, category, desc, words: [...] }
   单词字段：
   { word, phonetic, meaning, sentence, sentenceCn,
     related: [{ word, phonetic, meaning }] }  // related 可为空数组
   查询：App.words.getBooks() / App.words.getBook(id)；App.words.books 为兼容旧代码的同数组引用。
   新增词书：新建 js/books/xxx.js 调用 registerBook，再在 index.html 加一行 <script> 即可，
   study.js 无需改动。同 id 重复注册会覆盖旧书。
   词书文件由 tools/convert_dicts.py 生成，位于 js/books/。 */
(function () {
  window.App = window.App || {};

  var books = [];
  var index = {}; // id -> bookObj

  function registerBook(bookObj) {
    if (!bookObj || !bookObj.id || !bookObj.words) return null;
    if (index[bookObj.id]) {
      books[books.indexOf(index[bookObj.id])] = bookObj; // 同 id 覆盖
    } else {
      books.push(bookObj);
    }
    index[bookObj.id] = bookObj;
    return bookObj;
  }

  function getBooks() { return books; }
  function getBook(id) { return index[id] || null; }

  /* 常见英文后缀，findWord 精确查不到时依次去掉再查 */
  var SUFFIXES = ['s', 'es', 'ed', 'ing', 'ly'];

  function scanExact(key) {
    for (var i = 0; i < books.length; i++) {
      var ws = books[i].words || [];
      for (var j = 0; j < ws.length; j++) {
        var w = ws[j];
        if (w && typeof w.word === 'string' && w.word.toLowerCase() === key) return w;
      }
    }
    return null;
  }

  /* 全局按拼写（忽略大小写）精确查词；查不到时去掉常见后缀再查一次 */
  function findWord(wordStr) {
    if (!wordStr) return null;
    var key = String(wordStr).trim().toLowerCase();
    if (!key) return null;
    var hit = scanExact(key);
    if (hit) return hit;
    // 不规则变形词回查原型（如 men -> man、went -> go），映射由 tools/add_basic_words.py 生成
    if (window.LEMMA_MAP && window.LEMMA_MAP[key]) {
      hit = scanExact(String(window.LEMMA_MAP[key]).toLowerCase());
      if (hit) return hit;
    }
    for (var s = 0; s < SUFFIXES.length; s++) {
      var suf = SUFFIXES[s];
      if (key.length > suf.length && key.slice(-suf.length) === suf) {
        hit = scanExact(key.slice(0, key.length - suf.length));
        if (hit) return hit;
      }
    }
    return null;
  }

  /* 中文释义模糊打分：多级加权，分数 > 0 才入选。
     - 完整包含原始关键词 +100；完整包含清洗词（去虚词）+80；
     - 清洗词的 2 字滑动切片每命中一个 +40；
     - 单字命中率：命中字数 >= 2（或清洗词仅 1~2 字且全命中）时按比例加分，最多 +30。 */
  function cnFuzzyScore(kw, cleaned, cn) {
    if (!cn) return 0;
    var score = 0;
    if (kw && cn.indexOf(kw) !== -1) score += 100;
    if (cleaned && cleaned !== kw && cn.indexOf(cleaned) !== -1) score += 80;
    var base = cleaned || kw;
    if (base && base.length >= 2) {
      for (var s = 0; s + 2 <= base.length; s++) {
        if (cn.indexOf(base.slice(s, s + 2)) !== -1) score += 40;
      }
    }
    if (base) {
      var seen = {}, hits = 0, total = 0;
      for (var c = 0; c < base.length; c++) {
        var ch = base.charAt(c);
        if (seen[ch]) continue;
        seen[ch] = true;
        total++;
        if (cn.indexOf(ch) !== -1) hits++;
      }
      if (hits >= 2 || (total <= 2 && hits === total)) {
        score += Math.min(30, Math.round(30 * hits / total));
      }
    }
    return score;
  }

  /* 模糊搜索（不区分大小写）：
     1) 英文拼写 startsWith 前缀匹配优先；
     2) 其次英文 includes 包含匹配；
     3) 中文释义 meaning 走多级模糊打分（见 cnFuzzyScore），按分数从高到低排在最后。
     默认最多返回 12 条；返回单词浅拷贝数组，额外带 bookName / bookId 字段。 */
  function searchWords(keyword, limit) {
    if (typeof limit !== 'number' || limit <= 0) limit = 12;
    var kw = String(keyword || '').trim().toLowerCase();
    if (!kw) return [];
    // 预处理：去掉常见中文虚词得到清洗词（如“最喜爱的”→“最喜爱”）
    var cleaned = kw.replace(/[的地得了着过之]/g, '');
    var prefix = []; // { w, book } 英文前缀命中
    var rest = [];   // { w, book } 英文包含命中
    var cnHits = []; // { w, book, score } 中文释义模糊命中
    for (var i = 0; i < books.length; i++) {
      var book = books[i];
      var ws = book.words || [];
      for (var j = 0; j < ws.length; j++) {
        var w = ws[j];
        if (!w || !w.word) continue;
        var en = String(w.word).toLowerCase();
        var cn = String(w.meaning || '');
        if (en.indexOf(kw) === 0) prefix.push({ w: w, book: book });
        else if (en.indexOf(kw) !== -1) rest.push({ w: w, book: book });
        else {
          var sc = cnFuzzyScore(kw, cleaned, cn);
          if (sc > 0) cnHits.push({ w: w, book: book, score: sc });
        }
      }
    }
    cnHits.sort(function (a, b) { return b.score - a.score; });
    var out = [];
    var lists = [prefix, rest, cnHits];
    for (var p = 0; p < lists.length && out.length < limit; p++) {
      var list = lists[p];
      for (var k = 0; k < list.length && out.length < limit; k++) {
        var src = list[k].w;
        var item = {};
        for (var key in src) {
          if (Object.prototype.hasOwnProperty.call(src, key)) item[key] = src[key];
        }
        item.bookName = list[k].book.name || '';
        item.bookId = list[k].book.id || '';
        out.push(item);
      }
    }
    return out;
  }

  /* ===== 词库/lemma-map 非阻塞异步加载（单本按需 + 全量并行） =====
     index.html 不再同步引入这些大文件（合计约 3MB）。
     - ensureBook(bookId)：只单独加载指定 1 本词书的 JS（去重防重复插入），
       选书页/开背时调用，通常只需几百 KB 即可秒进；
     - ensureBooks()：全量加载（含 lemma-map），改为 Promise.all 并行，
       大幅压缩总耗时；两者共用 loadScript 去重，不会重复下载。 */
  var LEMMA_FILE = 'js/lemma-map.js';

  /* 静态词书注册表：选书页无需等词库下载即可即时渲染书列表 */
  var BOOK_META = [
    { id: 'core', name: '核心高频', file: 'js/books/core.js' },
    { id: 'daily', name: '日常交流', file: 'js/books/daily.js' },
    { id: 'scene', name: '高频生活场景词', file: 'js/books/scene.js' },
    { id: 'advanced_spoken', name: '进阶口语表达', file: 'js/books/advanced_spoken.js' },
    { id: 'reading', name: '拓展与书面词', file: 'js/books/reading.js' },
    { id: 'slang', name: '俚语与粗口', file: 'js/books/slang.js' }
  ];
  var BOOK_FILES = [LEMMA_FILE];
  for (var bi = 0; bi < BOOK_META.length; bi++) BOOK_FILES.push(BOOK_META[bi].file);

  /* 按 src 去重的 script 注入：同一文件只插一次，重复调用共享同一 Promise */
  var scriptLoading = {};
  function loadScript(src) {
    if (scriptLoading[src]) return scriptLoading[src];
    scriptLoading[src] = new Promise(function (resolve) {
      var s = document.createElement('script');
      s.src = src;
      s.onload = function () { resolve(true); };
      s.onerror = function () { resolve(false); }; // 失败不抛错，调用方自行兜底
      document.head.appendChild(s);
    });
    return scriptLoading[src];
  }

  /* 只加载指定 1 本词书；已注册过则立即 resolve */
  function ensureBook(bookId) {
    if (index[bookId]) return Promise.resolve(true);
    for (var i = 0; i < BOOK_META.length; i++) {
      if (BOOK_META[i].id === bookId) return loadScript(BOOK_META[i].file + '?v=2');
    }
    return Promise.resolve(false);
  }

  /* 全量加载：并行 Promise.all（原来是逐个顺序加载） */
  var booksLoading = null;
  function ensureBooks() {
    if (booksLoading) return booksLoading;
    booksLoading = Promise.all(BOOK_FILES.map(function (f) {
      return loadScript(f + '?v=2');
    })).then(function () { return true; });
    return booksLoading;
  }

  App.words = {
    books: books, // 与 getBooks() 同一数组引用，兼容旧写法
    BOOK_META: BOOK_META, // 静态书列表（id/name/file），选书页即时渲染用
    registerBook: registerBook,
    getBooks: getBooks,
    getBook: getBook,
    findWord: findWord,
    searchWords: searchWords,
    ensureBook: ensureBook,
    ensureBooks: ensureBooks
  };
})();

/* ===== js/srs.js ===== */
/* ===== srs.js：基于遗忘曲线的间隔重复复习（简化版 SM-2），挂载到 window.App.srs =====
   数据存放：沿用 storage.js 的 engUsers 多用户隔离，记录在当前用户的 srs 字段下，
   结构为 { 单词: record }，record = { reps, interval, ease, lapses, nextReviewDate, lastReviewDate }。
   日期一律用本地 YYYY-MM-DD 字符串，按自然日结算（不比较精确小时）。
   老数据兼容：在 learnedWords 里但还没有 SRS 记录的词，视为“今日待复习”
   （interval: 0, reps: 0, ease: 2.5, nextReviewDate: 今天）。
   评分四档：again / hard / good / easy。 */
(function () {
  window.App = window.App || {};

  var MAX_INTERVAL = 180; // 间隔上限（天）

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function fmtDate(d) {
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function todayStr() { return fmtDate(new Date()); }

  /* 在 YYYY-MM-DD 字符串上加 n 天（本地时区，按自然日进位） */
  function addDays(dateStr, n) {
    var p = String(dateStr).split('-');
    var d = new Date(parseInt(p[0], 10), parseInt(p[1], 10) - 1, parseInt(p[2], 10));
    d.setDate(d.getDate() + n);
    return fmtDate(d);
  }

  /* 老数据默认档案：视为今日待复习 */
  function defaultRecord() {
    return { reps: 0, interval: 0, ease: 2.5, lapses: 0, nextReviewDate: todayStr(), lastReviewDate: '' };
  }

  function cloneRecord(r) {
    return { reps: r.reps || 0, interval: r.interval || 0, ease: r.ease || 2.5, lapses: r.lapses || 0, nextReviewDate: r.nextReviewDate || todayStr(), lastReviewDate: r.lastReviewDate || '' };
  }

  function getRecords(u) { return (u && u.srs) || {}; }

  /* 构建 单词 -> { w: 完整单词对象, book: 所属词书 } 索引 */
  function buildWordIndex() {
    var idx = {};
    var books = App.words.getBooks();
    for (var i = 0; i < books.length; i++) {
      var ws = books[i].words || [];
      for (var j = 0; j < ws.length; j++) {
        if (ws[j] && ws[j].word) idx[ws[j].word] = { w: ws[j], book: books[i] };
      }
    }
    return idx;
  }

  /* 判断单词是否属于核心高频词书（core）；记录里未存 bookId 时通过词库索引反查 */
  function isCoreWord(word) {
    var hit = buildWordIndex()[word];
    return !!(hit && hit.book && hit.book.id === 'core');
  }

  /* 词书筛选匹配：filter 为 undefined/'all' 全部；'core' 仅核心；'noncore' 排除核心；否则按词书 id */
  function matchFilter(book, filter) {
    if (!filter || filter === 'all') return true;
    if (filter === 'core') return book.id === 'core';
    if (filter === 'noncore') return book.id !== 'core';
    return book.id === filter;
  }

  /* 按评分计算新档案；返回 { record, requeue }。
     isCore 为 true 时启用核心高频宽松长间隔规则：
     忘了仍 1 天；模糊至少 2 天；认识至少 4 天且 SM-2 结果 ×2；秒懂至少 14 天且 ×2.5。 */
  function applyRating(rec, rating, today, isCore) {
    var requeue = false;
    if (rating === 'again') {
      rec.reps = 0;
      rec.interval = 1;
      rec.lapses = (rec.lapses || 0) + 1;
      rec.ease = Math.max(1.3, rec.ease - 0.2);
      rec.nextReviewDate = addDays(today, 1);
      requeue = true; // 复习页可把该词塞回本轮队尾重背
    } else if (rating === 'hard') {
      rec.interval = rec.interval <= 1 ? 1 : Math.max(1, Math.round(rec.interval * 1.2));
      if (isCore) rec.interval = Math.max(2, rec.interval);
      rec.ease = Math.max(1.3, rec.ease - 0.15);
      rec.nextReviewDate = addDays(today, rec.interval);
    } else if (rating === 'easy') {
      if (rec.reps === 0) rec.interval = 4;
      else rec.interval = Math.min(MAX_INTERVAL, Math.round(rec.interval * rec.ease * 1.3));
      if (isCore) rec.interval = Math.min(MAX_INTERVAL, Math.max(14, Math.round(rec.interval * 2.5)));
      rec.reps += 1;
      rec.ease += 0.15;
      rec.nextReviewDate = addDays(today, rec.interval);
    } else { // good
      if (rec.reps === 0) rec.interval = 1;
      else if (rec.reps === 1) rec.interval = 3;
      else if (rec.reps === 2) rec.interval = 7;
      else rec.interval = Math.min(MAX_INTERVAL, Math.round(rec.interval * rec.ease));
      if (isCore) rec.interval = Math.min(MAX_INTERVAL, Math.max(4, rec.interval * 2));
      rec.reps += 1;
      rec.nextReviewDate = addDays(today, rec.interval);
    }
    rec.lastReviewDate = today;
    return { record: rec, requeue: requeue };
  }

  App.srs = {
    /* 4 档评分按钮提示文案，如 { again: '本轮重背', hard: '1天后', good: '3天后', easy: '7天后' }。
       isCore 为 true 时按核心高频宽松规则预览。 */
    previewIntervals: function (record, isCore) {
      var rec = record || defaultRecord();
      var hard, good, easy;
      hard = rec.interval <= 1 ? 1 : Math.max(1, Math.round(rec.interval * 1.2));
      if (isCore) hard = Math.max(2, hard);
      if (rec.reps === 0) good = 1;
      else if (rec.reps === 1) good = 3;
      else if (rec.reps === 2) good = 7;
      else good = Math.min(MAX_INTERVAL, Math.round(rec.interval * rec.ease));
      if (isCore) good = Math.min(MAX_INTERVAL, Math.max(4, good * 2));
      if (rec.reps === 0) easy = 4;
      else easy = Math.min(MAX_INTERVAL, Math.round(rec.interval * rec.ease * 1.3));
      if (isCore) easy = Math.min(MAX_INTERVAL, Math.max(14, Math.round(easy * 2.5)));
      return { again: '本轮重背', hard: hard + '天后', good: good + '天后', easy: easy + '天后' };
    },

    /* 当前登录用户是否已将该词加入 SRS 复习记录 */
    isInSrs: function (word) {
      var user = App.storage.getLogin();
      if (!user || !word) return Promise.resolve(false);
      return App.storage.getUser(user).then(function (u) {
        return !!(getRecords(u)[word]);
      });
    },

    /* 将单词加入当前用户的 SRS 队列，设为今日到期（立刻可复习）；
       已在队列中则保持不动并返回 exists: true；完成后刷新侧边栏/主页复习角标。
       bookId 可选，仅作记录参考，实际词书归属以词库索引反查为准。 */
    addToReview: function (word, bookId) {
      var user = App.storage.getLogin();
      if (!user || !word) return Promise.resolve({ ok: false, exists: false });
      return App.storage.getUser(user).then(function (u) {
        if (getRecords(u)[word]) {
          if (App.pages && App.pages.refreshBadges) App.pages.refreshBadges();
          return { ok: true, exists: true };
        }
        var today = todayStr();
        var core = isCoreWord(word);
        App.storage.updateUser(user, function (u2) {
          u2.srs = u2.srs || {};
          u2.srs[word] = { reps: 1, interval: core ? 4 : 1, ease: 2.5, lapses: 0, nextReviewDate: today, lastReviewDate: today };
          if ((u2.learnedWords || []).indexOf(word) < 0) {
            u2.learnedWords = (u2.learnedWords || []).concat([word]);
          }
        });
        if (App.pages && App.pages.refreshBadges) App.pages.refreshBadges();
        return { ok: true, exists: false };
      });
    },

    /* 评分并更新档案，异步保存；Promise 解析为 { record, requeue } */
    rateWord: function (wordStr, rating) {
      var user = App.storage.getLogin();
      if (!user || !wordStr) return Promise.resolve(null);
      return App.storage.getUser(user).then(function (u) {
        var recs = getRecords(u);
        var rec = recs[wordStr] ? cloneRecord(recs[wordStr]) : defaultRecord();
        var result = applyRating(rec, rating, todayStr(), isCoreWord(wordStr));
        App.storage.updateUser(user, function (u2) {
          u2.srs = u2.srs || {};
          u2.srs[wordStr] = result.record;
        });
        App.storage.addReviewedWord(user, wordStr); // 记入当天复习统计（打卡门槛用）
        return result;
      });
    },

    /* 新词在学习页首次背完时调用；已有记录则不覆盖 */
    initNewWord: function (wordStr) {
      var user = App.storage.getLogin();
      if (!user || !wordStr) return;
      App.storage.getUser(user).then(function (u) {
        if (getRecords(u)[wordStr]) return;
        var today = todayStr();
        var core = isCoreWord(wordStr);
        App.storage.updateUser(user, function (u2) {
          u2.srs = u2.srs || {};
          /* 核心高频词书初始间隔拉长为 4 天，其余词书保持 1 天 */
          u2.srs[wordStr] = { reps: 1, interval: core ? 4 : 1, ease: 2.5, lapses: 0, nextReviewDate: addDays(today, core ? 4 : 1), lastReviewDate: today };
        });
      });
    },

    /* 今日待复习（nextReviewDate <= 今天，含无记录的老数据）的完整单词对象列表；
       bookId 可选，未传则查全部词书；filter 可选：'core' / 'noncore' / 词书 id，优先于 bookId */
    getDueWords: function (bookId, filter) {
      var user = App.storage.getLogin();
      if (!user) return Promise.resolve([]);
      return App.storage.getUser(user).then(function (u) {
        var recs = getRecords(u);
        var learned = (u && u.learnedWords) || [];
        var idx = buildWordIndex();
        var today = todayStr();
        var out = [];
        for (var i = 0; i < learned.length; i++) {
          var hit = idx[learned[i]];
          if (!hit) continue;
          if (filter) { if (!matchFilter(hit.book, filter)) continue; }
          else if (bookId && hit.book.id !== bookId) continue;
          var r = recs[learned[i]];
          var nd = r ? r.nextReviewDate : today; // 老数据视为今日待复习
          if (nd <= today) out.push(hit.w);
        }
        return out;
      });
    },

    /* 各筛选口径下的今日待复习词数：{ total, nonCore, core, books: { 词书id: 数 } } */
    getDueCounts: function () {
      var user = App.storage.getLogin();
      if (!user) return Promise.resolve(null);
      return App.storage.getUser(user).then(function (u) {
        var recs = getRecords(u);
        var learned = (u && u.learnedWords) || [];
        var idx = buildWordIndex();
        var today = todayStr();
        var counts = { total: 0, nonCore: 0, core: 0, books: {} };
        for (var i = 0; i < learned.length; i++) {
          var hit = idx[learned[i]];
          if (!hit) continue;
          var r = recs[learned[i]];
          var nd = r ? r.nextReviewDate : today;
          if (nd > today) continue;
          counts.total++;
          if (hit.book.id === 'core') counts.core++; else counts.nonCore++;
          counts.books[hit.book.id] = (counts.books[hit.book.id] || 0) + 1;
        }
        return counts;
      });
    },

    /* 从今天起连续 days 天各自预计需要复习的单词数数组（默认 7 天）。
       第 0 天统计所有已到期（含逾期/老数据），之后每天统计 nextReviewDate 恰为当天的词。 */
    /* filter 可选：'core' / 'noncore' / 词书 id，未传则统计全部词书 */
    getUpcomingStats: function (days, filter) {
      if (typeof days !== 'number' || days <= 0) days = 7;
      var user = App.storage.getLogin();
      if (!user) return Promise.resolve([]);
      return App.storage.getUser(user).then(function (u) {
        var recs = getRecords(u);
        var learned = (u && u.learnedWords) || [];
        var idx = buildWordIndex();
        var today = todayStr();
        var out = [];
        for (var i = 0; i < days; i++) {
          var d = addDays(today, i);
          var count = 0;
          for (var j = 0; j < learned.length; j++) {
            var hit = idx[learned[j]];
            if (filter && (!hit || !matchFilter(hit.book, filter))) continue;
            var r = recs[learned[j]];
            var nd = r ? r.nextReviewDate : today;
            if (i === 0 ? nd <= today : nd === d) count++;
          }
          out.push(count);
        }
        return out;
      });
    },

    /* 所有已学单词的完整对象列表，供没有待复习词时做“提前巩固/自由抽查” */
    getAllLearnedWords: function (bookId, filter) {
      var user = App.storage.getLogin();
      if (!user) return Promise.resolve([]);
      return App.storage.getUser(user).then(function (u) {
        var learned = (u && u.learnedWords) || [];
        var idx = buildWordIndex();
        var out = [];
        for (var i = 0; i < learned.length; i++) {
          var hit = idx[learned[i]];
          if (!hit) continue;
          if (filter) { if (!matchFilter(hit.book, filter)) continue; }
          else if (bookId && hit.book.id !== bookId) continue;
          out.push(hit.w);
        }
        return out;
      });
    }
  };
})();

/* ===== js/speech.js ===== */
/* ===== speech.js：全站统一发音模块，挂载到 window.App.speech =====
   公共接口：App.speech.speak(text, rate)
   架构（在线音频优先 + 浏览器语音兜底）：
   1) 只用单个复用的 HTML5 Audio 播放有道 HTTPS 在线发音
      （国内直连免代理，单词/例句均可），type=2 为美音；
   2) 文本先经 cleanText 严格清洗：去 HTML 标签（<b>/<span>/<mark> 等）、
      HTML 实体、换行符、多余空格、中文字符（[\u4e00-\u9fa5] 及扩展区）
      与中文标点；弯引号/破折号/全角符号替换为标准英文半角符号；
   3) 清洗后超过 140 字符时，按句号/逗号/空格截断在 140 字符以内
      （有道 dictvoice 对过长文本会报错），再 encodeURIComponent；
   4) 每次触发在用户 click 事件内**同步**执行：
      audio.pause(); audio.currentTime = 0; audio.src = url;
      audio.play().catch(...)——play() 之前绝不 await 任何异步操作，
      不加 setTimeout，避免夸克/Safari 拦截非用户手势音频；
   5) 仅当 audio.onerror 或 play() Promise reject（如断网）时，
      降级到 window.speechSynthesis（try/catch + 'speechSynthesis' in window 判断）；
   6) 保留 250ms 连点防抖。
   约定：不使用 ES6 import/export，不使用 element.style。 */
(function () {
  window.App = window.App || {};

  var audio = new Audio();
  audio.preload = 'auto';

  var lastText = '';
  var lastTime = 0;
  var DEBOUNCE_MS = 250;
  var MAX_LEN = 140; // 有道 dictvoice 单条音频文本上限，超出按标点/空格截断

  /* ===== 全角/弯引号 → 标准英文半角符号 ===== */
  var SYMBOL_MAP = {
    '\u2018': "'", '\u2019': "'",   /* ' ' 弯单引号 */
    '\u201c': '"', '\u201d': '"',   /* “ ” 弯双引号 */
    '\u2013': '-', '\u2014': '-',   /* – — 破折号 */
    '\u2026': '...',                /* … 省略号 */
    '\u3002': '.', '\uFF01': '!', '\uFF1F': '?', '\uFF1B': ';',
    '\uFF0C': ',', '\uFF1A': ':', '\uFF08': '(', '\uFF09': ')',
    '\u300A': '"', '\u300B': '"', '\u3001': ',', '\u00B7': ' ',
    '\u3000': ' '                   /* 全角空格 */
  };

  /* ===== 文本清洗：去 HTML 标签 / 实体 / 换行 / 中文 / 全角符号，
     弯引号破折号等替换为标准半角，压缩多余空格 ===== */
  function cleanText(text) {
    var s = String(text == null ? '' : text);
    s = s.replace(/<[^>]*>/g, ' ');                 // HTML 标签（<b> <span> <mark> 等）
    s = s.replace(/&[a-zA-Z#0-9]+;/g, ' ');         // HTML 实体（&amp; &#39; 等）
    s = s.replace(/[\r\n\t]+/g, ' ');               // 换行/制表符
    s = s.replace(/[\u4e00-\u9fa5\u3400-\u4dbf\uf900-\ufaff]/g, ' '); // 中文字符
    var out = '';
    for (var i = 0; i < s.length; i++) {
      var c = s.charAt(i);
      if (SYMBOL_MAP.hasOwnProperty(c)) { out += SYMBOL_MAP[c]; continue; }
      if (c >= '\u3000' && c <= '\u303f') { out += ' '; continue; } // 其余中文标点
      if (c >= '\uff00' && c <= '\uffef') { out += ' '; continue; } // 其余全角符号
      out += c;
    }
    s = out;
    s = s.replace(/\s+/g, ' ').trim();              // 多余空格
    return s;
  }

  /* ===== 超长截断：优先在句末标点处切，其次逗号，再次空格，最后硬切 ===== */
  function truncate(text) {
    if (text.length <= MAX_LEN) return text;
    var i, c;
    for (i = MAX_LEN; i > 0; i--) {               // 从上限往前找句末标点
      c = text.charAt(i - 1);
      if (c === '.' || c === '!' || c === '?' || c === ';') return text.slice(0, i).trim();
    }
    for (i = MAX_LEN; i > 0; i--) {               // 退而求其次找逗号
      if (text.charAt(i - 1) === ',') return text.slice(0, i).trim();
    }
    for (i = MAX_LEN; i > 0; i--) {               // 再退一步找空格
      if (text.charAt(i - 1) === ' ') return text.slice(0, i).trim();
    }
    return text.slice(0, MAX_LEN).trim();         // 兜底硬切
  }

  /* ===== 兜底：浏览器 speechSynthesis（夸克可能无语音包） ===== */
  var synth = ('speechSynthesis' in window) ? window.speechSynthesis : null;
  var chosenVoice = null;
  var logged = false;

  function pickVoice() {
    var voices = (synth && synth.getVoices()) || [];
    var i, v;
    for (i = 0; i < voices.length; i++) {
      v = voices[i];
      if (v.localService === true && /^en(-|_)US/i.test(v.lang || '')) return v;
    }
    for (i = 0; i < voices.length; i++) {
      v = voices[i];
      if (v.localService === true && /^en(-|_)GB/i.test(v.lang || '')) return v;
    }
    for (i = 0; i < voices.length; i++) {
      v = voices[i];
      if (v.localService === true && /^en(-|_)/i.test(v.lang || '')) return v;
    }
    for (i = 0; i < voices.length; i++) {
      v = voices[i];
      if (/^en(-|_)US/i.test(v.lang || '')) return v;
    }
    for (i = 0; i < voices.length; i++) {
      v = voices[i];
      if (/^en(-|_)/i.test(v.lang || '')) return v;
    }
    return null;
  }

  function logVoice() {
    if (logged || !chosenVoice) return;
    logged = true;
    console.log('[speech] 兜底语音: ' + chosenVoice.name +
      ' | localService=' + chosenVoice.localService +
      ' | lang=' + chosenVoice.lang);
  }

  function initSynth() {
    if (!synth) return;
    chosenVoice = pickVoice();
    logVoice();
    synth.onvoiceschanged = function () {
      chosenVoice = pickVoice();
      logged = false;
      logVoice();
    };
  }

  /* 降级：浏览器语音合成（断网/音频加载失败时） */
  function speakFallback(text, rate) {
    if (!synth) return;
    try {
      if (synth.speaking || synth.pending) synth.cancel();
      var u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-US';
      u.rate = rate || 0.95;
      if (!chosenVoice) chosenVoice = pickVoice();
      if (chosenVoice) u.voice = chosenVoice;
      synth.speak(u);
    } catch (e) { /* 不支持则静默 */ }
  }

  /* 统一播放入口：清洗 → 截断 140 → 用户手势内同步 pause/src/play，
     在线音频优先，失败降级浏览器语音 */
  function speak(text, rate) {
    if (!text) return;
    var clean = cleanText(text);
    if (!clean) return;
    var now = Date.now();
    if (clean === lastText && now - lastTime < DEBOUNCE_MS) return; /* 连点防抖 */
    lastText = clean;
    lastTime = now;

    var chunk = truncate(clean);
    var url = 'https://dict.youdao.com/dictvoice?audio=' +
      encodeURIComponent(chunk) + '&type=2';

    try {
      /* 以下四步必须同步执行（在 click 事件内），play() 前不 await 任何异步 */
      audio.onerror = function () { audio.onerror = null; speakFallback(clean, rate); };
      audio.pause();
      audio.currentTime = 0;
      audio.src = url;
      var p = audio.play();
      if (p && typeof p.catch === 'function') {
        p.catch(function () { speakFallback(clean, rate); });
      }
    } catch (e) {
      speakFallback(clean, rate);
    }
  }

  App.speech = { speak: speak, cleanText: cleanText };
  initSynth();
})();

/* ===== js/search.js ===== */
/* ===== search.js：全局搜索框 + 通用单词详情小弹窗 =====
   依赖：js/words.js（App.words.findWord / App.words.searchWords），需在其后加载。
   公共接口：App.wordModal.open(wordOrObj)
     - wordOrObj 可为单词字符串或单词对象（含 word 字段）；
     - 词库未收录时仍弹出卡片，显示发音按钮与“当前词库未收录”提示。
   约定：不使用 ES6 import/export，不使用 element.style 内联样式（样式见 css/base.css 末尾）。 */
(function () {
  window.App = window.App || {};

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /* ---------- 发音：统一走 js/speech.js 的 App.speech ---------- */
  function speak(text) { App.speech.speak(text); }

  /* ---------- 顶部全局搜索框 ---------- */
  var lastItems = [];

  function renderDropdown(items) {
    lastItems = items;
    var dd = document.getElementById('gs-dropdown');
    if (!dd) return;
    if (!items.length) {
      dd.innerHTML = '';
      dd.hidden = true;
      return;
    }
    var html = '';
    for (var i = 0; i < items.length; i++) {
      var w = items[i];
      html += '<div class="gs-item" data-idx="' + i + '">' +
        '<span class="gs-word">' + esc(w.word) + '</span>' +
        '<span class="gs-phonetic">' + esc(w.phonetic || '') + '</span>' +
        '<span class="gs-meaning">' + esc(w.meaning || '') + '</span>' +
        '<span class="gs-book">' + esc(w.bookName || '') + '</span>' +
        '</div>';
    }
    dd.innerHTML = html;
    dd.hidden = false;
  }

  function buildSearchBar() {
    var main = document.getElementById('main-content');
    if (!main || !main.parentNode || document.getElementById('global-search')) return;
    var bar = document.createElement('div');
    bar.className = 'global-search';
    bar.id = 'global-search';
    bar.innerHTML =
      '<input type="text" class="gs-input" id="gs-input" placeholder="全局搜索单词（英文 / 中文）" autocomplete="off">' +
      '<div class="gs-dropdown" id="gs-dropdown" hidden></div>';
    main.parentNode.insertBefore(bar, main);

    var input = document.getElementById('gs-input');
    var timer = null;
    var composing = false; // 中文输入法组合输入中，选完字前不触发搜索

    function doSearch() {
      if (timer) clearTimeout(timer);
      timer = setTimeout(function () {
        renderDropdown(App.words.searchWords(input.value, 12));
      }, 120);
    }

    input.addEventListener('input', function () {
      if (composing) return; // 拼音未上屏，等 compositionend 再搜
      doSearch();
    });
    input.addEventListener('compositionstart', function () {
      composing = true;
      if (timer) clearTimeout(timer);
    });
    input.addEventListener('compositionend', function () {
      composing = false;
      doSearch(); // 选完字后再触发搜索
    });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { renderDropdown([]); return; }
      if (e.key === 'Enter' && !composing && lastItems.length) {
        App.wordModal.open(lastItems[0]); // 回车直接打开第一条
      }
    });
    document.getElementById('gs-dropdown').addEventListener('click', function (e) {
      var item = e.target.closest ? e.target.closest('.gs-item') : null;
      if (!item) return;
      var w = lastItems[Number(item.getAttribute('data-idx'))];
      if (w) App.wordModal.open(w);
    });
    document.addEventListener('click', function (e) {
      if (!bar.contains(e.target)) renderDropdown([]);
    });
  }

  /* ---------- 可点击查义的英文例句 ----------
     把句子拆成「纯英文单词 / 其他字符」，仅单词包成 .sentence-word；
     点击时捕获阶段拦截并阻止冒泡（避免误触发整句朗读），弹出该词详情。 */
  function renderClickableSentence(sentence) {
    return esc(sentence).replace(/[A-Za-z]+(?:['’-][A-Za-z]+)*/g, function (m) {
      return '<span class="sentence-word" data-word="' + esc(m) + '">' + m + '</span>';
    });
  }

  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var sw = t.closest('.sentence-word');
    if (!sw) return;
    e.stopPropagation();
    e.preventDefault();
    open(sw.getAttribute('data-word') || sw.textContent);
  }, true);

  /* ---------- 通用单词详情小弹窗 ---------- */
  var overlay = null;
  var currentTags = []; // 当前卡片里可点击切换的标签对象
  var currentWord = ''; // 当前弹窗对应的单词，供「加入复习」按钮使用

  function ensureOverlay() {
    if (overlay) return overlay;
    overlay = document.createElement('div');
    overlay.className = 'wm-overlay';
    overlay.id = 'word-modal-overlay';
    overlay.hidden = true;
    overlay.innerHTML = '<div class="wm-card" id="word-modal-card"></div>';
    document.body.appendChild(overlay);

    overlay.addEventListener('click', function (e) {
      if (e.target === overlay) { close(); return; }
      var t = e.target;
      var btn = t.closest ? t.closest('button, .wm-tag') : null;
      if (!btn) return;
      if (btn.classList.contains('wm-close')) { close(); return; }
      if (btn.classList.contains('wm-speak')) { speak(btn.getAttribute('data-speak') || ''); return; }
      if (btn.classList.contains('wm-tag')) {
        var tag = currentTags[Number(btn.getAttribute('data-tag-idx'))];
        if (tag) open(tag); // 切换查看同根词 / 反义词详情
      }
      if (btn.classList.contains('wm-srs-btn')) { handleSrsBtn(btn); return; }
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && overlay && !overlay.hidden) close();
    });
    return overlay;
  }

  function close() {
    if (overlay) overlay.hidden = true;
  }

  /* 「加入复习」按钮点击：未登录去登录弹窗；未加入则调 App.srs.addToReview 并切换为已完成态 */
  function handleSrsBtn(btn) {
    var st = btn.getAttribute('data-state');
    if (st === 'login') {
      if (App.authModal && App.authModal.open) App.authModal.open('login');
      return;
    }
    if (st === 'add' && currentWord && App.srs && App.srs.addToReview) {
      btn.disabled = true;
      App.srs.addToReview(currentWord).then(function () {
        btn.textContent = '✓ 已在复习中';
        btn.setAttribute('data-state', 'done');
      });
    }
  }

  /* 按登录状态与 SRS 记录初始化「加入复习」按钮 */
  function initSrsBtn(w) {
    var btn = document.getElementById('wm-srs-btn');
    if (!btn) return;
    if (!App.storage.getLogin()) {
      btn.textContent = '登录后可加入复习';
      btn.setAttribute('data-state', 'login');
      return;
    }
    if (App.srs && App.srs.isInSrs) {
      App.srs.isInSrs(w).then(function (inSrs) {
        if (!document.body.contains(btn)) return; // 弹窗已重新渲染则跳过
        if (inSrs) {
          btn.textContent = '✓ 已在复习中';
          btn.setAttribute('data-state', 'done');
          btn.disabled = true;
        } else {
          btn.textContent = '＋ 加入复习';
          btn.setAttribute('data-state', 'add');
        }
      });
    }
  }

  function tagHtml(list, cls, label) {
    var html = '<div class="wm-tags"><span class="ant-label">' + label + '</span>';
    for (var i = 0; i < list.length; i++) {
      var t = list[i];
      if (!t || !t.word) continue;
      currentTags.push(t);
      html += '<button type="button" class="wm-tag ' + cls + '" data-tag-idx="' + (currentTags.length - 1) + '">' +
        esc(t.word) + '</button>';
    }
    return html + '</div>';
  }

  /* 公共接口：传入单词字符串或单词对象即弹出详情小卡片 */
  function open(wordOrObj) {
    var obj = null;
    if (typeof wordOrObj === 'string') {
      obj = (App.words && App.words.findWord) ? App.words.findWord(wordOrObj) : null;
    } else if (wordOrObj && wordOrObj.word) {
      obj = wordOrObj;
    }
    var w = obj ? obj.word : String(wordOrObj || '').trim();
    if (!w) return;

    /* 进入词汇详情时自动发音一次：open() 均由点击事件直接调用，
       此处同步 play() 在用户手势链路内，不被夸克/iOS Safari 拦截 */
    if (App.speech) App.speech.speak(w);

    currentTags = [];
    currentWord = w;
    var html = '<div class="wm-head"><span class="wm-word">' + esc(w) + '</span>' +
      '<button type="button" class="wm-close" aria-label="关闭">×</button></div>';
    html += '<div class="wm-sub">';
    if (obj && obj.phonetic) html += '<span class="wm-phonetic">' + esc(obj.phonetic) + '</span>';
    html += '<button type="button" class="wm-speak" data-speak="' + esc(w) + '">🔊 发音</button></div>';

    if (obj) {
      if (obj.meaning) html += '<div class="wm-meaning">' + esc(obj.meaning) + '</div>';
      if (obj.sentence) {
        html += '<div class="wm-sentence"><span class="wm-sentence-en">' + renderClickableSentence(obj.sentence) + '</span>' +
          '<button type="button" class="wm-speak wm-speak-sentence" data-speak="' + esc(obj.sentence) + '">🔊 朗读例句</button>';
        if (obj.sentenceCn) html += '<span class="wm-sentence-cn">' + esc(obj.sentenceCn) + '</span>';
        html += '</div>';
      }
      if (obj.related && obj.related.length) html += tagHtml(obj.related, '', '同根词：');
      if (obj.antonyms && obj.antonyms.length) html += tagHtml(obj.antonyms, 'ant', '反义词：');
    } else {
      html += '<div class="wm-missing">当前词库未收录该单词</div>';
    }

    /* 底部操作区：加入复习 / 已在复习中（具体文案由 initSrsBtn 按登录态异步设定） */
    html += '<div class="wm-actions"><button type="button" class="wm-srs-btn" id="wm-srs-btn" data-state="loading">…</button></div>';

    var ov = ensureOverlay();
    document.getElementById('word-modal-card').innerHTML = html;
    ov.hidden = false;
    initSrsBtn(w);
    /* 打开详情时自动发音一次：open() 均在 click/keydown 事件链路内被调用，
       此处同步 play() 不被夸克/iOS Safari 拦截，不加 setTimeout */
    speak(w);
  }

  App.wordModal = { open: open, close: close, renderClickableSentence: renderClickableSentence };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', buildSearchBar);
  } else {
    buildSearchBar();
  }
})();

/* ===== js/translate.js ===== */
/* ===== translate.js：整句翻译（MyMemory 免费接口，零配置开箱即用） =====
   公共接口：
     App.translate.translate(text) -> Promise<{ ok, text?, dir?, message? }>
       自动判断方向：含中文字符 -> zh-CN|en，否则 en|zh-CN；
       内存级 Map 缓存，相同句子不重复请求；8 秒超时；失败返回中文提示不抛错。
     App.translate.shouldOfferTranslate(query, localResults) -> boolean
       含空格（英文短语/句子）、或中文字符 >= 4 个、或本地词库结果为 0 时为 true。
   约定：不使用 ES6 import/export，不使用 element.style 内联样式。 */
(function () {
  window.App = window.App || {};

  var TIMEOUT_MS = 8000;
  var cache = new Map(); // 句子原文 -> Promise 结果（内存级缓存）

  function hasChinese(text) {
    return /[\u4e00-\u9fff]/.test(text);
  }

  function translate(text) {
    var q = String(text == null ? '' : text).trim();
    if (!q) {
      return Promise.resolve({ ok: false, message: '请先输入要翻译的内容。' });
    }
    if (cache.has(q)) return cache.get(q); // 命中缓存，不发网络请求

    var dir = hasChinese(q) ? 'zh-CN|en' : 'en|zh-CN';
    var url = 'https://api.mymemory.translated.net/get?q=' +
      encodeURIComponent(q) + '&langpair=' + dir;

    var promise = new Promise(function (resolve) {
      var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
      var timer = setTimeout(function () {
        if (ctrl) ctrl.abort();
      }, TIMEOUT_MS);

      fetch(url, ctrl ? { signal: ctrl.signal } : undefined)
        .then(function (r) { return r.json(); })
        .then(function (data) {
          clearTimeout(timer);
          var out = data && data.responseData && data.responseData.translatedText;
          if (out && String(out).trim()) {
            resolve({ ok: true, text: String(out).trim(), dir: dir });
          } else {
            // 额度用尽 / 接口返回异常时的友好提示
            resolve({ ok: false, message: '翻译服务暂时不可用（可能额度已用尽），请稍后再试。' });
          }
        })
        ['catch'](function (err) {
          clearTimeout(timer);
          if (err && err.name === 'AbortError') {
            resolve({ ok: false, message: '翻译超时了，请检查网络后重试。' });
          } else {
            resolve({ ok: false, message: '网络连接失败，请检查网络后重试。' });
          }
        });
    });

    cache.set(q, promise);
    return promise;
  }

  function shouldOfferTranslate(query, localResults) {
    var q = String(query == null ? '' : query).trim();
    if (!q) return false;
    if (/\s/.test(q)) return true; // 英文短语 / 句子
    var cn = q.match(/[\u4e00-\u9fff]/g);
    if (cn && cn.length >= 4) return true; // 中文句子
    if (!localResults || !localResults.length) return true; // 本地词库无结果
    return false;
  }

  App.translate = { translate: translate, shouldOfferTranslate: shouldOfferTranslate };
})();

/* ===== js/portal.js ===== */
/* ===== portal.js：极简门户首页（居中搜索 + 浮动气泡入口） =====
   依赖：js/words.js（App.words.searchWords）、js/search.js（App.wordModal.open）、
         js/srs.js（App.srs.getDueWords）、js/app.js（App.pages）。
   扩展方式：往 PORTAL_BUBBLES 数组加一行即可新增气泡入口。
   约定：不使用 ES6 import/export，不使用 element.style 内联样式（样式见 css/portal.css）。 */
(function () {
  window.App = window.App || {};

  /* 气泡入口配置：id 对应 App.pages 注册表中的页面 id */
  var PORTAL_BUBBLES = [
    { id: 'review', title: 'Review', subtitle: '复习 · 遗忘曲线', theme: 'mint', showDueBadge: true },
    { id: 'study', title: 'Study', subtitle: '背单词 · 6档词库', theme: 'sky' },
    { id: 'progress', title: 'Progress', subtitle: '进度 · 打卡对比', theme: 'lavender' },
    { id: 'games', title: 'Games', subtitle: '英语小游戏', theme: 'gold' }
  ];

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /* ---------- 右上角「当前用户」毛玻璃小胶囊 ---------- */
  function renderUser() {
    var el = document.getElementById('portal-user');
    if (!el) return;
    var name = '';
    try { name = App.storage.getCurrentUserName(); } catch (e) { name = ''; }
    el.textContent = name || '点击登录'; /* 显示昵称，绝不显示底层 id */
    el.addEventListener('click', function () {
      if (App.authModal) { App.authModal.open(); return; } // 打开登录/注册小弹窗
      App.pages.go('progress'); // 兜底：auth-modal 未加载时退回进度对比页
    });
  }

  /* ---------- 中央搜索框：实时下拉候选 ---------- */
  var lastItems = [];

  function renderDropdown(items, hint) {
    lastItems = items;
    var dd = document.getElementById('portal-dropdown');
    if (!dd) return;
    if (!items.length && !hint) { dd.innerHTML = ''; dd.hidden = true; return; }
    var html = '';
    for (var i = 0; i < items.length; i++) {
      var w = items[i];
      html += '<div class="portal-dd-item" data-idx="' + i + '">' +
        '<span class="portal-dd-word">' + esc(w.word) + '</span>' +
        '<span class="portal-dd-phonetic">' + esc(w.phonetic || '') + '</span>' +
        '<span class="portal-dd-meaning">' + esc(w.meaning || '') + '</span>' +
        '</div>';
    }
    if (hint) {
      html += '<div class="portal-dd-translate" role="button">🌐 按回车或点击翻译整句：「' + esc(hint) + '」</div>';
    }
    dd.innerHTML = html;
    dd.hidden = false;
  }

  /* ---------- 毛玻璃整句翻译卡片 ---------- */
  var translateReqId = 0; // 请求序号：丢弃过期响应，避免旧结果覆盖新输入

  function hideTranslateCard() {
    var card = document.getElementById('portal-translate-card');
    if (card) { card.hidden = true; card.innerHTML = ''; }
  }

  function translateCardShell() {
    return '<div class="ptc-head"><span class="ptc-title">🌐 整句翻译</span>' +
      '<button type="button" class="ptc-close" aria-label="关闭">×</button></div>';
  }

  function speakBtn(text, label) {
    return '<button type="button" class="ptc-speak" data-speak="' + esc(text) + '">🔊 ' + label + '</button>';
  }

  function triggerTranslate(rawQuery) {
    var q = String(rawQuery == null ? '' : rawQuery).trim();
    var card = document.getElementById('portal-translate-card');
    if (!card || !q || !App.translate) return;
    var myId = ++translateReqId;
    card.innerHTML = translateCardShell() +
      '<div class="ptc-body"><span class="ptc-loading"></span>正在翻译…</div>';
    card.hidden = false;
    App.translate.translate(q).then(function (res) {
      if (myId !== translateReqId) return; // 已有更新的请求，丢弃本次结果
      if (!res.ok) {
        card.innerHTML = translateCardShell() +
          '<div class="ptc-body ptc-error">' + esc(res.message || '翻译失败，请稍后再试。') + '</div>';
        return;
      }
      var en = res.dir === 'zh-CN|en' ? res.text : q; // 英文一侧
      var other = res.dir === 'zh-CN|en' ? q : res.text;
      var html = translateCardShell();
      html += '<div class="ptc-body">';
      html += '<div class="ptc-row"><span class="ptc-label">译文</span>' +
        '<span class="ptc-text">' + App.wordModal.renderClickableSentence(en) + '</span>' +
        speakBtn(en, '朗读') + '</div>';
      html += '<div class="ptc-row"><span class="ptc-label">原文</span>' +
        '<span class="ptc-text">' + App.wordModal.renderClickableSentence(other) + '</span>' +
        speakBtn(other, '朗读') + '</div>';
      html += '</div>';
      card.innerHTML = html;
    });
  }

  function bindSearch() {
    var input = document.getElementById('portal-search-input');
    var dd = document.getElementById('portal-dropdown');
    if (!input || !dd) return;
    var timer = null;
    var composing = false; // 中文输入法组合输入中，选完字前不触发搜索

    function doSearch() {
      if (timer) clearTimeout(timer);
      timer = setTimeout(function () {
        var items = [];
        try {
          if (App.words && App.words.searchWords) items = App.words.searchWords(input.value, 8) || [];
        } catch (e) { items = []; } // 词库未就绪时不阻断搜索框
        var hint = '';
        if (App.translate && App.translate.shouldOfferTranslate(input.value, items)) {
          hint = input.value.trim(); // 打字时只查本地词库，仅在底部追加翻译提示项
        }
        renderDropdown(items, hint);
      }, 120);
    }

    input.addEventListener('input', function () {
      if (composing) return;
      hideTranslateCard(); // 重新输入即收起上一张翻译卡片
      doSearch();
    });
    input.addEventListener('compositionstart', function () {
      composing = true;
      if (timer) clearTimeout(timer);
    });
    input.addEventListener('compositionend', function () {
      composing = false;
      doSearch();
    });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { renderDropdown([]); return; }
      if (e.key !== 'Enter' || composing) return;
      var q = input.value.trim();
      var isSentence = /\s/.test(q); // 含空格视为句子/短语，不走单词详情
      if (!isSentence && lastItems.length) {
        App.wordModal.open(lastItems[0]); // 查单词：回车直接打开第一个匹配词（原体验不变）
        return;
      }
      if (App.translate && App.translate.shouldOfferTranslate(q, lastItems)) {
        triggerTranslate(q);
      }
    });
    dd.addEventListener('click', function (e) {
      var hintItem = e.target.closest ? e.target.closest('.portal-dd-translate') : null;
      if (hintItem) { triggerTranslate(input.value); return; }
      var item = e.target.closest ? e.target.closest('.portal-dd-item') : null;
      if (!item) return;
      var w = lastItems[Number(item.getAttribute('data-idx'))];
      if (w) App.wordModal.open(w);
    });
    document.addEventListener('click', function (e) {
      var box = document.getElementById('portal-search');
      if (box && !box.contains(e.target)) renderDropdown([]); // 点击空白处收起
    });

    /* 翻译卡片：关闭按钮 + 朗读按钮（事件委托） */
    var card = document.getElementById('portal-translate-card');
    if (card) {
      card.addEventListener('click', function (e) {
        var t = e.target;
        if (!t || !t.closest) return;
        if (t.closest('.ptc-close')) { hideTranslateCard(); return; }
        var sp = t.closest('.ptc-speak');
        if (sp) App.speech.speak(sp.getAttribute('data-speak') || '');
      });
    }
  }

  /* ---------- 浮动气泡按钮群 ---------- */
  function renderBubbles() {
    var box = document.getElementById('portal-bubbles');
    if (!box) return;
    var html = '';
    PORTAL_BUBBLES.forEach(function (b, i) {
      html += '<button type="button" class="portal-bubble theme-' + b.theme + '" data-idx="' + i + '">' +
        '<span class="pb-title">' + esc(b.title) + '</span>' +
        '<span class="pb-sub">' + esc(b.subtitle) + '</span>' +
        (b.showDueBadge ? '<span class="pb-badge" hidden></span>' : '') +
        '</button>';
    });
    box.innerHTML = html;

    box.addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('.portal-bubble') : null;
      if (!btn) return;
      var item = PORTAL_BUBBLES[Number(btn.getAttribute('data-idx'))];
      if (item) App.pages.go(item.id);
    });

    /* 已登录时异步取今日待复习数，> 0 才显示角标 */
    var user = null;
    try { user = App.storage.getLogin(); } catch (e) { user = null; }
    if (user && App.srs && App.srs.getDueWords) {
      var seq = App._renderSeq; /* 竞态快照：回调操作 DOM 前必须比对 */
      try {
        App.srs.getDueWords().then(function (list) {
          if (seq !== App._renderSeq) return; /* 页面已切走/重渲，丢弃本次结果 */
          if (!list || !list.length) return;
          PORTAL_BUBBLES.forEach(function (b, i) {
            if (!b.showDueBadge) return;
            var badge = box.querySelector('.portal-bubble[data-idx="' + i + '"] .pb-badge');
            if (!badge) return;
            badge.textContent = list.length;
            badge.hidden = false;
          });
        })['catch'](function () { /* 复习数读取失败不影响主页渲染 */ });
      } catch (e) { /* 同步抛错也不阻断渲染 */ }
    }
  }

  /* ---------- 页面渲染 ---------- */
  function render(main) {
    main.innerHTML =
      '<div class="portal-wrap">' +
        '<button type="button" class="portal-user" id="portal-user"></button>' +
        '<div class="portal-center">' +
          '<div class="portal-title">Better Every Day</div>' +
          '<div class="portal-subtitle">每天进步一点点</div>' +
          '<div class="portal-search" id="portal-search">' +
            '<input type="text" class="portal-search-input" id="portal-search-input" ' +
              'placeholder="搜索英文或中文释义..." autocomplete="off">' +
            '<div class="portal-dropdown" id="portal-dropdown" hidden></div>' +
          '</div>' +
          '<div class="portal-translate-card" id="portal-translate-card" hidden></div>' +
          '<div class="portal-bubbles" id="portal-bubbles"></div>' +
        '</div>' +
      '</div>';
    renderUser();
    bindSearch();
    renderBubbles();
  }

  App.pages.register({ id: 'portal', title: '主页', icon: '🏠', render: render });
})();

/* ===== js/review.js ===== */
/* ===== review.js：Anki 式间隔重复复习页，挂载到 window.App.review =====
   依赖：js/srs.js（App.srs）、js/search.js（App.wordModal）、js/words.js（App.words）。
   流程：今日待复习队列 -> 正面（单词/音标/词书/发音）-> 空格或按钮翻面 ->
   背面（释义/可点例句/同根反义词/4 档评分 + 间隔预览）->「忘了」塞回队尾重背。
   约定：不使用 ES6 import/export，不使用 element.style 内联样式（样式见 css/base.css 末尾）。 */
(function () {
  window.App = window.App || {};

  var MASTERED_INTERVAL = 21; // interval >= 21 天视为已掌握
  var RANDOM_PICK = 20;       // 提前抽查抽词数

  /* 会话状态：filter 词书筛选（默认 'noncore' 常规复习不含核心；'core' 仅核心；否则为词书 id）；
     queue 本轮队列；pos 当前下标；revealed 是否翻面；rated 本轮已评；
     mode 口语模式：'en2cn' 看英想中（默认）/ 'cn2en' 看中想英（口语），存 localStorage 记忆 */
  var MODE_KEY = 'rvMode';
  function savedMode() {
    try { return localStorage.getItem(MODE_KEY) === 'cn2en' ? 'cn2en' : 'en2cn'; } catch (e) { return 'en2cn'; }
  }
  var state = { filter: 'noncore', queue: [], pos: 0, revealed: false, rated: 0, started: false, recs: {}, mode: savedMode() };

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /* 发音：统一走 js/speech.js 的 App.speech（本地离线语音优先 + 防抖） */
  function speak(text) { App.speech.speak(text); }

  /* 单词 -> 所属词书对象 索引 */
  function bookIndex() {
    var idx = {};
    var books = App.words.getBooks();
    for (var i = 0; i < books.length; i++) {
      var ws = books[i].words || [];
      for (var j = 0; j < ws.length; j++) {
        if (ws[j] && ws[j].word) idx[ws[j].word] = books[i];
      }
    }
    return idx;
  }

  /* 已掌握词数（interval >= MASTERED_INTERVAL），按当前筛选口径统计 */
  function countMastered(filter) {
    var user = App.storage.getLogin();
    if (!user) return Promise.resolve(0);
    return App.storage.getUser(user).then(function (u) {
      var recs = (u && u.srs) || {};
      var learned = (u && u.learnedWords) || [];
      var idx = bookIndex();
      var n = 0;
      for (var i = 0; i < learned.length; i++) {
        var r = recs[learned[i]];
        if (!r || (r.interval || 0) < MASTERED_INTERVAL) continue;
        if (filter && filter !== 'all') {
          var b = idx[learned[i]];
          if (!b) continue;
          if (filter === 'core' && b.id !== 'core') continue;
          if (filter === 'noncore' && b.id === 'core') continue;
          if (filter !== 'core' && filter !== 'noncore' && b.id !== filter) continue;
        }
        n++;
      }
      return n;
    });
  }

  /* 当前用户 SRS 档案快照，供评分按钮的间隔预览使用 */
  function loadRecords() {
    var user = App.storage.getLogin();
    if (!user) return Promise.resolve({});
    return App.storage.getUser(user).then(function (u) { return (u && u.srs) || {}; });
  }

  function dayLabel(i) {
    if (i === 0) return '今天';
    if (i === 1) return '明天';
    var d = new Date();
    d.setDate(d.getDate() + i);
    return (d.getMonth() + 1) + '/' + d.getDate();
  }

  /* 未来 7 天复习预告柱状图：高度用预设档位类 srs-bar-0 ~ srs-bar-10，不用内联样式 */
  function renderChart(stats) {
    var max = 1;
    for (var i = 0; i < stats.length; i++) if (stats[i] > max) max = stats[i];
    var html = '<div class="rv-chart">';
    for (var j = 0; j < stats.length; j++) {
      var level = stats[j] === 0 ? 0 : Math.max(1, Math.ceil(stats[j] / max * 10));
      html += '<div class="rv-chart-col">' +
        '<span class="rv-chart-n">' + stats[j] + '</span>' +
        '<div class="srs-bar srs-bar-' + level + '"></div>' +
        '<span class="rv-chart-d">' + dayLabel(j) + '</span>' +
        '</div>';
    }
    return html + '</div>';
  }

  /* 顶部筛选标签行：默认「常规复习（不含核心）」，紧挨独立的「核心高频（基础）」，
     后面保留各单本词书标签，各自带待复习词数角标 */
  function filterTabs() {
    var books = App.words.getBooks();
    var html = '<div class="rv-filters" id="rv-filters">' +
      '<button type="button" class="rv-filter-tab' + (state.filter === 'noncore' ? ' active' : '') + '" data-filter="noncore">常规复习（不含核心）<span class="rv-filter-n" data-cnt="noncore">–</span></button>' +
      '<button type="button" class="rv-filter-tab' + (state.filter === 'core' ? ' active' : '') + '" data-filter="core">核心高频（基础）<span class="rv-filter-n" data-cnt="core">–</span></button>';
    for (var i = 0; i < books.length; i++) {
      html += '<button type="button" class="rv-filter-tab' + (state.filter === books[i].id ? ' active' : '') + '" data-filter="' + esc(books[i].id) + '">' +
        esc(books[i].name) + '<span class="rv-filter-n" data-cnt="book:' + esc(books[i].id) + '">–</span></button>';
    }
    return html + '</div>';
  }

  /* ---------- 闪卡渲染 ---------- */
  function renderCard() {
    var box = document.getElementById('rv-card-box');
    if (!box) return;
    if (state.pos >= state.queue.length) { showDone(); return; }
    var w = state.queue[state.pos];
    var book = bookIndex()[w.word];
    var preview = App.srs.previewIntervals(state.recs[w.word], !!(book && book.id === 'core'));

    var cn2en = state.mode === 'cn2en';
    var html = '<div class="rv-progress">第 ' + (state.pos + 1) + ' / ' + state.queue.length + ' 张</div>';
    html += '<div class="rv-card">';
    html += '<div class="rv-front">';
    if (cn2en && !state.revealed) {
      /* 口语模式正面：只给中文释义 + 词书标签，隐藏英文/音标/发音 */
      if (w.meaning) html += '<div class="rv-meaning rv-front-meaning">' + esc(w.meaning) + '</div>';
      if (book) html += '<span class="rv-book-tag">' + esc(book.name) + '</span>';
      html += '<div class="rv-hint">先自己开口说出英文，再按空格或点击显示答案</div>';
      html += '<div class="rv-actions">';
      html += '<button type="button" class="btn btn-primary" data-act="reveal">显示答案（空格）</button>';
      html += '</div></div>';
    } else {
      html += '<div class="rv-word">' + esc(w.word) + '</div>';
      if (w.phonetic) html += '<div class="rv-phonetic">' + esc(w.phonetic) + '</div>';
      if (book) html += '<span class="rv-book-tag">' + esc(book.name) + '</span>';
      html += '<div class="rv-actions">';
      html += '<button type="button" class="btn btn-ghost" data-act="speak-word">🔊 发音</button>';
      if (!state.revealed) {
        html += '<button type="button" class="btn btn-primary" data-act="reveal">显示答案（空格）</button>';
      }
      html += '</div></div>';
    }

    if (state.revealed) {
      html += '<div class="rv-back">';
      if (cn2en) {
        /* 口语模式背面：高亮英文 + 音标 + 发音按钮 */
        html += '<div class="rv-word rv-word-hl">' + esc(w.word) + '</div>';
        if (w.phonetic) html += '<div class="rv-phonetic">' + esc(w.phonetic) + '</div>';
        html += '<div class="rv-actions"><button type="button" class="btn btn-ghost" data-act="speak-word">🔊 发音</button></div>';
      }
      if (w.meaning && !cn2en) html += '<div class="rv-meaning">' + esc(w.meaning) + '</div>';
      if (w.sentence) {
        html += '<div class="rv-sentence"><span class="rv-sentence-en">' +
          App.wordModal.renderClickableSentence(w.sentence) + '</span>' +
          '<button type="button" class="btn btn-ghost rv-speak-sentence" data-act="speak-sentence">🔊 朗读例句</button>';
        if (w.sentenceCn) html += '<span class="rv-sentence-cn">' + esc(w.sentenceCn) + '</span>';
        html += '</div>';
      }
      if (w.related && w.related.length) html += tagRow(w.related, '同根词');
      if (w.antonyms && w.antonyms.length) html += tagRow(w.antonyms, '反义词');
      html += '<div class="rv-rates">';
      html += rateBtn('again', '忘了', preview.again);
      html += rateBtn('hard', '模糊', preview.hard);
      html += rateBtn('good', '认识', preview.good);
      html += rateBtn('easy', '秒懂', preview.easy);
      html += '</div><div class="rv-keys">快捷键：1 忘了 / 2 模糊 / 3 认识 / 4 秒懂</div>';
      html += '</div>';
    }
    html += '</div>';
    box.innerHTML = html;
  }

  function tagRow(list, label) {
    var html = '<div class="rv-tags"><span class="rv-tags-label">' + label + '：</span>';
    for (var i = 0; i < list.length; i++) {
      if (!list[i] || !list[i].word) continue;
      html += '<button type="button" class="rv-tag" data-word="' + esc(list[i].word) + '">' + esc(list[i].word) + '</button>';
    }
    return html + '</div>';
  }

  function rateBtn(rating, label, hint) {
    return '<button type="button" class="rv-rate rv-rate-' + rating + '" data-rating="' + rating + '">' +
      '<span class="rv-rate-label">' + label + '</span>' +
      '<span class="rv-rate-hint">' + esc(hint) + '</span></button>';
  }

  function reveal() {
    if (state.revealed || state.pos >= state.queue.length) return;
    state.revealed = true;
    renderCard();
    /* 口语模式翻面时自动朗读一次该词 */
    if (state.mode === 'cn2en') {
      var w = state.queue[state.pos];
      if (w) speak(w.word);
    }
  }

  /* 切换口语模式：记忆选择，若正在复习则立刻按新模式重渲染当前卡（重置回正面） */
  function setMode(m) {
    if (m !== 'en2cn' && m !== 'cn2en') return;
    state.mode = m;
    try { localStorage.setItem(MODE_KEY, m); } catch (e) { /* 忽略存储失败 */ }
    var btns = document.querySelectorAll('.rv-mode-btn');
    for (var i = 0; i < btns.length; i++) {
      var on = btns[i].getAttribute('data-mode') === m;
      if (on) btns[i].classList.add('active'); else btns[i].classList.remove('active');
    }
    state.revealed = false;
    if (state.started && state.pos < state.queue.length) renderCard();
  }

  function rate(rating) {
    if (!state.revealed || state.pos >= state.queue.length) return;
    var w = state.queue[state.pos];
    /* 切到下一词时自动发音一次：在评分按钮的 click 链路内同步调用，
       不等 rateWord 的 Promise，避免脱离用户手势被拦截 */
    var nextW = state.queue[state.pos + 1];
    if (nextW) speak(nextW.word);
    App.srs.rateWord(w.word, rating).then(function (res) {
      state.rated++;
      if (res && res.requeue) state.queue.push(w); // 「忘了」塞回队尾，直到本轮不再忘
      state.pos++;
      state.revealed = false;
      var rated = document.getElementById('rv-rated');
      if (rated) rated.textContent = state.rated;
      renderCard();
      App.pages.refreshBadges();
    });
  }

  /* 本轮完成 / 零待复习时的完成面板 */
  function showDone(tomorrowCount) {
    var box = document.getElementById('rv-card-box');
    if (!box) return;
    var html = '<div class="rv-done">';
    if (state.started && state.rated > 0) {
      html += '<div class="rv-done-title">🎉 本轮复习完成！</div>';
      html += '<div class="rv-done-sub">本轮共评 ' + state.rated + ' 次，继续保持。</div>';
    } else {
      html += '<div class="rv-done-title">✅ 今日没有待复习的单词</div>';
      if (typeof tomorrowCount === 'number') {
        html += '<div class="rv-done-sub">明天预计需要复习 ' + tomorrowCount + ' 个词。</div>';
      }
    }
    html += '<button type="button" class="btn btn-primary" data-act="random">提前复习 / 随机抽查已学词（抽 ' + RANDOM_PICK + ' 个）</button>';
    html += '</div>';
    box.innerHTML = html;
  }

  function startRandom() {
    var seq = App._renderSeq; /* 竞态快照：异步回调操作 DOM 前必须比对 */
    App.srs.getAllLearnedWords(null, state.filter).then(function (all) {
      if (seq !== App._renderSeq) return; /* 页面已切走/重渲，丢弃本次结果 */
      if (!all.length) { showDone(); return; }
      var pool = all.slice();
      for (var i = pool.length - 1; i > 0; i--) {
        var j = Math.floor(Math.random() * (i + 1));
        var t = pool[i]; pool[i] = pool[j]; pool[j] = t;
      }
      state.queue = pool.slice(0, RANDOM_PICK);
      state.pos = 0;
      state.rated = 0;
      state.revealed = false;
      state.started = true;
      var rated = document.getElementById('rv-rated');
      if (rated) rated.textContent = '0';
      renderCard();
      /* 随机抽查开场自动读第一个词（队列需异步取词，此处为尽力而为） */
      var fw = state.queue[0];
      if (fw) speak(fw.word);
    });
  }

  /* ---------- 页面主体 ---------- */
  function render(main) {
    state = { filter: 'noncore', queue: [], pos: 0, revealed: false, rated: 0, started: false, recs: {}, mode: savedMode() };

    if (!App.storage.getLogin()) {
      main.innerHTML = '<section class="rv-page"><div class="rv-done">' +
        '<div class="rv-done-title">👋 还未登录</div>' +
        '<div class="rv-done-sub">复习进度按账号保存，请先去首页登录再开始复习。</div>' +
        '<button type="button" class="btn btn-primary" data-act="go-home">去首页登录</button>' +
        '</div></section>';
      return;
    }

    main.innerHTML =
      '<section class="rv-page" id="rv-root">' +
      '<h2>🔁 复习</h2>' +
      '<div class="rv-overview">' +
      '<div class="rv-stat"><span class="rv-stat-n" id="rv-due">–</span><span class="rv-stat-l">今日待复习</span></div>' +
      '<div class="rv-stat"><span class="rv-stat-n" id="rv-rated">0</span><span class="rv-stat-l">本轮已评</span></div>' +
      '<div class="rv-stat"><span class="rv-stat-n" id="rv-mastered">–</span><span class="rv-stat-l">已掌握（≥21天）</span></div>' +
      '</div>' +
      filterTabs() +
      '<div class="rv-mode">' +
      '<button type="button" class="rv-mode-btn' + (state.mode === 'en2cn' ? ' active' : '') + '" data-mode="en2cn">看英想中</button>' +
      '<button type="button" class="rv-mode-btn' + (state.mode === 'cn2en' ? ' active' : '') + '" data-mode="cn2en">看中想英（口语）</button>' +
      '</div>' +
      '</div>' +
      '<div class="rv-chart-box" id="rv-chart-box"></div>' +
      '<div id="rv-card-box"></div>' +
      '</section>';

    main.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      var btn = t.closest('button');
      if (!btn) return;
      var tab = t.closest('.rv-filter-tab');
      if (tab) {
        var f = tab.getAttribute('data-filter');
        if (f === state.filter) return;
        state.filter = f;
        var tabs = document.querySelectorAll('.rv-filter-tab');
        for (var i = 0; i < tabs.length; i++) {
          if (tabs[i].getAttribute('data-filter') === f) tabs[i].classList.add('active');
          else tabs[i].classList.remove('active');
        }
        state.queue = [];
        state.pos = 0;
        state.rated = 0;
        state.revealed = false;
        state.started = false;
        load();
        return;
      }
      var modeBtn = t.closest('.rv-mode-btn');
      if (modeBtn) { setMode(modeBtn.getAttribute('data-mode')); return; }
      if (btn.getAttribute('data-act') === 'go-home') { App.pages.go('progress'); return; }
      if (btn.getAttribute('data-act') === 'reveal') { reveal(); return; }
      if (btn.getAttribute('data-act') === 'speak-word') {
        var w = state.queue[state.pos];
        if (w) speak(w.word);
        return;
      }
      if (btn.getAttribute('data-act') === 'speak-sentence') {
        var w2 = state.queue[state.pos];
        if (w2) speak(w2.sentence);
        return;
      }
      if (btn.getAttribute('data-act') === 'random') { startRandom(); return; }
      if (btn.classList.contains('rv-rate')) { rate(btn.getAttribute('data-rating')); return; }
      if (btn.classList.contains('rv-tag')) { App.wordModal.open(btn.getAttribute('data-word')); }
    });

    /* 词库尚未加载完（首屏后台加载中）：加载完成后重进本页以生成词书筛选标签 */
    if (App.words.ensureBooks && !App.words.getBooks().length) {
      App.words.ensureBooks().then(function () { App.pages.go('review'); });
    } else {
      load();
    }
  }

  /* 加载概览数据 + 初始队列；统计 / 预报图 / 闪卡队列均跟随当前筛选标签 */
  function load() {
    var seq = App._renderSeq; /* 竞态快照：异步回调操作 DOM 前必须比对 */
    var filter = state.filter;
    Promise.all([
      App.srs.getDueWords(null, filter),
      App.srs.getUpcomingStats(7, filter),
      countMastered(filter),
      loadRecords(),
      App.srs.getDueCounts()
    ]).then(function (rs) {
      if (seq !== App._renderSeq) return; /* 页面已切走/重渲，丢弃本次结果 */
      var due = rs[0], stats = rs[1], mastered = rs[2], recs = rs[3], counts = rs[4];
      state.recs = recs;
      var dueEl = document.getElementById('rv-due');
      var masEl = document.getElementById('rv-mastered');
      var chartEl = document.getElementById('rv-chart-box');
      if (dueEl) dueEl.textContent = due.length;
      if (masEl) masEl.textContent = mastered;
      if (chartEl) chartEl.innerHTML = renderChart(stats);
      /* 各筛选标签的待复习词数角标 */
      if (counts) {
        var ns = document.querySelectorAll('.rv-filter-n');
        for (var i = 0; i < ns.length; i++) {
          var key = ns[i].getAttribute('data-cnt');
          var n = key === 'noncore' ? counts.nonCore
            : key === 'core' ? counts.core
            : (counts.books[key.replace('book:', '')] || 0);
          ns[i].textContent = n;
        }
      }

      if (!state.started && state.queue.length === 0) {
        if (due.length) {
          state.queue = due;
          state.pos = 0;
          state.rated = 0;
          state.revealed = false;
          state.started = true;
          renderCard();
        } else {
          showDone(stats[1]);
        }
      }
    });
  }

  /* 导航角标：今日待复习词数 */
  function dueCount() {
    if (!App.srs || typeof App.srs.getDueWords !== 'function') return 0;
    return App.srs.getDueWords().then(function (ws) { return ws ? ws.length : 0; });
  }

  /* 键盘：空格翻面；翻面后 1/2/3/4 评分 */
  document.addEventListener('keydown', function (e) {
    if (App.pages.current !== 'review') return;
    if (!document.getElementById('rv-root')) return;
    if (e.key === ' ' || e.code === 'Space') {
      if (!state.revealed && state.pos < state.queue.length) { e.preventDefault(); reveal(); }
      return;
    }
    var map = { '1': 'again', '2': 'hard', '3': 'good', '4': 'easy' };
    if (state.revealed && map[e.key]) { e.preventDefault(); rate(map[e.key]); }
  });

  App.review = { startRandom: startRandom };

  App.pages.register({ id: 'review', title: '复习', icon: '🔁', render: render, badge: dueCount });
})();

/* ===== js/study-setup.js ===== */
/* ===== study-setup.js：视图 1 选词配置页，挂载到 window.App.studySetup =====
   由 study.js 调用：App.studySetup.render(opts)
   opts: {
     container,     // 渲染目标容器
     bookId,        // 当前词书 id
     selected,      // { word -> true } 勾选表（直接原地修改）
     perRound,      // 每轮词数
     learned,       // 当前用户已学词数组
     onBookChange,  // function(bookId) 切换词书回调
     onPerRound,    // function(n) 每轮词数变更回调
     onStart        // function(pickedWords) 点击开始学习回调
   }
   约定：不用 ES6 import/export，不用 element.style，状态全部走类名。 */
(function () {
  window.App = window.App || {};

  var PAGE_SIZE = 50; // 自定义选词抽屉每页词数

  /* 抽屉内部 UI 状态（每次 render 重置） */
  var ui = {
    drawerOpen: false, // 抽屉是否展开
    filter: 'all',     // all | unlearned | learned
    search: '',        // 搜索关键字（小写）
    page: 0            // 当前页码（从 0 起）
  };

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function findBook(bookId) {
    var books = App.words.books || [];
    for (var i = 0; i < books.length; i++) {
      if (books[i].id === bookId) return books[i];
    }
    return books[0] || null;
  }

  function isLearned(learned, w) {
    return learned.indexOf(w.word) !== -1;
  }

  /* 按过滤条件 + 搜索词得到候选词列表 */
  function filteredWords(book, opts) {
    var kw = ui.search;
    return book.words.filter(function (w) {
      if (ui.filter === 'unlearned' && isLearned(opts.learned, w)) return false;
      if (ui.filter === 'learned' && !isLearned(opts.learned, w)) return false;
      if (kw && w.word.toLowerCase().indexOf(kw) === -1 &&
             String(w.meaning || '').toLowerCase().indexOf(kw) === -1) return false;
      return true;
    });
  }

  function render(opts) {
    var container = opts.container;
    var book = findBook(opts.bookId);

    /* 抽屉 UI 状态（drawerOpen/filter/search/page）跨 render 保留，
       否则每次重绘都会被重置，导致抽屉打不开、过滤失效 */
    container.innerHTML = '';

    /* ---------- 词书切换标签 ----------
       用静态注册表 BOOK_META 即时渲染，无需等词库下载完，秒出书列表 */
    var metas = App.words.BOOK_META || [];
    var tabs = el('div', 'book-tabs');
    metas.forEach(function (m) {
      var t = el('button', 'book-tab' + (m.id === opts.bookId ? ' is-active' : ''), m.name);
      t.addEventListener('click', function () { opts.onBookChange(m.id); });
      tabs.appendChild(t);
    });
    container.appendChild(tabs);

    /* ---------- 当前词书进度卡 ----------
       词书尚未下载完时先显示占位，ensureBook 完成后静默重绘真实数字 */
    var meta = null;
    for (var mi = 0; mi < metas.length; mi++) {
      if (metas[mi].id === opts.bookId) { meta = metas[mi]; break; }
    }
    var card = el('div', 'card setup-progress-card');
    card.appendChild(el('h2', 'setup-progress-title',
      '当前词书：' + (book ? book.name : (meta ? meta.name : opts.bookId))));
    if (book) {
      var total = book.words.length;
      var learnedCount = 0;
      book.words.forEach(function (w) { if (isLearned(opts.learned, w)) learnedCount++; });
      var remain = total - learnedCount;
      var bar = document.createElement('progress');
      bar.className = 'setup-progress-bar';
      bar.max = total;
      bar.value = learnedCount;
      card.appendChild(bar);
      var stats = el('div', 'setup-progress-stats');
      stats.appendChild(el('span', 'setup-stat', '已掌握 ' + learnedCount));
      stats.appendChild(el('span', 'setup-stat', '总数 ' + total));
      stats.appendChild(el('span', 'setup-stat', '剩余 ' + remain));
      card.appendChild(stats);
    } else {
      var stats0 = el('div', 'setup-progress-stats');
      stats0.appendChild(el('span', 'setup-stat', '总数 —'));
      card.appendChild(stats0);
    }
    container.appendChild(card);

    /* ---------- 每轮词数选择 ---------- */
    var picker = el('div', 'round-picker');
    picker.appendChild(el('span', 'round-label', '每轮背几个词：'));
    [5, 10, 15, 20].forEach(function (n) {
      var o = el('button', 'round-opt' + (opts.perRound === n ? ' is-active' : ''), String(n));
      o.addEventListener('click', function () {
        if (opts.onPerRound) opts.onPerRound(n); else opts.perRound = n;
        render(opts);
      });
      picker.appendChild(o);
    });
    container.appendChild(picker);

    /* ---------- 开始学习 ---------- */
    var start = el('button', 'btn btn-primary study-start', book ? '开始学习' : '词书加载中…');
    if (!book) start.disabled = true;
    start.addEventListener('click', function () {
      if (!book) {
        /* 词书还在下载：加载完自动重绘本页即可点击 */
        if (App.words.ensureBook) App.words.ensureBook(opts.bookId).then(function () { render(opts); });
        return;
      }
      var picked = book.words.filter(function (w) { return opts.selected[w.word]; });
      if (!picked.length) {
        /* 未手动勾选：默认从当前词书的未背单词中自动抽取 */
        picked = book.words.filter(function (w) { return !isLearned(opts.learned, w); });
      }
      if (!picked.length) { alert('这个词书的单词都学完了，请换一本词书'); return; }
      opts.onStart(picked);
    });
    container.appendChild(start);

    if (!book) {
      /* 只后台静默加载这 1 本词书（不阻塞页面），完成后重绘真实数字 */
      if (App.words.ensureBook) {
        var seq = App._renderSeq; /* 竞态快照：回调重绘前必须比对 */
        App.words.ensureBook(opts.bookId).then(function () {
          if (seq !== App._renderSeq) return; /* 页面已切走/重渲，丢弃本次结果 */
          render(opts);
        });
      }
      return;
    }

    /* ---------- 自定义选词折叠抽屉（默认收起） ---------- */
    var toggle = el('button', 'btn btn-ghost setup-drawer-toggle',
      ui.drawerOpen ? '自定义选词 ▲' : '自定义选词 ▼');
    toggle.addEventListener('click', function () {
      ui.drawerOpen = !ui.drawerOpen;
      render(opts);
    });
    container.appendChild(toggle);

    if (!ui.drawerOpen) return;

    var drawer = el('div', 'card setup-drawer is-open');

    /* 状态过滤 */
    var filterGroup = el('div', 'setup-filter-group');
    [['all', '全部'], ['unlearned', '未背'], ['learned', '已背']].forEach(function (pair) {
      var b = el('button', 'setup-filter-btn' + (ui.filter === pair[0] ? ' is-active' : ''), pair[1]);
      b.addEventListener('click', function () {
        ui.filter = pair[0];
        ui.page = 0;
        render(opts);
      });
      filterGroup.appendChild(b);
    });
    drawer.appendChild(filterGroup);

    /* 搜索框 */
    var search = document.createElement('input');
    search.type = 'search';
    search.className = 'setup-search';
    search.placeholder = '搜索单词或释义…';
    search.value = ui.search;
    search.addEventListener('input', function () {
      ui.search = search.value.trim().toLowerCase();
      ui.page = 0;
      /* 只重绘列表区，避免输入框失焦 */
      redrawList(drawer, opts, book);
    });
    drawer.appendChild(search);

    /* 快捷按钮 */
    var tools = el('div', 'word-tools');
    var bPage = el('button', 'btn btn-ghost', '全选当前页');
    bPage.addEventListener('click', function () {
      var list = filteredWords(book, opts);
      var slice = list.slice(ui.page * PAGE_SIZE, (ui.page + 1) * PAGE_SIZE);
      slice.forEach(function (w) { opts.selected[w.word] = true; });
      redrawList(drawer, opts, book);
    });
    var bUnlearned = el('button', 'btn btn-ghost', '全选未学');
    bUnlearned.addEventListener('click', function () {
      book.words.forEach(function (w) {
        if (!isLearned(opts.learned, w)) opts.selected[w.word] = true;
      });
      redrawList(drawer, opts, book);
    });
    var bClear = el('button', 'btn btn-ghost', '清空');
    bClear.addEventListener('click', function () {
      opts.selected = {};
      redrawList(drawer, opts, book);
    });
    tools.appendChild(bPage); tools.appendChild(bUnlearned); tools.appendChild(bClear);
    drawer.appendChild(tools);

    /* 列表 + 分页容器（由 redrawList 填充） */
    var listWrap = el('div', 'setup-list-wrap');
    drawer.appendChild(listWrap);

    container.appendChild(drawer);
    redrawList(drawer, opts, book);
  }

  /* 重绘抽屉中的列表与分页（搜索/翻页/勾选后调用，不重建抽屉本身） */
  function redrawList(drawer, opts, book) {
    var wrap = drawer.querySelector('.setup-list-wrap');
    if (!wrap) return;
    wrap.innerHTML = '';

    var list = filteredWords(book, opts);
    var pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
    if (ui.page >= pages) ui.page = pages - 1;
    var slice = list.slice(ui.page * PAGE_SIZE, (ui.page + 1) * PAGE_SIZE);

    var listBox = el('div', 'word-list');
    slice.forEach(function (w) {
      var learned = isLearned(opts.learned, w);
      var item = el('div', 'word-item' + (learned ? ' is-learned' : ''));
      var cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.className = 'word-check';
      cb.checked = !!opts.selected[w.word];
      cb.addEventListener('change', function () {
        if (cb.checked) opts.selected[w.word] = true;
        else delete opts.selected[w.word];
      });
      item.appendChild(cb);
      var nameEl = el('span', 'word-item-name', w.word);
      var meanEl = el('span', 'word-item-meaning', w.meaning);
      /* 点击单词/释义文字弹出详情小窗，不影响复选框 */
      [nameEl, meanEl].forEach(function (node) {
        node.addEventListener('click', function (e) {
          e.stopPropagation();
          if (App.wordModal && App.wordModal.open) App.wordModal.open(w);
        });
      });
      item.appendChild(nameEl);
      item.appendChild(meanEl);
      if (learned) item.appendChild(el('span', 'word-item-learned', '已学'));
      listBox.appendChild(item);
    });
    if (!slice.length) listBox.appendChild(el('p', 'setup-empty', '没有符合条件的单词'));
    wrap.appendChild(listBox);

    /* 分页条 */
    var pager = el('div', 'setup-pager');
    var prev = el('button', 'btn btn-ghost', '上一页');
    prev.disabled = ui.page === 0;
    prev.addEventListener('click', function () { ui.page--; redrawList(drawer, opts, book); });
    pager.appendChild(prev);
    pager.appendChild(el('span', 'setup-pager-info',
      '第 ' + (ui.page + 1) + ' / ' + pages + ' 页（共 ' + list.length + ' 词）'));
    var next = el('button', 'btn btn-ghost', '下一页');
    next.disabled = ui.page >= pages - 1;
    next.addEventListener('click', function () { ui.page++; redrawList(drawer, opts, book); });
    pager.appendChild(next);
    wrap.appendChild(pager);
  }

  App.studySetup = { render: render };
})();

/* ===== js/study.js ===== */
/* ===== study.js：背单词子页面 =====
   视图切换实现三个阶段：
   1) 选词配置页（选词书 / 勾词 / 每轮词数）
   2) 三步连环答题页（阶段0 初见回忆 → 阶段1 错词四选一 → 阶段2 终极回忆）
   3) 本轮结算页（词数 / 首次通过率 / 错词列表）
   约定：不用 ES6 import/export，不用 element.style，状态全部走类名。 */
(function () {
  window.App = window.App || {};

  /* ---------- 发音：统一走 js/speech.js 的 App.speech ---------- */
  /* rate：单词朗读 0.95，例句朗读 0.85；选语音/打断/防抖逻辑收口在公共模块 */
  function speak(text, rate) { App.speech.speak(text, rate); }

  function randInt(n) { return Math.floor(Math.random() * n); }

  /* 插入到当前队列后 2~3 位（当前词已出队后调用） */
  function insertDelay(queue) {
    var pos = 2 + randInt(2); // 2 或 3
    if (pos > queue.length) pos = queue.length;
    return pos;
  }

  function shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = randInt(i + 1);
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function render(container) {
    var seq = App._renderSeq; /* 竞态快照：异步回调操作 DOM 前必须比对 */
    var user = App.storage.getLogin();
    var title = el('h1', 'page-title', '背单词');
    container.appendChild(title);

    if (!user) {
      var box = el('div', 'card placeholder-card');
      box.appendChild(el('p', null, '你还没有登录，请先回首页点击自己的卡片输入口令登录。'));
      var btn = el('button', 'btn btn-primary', '回首页登录');
      btn.addEventListener('click', function () { App.pages.go('progress'); });
      box.appendChild(btn);
      container.appendChild(box);
      return;
    }

    /* 词库后台加载：不阻塞本页渲染。全量词书 + lemma-map 并行慢慢下，
       当前选中的那本由 renderSetup 里 ensureBook 优先单独加载（秒进） */
    if (App.words.ensureBooks) App.words.ensureBooks();

    /* ---------- 会话状态 ---------- */
    var state = {
      bookId: App.words.books[0] ? App.words.books[0].id : 'core',
      selected: {},          // word -> true
      perRound: 10,
      queue: [],             // [{ w: wordObj, stage: 0|1|2 }]
      firstPass: 0,          // 阶段0一次认识且确认过关的词数
      missed: [],            // 本轮错过（进过阶段1+）的词对象
      learned: []            // 当前用户已学词（用于列表标记）
    };

    var body = el('div', 'study-body');
    container.appendChild(body);

    function currentBook() {
      for (var i = 0; i < App.words.books.length; i++) {
        if (App.words.books[i].id === state.bookId) return App.words.books[i];
      }
      return App.words.books[0];
    }

    function markMissed(w) {
      if (state.missed.indexOf(w) === -1) state.missed.push(w);
    }

    /* ============ 视图 1：选词配置页（由 study-setup.js 渲染） ============ */
    function renderSetup() {
      /* 优先单独加载当前词书（去重，已加载则立即返回），其余留后台 */
      if (App.words.ensureBook) App.words.ensureBook(state.bookId);
      App.studySetup.render({
        container: body,
        bookId: state.bookId,
        selected: state.selected,
        perRound: state.perRound,
        learned: state.learned,
        onBookChange: function (id) {
          state.bookId = id;
          state.selected = {};
          if (App.words.ensureBook) App.words.ensureBook(id); // 切书即预载该书
          renderSetup();
        },
        onPerRound: function (n) { state.perRound = n; },
        onStart: function (picked) {
          var begin = function () {
            picked = shuffle(picked).slice(0, state.perRound);
            state.queue = picked.map(function (w) { return { w: w, stage: 0 }; });
            state.firstPass = 0;
            state.missed = [];
            renderQuiz();
          };
          /* 开背前确保该书已加载（通常已就绪，立即 resolve）再出题 */
          if (App.words.ensureBook) App.words.ensureBook(state.bookId).then(begin);
          else begin();
        }
      });
    }

    /* ============ 视图 2：三步连环答题页 ============
       autoSpeak === false 时不自动发音（用于调用方已在 click 链路内
       同步读过下一词的场景，避免重复读） */
    function renderQuiz(autoSpeak) {
      body.innerHTML = '';
      if (!state.queue.length) { renderSummary(); return; }

      var item = state.queue[0];
      var w = item.w;

      /* 进度 + 阶段标签 */
      var head = el('div', 'quiz-head');
      head.appendChild(el('span', 'quiz-progress', '本轮剩余 ' + state.queue.length + ' 词'));
      var stageNames = ['阶段 0 · 初见回忆', '阶段 1 · 错词四选一', '阶段 2 · 终极回忆'];
      head.appendChild(el('span', 'stage-tag stage-' + item.stage, stageNames[item.stage]));
      body.appendChild(head);

      var card = el('div', 'card quiz-card');

      /* 单词 + 音标 + 发音 */
      var wordRow = el('div', 'quiz-word-row');
      wordRow.appendChild(el('div', 'quiz-word', w.word));
      var speakBtn = el('button', 'btn btn-ghost btn-speak', '🔊 发音');
      speakBtn.addEventListener('click', function () { speak(w.word, 0.95); });
      wordRow.appendChild(speakBtn);
      card.appendChild(wordRow);
      card.appendChild(el('div', 'quiz-phonetic', w.phonetic));

      if (item.stage === 0) renderStage0(card, w, item);
      else if (item.stage === 1) renderStage1(card, w, item);
      else renderStage2(card, w, item);

      body.appendChild(card);
      /* 切到新词时自动发音一次：本函数多由按钮 click 直接调用，
         此处同步 play() 在用户手势链路内，不被夸克/iOS Safari 拦截 */
      if (autoSpeak !== false) speak(w.word, 0.95);
    }

    /* 答案展示区（释义 + 例句 + related 小标签） */
    function buildAnswerBox(w) {
      var box = el('div', 'answer-box');
      box.appendChild(el('div', 'answer-meaning', w.meaning));
      if (w.sentence) {
        var sRow = el('div', 'answer-sentence-row');
        /* 例句逐词可点击查义（点词不触发朗读），整句朗读交给旁边独立按钮 */
        var s = el('span', 'answer-sentence');
        s.innerHTML = App.wordModal.renderClickableSentence(w.sentence);
        sRow.appendChild(s);
        var sp = el('button', 'btn btn-ghost btn-speak btn-speak-small', '🔊 朗读例句');
        sp.addEventListener('click', function () { speak(w.sentence, 0.85); });
        sRow.appendChild(sp);
        box.appendChild(sRow);
        if (w.sentenceCn) box.appendChild(el('div', 'answer-sentence-cn', w.sentenceCn));
      }
      /* 同根词区块：仅当 related 非空时显示 */
      if (w.related && w.related.length) {
        var tags = el('div', 'related-tags');
        tags.appendChild(el('span', 'related-label', '同根词：'));
        w.related.forEach(function (r) {
          var t = el('button', 'related-tag', r.word);
          t.addEventListener('click', function () { showRelatedCard(r); });
          tags.appendChild(t);
        });
        box.appendChild(tags);
      }
      /* 反义词区块：仅当 antonyms 非空时显示 */
      if (w.antonyms && w.antonyms.length) {
        var atags = el('div', 'ant-tags');
        atags.appendChild(el('span', 'ant-label', '反义词：'));
        w.antonyms.forEach(function (a) {
          var t = el('button', 'ant-tag', a.word);
          t.addEventListener('click', function () { showRelatedCard(a); });
          atags.appendChild(t);
        });
        box.appendChild(atags);
      }
      return box;
    }

    /* 在全部词库里查找单词对象（用于小卡片内继续展开） */
    function findWord(word) {
      for (var i = 0; i < App.words.books.length; i++) {
        var ws = App.words.books[i].words || [];
        for (var j = 0; j < ws.length; j++) {
          if (ws[j].word === word) return ws[j];
        }
      }
      return null;
    }

    /* 关联词悬浮小卡片：不离开答题页，点空白或关闭按钮关掉 */
    function showRelatedCard(r) {
      var pop = el('div', 'related-pop is-open');
      var card = el('div', 'related-pop-card');

      var close = el('button', 'related-pop-close', '×');
      close.addEventListener('click', function () { pop.remove(); });
      card.appendChild(close);

      var head = el('div', 'related-pop-head');
      head.appendChild(el('span', 'related-pop-word', r.word));
      var sp = el('button', 'btn btn-ghost btn-speak btn-speak-small', '🔊');
      sp.addEventListener('click', function () { speak(r.word, 0.95); });
      head.appendChild(sp);
      card.appendChild(head);

      card.appendChild(el('div', 'related-pop-phonetic', r.phonetic));
      card.appendChild(el('div', 'related-pop-meaning', r.meaning));

      /* 若该词本身在词库里，允许继续点开它自己的同根词 / 反义词 */
      var full = findWord(r.word);
      if (full && full.related && full.related.length) {
        var tags = el('div', 'related-tags related-pop-tags');
        tags.appendChild(el('span', 'related-label', '同根词：'));
        full.related.forEach(function (rr) {
          var t = el('button', 'related-tag', rr.word);
          t.addEventListener('click', function () { showRelatedCard(rr); });
          tags.appendChild(t);
        });
        card.appendChild(tags);
      }
      if (full && full.antonyms && full.antonyms.length) {
        var atags = el('div', 'ant-tags related-pop-tags');
        atags.appendChild(el('span', 'ant-label', '反义词：'));
        full.antonyms.forEach(function (aa) {
          var t = el('button', 'ant-tag', aa.word);
          t.addEventListener('click', function () { showRelatedCard(aa); });
          atags.appendChild(t);
        });
        card.appendChild(atags);
      }

      pop.appendChild(card);
      /* 点空白处关闭 */
      pop.addEventListener('click', function (e) {
        if (e.target === pop) pop.remove();
      });
      document.body.appendChild(pop);
    }

    /* 阶段 0：初见回忆 */
    function renderStage0(card, w, item) {
      var actions = el('div', 'quiz-actions');
      var bKnow = el('button', 'btn btn-primary', '认识');
      var bNo = el('button', 'btn btn-ghost', '不认识');
      actions.appendChild(bKnow);
      actions.appendChild(bNo);
      card.appendChild(actions);

      bNo.addEventListener('click', function () {
        /* 不认识：先展开详情让用户看完释义，数据逻辑只记一次（不立刻切题） */
        card.appendChild(buildAnswerBox(w));
        actions.innerHTML = '';
        var bNext = el('button', 'btn btn-primary', '记住了，下一个');
        actions.appendChild(bNext);
        speak(w.word, 0.95); /* 自动播放一次单词发音 */
        bNext.addEventListener('click', function () {
          state.queue.shift();
          item.stage = 1;
          state.queue.splice(insertDelay(state.queue), 0, item);
          markMissed(w);
          renderQuiz();
        });
      });

      bKnow.addEventListener('click', function () {
        card.appendChild(buildAnswerBox(w));
        actions.innerHTML = '';
        var bOk = el('button', 'btn btn-primary', '确认过关');
        var bWrong = el('button', 'btn btn-ghost', '记错了');
        actions.appendChild(bOk);
        actions.appendChild(bWrong);

        bOk.addEventListener('click', function () {
          state.queue.shift();
          state.firstPass++;
          App.srs.initNewWord(w.word);
          /* 在 click 链路内同步读下一词，再异步渲染（渲染时跳过自动发音） */
          var nextW = state.queue[0];
          if (nextW) speak(nextW.w.word, 0.95);
          App.storage.addLearnedWord(App.storage.getLogin(), w.word).then(function () { renderQuiz(false); });
        });
        bWrong.addEventListener('click', function () {
          state.queue.shift();
          item.stage = 1;
          state.queue.splice(insertDelay(state.queue), 0, item);
          markMissed(w);
          renderQuiz();
        });
      });
    }

    /* 阶段 1：错词四选一 */
    function renderStage1(card, w, item) {
      var book = currentBook();
      var distractors = shuffle(book.words.filter(function (x) {
        return x.word !== w.word;
      })).slice(0, 3);
      var options = shuffle([w].concat(distractors));

      var list = el('div', 'option-list');
      var locked = false;
      options.forEach(function (opt) {
        var b = el('button', 'option-btn', opt.meaning);
        b.addEventListener('click', function () {
          if (locked) return;
          locked = true;
          if (opt.word === w.word) {
            b.classList.add('is-correct');
            state.queue.shift();
            item.stage = 2;
            state.queue.splice(insertDelay(state.queue), 0, item);
            /* 在 click 链路内同步读下一词，350ms 后仅负责换卡 */
            var nextW = state.queue[0];
            if (nextW) speak(nextW.w.word, 0.95);
            setTimeout(function () { renderQuiz(false); }, 350);
          } else {
            b.classList.add('is-wrong');
            Array.prototype.forEach.call(list.children, function (c) {
              c.classList.add('is-disabled');
              if (c.textContent === w.meaning) c.classList.add('is-correct');
            });
            card.appendChild(buildAnswerBox(w));
            state.queue.shift();
            state.queue.push(item); // 保持阶段 1，插回队尾
            markMissed(w);
            var next = el('button', 'btn btn-primary quiz-next', '下一个词');
            next.addEventListener('click', renderQuiz);
            card.appendChild(next);
          }
        });
        list.appendChild(b);
      });
      card.appendChild(list);
    }

    /* 阶段 2：终极回忆（先隐藏中文，核对后才展开） */
    function renderStage2(card, w, item) {
      card.appendChild(el('div', 'quiz-hint', '先回忆它的意思，再点「想起来了」核对释义。'));
      var actions = el('div', 'quiz-actions');
      var bYes = el('button', 'btn btn-primary', '想起来了（核对释义）');
      var bNo = el('button', 'btn btn-ghost', '忘了');
      actions.appendChild(bYes);
      actions.appendChild(bNo);
      card.appendChild(actions);

      bYes.addEventListener('click', function () {
        card.appendChild(buildAnswerBox(w));
        actions.innerHTML = '';
        var bDone = el('button', 'btn btn-primary', '确认过关');
        var bWrong = el('button', 'btn btn-ghost', '其实记错了');
        actions.appendChild(bDone);
        actions.appendChild(bWrong);

        bDone.addEventListener('click', function () {
          state.queue.shift();
          App.srs.initNewWord(w.word);
          /* 在 click 链路内同步读下一词，再异步渲染（渲染时跳过自动发音） */
          var nextW = state.queue[0];
          if (nextW) speak(nextW.w.word, 0.95);
          App.storage.addLearnedWord(App.storage.getLogin(), w.word).then(function () { renderQuiz(false); });
        });
        bWrong.addEventListener('click', function () {
          state.queue.shift();
          item.stage = 1;
          state.queue.splice(insertDelay(state.queue), 0, item);
          markMissed(w);
          renderQuiz();
        });
      });
      bNo.addEventListener('click', function () {
        state.queue.shift();
        item.stage = 1;
        state.queue.splice(insertDelay(state.queue), 0, item);
        markMissed(w);
        renderQuiz();
      });
    }

    /* ============ 视图 3：本轮结算页 ============ */
    function renderSummary() {
      body.innerHTML = '';
      var total = state.firstPass + state.missed.length;
      var card = el('div', 'card summary-card');
      card.appendChild(el('h2', 'summary-title', '本轮学习完成 🎉'));

      var stats = el('div', 'summary-stats');
      stats.appendChild(el('div', 'summary-num', String(total)));
      stats.appendChild(el('div', 'summary-label', '本轮学习词数'));
      var rate = total ? Math.round(state.firstPass / total * 100) : 0;
      stats.appendChild(el('div', 'summary-num', rate + '%'));
      stats.appendChild(el('div', 'summary-label', '首次通过率'));
      card.appendChild(stats);

      if (state.missed.length) {
        card.appendChild(el('h3', 'summary-sub', '本轮错过的单词'));
        var list = el('div', 'missed-list');
        state.missed.forEach(function (w) {
          var row = el('div', 'missed-item');
          row.appendChild(el('span', 'missed-word', w.word));
          row.appendChild(el('span', 'missed-meaning', w.meaning));
          var sp = el('button', 'btn btn-ghost btn-speak btn-speak-small', '🔊');
          sp.addEventListener('click', function () { speak(w.word); });
          row.appendChild(sp);
          list.appendChild(row);
        });
        card.appendChild(list);
      } else {
        card.appendChild(el('p', 'summary-perfect', '全部一次通过，太棒了！'));
      }

      var actions = el('div', 'quiz-actions');
      var bNext = el('button', 'btn btn-primary', '开始下一轮');
      bNext.addEventListener('click', function () { renderSetup(); });
      var bHome = el('button', 'btn btn-ghost', '返回首页');
      bHome.addEventListener('click', function () { App.pages.go('progress'); });
      actions.appendChild(bNext);
      actions.appendChild(bHome);
      card.appendChild(actions);

      body.appendChild(card);
    }

    /* 初始化：拉取已学词后进入配置页 */
    App.storage.getUser(user).then(function (u) {
      if (seq !== App._renderSeq) return; /* 页面已切走/重渲，丢弃本次结果 */
      state.learned = (u && u.learnedWords) || [];
      renderSetup();
    });
  }

  App.pages.register({
    id: 'study',
    title: '背单词',
    icon: '📚',
    render: render
  });
})();
