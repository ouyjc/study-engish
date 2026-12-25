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