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