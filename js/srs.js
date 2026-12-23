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