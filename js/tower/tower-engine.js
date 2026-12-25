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
    betTimer: null, betQuestion: null, betTier: null,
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

  /* ===== 词库加载 ===== */
  function loadWords(bookKey) {
    var books = (window.App && window.App.words && window.App.words.getBooks) ? window.App.words.getBooks() : [];
    var all = [];
    for (var i = 0; i < books.length; i++) {
      if (!bookKey || books[i].id === bookKey) all = all.concat(books[i].words || []);
    }
    state.allWords = all.filter(function (w) { return w && w.word && w.meaning; });
  }

  /* ===== 抽词器 ===== */
  function getChapterWords() {
    var ch = TD.CHAPTERS[state.chapter - 1];
    var r = ch.wordLenRange;
    var pool = state.allWords.filter(function (w) {
      var l = w.word.length; return l >= r[0] && l <= r[1];
    });
    return pool.length ? pool : state.allWords;
  }
  function wordProvider() {
    return {
      next: function () {
        if (state.chapter === 3 && state.nemesisWords.length && Math.random() < 0.4) {
          var i = Math.floor(Math.random() * state.nemesisWords.length);
          return state.nemesisWords.splice(i, 1)[0];
        }
        var pool = getChapterWords();
        return pool[Math.floor(Math.random() * pool.length)].word;
      },
      short: function () {
        var pool = state.allWords.filter(function (w) { return w.word.length >= 3 && w.word.length <= 5; });
        if (!pool.length) pool = state.allWords;
        return pool[Math.floor(Math.random() * pool.length)].word;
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
    state.monster = { type: type, hp: hp, maxHp: hp, atkDmg: atk, atkIntervalMs: ch.attackIntervalMs, flashMs: ch.flashMs };
  }

  /* ===== 战斗启停 ===== */
  function startCombat() {
    state.phase = 'combat';
    TC.start({ monster: state.monster, player: state, buffs: state.buffs, relics: state.relics, wordProvider: wordProvider(), onEmit: emit }, {
      onMonsterDead: onMonsterDead, onPlayerDead: onPlayerDead
    });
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
    var w = state.allWords[Math.floor(Math.random() * state.allWords.length)];
    var correct = cleanMeaning(w.meaning);
    var distract = [];
    for (var i = 0; i < state.allWords.length && distract.length < 3; i++) {
      var dm = cleanMeaning(state.allWords[i].meaning);
      if (dm && dm !== correct && distract.indexOf(dm) === -1) distract.push(dm);
    }
    var opts = shuffle([correct].concat(distract));
    state.betQuestion = { correct: correct, options: opts, correctIndex: opts.indexOf(correct) };
    state.betTimer = setTimeout(function () { submitBetAnswer(-1); }, TD.BET_TIERS[id].timeLimitMs);
    emit('bet_quiz', { question: state.betQuestion, tier: id });
  }
  function submitBetAnswer(idx) {
    clearTimeout(state.betTimer);
    var ok = idx === state.betQuestion.correctIndex;
    var tier = TD.BET_TIERS[state.betTier];
    if (ok) {
      if (state.betTier === 'tier1') { state.shield += 2; state.buffs.flashMsBonus = 500; }
      if (state.betTier === 'tier2') { state.buffs.damagePct = 0.4; state.buffs.goldPct = 0.5; }
      if (state.betTier === 'tier3') { state.buffs.damagePct = 1.0; state.buffs.stunStartPct = 0.5; state.buffs.goldPct = 1.0; }
      if (hasRelic('eye')) state.permanentAtkBonus += 2;
    } else {
      if (hasRelic('dice') && Math.random() < 0.5) {
        state.buffs.damagePct = 0.2; state.buffs.shield = 1;
      } else {
        if (state.betTier === 'tier1') state.buffs.attackSpeedPct = 0.1;
        if (state.betTier === 'tier2') state.buffs.flashMsHalf = true;
        if (state.betTier === 'tier3') { state.buffs.attackPlus = 1; state.buffs.tier3Fail = true; }
        state.debuffCount++;
      }
    }
    emit('bet_result', { success: ok });
    startCombat();
  }

  /* ===== 存档 ===== */
  function saveRun() {
    try {
      localStorage.setItem(SK.savedRun, JSON.stringify({
        hp: state.hp, maxHp: state.maxHp, shield: state.shield, gold: state.gold,
        potions: state.potions, potionHeal: state.potionHeal, relics: state.relics,
        permanentAtkBonus: state.permanentAtkBonus, wrongWords: state.wrongWords,
        nemesisWords: state.nemesisWords, chapter: state.chapter, stage: state.stage,
        debuffCount: state.debuffCount, bookKey: state.bookKey, phase: state.phase
      }));
    } catch (e) {}
  }
  function clearSave() { try { localStorage.removeItem(SK.savedRun); } catch (e) {} }
  function hasSavedRun() { try { return !!localStorage.getItem(SK.savedRun); } catch (e) { return false; } }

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
    state.phase = 'bet_select'; state.maxHp = 20; state.hp = 20; state.shield = 0;
    state.gold = 0; state.potions = 2; state.potionHeal = 4; state.relics = [];
    state.permanentAtkBonus = 0; state.wrongWords = []; state.nemesisWords = [];
    state.chapter = 1; state.stage = 1; state.debuffCount = 0; state.buffs = {};
    state.bookKey = bookKey; loadWords(bookKey); saveRun(); emit('bet_select', {});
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
  function pause() { if (TC) TC.pause(); }
  function resume() { if (TC) TC.resume(); }
  function abortRun() { if (TC) TC.stop(); state.phase = 'idle'; clearSave(); emit('abort', {}); }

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