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