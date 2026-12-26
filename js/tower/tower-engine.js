/* ===== tower-engine.js：词塔试炼 v3.1 纯回合制（怪物亮招甩词 → 玩家破招反击） =====
   挂载 window.TowerEngine，零 requestAnimationFrame，严禁 ES6 import/export */
(function () {
  'use strict';
  var TD = window.TowerData;
  var SK = TD.SKILLS || {}, BOUNTIES = TD.BOUNTIES || {}, CHAPTERS = TD.CHAPTERS || [];
  var listeners = [];
  var state = null;
  var quizTimer = null;     /* 四选一倒计时 */
  var failTimer = null;     /* 破招正解停留 */
  var turnTimer = null;     /* 回合切换缓冲 */
  var deathTimer = null;    /* 击杀消散缓冲 */
  var quizLocked = false;   /* 防重入锁 */
  var failReadyAt = 0;      /* 防误触缓冲时间戳 */

  var FALLBACK_WORDS = [
    { word: 'blade', cn: '刀刃；剑锋', phonetic: '/bleɪd/' },
    { word: 'flame', cn: '火焰；烈焰', phonetic: '/fleɪm/' },
    { word: 'stone', cn: '石头；岩石', phonetic: '/stəʊn/' },
    { word: 'crown', cn: '王冠；加冕', phonetic: '/kraʊn/' },
    { word: 'storm', cn: '风暴；暴风雨', phonetic: '/stɔːm/' },
    { word: 'ghost', cn: '幽灵；鬼魂', phonetic: '/ɡəʊst/' },
    { word: 'shadow', cn: '阴影；暗影', phonetic: '/ˈʃædəʊ/' },
    { word: 'knight', cn: '骑士；武士', phonetic: '/naɪt/' },
    { word: 'shield', cn: '盾牌；护盾', phonetic: '/ʃiːld/' },
    { word: 'castle', cn: '城堡；堡垒', phonetic: '/ˈkɑːsl/' },
    { word: 'curse', cn: '诅咒；祸根', phonetic: '/kɜːs/' },
    { word: 'spark', cn: '火花；闪光', phonetic: '/spɑːk/' },
    { word: 'ember', cn: '余烬；灰烬', phonetic: '/ˈembə/' },
    { word: 'raven', cn: '渡鸦；乌鸦', phonetic: '/ˈreɪvn/' },
    { word: 'abyss', cn: '深渊；无底洞', phonetic: '/əˈbɪs/' },
    { word: 'relic', cn: '遗物；圣遗物', phonetic: '/ˈrelɪk/' }
  ];

  function emit(type, payload) {
    var ev = { type: type, payload: payload || {}, state: getState() };
    for (var i = 0; i < listeners.length; i++) {
      try { listeners[i](ev); } catch (e) { if (window.console) console.error('[TowerEngine listener]', e); }
    }
  }
  function shuffle(a) {
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function clearAllTimers() {
    if (quizTimer) { clearTimeout(quizTimer); quizTimer = null; }
    if (failTimer) { clearTimeout(failTimer); failTimer = null; }
    if (turnTimer) { clearTimeout(turnTimer); turnTimer = null; }
    if (deathTimer) { clearTimeout(deathTimer); deathTimer = null; }
  }
  function clearQuizTimer() { if (quizTimer) { clearTimeout(quizTimer); quizTimer = null; } }
  function hasRelic(id) { return !!(state && state.relics && state.relics.indexOf(id) >= 0); }
  function relic(id) {
    for (var i = 0; i < TD.RELICS.length; i++) if (TD.RELICS[i].id === id) return TD.RELICS[i];
    return null;
  }
  function hasTrait(t) { return !!(state && state.monster && state.monster.traits && state.monster.traits.indexOf(t) >= 0); }
  function cleanMeaning(raw) {
    var s = String(raw || '');
    s = s.replace(/\[[^\]]*\]/g, '').replace(/<<[^>]*>>/g, '').replace(/（[^）]*）/g, '').replace(/\([^)]*\)/g, '');
    var p = s.split(/[；;，,]/).map(function (x) { return x.trim(); }).filter(Boolean);
    s = p.slice(0, 2).join('；') || String(raw || '').trim();
    return s.length > 18 ? s.slice(0, 18) : s;
  }
  function isAlphaWord(w) { return /^[a-zA-Z]{3,14}$/.test(String(w || '')); }

  /* ===== 词库加载与安全抽词 ===== */
  function collectWords(bookKey) {
    var W = window.App && window.App.words;
    var books = (W && W.getBooks) ? W.getBooks() : [];
    var all = [];
    for (var i = 0; i < books.length; i++) {
      if (!bookKey || bookKey === 'all' || books[i].id === bookKey) {
        var bw = books[i].words;
        if (!bw && W && W.getBookWords) bw = W.getBookWords(books[i].id);
        if (bw && bw.length) all = all.concat(bw);
      }
    }
    if (!all.length && W && W.allWords && W.allWords.length) all = W.allWords.slice();
    var seen = {}, out = [];
    for (var j = 0; j < all.length; j++) {
      var w = all[j];
      if (!w || !w.word || !(w.meaning || w.cn) || !isAlphaWord(w.word)) continue;
      var key = String(w.word).toLowerCase();
      if (seen[key]) continue;
      seen[key] = 1;
      out.push({ word: key, cn: cleanMeaning(w.meaning || w.cn), phonetic: String(w.phonetic || '') });
    }
    return out.length ? out : FALLBACK_WORDS.slice();
  }
  function loadWordsAsync(bookKey, done) {
    var W = window.App && window.App.words;
    var p = null;
    try {
      if (W) {
        if (!bookKey || bookKey === 'all') {
          if (W.ensureBooks) p = W.ensureBooks();
        } else if (W.ensureBook) {
          p = W.ensureBook(bookKey);
        }
      }
    } catch (e) {}
    function finish() {
      if (state) state.allWords = collectWords(bookKey);
      if (done) done();
    }
    if (p && typeof p.then === 'function') p.then(finish, finish);
    else finish();
  }
  function chapterWords() {
    var ch = CHAPTERS[state.chapter - 1];
    var r = (ch && ch.wordLenRange) ? ch.wordLenRange : [4, 7];
    var pool = (state.allWords || []).filter(function (w) { return w.word.length >= r[0] && w.word.length <= r[1]; });
    return pool.length ? pool : (state.allWords && state.allWords.length ? state.allWords : FALLBACK_WORDS);
  }
  function drawWord(preferWrong) {
    var maxTries = 50, i, w;
    var lastW = state.lastWord || '';
    if (preferWrong && state.wrongWords.length && Math.random() < 0.72) {
      for (i = 0; i < maxTries; i++) {
        w = state.wrongWords[Math.floor(Math.random() * state.wrongWords.length)];
        if (w && w.word && isAlphaWord(w.word) && (state.wrongWords.length === 1 || w.word !== lastW)) {
          state.lastWord = w.word;
          return { word: w.word, cn: w.cn || w.meaning || '？', phonetic: w.phonetic || '', isNemesisWord: true };
        }
      }
    }
    var pool = chapterWords();
    for (i = 0; i < maxTries && pool.length; i++) {
      w = pool[Math.floor(Math.random() * pool.length)];
      if (w && w.word && isAlphaWord(w.word) && (pool.length === 1 || w.word !== lastW)) {
        state.lastWord = w.word;
        return { word: w.word, cn: w.cn, phonetic: w.phonetic || '', isNemesisWord: false };
      }
    }
    var fb = FALLBACK_WORDS[Math.floor(Math.random() * FALLBACK_WORDS.length)];
    state.lastWord = fb.word;
    return { word: fb.word, cn: fb.cn, phonetic: fb.phonetic, isNemesisWord: false };
  }

  /* ===== 存档 ===== */
  function saveRun() {
    if (!state) return;
    try {
      var copy = {};
      for (var k in state) {
        if (!Object.prototype.hasOwnProperty.call(state, k)) continue;
        if (k === 'allWords' || k === 'relicAfter' || k === 'waitingContinue') continue;
        copy[k] = state[k];
      }
      localStorage.setItem(TD.SAVE_KEY, JSON.stringify({ version: TD.SAVE_VERSION, state: copy }));
    } catch (e) {}
  }
  function clearRun() { try { localStorage.removeItem(TD.SAVE_KEY); } catch (e) {} }
  function hasSavedRun() {
    try {
      var s = JSON.parse(localStorage.getItem(TD.SAVE_KEY));
      if (!s || s.version !== TD.SAVE_VERSION || !s.state) return false;
      var st = s.state;
      if (['idle', 'victory', 'defeat'].indexOf(st.phase) >= 0) return false;
      if (!(st.player && st.player.hp > 0)) return false;
      if (!(st.chapter >= 1 && st.chapter <= 3 && st.stage >= 1 && st.stage <= 5)) return false;
      return true;
    } catch (e) { return false; }
  }

  /* ===== 状态构造 ===== */
  function baseState(bookKey) {
    return {
      version: TD.SAVE_VERSION, phase: 'idle', bookKey: bookKey || 'all',
      chapter: 1, stage: 1,
      player: {
        hp: TD.START_HP, maxHp: TD.START_HP, shield: 0, atkBonus: 0,
        soul: 0, potions: TD.POTION_MAX, potionHeal: TD.POTION_HEAL
      },
      gold: TD.START_GOLD, relics: [], wrongWords: [], nemesisWords: [],
      bounty: 'none', monster: null, question: null, waitingContinue: false,
      relicOffer: null, supplyOffer: null, shop: null,
      pendingSoul: 0, lastRewardGold: 0, lastWord: '', allWords: []
    };
  }
  function getState() { return state || { phase: 'idle' }; }

  /* ===== 怪物初始化与意图 ===== */
  function initMonster(defId) {
    var ch = CHAPTERS[state.chapter - 1];
    var def = ch.monsters[defId] || ch.monsters[Object.keys(ch.monsters)[0]];
    var hp = def.hp, atk = def.atk;
    if (state.bounty === 'greed' && BOUNTIES.greed) hp = Math.round(hp * (BOUNTIES.greed.hpMult || 1.25));
    if (state.bounty === 'death' && BOUNTIES.death) atk += (BOUNTIES.death.atkAdd || 2);
    state.monster = {
      id: def.id, name: def.name, img: def.img, hp: hp, maxHp: hp, atk: atk,
      shield: 0, traits: def.traits.slice(), intents: def.intents.slice(),
      intentIdx: 0, stun: 0, burn: 0, phase2: false, gold: def.gold.slice()
    };
    if (state.pendingSoul > 0) {
      state.player.soul = Math.min(TD.MAX_SOUL, state.player.soul + state.pendingSoul);
      state.pendingSoul = 0;
    }
    if (hasRelic('sword')) {
      state.player.soul = Math.min(TD.MAX_SOUL, state.player.soul + (relic('sword').soulStart || 1));
    }
  }
  function curIntent() {
    var m = state.monster;
    if (!m || !m.intents || !m.intents.length) return 'atk';
    return m.intents[m.intentIdx % m.intents.length];
  }
  function intentLabel() {
    var m = state.monster;
    if (!m) return '';
    if (m.stun > 0) return '💫 眩晕破防（追击 ×1.5）';
    var it = curIntent();
    if (it === 'heavy') return '💀 蓄力重击 ' + Math.round(m.atk * 1.4) + '（四选一弹反）';
    if (it === 'shield') return '🛡️ 举盾 +10（破招打断）';
    if (it === 'gaze') return '👁️ 血眼凝视（错字受击）';
    return '⚔️ 攻击 ' + m.atk;
  }

  /* ===== 出题器与符文盘 ===== */
  function blankWord(w, mode) {
    var word = w.word, n = word.length;
    var ratio = mode === 'punish' ? 0.35 : (0.38 + Math.random() * 0.18);
    var hide = Math.max(1, Math.round(n * ratio));
    var idxs = [];
    for (var i = 0; i < n; i++) idxs.push(i);
    shuffle(idxs);
    var mask = [];
    for (i = 0; i < n; i++) mask.push(false);
    for (i = 0; i < idxs.length && i < hide; i++) mask[idxs[i]] = true;
    if (mode !== 'punish' && hasTrait('decay')) {
      for (i = 0; i < n; i++) if ('aeiou'.indexOf(word[i]) >= 0) mask[i] = true;
    }
    if (mode !== 'punish' && (hasTrait('scramble') || hasTrait('fog'))) {
      for (i = 0; i < n; i++) mask[i] = true;
    }
    if (hasRelic('scroll') && n > 2) { mask[0] = false; mask[n - 1] = false; }
    var anyBlank = false;
    for (i = 0; i < n; i++) if (mask[i]) { anyBlank = true; break; }
    if (!anyBlank) mask[Math.floor(n / 2)] = true;
    var disp = '';
    for (i = 0; i < n; i++) disp += mask[i] ? '_' : word[i];
    return { display: disp, mask: mask };
  }
  function buildPadLetters(word, mask) {
    var needed = [];
    for (var i = 0; i < word.length; i++) {
      if (mask[i] && needed.indexOf(word[i]) === -1) needed.push(word[i]);
    }
    var alpha = 'abcdefghijklmnopqrstuvwxyz';
    var targetLen = Math.max(8, needed.length + 2);
    if (targetLen > 12) targetLen = needed.length;
    var distract = [], tries = 80;
    while (needed.length + distract.length < targetLen && tries-- > 0) {
      var c = alpha[Math.floor(Math.random() * 26)];
      if (needed.indexOf(c) === -1 && distract.indexOf(c) === -1) distract.push(c);
    }
    return shuffle(needed.concat(distract));
  }
  function makeSpelling(w, mode) {
    var b = blankWord(w, mode);
    var typed = [];
    for (var i = 0; i < w.word.length; i++) typed.push('');
    var isPunish = mode === 'punish';
    var scrambled = !isPunish && hasTrait('scramble');
    var isFog = !isPunish && hasTrait('fog');
    var isFlash = !isPunish && !isFog && !scrambled && hasTrait('flash');
    var scrambleLetters = scrambled ? shuffle(w.word.split('')) : null;
    var padLetters = buildPadLetters(w.word, b.mask);
    state.question = {
      kind: 'spell',
      mode: mode,
      word: w.word,
      cn: w.cn,
      phonetic: w.phonetic || '',
      display: b.display,
      mask: b.mask,
      typed: typed,
      strikes: 0,
      maxStrikes: TD.MAX_STRIKES + (hasRelic('scroll') ? (relic('scroll').strikesAdd || 1) : 0),
      hideEnglish: isFog,
      isFlash: isFlash,
      scrambled: scrambled,
      scrambleLetters: scrambleLetters,
      isNemesisWord: !!w.isNemesisWord,
      padLetters: padLetters
    };
  }
  function makeQuiz(w) {
    var correct = w.cn || '？';
    var distract = [], maxTries = 60, i;
    var pool = (state.allWords && state.allWords.length >= 4) ? state.allWords : FALLBACK_WORDS;
    for (i = 0; i < maxTries && distract.length < 3; i++) {
      var c = pool[Math.floor(Math.random() * pool.length)];
      var cm = c && c.cn;
      if (cm && cm !== correct && distract.indexOf(cm) === -1) distract.push(cm);
    }
    for (i = 0; i < FALLBACK_WORDS.length && distract.length < 3; i++) {
      var fm = FALLBACK_WORDS[i].cn;
      if (fm !== correct && distract.indexOf(fm) === -1) distract.push(fm);
    }
    var opts = shuffle([correct].concat(distract));
    var correctIdx = opts.indexOf(correct);
    var time = 6000;
    if (hasTrait('haste')) time = 4000;
    if (hasRelic('lens')) time += (relic('lens').timeAdd || 3) * 1000;
    var exclude = -1;
    if (hasRelic('lens')) {
      for (i = 0; i < opts.length; i++) if (i !== correctIdx) { exclude = i; break; }
    }
    state.question = {
      kind: 'quiz',
      mode: 'parry',
      word: w.word,
      cn: w.cn,
      phonetic: w.phonetic || '',
      display: w.word,
      options: opts,
      correctIndex: correctIdx,
      timeMs: time,
      hideEnglish: hasTrait('fog'),
      exclude: exclude,
      isNemesisWord: !!w.isNemesisWord,
      strikes: 0,
      maxStrikes: 1
    };
    clearQuizTimer();
    quizLocked = false;
    quizTimer = setTimeout(function () { submitQuizOption(-1); }, time);
  }

  function prepareMonsterAttack(shouldEmit) {
    var m = state.monster;
    if (!m || m.hp <= 0 || state.player.hp <= 0) return;
    quizLocked = false;
    if (m.stun > 0) {
      makeSpelling(drawWord(false), 'punish');
    } else if (curIntent() === 'heavy') {
      makeQuiz(drawWord(hasTrait('nemesis')));
    } else {
      makeSpelling(drawWord(hasTrait('nemesis')), 'counter');
    }
    if (shouldEmit) {
      emit('turn_start', { intent: intentLabel() });
      emit('question_ready', { kind: state.question.kind, mode: state.question.mode });
    }
  }

  /* ===== 战斗主流程 ===== */
  function startCombat() {
    clearAllTimers();
    quizLocked = false;
    state.phase = 'combat';
    state.waitingContinue = false;
    state.player.shield = 0;
    var node = CHAPTERS[state.chapter - 1].nodes[state.stage - 1];
    var defId = node.monster || node.elite;
    initMonster(defId);
    prepareMonsterAttack(false);
    emit('phase_change', { phase: 'combat' });
    saveRun();
  }
  function enterBounty() {
    clearAllTimers();
    quizLocked = false;
    state.question = null;
    state.waitingContinue = false;
    state.phase = 'bounty_select';
    emit('phase_change', { phase: 'bounty_select' });
  }
  function chooseBounty(bountyId) {
    if (!state || state.phase !== 'bounty_select') return;
    state.bounty = BOUNTIES[bountyId] ? bountyId : 'none';
    startCombat();
  }

  function selectAction(actionId) {
    if (actionId === 'soul_burst') useSoulBurst();
  }

  /* 随时可用的王牌：魂火爆发（满 3 格劈穿甲天雷 + 强破当前生词/打断怪物回合） */
  function useSoulBurst() {
    if (!state || state.phase !== 'combat' || quizLocked) return false;
    var cost = (SK.soul_burst && SK.soul_burst.soulCost) ? SK.soul_burst.soulCost : TD.MAX_SOUL;
    if (state.player.soul < cost) return false;
    quizLocked = true;
    clearQuizTimer();
    state.player.soul -= cost;
    var dmg = 22 + state.player.atkBonus + (hasRelic('sword') ? (relic('sword').dmgAdd || 3) * 2 : 0);
    emit('soul_burst_hit', { dmg: dmg });
    dealToMonster(dmg, 'soul_burst', true, true);
    if (!state || state.monster.hp <= 0 || state.phase !== 'combat') return true;
    scheduleNextTurn(650);
    return true;
  }

  function findNextSlot(q) {
    for (var i = 0; i < q.mask.length; i++) if (q.mask[i] && !q.typed[i]) return i;
    return -1;
  }

  function inputLetter(ch) {
    if (!state || state.phase !== 'combat' || quizLocked) return;
    var q = state.question;
    if (!q || q.kind !== 'spell') return;
    ch = String(ch || '').toLowerCase();
    if (!/^[a-z]$/.test(ch)) return;
    var pos = findNextSlot(q);
    if (pos < 0) return;
    if (ch === q.word[pos]) {
      q.typed[pos] = ch;
      var nextPos = findNextSlot(q);
      emit('letter_hit', { pos: pos, ch: ch, nextPos: nextPos });
      if (nextPos < 0) finishSpelling(q.strikes === 0);
    } else {
      q.strikes++;
      emit('letter_miss', { strikes: q.strikes, pos: pos });
      if (hasTrait('gaze')) hurtPlayer(1, 'gaze');
      if (state.player.hp <= 0) return;
      if (q.strikes >= q.maxStrikes) failQuestion(-1);
    }
  }

  function finishSpelling(perfect) {
    var q = state.question;
    var m = state.monster;
    quizLocked = true;
    clearQuizTimer();
    var it = curIntent();
    var wasStunned = m.stun > 0;
    var critDmg = (SK.strike && SK.strike.critDmg) ? SK.strike.critDmg : 11;
    var baseDmg = (SK.strike && SK.strike.baseDmg) ? SK.strike.baseDmg : 8;
    var soulGain = (SK.strike && SK.strike.soulGain) ? SK.strike.soulGain : 1;
    var dmg = perfect ? critDmg : Math.floor(baseDmg * 0.75);
    if (wasStunned) {
      dmg = Math.round(dmg * 1.5);
      if (hasRelic('hourglass')) dmg = Math.round(dmg * 1.3);
    }
    if (q.isNemesisWord) {
      dmg = Math.round(dmg * 2);
      removeWrongWord(q.word);
    }
    if (perfect) {
      state.player.soul = Math.min(TD.MAX_SOUL, state.player.soul + soulGain);
      dealToMonster(dmg, wasStunned ? 'heavy' : 'strike', true, wasStunned);
      if (state.monster.hp > 0 && hasRelic('quill')) dealToMonster(relic('quill').dmg || 4, 'quill', false, false);
      if (state.monster.hp > 0 && hasRelic('ink') && (wasStunned || dmg >= 14)) state.monster.burn = Math.max(state.monster.burn, 3);
      if (state.monster.hp <= 0) return;
      scheduleNextTurn(620);
    } else {
      dealToMonster(dmg, 'strike', false, false);
      if (state.monster.hp <= 0) return;
      if (!wasStunned) {
        if (it === 'shield') {
          m.shield += 5;
          emit('monster_shield', { shield: 5 });
        } else {
          var half = Math.max(1, Math.floor(m.atk / 2));
          hurtPlayer(half, it);
          emit('monster_attack', { dmg: half, intent: it, glancing: true });
        }
      }
      if (state.player.hp <= 0) return;
      scheduleNextTurn(680);
    }
  }

  function submitQuizOption(idx) {
    if (!state || state.phase !== 'combat' || quizLocked) return;
    var q = state.question;
    if (!q || q.kind !== 'quiz') return;
    if (idx === q.exclude) return;
    quizLocked = true;
    clearQuizTimer();
    var ok = idx === q.correctIndex;
    if (ok) {
      var dmg = (SK.guard && SK.guard.parryDmg) ? SK.guard.parryDmg : 8;
      var stun = hasRelic('hourglass') ? (relic('hourglass').stunTurns || 2) : ((SK.guard && SK.guard.parryStun) ? SK.guard.parryStun : 1);
      state.monster.stun = stun;
      state.player.soul = Math.min(TD.MAX_SOUL, state.player.soul + 1);
      if (q.isNemesisWord) removeWrongWord(q.word);
      emit('parry_success', { dmg: dmg, stun: stun, correctIndex: q.correctIndex, chosenIndex: idx });
      dealToMonster(dmg, 'parry', true, true);
      if (hasRelic('ring')) healPlayer(relic('ring').heal || 3);
      if (state.monster.hp > 0 && hasRelic('bracer')) dealToMonster(relic('bracer').dmg || 8, 'thunder', false, true);
      if (state.monster.hp <= 0) return;
      scheduleNextTurn(750);
    } else {
      failQuestion(idx);
    }
  }

  function skipQuestion() {
    if (!state || state.phase !== 'combat' || quizLocked || !state.question) return;
    failQuestion(-1);
  }

  function recordWrongWord(q) {
    if (!q || !q.word) return;
    for (var i = 0; i < state.wrongWords.length; i++) {
      if (state.wrongWords[i].word === q.word) return;
    }
    state.wrongWords.push({ word: q.word, cn: q.cn || '？', phonetic: q.phonetic || '' });
  }
  function removeWrongWord(word) {
    state.wrongWords = state.wrongWords.filter(function (w) { return w.word !== word; });
  }

  function failQuestion(chosenIndex) {
    var q = state.question;
    var m = state.monster;
    quizLocked = true;
    clearQuizTimer();
    recordWrongWord(q);
    var exempt = hasRelic('dice') && Math.random() < (relic('dice').chance || 0.4);
    emit('question_failed', {
      word: q.word,
      meaning: q.cn,
      phonetic: q.phonetic || '',
      exempt: exempt,
      correctIndex: q.kind === 'quiz' ? q.correctIndex : -1,
      chosenIndex: chosenIndex
    });
    if (exempt) {
      dealToMonster(relic('dice').dmg || 5, 'dice', false, false);
      if (state.monster.hp <= 0) return;
    } else if (m.stun <= 0) {
      var it = curIntent();
      if (it === 'shield') {
        m.shield += 10;
        emit('monster_shield', { shield: 10 });
      } else {
        var atkDmg = it === 'heavy' ? Math.round(m.atk * 1.4) : m.atk;
        hurtPlayer(atkDmg, it);
        emit('monster_attack', { dmg: atkDmg, intent: it });
      }
      if (state.player.hp > 0 && state.bounty === 'death') {
        hurtPlayer((BOUNTIES.death && BOUNTIES.death.failHp) || 2, 'bounty');
      }
      if (state.player.hp <= 0) return;
    }
    state.waitingContinue = true;
    failReadyAt = Date.now() + 350;
  }

  function continueAfterFail() {
    if (!state || state.phase !== 'combat' || !state.waitingContinue) return false;
    if (Date.now() < failReadyAt) return false;
    if (!state.player || state.player.hp <= 0) return false;
    state.waitingContinue = false;
    advanceTurn();
    return true;
  }

  function scheduleNextTurn(ms) {
    if (turnTimer) clearTimeout(turnTimer);
    turnTimer = setTimeout(function () {
      turnTimer = null;
      advanceTurn();
    }, ms);
  }

  function advanceTurn() {
    if (!state || state.phase !== 'combat' || !state.monster) return;
    state.waitingContinue = false;
    var m = state.monster;
    if (m.hp <= 0 || state.player.hp <= 0) return;
    if (m.burn > 0) {
      m.burn--;
      var bd = (relic('ink') && relic('ink').burnDmg) ? relic('ink').burnDmg : 3;
      m.hp -= bd;
      emit('burn_tick', { dmg: bd });
      if (m.hp <= 0) { m.hp = 0; monsterDefeated(); return; }
    }
    if (m.stun > 0) m.stun--;
    else m.intentIdx++;
    if (!hasRelic('badge')) state.player.shield = 0;
    else state.player.shield = Math.floor(state.player.shield * (relic('badge').shieldPct || 0.5));
    prepareMonsterAttack(true);
    saveRun();
  }

  function dealToMonster(dmg, src, perfect, pierce) {
    var m = state.monster;
    if (!m || m.hp <= 0) return;
    var total = Math.max(1, dmg + state.player.atkBonus);
    if (!pierce && m.shield > 0) {
      var ab = Math.min(m.shield, total);
      m.shield -= ab;
      total -= ab;
    }
    m.hp -= total;
    emit('player_attack', { skill: src, dmg: total, perfect: !!perfect });
    if (m.hp > 0 && perfect && m.hp <= m.maxHp * TD.EXECUTE_THRESHOLD) {
      m.hp = 0;
      var g = 10 + (hasRelic('crown') ? (relic('crown').goldBonus || 15) : 0);
      state.gold += g;
      emit('execute_kill', { gold: g });
    }
    if (m.hp <= 0) { m.hp = 0; monsterDefeated(); return; }
    if (hasTrait('phase2') && !m.phase2 && m.hp <= m.maxHp * 0.5) {
      m.phase2 = true;
      m.shield += 10;
      m.intents = ['heavy', 'atk', 'heavy'];
      m.intentIdx = 0;
      emit('monster_shield', { shield: 10, phase2: true });
    }
  }

  function hurtPlayer(dmg, src) {
    var p = state.player;
    if (p.hp <= 0) return;
    if (p.shield > 0) {
      var ab = Math.min(p.shield, dmg);
      p.shield -= ab;
      dmg -= ab;
      if (hasRelic('badge') && src !== 'gaze' && state.monster && state.monster.hp > 0) {
        dealToMonster(relic('badge').reflect || 3, 'reflect', false, false);
      }
    }
    if (dmg > 0) {
      p.hp = Math.max(0, p.hp - dmg);
      emit('player_hurt', { dmg: dmg, src: src });
    }
    if (p.hp <= 0) playerDefeated();
  }

  function healPlayer(n) {
    var p = state.player;
    p.hp = Math.min(p.maxHp, p.hp + n);
    emit('potion_used', { heal: n, free: true });
  }

  /* ===== 击杀与奖励（850ms 死亡消散演出） ===== */
  function monsterDefeated() {
    clearAllTimers();
    quizLocked = true;
    state.waitingContinue = false;
    state.question = null;
    var m = state.monster;
    if (hasRelic('watch')) healPlayer(relic('watch').heal || 2);
    var g = m.gold[0] + Math.floor(Math.random() * (m.gold[1] - m.gold[0] + 1));
    if (state.bounty !== 'none' && BOUNTIES[state.bounty]) g = Math.round(g * (BOUNTIES[state.bounty].goldMult || 1));
    if (state.bounty === 'death' && BOUNTIES.death && BOUNTIES.death.potionDrop) {
      var pMax = TD.POTION_MAX + (hasRelic('watch') ? 1 : 0);
      if (state.player.potions < pMax) state.player.potions += BOUNTIES.death.potionDrop;
      else g += 20;
    }
    if (hasRelic('eye') && state.bounty !== 'none') state.player.atkBonus += (relic('eye').dmgAdd || 2);
    var node = CHAPTERS[state.chapter - 1].nodes[state.stage - 1];
    if (node.type === 'branch' && m.id === node.elite) {
      g += 35 + Math.floor(Math.random() * 16);
    }
    state.gold += g;
    state.lastRewardGold = g;
    emit('monster_defeated', { id: m.id, name: m.name, gold: g, isBoss: node.type === 'boss' });
    deathTimer = setTimeout(function () {
      deathTimer = null;
      if (!state || state.phase !== 'combat') return;
      if (node.type === 'branch' && m.id === node.elite) {
        offerRelics(function () { nextStage(); });
      } else if (node.type === 'boss') {
        if (state.chapter >= 3) {
          state.phase = 'victory';
          clearRun();
          emit('phase_change', { phase: 'victory' });
        } else {
          offerRelics(function () {
            healPlayer(Math.round(state.player.maxHp * 0.5));
            state.player.potions = TD.POTION_MAX + (hasRelic('watch') ? 1 : 0);
            nextStage();
          });
        }
      } else if (node.type === 'fog') {
        state.supplyOffer = shuffle(TD.SUPPLY_REWARDS.slice());
        state.phase = 'supply_reward';
        emit('phase_change', { phase: 'supply_reward' });
        saveRun();
      } else {
        nextStage();
      }
    }, 850);
  }

  function offerRelics(after) {
    var owned = state.relics;
    var pool = TD.RELICS.filter(function (r) { return owned.indexOf(r.id) === -1; });
    state.relicOffer = shuffle(pool).slice(0, 3);
    state.relicAfter = after;
    state.phase = 'chest_reward';
    emit('phase_change', { phase: 'chest_reward' });
    saveRun();
  }
  function chooseRelic(id) {
    if (!state || state.phase !== 'chest_reward') return;
    if (state.relicOffer && state.relicOffer.some(function (r) { return r.id === id; })) {
      if (state.relics.indexOf(id) === -1) state.relics.push(id);
    }
    state.relicOffer = null;
    var fn = state.relicAfter;
    state.relicAfter = null;
    if (fn) fn(); else nextStage();
  }
  function skipReward() {
    if (!state) return;
    if (state.phase === 'chest_reward') {
      state.relicOffer = null;
      var fn = state.relicAfter;
      state.relicAfter = null;
      if (fn) fn(); else nextStage();
    } else if (state.phase === 'supply_reward') {
      state.supplyOffer = null;
      nextStage();
    }
  }
  function chooseSupply(id) {
    if (!state || state.phase !== 'supply_reward') return;
    var s = null;
    for (var i = 0; i < TD.SUPPLY_REWARDS.length; i++) if (TD.SUPPLY_REWARDS[i].id === id) s = TD.SUPPLY_REWARDS[i];
    if (!s) return;
    if (s.gold) state.gold += s.gold;
    if (s.hp) healPlayer(s.hp);
    if (s.atk) state.player.atkBonus += s.atk;
    state.supplyOffer = null;
    nextStage();
  }

  function nextStage() {
    clearAllTimers();
    if (state.stage >= 5) {
      if (state.chapter >= 3) {
        state.phase = 'victory';
        clearRun();
        emit('phase_change', { phase: 'victory' });
        return;
      }
      state.chapter++;
      state.stage = 1;
      state.player.potions = Math.max(state.player.potions, TD.POTION_MAX + (hasRelic('watch') ? 1 : 0));
    } else {
      state.stage++;
    }
    var node = CHAPTERS[state.chapter - 1].nodes[state.stage - 1];
    if (node.type === 'shop') {
      state.phase = 'shop';
      buildShop();
      emit('phase_change', { phase: 'shop' });
      saveRun();
      return;
    }
    if (node.type === 'branch') {
      state.phase = 'branch';
      emit('phase_change', { phase: 'branch' });
      saveRun();
      return;
    }
    enterBounty();
    saveRun();
  }

  /* ===== 分叉与营地 ===== */
  function chooseBranch(which) {
    if (!state || state.phase !== 'branch') return;
    if (which === 'elite') { enterBounty(); saveRun(); return; }
    state.phase = 'camp';
    emit('phase_change', { phase: 'camp' });
    saveRun();
  }
  function chooseCampAction(id) {
    if (!state || state.phase !== 'camp') return;
    var a = TD.CAMP_ACTIONS[id];
    if (!a) return;
    if (id === 'heal') healPlayer(Math.round(state.player.maxHp * (a.pct || 0.45)));
    if (id === 'upgrade_potion') {
      state.player.potionHeal += (a.healAdd || 3);
      state.player.potions += (a.potionAdd || 1);
    }
    if (id === 'purify') {
      state.wrongWords = state.wrongWords.slice(2);
      state.pendingSoul = Math.min(TD.MAX_SOUL, (state.pendingSoul || 0) + (a.soulGain || 2));
    }
    nextStage();
  }

  /* ===== 黑市商人 ===== */
  function buildShop() {
    var owned = state.relics;
    var pool = TD.RELICS.filter(function (r) { return owned.indexOf(r.id) === -1; });
    var items = shuffle(pool).slice(0, 3).map(function (r, i) {
      return {
        id: 'relic_' + r.id, relicId: r.id, name: r.name, desc: r.desc,
        price: TD.SHOP_CONFIG.relicPrices[i] || 75, sold: false
      };
    });
    items.push({ id: 'potion', name: '暗黑圣水', desc: '补 1 瓶血瓶', price: TD.SHOP_CONFIG.potionPrice, sold: false });
    items.push({ id: 'forge_atk', name: '灵魂锻造·攻', desc: '永久全伤害 +2', price: TD.SHOP_CONFIG.forgePrice, sold: false });
    items.push({ id: 'forge_hp', name: '灵魂锻造·血', desc: '生命上限 +5 并回 5 血', price: TD.SHOP_CONFIG.forgePrice, sold: false });
    items.push({ id: 'redeem', name: '错词赎罪', desc: '移除 2 个宿敌错词', price: TD.SHOP_CONFIG.redeemPrice, sold: false });
    state.shop = { items: items };
  }
  function shopPrice(base) {
    return hasRelic('crown') ? Math.round(base * (relic('crown').discount || 0.7)) : base;
  }
  function buyShopItem(itemId) {
    if (!state || state.phase !== 'shop' || !state.shop) return false;
    var it = null;
    for (var i = 0; i < state.shop.items.length; i++) if (state.shop.items[i].id === itemId) it = state.shop.items[i];
    if (!it || it.sold) return false;
    var price = shopPrice(it.price);
    if (state.gold < price) return false;
    state.gold -= price;
    if (it.relicId) {
      state.relics.push(it.relicId);
      it.sold = true;
    } else if (itemId === 'potion') {
      state.player.potions += 1;
    } else if (itemId === 'forge_atk') {
      state.player.atkBonus += 2;
      it.sold = true;
    } else if (itemId === 'forge_hp') {
      state.player.maxHp += 5;
      healPlayer(5);
      it.sold = true;
    } else if (itemId === 'redeem') {
      state.wrongWords = state.wrongWords.slice(2);
      it.sold = true;
    }
    emit('shop_updated', { items: state.shop.items, bought: itemId });
    saveRun();
    return true;
  }
  function refreshShop() {
    if (!state || state.phase !== 'shop') return false;
    var price = shopPrice(TD.SHOP_CONFIG.refreshPrice);
    if (state.gold < price) return false;
    state.gold -= price;
    buildShop();
    emit('shop_updated', { items: state.shop.items, refreshed: true });
    saveRun();
    return true;
  }
  function leaveShop() {
    if (!state || state.phase !== 'shop') return;
    nextStage();
  }

  /* ===== 免费喝药 ===== */
  function usePotion() {
    if (!state || state.phase !== 'combat' || state.player.hp <= 0) return false;
    if (state.player.potions <= 0 || state.player.hp >= state.player.maxHp) return false;
    state.player.potions--;
    healPlayer(state.player.potionHeal);
    saveRun();
    return true;
  }

  /* ===== 符文盘 ===== */
  function getRunePadLetters() {
    var q = state && state.question;
    if (!q || !q.word) return [];
    if (q.padLetters && q.padLetters.length) return q.padLetters.slice();
    q.padLetters = buildPadLetters(q.word, q.mask || []);
    return q.padLetters.slice();
  }

  /* ===== Run 生命周期 ===== */
  function startNewRun(bookKey) {
    clearAllTimers();
    quizLocked = false;
    state = baseState(bookKey || 'all');
    loadWordsAsync(state.bookKey, function () {
      enterBounty();
      saveRun();
    });
  }
  function resumeRun() {
    if (!hasSavedRun()) return false;
    clearAllTimers();
    quizLocked = false;
    try {
      var s = JSON.parse(localStorage.getItem(TD.SAVE_KEY));
      state = s.state;
      state.waitingContinue = false;
      state.wrongWords = (state.wrongWords || []).map(function (w) {
        return typeof w === 'string' ? { word: w, cn: '？', phonetic: '' } : w;
      });
      loadWordsAsync(state.bookKey, function () {
        if (state.phase === 'combat') {
          if (!state.monster || state.monster.hp <= 0) {
            enterBounty();
          } else {
            if (!state.question || state.question.kind === 'spelling' || (state.question.kind === 'spell' && !Array.isArray(state.question.typed))) {
              prepareMonsterAttack(false);
            } else if (state.question.kind === 'quiz') {
              clearQuizTimer();
              quizTimer = setTimeout(function () { submitQuizOption(-1); }, state.question.timeMs || 6000);
            }
            emit('phase_change', { phase: 'combat' });
          }
        } else if (state.phase === 'shop' && (!state.shop || !state.shop.items)) {
          buildShop();
          emit('phase_change', { phase: 'shop' });
        } else if (state.phase === 'chest_reward' && !state.relicAfter) {
          state.relicAfter = function () { nextStage(); };
          emit('phase_change', { phase: 'chest_reward' });
        } else {
          emit('phase_change', { phase: state.phase });
        }
      });
      return true;
    } catch (e) {
      clearRun();
      return false;
    }
  }
  function abortRun() {
    clearAllTimers();
    quizLocked = false;
    clearRun();
    state = baseState();
    emit('phase_change', { phase: 'idle' });
  }
  function playerDefeated() {
    clearAllTimers();
    quizLocked = true;
    state.waitingContinue = false;
    state.question = null;
    emit('player_defeated', {});
    deathTimer = setTimeout(function () {
      deathTimer = null;
      if (!state) return;
      state.phase = 'defeat';
      clearRun();
      emit('phase_change', { phase: 'defeat' });
    }, 650);
  }

  window.TowerEngine = {
    on: function (fn) { if (listeners.indexOf(fn) === -1) listeners.push(fn); },
    off: function (fn) { var i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); },
    startNewRun: startNewRun,
    resumeRun: resumeRun,
    hasSavedRun: hasSavedRun,
    getState: getState,
    abortRun: abortRun,
    chooseBounty: chooseBounty,
    selectAction: selectAction,
    useSoulBurst: useSoulBurst,
    inputLetter: inputLetter,
    submitQuizOption: submitQuizOption,
    skipQuestion: skipQuestion,
    continueAfterFail: continueAfterFail,
    getRunePadLetters: getRunePadLetters,
    usePotion: usePotion,
    chooseSupply: chooseSupply,
    chooseRelic: chooseRelic,
    skipReward: skipReward,
    chooseBranch: chooseBranch,
    chooseCampAction: chooseCampAction,
    buyShopItem: buyShopItem,
    refreshShop: refreshShop,
    leaveShop: leaveShop
  };
})();
