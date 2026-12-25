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