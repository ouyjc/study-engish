/* ===== tower-engine.js：词塔试炼 v2.0 局内流转引擎，挂载到 window.TowerEngine =====
   职责：状态机流转、词库抽词、战前押注、战斗代理、战后结算、存档。
   依赖：window.TowerData, window.TowerCombat, window.App.words。
   约定：不使用 ES6 import/export。 */
(function () {
  var TD = window.TowerData;
  var TC = window.TowerCombat;
  var B = TD.BALANCE;
  var SK = TD.STORAGE_KEYS;

  /* ===== 内部状态 ===== */
  var state = {
    phase: 'idle', // idle|bet_select|bet_quiz|combat|reward|branch|camp|victory|defeat
    maxHp: 20, hp: 20, shield: 0, gold: 0, potions: 2, potionHeal: 4,
    relics: [], permanentAtkBonus: 0, wrongWords: [], nemesisWords: [],
    chapter: 1, stage: 1, debuffCount: 0,
    monster: null, buffs: {},
    betTimer: null, betQuestion: null, betTier: null, quizSettled: false,
    bookKey: null, allWords: []
  };
  var listeners = [];

  /* ===== 工具 ===== */
  function emit(type, payload) {
    var ev = { type: type, payload: payload || {}, state: getState() };
    for (var i = 0; i < listeners.length; i++) listeners[i](ev);
  }
  function shuffle(a) {
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  function pickN(a, n) { return shuffle(a.slice()).slice(0, n); }
  function hasRelic(id) { return state.relics.indexOf(id) >= 0; }
  function cleanMeaning(raw) {
    var s = String(raw || '');
    s = s.replace(/\[[^\]]*\]/g, '').replace(/<<[^>]*>>/g, '').replace(/（[^）]*）/g, '').replace(/\([^)]*\)/g, '');
    var p = s.split(/[；;，,]/).map(function (x) { return x.trim(); }).filter(Boolean);
    s = p.slice(0, 2).join('；') || String(raw || '').trim();
    return s.length > 16 ? s.slice(0, 16) : s;
  }

  /* ===== 词库加载 =====
     bookKey === 'all'：合并全部词书并去重；单本：仅该本。
     返回过滤后的词池（含 word + meaning）。调用方须先 ensure 加载。 */
  function collectWords(bookKey) {
    var books = (window.App && window.App.words && window.App.words.getBooks) ? window.App.words.getBooks() : [];
    var all = [];
    for (var i = 0; i < books.length; i++) {
      if (!bookKey || bookKey === 'all' || books[i].id === bookKey) all = all.concat(books[i].words || []);
    }
    var seen = {}, out = [];
    for (var j = 0; j < all.length; j++) {
      var w = all[j];
      if (!w || !w.word || !w.meaning) continue;
      var key = String(w.word).toLowerCase();
      if (seen[key]) continue;
      seen[key] = 1; out.push(w);
    }
    return out;
  }
  function loadWords(bookKey) { state.allWords = collectWords(bookKey); }

  /* ===== 抽词器 ===== */
  function getChapterWords() {
    var ch = TD.CHAPTERS[state.chapter - 1];
    var r = ch.wordLenRange;
    var pool = state.allWords.filter(function (w) {
      var l = w.word.length; return l >= r[0] && l <= r[1];
    });
    return pool.length ? pool : state.allWords;
  }
  /* 词对象统一映射为 {word, cn, phonetic}：中文取 meaning，音标取 phonetic（如有） */
  function toWordObj(w) {
    if (!w || !w.word) return { word: 'tower', cn: '' };
    return { word: String(w.word).toLowerCase(), cn: String(w.meaning || w.cn || ''), phonetic: String(w.phonetic || '') };
  }
  function wordProvider() {
    return {
      next: function () {
        if (state.chapter === 3 && state.nemesisWords.length && Math.random() < 0.4) {
          var i = Math.floor(Math.random() * state.nemesisWords.length);
          return toWordObj(state.nemesisWords.splice(i, 1)[0]);
        }
        var pool = getChapterWords();
        if (!pool.length) return { word: 'tower', cn: '' };
        return toWordObj(pool[Math.floor(Math.random() * pool.length)]);
      },
      short: function () {
        var pool = state.allWords.filter(function (w) { return w.word.length >= 3 && w.word.length <= 5; });
        if (!pool.length) pool = state.allWords;
        if (!pool.length) return { word: 'cat', cn: '' };
        return toWordObj(pool[Math.floor(Math.random() * pool.length)]);
      }
    };
  }

  /* ===== 怪物生成 ===== */
  function spawnMonster() {
    var ch = TD.CHAPTERS[state.chapter - 1];
    var s = state.stage;
    var hp, atk, type = 'normal';
    if (s === 5) { type = 'boss'; hp = [65, 95, 135][state.chapter - 1]; atk = [2, 3, 4][state.chapter - 1] + 1; }
    else if (s === 3) { type = Math.random() < 0.5 ? 'fog' : 'normal'; hp = [34, 50, 70][state.chapter - 1] + Math.floor(Math.random() * 5); atk = [2, 3, 4][state.chapter - 1]; }
    else if (s === 4) { type = 'nemesis'; hp = [34, 50, 70][state.chapter - 1] + Math.floor(Math.random() * 5); atk = [2, 3, 4][state.chapter - 1]; }
    else { hp = [24, 38, 54][state.chapter - 1] + Math.floor(Math.random() * 5); atk = [2, 3, 4][state.chapter - 1]; }
    /* 直接挂载验证过的完整图片路径，避免 UI 层再解析 chapter 索引 */
    var tpl = (type === 'normal') ? ch.normal[0] : ch[type];
    var img = tpl && tpl.img ? tpl.img : ch.normal[0].img;
    var name = tpl && tpl.name ? tpl.name : '';
    state.monster = { type: type, hp: hp, maxHp: hp, atkDmg: atk, atkIntervalMs: ch.attackIntervalMs, flashMs: ch.flashMs, img: img, name: name };
  }

  /* ===== 战斗启停 ===== */
  /* 延迟进战的 timer，切走/暂停/重开时必须清掉，防止误触发 */
  var combatDelayTimer = null;
  function clearCombatDelay() { if (combatDelayTimer) { clearTimeout(combatDelayTimer); combatDelayTimer = null; } }
  function startCombat() {
    clearCombatDelay();
    state.phase = 'combat';
    spawnMonster();
    TC.start({ monster: state.monster, player: state, buffs: state.buffs, relics: state.relics, wordProvider: wordProvider(), onEmit: emit }, {
      onMonsterDead: onMonsterDead, onPlayerDead: onPlayerDead
    });
    /* 同时 emit 'combat' 与 'combat_start'：UI 监听 'combat' 触发阶段渲染，'combat_start' 供音效/BGM */
    emit('combat', {});
    emit('combat_start', {});
  }
  function onMonsterDead() {
    var gold = state.monster.maxHp * 2 + (state.buffs.goldPct ? Math.floor(state.monster.maxHp * state.buffs.goldPct) : 0);
    state.gold += gold;
    if (state.chapter === 3 && state.stage === 5) { state.phase = 'victory'; clearSave(); emit('victory', {}); return; }
    if (state.stage === 5) {
      state.hp = Math.min(state.maxHp, state.hp + Math.floor(state.maxHp / 2));
      state.potions = 2; state.chapter++; state.stage = 1;
      state.phase = 'reward'; offerRelics(); emit('reward', {}); return;
    }
    state.phase = 'reward'; offerRelics(); emit('reward', {});
  }
  function onPlayerDead() { state.phase = 'defeat'; clearSave(); emit('defeat', {}); }

  /* ===== 遗物 ===== */
  function offerRelics() {
    var avail = TD.RELICS.filter(function (r) { return !hasRelic(r.id); });
    state.relicOffer = pickN(avail, 3);
  }
  function chooseRelic(id) {
    if (state.relicOffer) { state.relics.push(id); state.relicOffer = null; }
    advance();
  }
  function skipRelic() { state.relicOffer = null; advance(); }
  function advance() {
    if (state.stage === 3) { state.phase = 'branch'; emit('branch', {}); return; }
    state.stage++;
    state.phase = 'bet_select'; saveRun(); emit('bet_select', {});
  }

  /* ===== 分叉与营地 ===== */
  function chooseBranch(t) {
    if (t === 'battle') { state.stage = 4; state.phase = 'bet_select'; saveRun(); emit('bet_select', {}); }
    else { state.phase = 'camp'; emit('camp', {}); }
  }
  function chooseCampAction(a) {
    if (a === 'heal') state.hp = Math.min(state.maxHp, state.hp + Math.floor(state.maxHp * 0.4));
    else if (a === 'upgrade_potion') { state.potionHeal += 2; state.potions++; }
    else if (a === 'purify') state.nemesisWords = state.nemesisWords.slice(0, Math.max(0, state.nemesisWords.length - 2));
    state.stage = 5; state.phase = 'bet_select'; saveRun(); emit('bet_select', {});
  }

  /* ===== 押注 ===== */
  function chooseBetTier(id) {
    state.betTier = id;
    if (id === 'skip') { startCombat(); return; }
    state.phase = 'bet_quiz';
    state.quizSettled = false;
    /* 题干 = 英文原词；选项 = 4 个互不重复中文释义（1 正解 + 3 干扰） */
    var pool = state.allWords.length ? state.allWords : [{ word: 'tower', meaning: '塔' }];
    var w = pool[Math.floor(Math.random() * pool.length)];
    var correct = cleanMeaning(w.meaning);
    var distract = [];
    for (var i = 0; i < pool.length && distract.length < 3; i++) {
      var dm = cleanMeaning(pool[i].meaning);
      if (dm && dm !== correct && distract.indexOf(dm) === -1) distract.push(dm);
    }
    var opts = shuffle([correct].concat(distract));
    state.betQuestion = { word: w.word, correct: correct, options: opts, correctIndex: opts.indexOf(correct) };
    state.betTimer = setTimeout(function () { submitBetAnswer(-1); }, TD.BET_TIERS[id].timeLimitMs);
    emit('bet_quiz', { question: state.betQuestion, tier: id });
  }
  function submitBetAnswer(idx) {
    if (state.quizSettled) return;          /* 防重入：超时/点击只结算一次 */
    state.quizSettled = true;
    clearTimeout(state.betTimer); state.betTimer = null;
    var q = state.betQuestion;
    var ok = idx === q.correctIndex;
    var effectText = '';
    if (ok) {
      if (state.betTier === 'tier1') { state.shield += 2; state.buffs.flashMsBonus = 500; effectText = '护盾+2，闪记+0.5s'; }
      if (state.betTier === 'tier2') { state.buffs.damagePct = 0.4; state.buffs.goldPct = 0.5; effectText = '伤害+40%，金币+50%'; }
      if (state.betTier === 'tier3') { state.buffs.damagePct = 1.0; state.buffs.stunStartPct = 0.5; state.buffs.goldPct = 1.0; effectText = '伤害翻倍，眩晕开局，金币翻倍'; }
      if (hasRelic('eye')) { state.permanentAtkBonus += 2; effectText += '，鹰眼攻击+2'; }
    } else {
      if (hasRelic('dice') && Math.random() < 0.5) {
        state.buffs.damagePct = 0.2; state.buffs.shield = 1; effectText = '骰子保底：伤害+20%，护盾+1';
      } else {
        if (state.betTier === 'tier1') { state.buffs.attackSpeedPct = 0.1; effectText = '怪攻速+10%'; }
        if (state.betTier === 'tier2') { state.buffs.flashMsHalf = true; effectText = '闪记时间减半'; }
        if (state.betTier === 'tier3') { state.buffs.attackPlus = 1; state.buffs.tier3Fail = true; effectText = '怪攻+1，错字扣1血'; }
        state.debuffCount++;
      }
    }
    emit('bet_result', {
      success: ok, timeout: idx < 0, chosenIndex: idx, correctIndex: q.correctIndex,
      correctText: q.options[q.correctIndex], effectText: effectText
    });
    /* 让玩家看清对错与奖惩后再进战斗；timer 可被 abort/pause/startNewRun 清掉 */
    clearCombatDelay();
    combatDelayTimer = setTimeout(function () { combatDelayTimer = null; startCombat(); }, 1000);
  }

  /* ===== 存档 ===== */
  var RUN_VERSION = 2;
  function saveRun() {
    try {
      localStorage.setItem(SK.savedRun, JSON.stringify({
        version: RUN_VERSION,
        hp: state.hp, maxHp: state.maxHp, shield: state.shield, gold: state.gold,
        potions: state.potions, potionHeal: state.potionHeal, relics: state.relics,
        permanentAtkBonus: state.permanentAtkBonus, wrongWords: state.wrongWords,
        nemesisWords: state.nemesisWords, chapter: state.chapter, stage: state.stage,
        debuffCount: state.debuffCount, bookKey: state.bookKey, phase: state.phase
      }));
    } catch (e) {}
  }
  function clearSave() { try { localStorage.removeItem(SK.savedRun); } catch (e) {} }
  /* 严格校验：存在 + version===2 + 状态非终态 + hp>0 + chapter/stage 合法；否则清理并返回 false */
  function hasSavedRun() {
    var raw;
    try { raw = localStorage.getItem(SK.savedRun); } catch (e) { return false; }
    if (!raw) return false;
    var s;
    try { s = JSON.parse(raw); } catch (e) { clearSave(); return false; }
    if (!s || s.version !== RUN_VERSION) { clearSave(); return false; }
    if (s.phase === 'idle' || s.phase === 'victory' || s.phase === 'defeat') { clearSave(); return false; }
    if (!(s.hp > 0)) { clearSave(); return false; }
    if (!(s.chapter >= 1 && s.chapter <= 3) || !(s.stage >= 1 && s.stage <= 5)) { clearSave(); return false; }
    return true;
  }

  /* ===== 对外接口 ===== */
  function on(fn) { listeners.push(fn); }
  function off(fn) { listeners = listeners.filter(function (f) { return f !== fn; }); }
  function getState() {
    var snap = TC ? TC.getSnapshot() : null;
    var out = Object.assign({}, state);
    if (snap) out.combat = snap;
    return out;
  }
  function startNewRun(bookKey) {
    /* 彻底重置：血量/遗物/关卡/状态 + 清理旧定时器 */
    if (TC) TC.stop();
    clearCombatDelay();
    clearTimeout(state.betTimer); state.betTimer = null;
    state.phase = 'bet_select'; state.maxHp = 20; state.hp = 20; state.shield = 0;
    state.gold = 0; state.potions = 2; state.potionHeal = 4; state.relics = [];
    state.permanentAtkBonus = 0; state.wrongWords = []; state.nemesisWords = [];
    state.chapter = 1; state.stage = 1; state.debuffCount = 0; state.buffs = {};
    state.quizSettled = false; state.monster = null; state.relicOffer = null;
    state.bookKey = bookKey || 'all';
    /* 词库为空则严禁进入战斗：先 ensure 加载，再合并 */
    var W = window.App && window.App.words;
    if (W) {
      if (bookKey === 'all') { if (W.ensureBooks) W.ensureBooks(); }
      else { if (W.ensureBook) W.ensureBook(bookKey); }
    }
    loadWords(bookKey);
    saveRun(); emit('bet_select', {});
  }
  function resumeRun() {
    try {
      var s = JSON.parse(localStorage.getItem(SK.savedRun));
      if (!s) return false;
      Object.keys(s).forEach(function (k) { state[k] = s[k]; });
      loadWords(state.bookKey);
      if (state.phase === 'bet_select') emit('bet_select', {});
      return true;
    } catch (e) { return false; }
  }
  function inputLetter(ch) { if (TC) TC.inputLetter(ch); }
  function triggerFlashback() { if (TC) TC.triggerFlashback(); }
  function usePotion() {
    if (state.potions > 0 && state.hp < state.maxHp) {
      state.potions--; state.hp = Math.min(state.maxHp, state.hp + state.potionHeal);
      emit('potion_used', {});
    }
  }
  function getRunePadLetters() { return TC ? TC.getRunePadLetters() : []; }
  function pause() { clearCombatDelay(); if (TC) TC.pause(); }
  function resume() { if (TC) TC.resume(); }
  function abortRun() { clearCombatDelay(); if (TC) TC.stop(); state.phase = 'idle'; clearSave(); emit('abort', {}); }

  window.TowerEngine = {
    on: on, off: off, getState: getState,
    startNewRun: startNewRun, resumeRun: resumeRun, hasSavedRun: hasSavedRun,
    chooseBetTier: chooseBetTier, submitBetAnswer: submitBetAnswer,
    inputLetter: inputLetter, triggerFlashback: triggerFlashback, usePotion: usePotion,
    getRunePadLetters: getRunePadLetters,
    chooseRelic: chooseRelic, skipRelic: skipRelic, chooseBranch: chooseBranch,
    chooseCampAction: chooseCampAction,
    pause: pause, resume: resume, abortRun: abortRun
  };
})();