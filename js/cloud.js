/* ===== cloud.js：Supabase 云端同步层（原生 fetch 调 REST API，无外部 SDK） =====
   挂载到 window.App.cloud，供 storage.js 静默同步调用。
   数据表：public.app_users（id text 主键、name text 唯一、password text 唯一、
   data jsonb、updated_at timestamptz）。
   约定：不使用 ES6 import/export，不使用 element.style 内联样式；
   所有方法均带 try/catch 容错，网络异常时返回空结果而不崩溃。 */
(function () {
  window.App = window.App || {};

  var BASE = 'https://nokkmzgtbzdeanysfptt.supabase.co/rest/v1'.trim()
    .replace(/\/+$/, '')
    .replace(/\/rest\/v1$/, '');
  var KEY = 'sb_publishable_7LjOjRPFg-u3JOg8gvyBAQ_xg3Wf5qo'.trim();

  /* 统一请求头：默认只发 apikey + JSON；
     仅旧版 legacy anon JWT（以 'eyJ' 开头）才附加 Authorization: Bearer。
     新版 sb_publishable_ 密钥放进 Authorization 会导致 Supabase 返回 401。 */
  function headers(extra) {
    var h = {
      'apikey': KEY,
      'Content-Type': 'application/json'
    };
    if (KEY.indexOf('eyJ') === 0) {
      h['Authorization'] = 'Bearer ' + KEY;
    }
    if (extra) {
      for (var k in extra) {
        if (Object.prototype.hasOwnProperty.call(extra, k)) h[k] = extra[k];
      }
    }
    return h;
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
      return request('/app_users?select=id,name,data,updated_at')
        .then(function (rows) {
          return (rows && Array.isArray(rows)) ? rows : [];
        })
        .catch(function () { return []; });
    },

    /* 按密码精确匹配云端账号，成功返回 { ok: true, user }，失败返回 { ok: false, error } */
    loginByPassword: function (password) {
      var p = String(password == null ? '' : password);
      return request('/app_users?password=eq.' + encodeURIComponent(p) +
          '&select=id,name,password,data,updated_at&limit=1')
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
        headers: headers({ 'Prefer': 'return=representation' }),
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
        headers: headers({ 'Prefer': 'return=minimal' }),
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