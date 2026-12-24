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