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