/* ===== tower-engine.js：词塔试炼 战斗状态机，挂载到 window.TowerEngine =====
   职责：10 层爬塔状态机（HP/护盾/连击/金币/遗物/层数/怪物/宿敌池）、
   词池初始化（错词优先/指定词书/全词库，1 正确 + 3 中文干扰项）、
   战斗结算（连击/遗物/盲听暴击/驱散迷雾/宿敌回马枪）、
   3/6/9 层三选一遗物、每层自动存档断点续玩。
   依赖：window.TowerData（配置）、window.TowerAudio（音效，可选）、
        window.App.words（词书数据）。
   约定：不使用 ES6 import/export。 */
(function () {
  window.TowerEngine = window.TowerEngine || {};

  var D = window.TowerData;

  /* ===== 工具 ===== */
  function shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function pick(arr, n) { return shuffle(arr).slice(0, n); }

  /* ===== 章节判定：1~10 层第 1 章，11~20 层第 2 章，21 层及以上第 3 章 ===== */
  function chapterForFloor(f) {
    var chs = (D && D.CHAPTERS) || [];
    for (var i = 0; i < chs.length; i++) {
      if (f >= chs[i].range[0] && f <= chs[i].range[1]) return chs[i];
    }
    return chs[chs.length - 1] || null;
  }

  /* ===== 清洗超长中文释义：去 [计]/[医]/[法] 等中括号标注、<<...>> 书名号注释、
     圆括号内长补充说明；按分号/逗号只保留最核心前 1~2 个义项，整体 ≤16 字符。
     清洗后为空则回退截断原释义，彻底解决超长释义撑爆按钮的问题。 ===== */
  function cleanMeaning(raw) {
    var s = String(raw == null ? '' : raw);
    s = s.replace(/\[[^\]]*\]/g, '');      /* [计] [医] [法] 等标注 */
    s = s.replace(/<<[^>]*>>/g, '');        /* <<...>> 书名号注释 */
    s = s.replace(/（[^）]*）/g, '');       /* 全角圆括号补充说明 */
    s = s.replace(/\([^)]*\)/g, '');        /* 半角圆括号补充说明 */
    var parts = s.split(/[；;，,]/).map(function (p) { return p.trim(); }).filter(Boolean);
    s = parts.slice(0, 2).join('；');
    if (!s) s = String(raw == null ? '' : raw).trim(); /* 回退原释义 */
    if (s.length > 16) s = s.slice(0, 16);
    return s;
  }

  /* ===== 词池初始化 =====
     opts: { mode: 'wrong'|'book'|'all', bookId, wrongWords: [词对象或字符串] }
     - wrong: 今日已学/错词优先（错词全部入池，再补普通词）
     - book:  指定单本词书
     - all:   全词库
     过滤无中文释义（meaning 为空）的异常词。 */
  function buildWordPool(opts) {
    opts = opts || {};
    var mode = opts.mode || 'all';
    var pool = [];
    var seen = {};

    function addWord(w) {
      if (!w || typeof w.word !== 'string' || !w.meaning) return; /* 过滤无释义 */
      var k = w.word.toLowerCase();
      if (seen[k]) return;
      seen[k] = true;
      pool.push(w);
    }

    var books = (window.App && window.App.words && window.App.words.getBooks) ? window.App.words.getBooks() : [];
    var all = [];
    for (var i = 0; i < books.length; i++) all = all.concat(books[i].words || []);

    if (mode === 'wrong' && opts.wrongWords && opts.wrongWords.length) {
      for (var j = 0; j < opts.wrongWords.length; j++) {
        var ww = opts.wrongWords[j];
        if (typeof ww === 'string') {
          for (var k2 = 0; k2 < all.length; k2++) {
            if (all[k2].word.toLowerCase() === ww.toLowerCase()) { addWord(all[k2]); break; }
          }
        } else addWord(ww);
      }
    }
    if (mode === 'book' && opts.bookId && window.App.words.getBook) {
      var book = window.App.words.getBook(opts.bookId);
      if (book) all = book.words || [];
    }
    for (var m = 0; m < all.length; m++) addWord(all[m]);
    return shuffle(pool);
  }

  /* ===== 生成一题：正确答案 + 3 个不重复中文释义干扰项 ===== */
  function makeQuestion(word, pool) {
    var correct = cleanMeaning(word.meaning);
    var distract = [];
    for (var i = 0; i < pool.length && distract.length < 3; i++) {
      var w = pool[i];
      if (w.word !== word.word) {
        var dm = cleanMeaning(w.meaning);
        if (dm && dm !== correct && distract.indexOf(dm) === -1) distract.push(dm);
      }
    }
    var options = shuffle([correct].concat(distract));
    return {
      word: word.word,
      phonetic: word.phonetic || '',
      correct: correct,
      options: options,           /* UI 渲染顺序 */
      correctIndex: options.indexOf(correct)
    };
  }

  /* ===== 创建一局 ===== */
  function createRun(opts) {
    opts = opts || {};
    var B = D.BALANCE;
    var run = {
      hp: B.startHp,
      maxHp: B.startHp,
      shield: 0,
      combo: 0,
      gold: B.startGold,
      floor: 1,
      maxFloor: B.maxFloor,
      relics: [],                 /* 已获遗物 id 列表 */
      nemesisPool: [],            /* [{ wordObj, returnFloor }] */
      monster: null,              /* { type, name, icon, hp, maxHp, blind, dispersed, question, wordObj, nemesis } */
      over: false,
      won: false,
      lastResult: null,           /* 最近一次答题结果，供 UI 展示 */
      chapter: null,              /* 当前章节配置 { id, name, bg, ... }，供 UI 取背景 */
      lastNormalImg: null,        /* 上一层普通怪立绘，避免连续重复 */
      pool: buildWordPool(opts),
      poolIdx: 0
    };

    function hasRelic(id) { return run.relics.indexOf(id) !== -1; }
    function relicSum(type) {
      var s = 0;
      for (var i = 0; i < D.RELICS.length; i++) {
        var r = D.RELICS[i];
        if (r.effectType === type && hasRelic(r.id)) s += r.value;
      }
      return s;
    }

    function nextWord() {
      if (run.poolIdx >= run.pool.length) { run.pool = shuffle(run.pool); run.poolIdx = 0; }
      return run.pool[run.poolIdx++];
    }

    /* ===== 生成当前层怪物 ===== */
    function spawnMonster() {
      var f = run.floor;
      var tpl, blind = false, nemesis = false, wordObj = null;

      /* 宿敌回马枪：池中到期词优先刷新 */
      for (var i = 0; i < run.nemesisPool.length; i++) {
        if (run.nemesisPool[i].returnFloor <= f) {
          wordObj = run.nemesisPool[i].wordObj;
          run.nemesisPool.splice(i, 1);
          nemesis = true;
          break;
        }
      }

      if (f === run.maxFloor) {
        tpl = D.MONSTERS.boss;
      } else if (nemesis) {
        tpl = D.MONSTERS.nemesis;
      } else if (f >= 2 && Math.random() < 0.45) {
        tpl = D.MONSTERS.fog;
      } else {
        tpl = D.MONSTERS.normal;
      }

      /* 章节挂载：按楼层取章节背景/中文名/立绘；普通怪随机且不与上一层重复 */
      var ch = chapterForFloor(f);
      run.chapter = ch;
      var mImg = null, mName = tpl.name;
      if (ch) {
        if (tpl.type === 'normal') {
          var pool3 = ch.normal || [];
          var cand = pool3;
          if (pool3.length > 1 && run.lastNormalImg) {
            cand = pool3.filter(function (p) { return p.img !== run.lastNormalImg; });
            if (!cand.length) cand = pool3;
          }
          var pickN = cand[Math.floor(Math.random() * cand.length)] || pool3[0];
          if (pickN) { mName = pickN.name; mImg = pickN.img; run.lastNormalImg = pickN.img; }
        } else if (tpl.type === 'fog' && ch.fog) {
          mName = ch.fog.name; mImg = ch.fog.img;
        } else if (tpl.type === 'nemesis' && ch.nemesis) {
          mName = ch.nemesis.name; mImg = ch.nemesis.img;
        } else if (tpl.type === 'boss' && ch.boss) {
          mName = ch.boss.name; mImg = ch.boss.img;
        }
      }

      if (!wordObj) wordObj = nextWord();
      var q = makeQuestion(wordObj, run.pool);
      var hp = tpl.hp + (tpl.type === 'boss' ? 0 : Math.floor((f - 1) / 3)); /* 层数缩放 */

      run.monster = {
        type: tpl.type,
        name: mName,
        icon: tpl.icon,
        img: mImg,                /* 立绘路径（assets/tower/...），UI 按需加载 */
        hp: hp,
        maxHp: hp,
        blind: !!tpl.blind,       /* 迷雾怪默认盲听 */
        dispersed: false,         /* 是否已驱散 */
        nemesis: nemesis,
        wordObj: wordObj,
        question: q,
        rounds: tpl.rounds || null,
        roundIdx: 0
      };

      /* 开局护盾遗物 */
      var sh = relicSum('shield');
      if (sh > 0) run.shield += sh;
    }

    /* ===== 结算：答对 =====
       answerIndex 为 UI 传入的选项下标 */
    function answer(answerIndex) {
      if (run.over || !run.monster) return null;
      var m = run.monster;
      var q = m.question;
      var correct = answerIndex === q.correctIndex;
      var result = { correct: correct, crit: false, damage: 0, correctMeaning: q.correct, word: q.word };

      if (correct) {
        run.combo += 1;
        var dmg = B.baseDamage;
        dmg += (run.combo - 1) * B.comboBonusPer;          /* 连击加成 */
        dmg += relicSum('comboDmg') * (run.combo - 1);     /* 连击增伤遗物 */
        if (m.nemesis) dmg += B.nemesisBonus;              /* 宿敌怪额外受伤 */

        /* 迷雾怪未驱散盲听答对 → 暴击 */
        if (m.blind && !m.dispersed) {
          var mult = D.MONSTERS.fog.blindCritMult + relicSum('blindCrit');
          dmg *= mult;
          result.crit = true;
        }
        dmg = Math.max(1, Math.round(dmg));
        result.damage = dmg;
        m.hp -= dmg;

        /* 金币 + 遗物 */
        run.gold += relicSum('goldOnHit');
        /* 连击回血遗物 */
        var healEvery = 3, healAmt = 0;
        if (hasRelic('r_rhythm_heart')) { healAmt = 1; }
        if (healAmt && run.combo % healEvery === 0 && run.hp < run.maxHp) {
          run.hp = Math.min(run.maxHp, run.hp + healAmt);
        }

        if (m.hp <= 0) {
          /* 击杀：护盾遗物 + 过关流程 */
          run.shield += relicSum('shieldOnKill');
          onFloorCleared();
        } else if (m.rounds) {
          /* Boss 切换回合形态 */
          m.roundIdx = (m.roundIdx + 1) % m.rounds.length;
          var nextBlind = m.rounds[m.roundIdx] === 'fog';
          m.blind = nextBlind;
          m.dispersed = false;
          m.question = makeQuestion(nextWord(), run.pool);
        } else {
          m.question = makeQuestion(nextWord(), run.pool); /* 普通怪换词继续 */
        }
      } else {
        /* 答错：先扣护盾再扣 HP，连击清零 */
        run.combo = 0;
        var rest = 1;
        if (run.shield > 0) {
          var used = Math.min(run.shield, rest);
          run.shield -= used; rest -= used;
        }
        if (rest > 0) run.hp -= rest;
        /* 宿敌入池（宿敌怪本身不再入池） */
        if (!m.nemesis) {
          var back = B.nemesisReturnMin + Math.floor(Math.random() * (B.nemesisReturnMax - B.nemesisReturnMin + 1));
          run.nemesisPool.push({ wordObj: m.wordObj, returnFloor: run.floor + back });
        }
        if (run.hp <= 0) { run.hp = 0; run.over = true; run.won = false; }
      }

      run.lastResult = result;
      return result;
    }

    /* ===== 迷雾怪「驱散迷雾」：显露拼写但失去盲听暴击 ===== */
    function disperse() {
      var m = run.monster;
      if (!m || run.over || !m.blind || m.dispersed) return false;
      m.dispersed = true;
      return true;
    }

    /* ===== 过关流程：层数推进 / 遗物三选一 / 胜利 ===== */
    function onFloorCleared() {
      if (run.floor >= run.maxFloor) {
        run.over = true; run.won = true;
        saveRun();
        return;
      }
      run.floor += 1;
      /* 过关回血遗物 */
      if (hasRelic('r_heal_floor')) run.hp = Math.min(run.maxHp, run.hp + 1);
      if (D.BALANCE.relicFloors.indexOf(run.floor) !== -1) {
        run.relicOffer = relicOffer(); /* 三选一奖励池，UI 调 pickRelic */
      } else {
        run.relicOffer = null;
        spawnMonster();
      }
      saveRun();
    }

    function relicOffer() {
      var owned = run.relics;
      var avail = [];
      for (var i = 0; i < D.RELICS.length; i++) {
        if (owned.indexOf(D.RELICS[i].id) === -1) avail.push(D.RELICS[i]);
      }
      return pick(avail, 3);
    }

    function pickRelic(id) {
      if (!run.relicOffer) return false;
      for (var i = 0; i < run.relicOffer.length; i++) {
        if (run.relicOffer[i].id === id) {
          run.relics.push(id);
          run.relicOffer = null;
          spawnMonster();
          saveRun();
          return true;
        }
      }
      return false;
    }

    /* ===== 断点续玩：每过一层自动存档 ===== */
    function saveRun() {
      try {
        localStorage.setItem(D.STORAGE_KEYS.savedRun, JSON.stringify({
          hp: run.hp, maxHp: run.maxHp, shield: run.shield, combo: run.combo,
          gold: run.gold, floor: run.floor, relics: run.relics,
          nemesisPool: run.nemesisPool.map(function (n) { return { word: n.wordObj.word, returnFloor: n.returnFloor }; }),
          monster: run.monster ? {
            type: run.monster.type, hp: run.monster.hp, maxHp: run.monster.maxHp,
            blind: run.monster.blind, dispersed: run.monster.dispersed, nemesis: run.monster.nemesis,
            word: run.monster.wordObj.word, question: run.monster.question,
            rounds: run.monster.rounds, roundIdx: run.monster.roundIdx
          } : null,
          over: run.over, won: run.won,
          ts: Date.now()
        }));
      } catch (e) { /* 存储失败忽略 */ }
    }

    /* 从快照恢复（loadRun 调用） */
    function restore(snap, opts2) {
      run.hp = snap.hp; run.maxHp = snap.maxHp; run.shield = snap.shield;
      run.combo = snap.combo; run.gold = snap.gold; run.floor = snap.floor;
      run.relics = snap.relics || [];
      run.over = !!snap.over; run.won = !!snap.won;
      /* 宿敌池按拼写回查词对象 */
      run.nemesisPool = (snap.nemesisPool || []).map(function (n) {
        var w = null;
        var books = window.App.words.getBooks();
        for (var i = 0; i < books.length && !w; i++) {
          var ws = books[i].words || [];
          for (var j = 0; j < ws.length; j++) {
            if (ws[j].word.toLowerCase() === String(n.word).toLowerCase()) { w = ws[j]; break; }
          }
        }
        return w ? { wordObj: w, returnFloor: n.returnFloor } : null;
      }).filter(Boolean);
      if (snap.monster) {
        run.monster = {
          type: snap.monster.type, name: D.MONSTERS[snap.monster.type].name,
          icon: D.MONSTERS[snap.monster.type].icon,
          hp: snap.monster.hp, maxHp: snap.monster.maxHp,
          blind: snap.monster.blind, dispersed: snap.monster.dispersed,
          nemesis: snap.monster.nemesis,
          wordObj: { word: snap.monster.word },
          question: snap.monster.question,
          rounds: snap.monster.rounds, roundIdx: snap.monster.roundIdx
        };
      }
      /* 恢复章节信息（背景/章节名供 UI 使用） */
      run.chapter = chapterForFloor(run.floor);
      if (run.floor >= 3 && !run.over) {
        var offer = relicOffer();
        if (offer && offer.length) run.relicOffer = offer;
      }
    }

    /* ===== 对外实例方法 ===== */
    run.answer = answer;
    run.disperse = disperse;
    run.pickRelic = pickRelic;
    run.saveRun = saveRun;
    run.restore = restore;
    run.start = function () { spawnMonster(); return run; };
    return run;
  }

  /* ===== 局外统计 ===== */
  function getStats() {
    try {
      return JSON.parse(localStorage.getItem(D.STORAGE_KEYS.stats)) ||
        { runs: 0, wins: 0, bestFloor: 0, totalKills: 0, totalGold: 0 };
    } catch (e) { return { runs: 0, wins: 0, bestFloor: 0, totalKills: 0, totalGold: 0 }; }
  }
  function recordRun(run) {
    var s = getStats();
    s.runs += 1;
    if (run.won) s.wins += 1;
    s.bestFloor = Math.max(s.bestFloor, run.floor);
    s.totalKills += run.floor - (run.won ? 0 : 1);
    s.totalGold += run.gold;
    try {
      localStorage.setItem(D.STORAGE_KEYS.stats, JSON.stringify(s));
      localStorage.setItem(D.STORAGE_KEYS.bestFloor, String(s.bestFloor));
    } catch (e) {}
    return s;
  }

  /* ===== 断点续玩公共接口 ===== */
  function hasSavedRun() {
    try { return !!localStorage.getItem(D.STORAGE_KEYS.savedRun); } catch (e) { return false; }
  }
  function loadRun(opts) {
    if (!hasSavedRun()) return null;
    var snap;
    try { snap = JSON.parse(localStorage.getItem(D.STORAGE_KEYS.savedRun)); } catch (e) { return null; }
    var run = createRun(opts);
    run.restore(snap, opts);
    return run;
  }
  function clearRun() {
    try { localStorage.removeItem(D.STORAGE_KEYS.savedRun); } catch (e) {}
  }

  window.TowerEngine.createRun = createRun;
  window.TowerEngine.buildWordPool = buildWordPool;
  window.TowerEngine.makeQuestion = makeQuestion;
  window.TowerEngine.cleanMeaning = cleanMeaning;
  window.TowerEngine.chapterForFloor = chapterForFloor;
  window.TowerEngine.hasSavedRun = hasSavedRun;
  window.TowerEngine.loadRun = loadRun;
  window.TowerEngine.clearRun = clearRun;
  window.TowerEngine.getStats = getStats;
  window.TowerEngine.recordRun = recordRun;
})();