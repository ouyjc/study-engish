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
      }
      return Promise.resolve(data.progress[id] || null);
    }
  };
})();