/* ===== tower-engine.js：词塔试炼 v3.0 纯回合制引擎，挂载 window.TowerEngine =====
   不依赖 tower-combat.js / requestAnimationFrame。阶段枚举见 docs/tower-v3-master.md §7.2。 */
(function () {
  var TD = window.TowerData;
  var SK = TD.SKILLS, BOUNTIES = TD.BOUNTIES, CHAPTERS = TD.CHAPTERS;
  var listeners = [];
  var state = null;
  var quizTimer = null;   /* 四选一倒计时，单次可清理 */
  var failTimer = null;   /* 破招正解停留 */
  var quizLocked = false; /* 防重入锁 */

  function emit(type, payload) {
    var ev = { type: type, payload: payload || {}, state: getState() };
    for (var i = 0; i < listeners.length; i++) listeners[i](ev);
  }
  function shuffle(a) {
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  function hasRelic(id) { return state.relics.indexOf(id) >= 0; }
  function relic(id) { for (var i = 0; i < TD.RELICS.length; i++) if (TD.RELICS[i].id === id) return TD.RELICS[i]; return null; }
  function cleanMeaning(raw) {
    var s = String(raw || '');
    s = s.replace(/\[[^\]]*\]/g, '').replace(/<<[^>]*>>/g, '').replace(/（[^）]*）/g, '').replace(/\([^)]*\)/g, '');
    var p = s.split(/[；;，,]/).map(function (x) { return x.trim(); }).filter(Boolean);
    s = p.slice(0, 2).join('；') || String(raw || '').trim();
    return s.length > 16 ? s.slice(0, 16) : s;
  }
  function isAlphaWord(w) { return /^[a-zA-Z]+$/.test(String(w || '')); }

  /* ===== 词库加载与安全抽词 ===== */
  function collectWords(bookKey) {
    var books = (window.App && window.App.words && window.App.words.getBooks) ? window.App.words.getBooks() : [];
    var all = [];
    for (var i = 0; i < books.length; i++) {
      if (!bookKey || bookKey === 'all' || books[i].id === bookKey) all = all.concat(books[i].words || []);
    }
    var seen = {}, out = [];
    for (var j = 0; j < all.length; j++) {
      var w = all[j];
      if (!w || !w.word || !w.meaning || !isAlphaWord(w.word)) continue;
      var key = String(w.word).toLowerCase();
      if (seen[key]) continue;
      seen[key] = 1; out.push({ word: key, cn: cleanMeaning(w.meaning), phonetic: String(w.phonetic || '') });
    }
    return out;
  }
  function loadWords(bookKey) {
    var W = window.App && window.App.words;
    if (W) { if (bookKey === 'all') { if (W.ensureBooks) W.ensureBooks(); } else if (W.ensureBook) W.ensureBook(bookKey); }
    state.allWords = collectWords(bookKey);
  }
  function chapterWords() {
    var r = CHAPTERS[state.chapter - 1].wordLenRange;
    var pool = state.allWords.filter(function (w) { return w.word.length >= r[0] && w.word.length <= r[1]; });
    return pool.length ? pool : state.allWords;
  }
  function shortWords() {
    var pool = state.allWords.filter(function (w) { return w.word.length >= 3 && w.word.length <= 5; });
    return pool.length ? pool : state.allWords;
  }
  /* 抽词：宿敌/死神战优先抽本局 wrongWords；带最大重试与兜底，绝不卡死 */
  function drawWord(preferWrong) {
    var maxTries = 50, i, w;
    if (preferWrong && state.wrongWords.length) {
      for (i = 0; i < maxTries; i++) {
        w = state.wrongWords[Math.floor(Math.random() * state.wrongWords.length)];
        if (w && w.word && isAlphaWord(w.word)) return w;
      }
    }
    var pool = chapterWords();
    for (i = 0; i < maxTries && pool.length; i++) {
      w = pool[Math.floor(Math.random() * pool.length)];
      if (w && w.word && isAlphaWord(w.word)) return w;
    }
    for (i = 0; i < maxTries && state.allWords.length; i++) {
      w = state.allWords[Math.floor(Math.random() * state.allWords.length)];
      if (w && w.word && isAlphaWord(w.word)) return w;
    }
    return { word: 'tower', cn: '塔', phonetic: '' };
  }
  function drawShortWord() {
    var maxTries = 50, i, w, pool = shortWords();
    for (i = 0; i < maxTries && pool.length; i++) {
      w = pool[Math.floor(Math.random() * pool.length)];
      if (w && w.word && isAlphaWord(w.word)) return w;
    }
    return { word: 'fire', cn: '火', phonetic: '' };
  }

  /* ===== 存档 ===== */
  function saveRun() {
    try { localStorage.setItem(TD.SAVE_KEY, JSON.stringify({ version: TD.SAVE_VERSION, state: state })); } catch (e) {}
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
      player: { hp: TD.START_HP, maxHp: TD.START_HP, shield: 0, atkBonus: 0, soul: 0, potions: TD.POTION_MAX, potionHeal: TD.POTION_HEAL },
      gold: TD.START_GOLD, relics: [], wrongWords: [], nemesisWords: [],
      bounty: 'none', monster: null, question: null, quizSettled: false,
      relicOffer: null, supplyOffer: null, shop: null, branchChoice: null,
      pendingSoul: 0, lastResult: null
    };
  }
  function getState() { return state || { phase: 'idle' }; }

  /* ===== 怪物初始化与意图 ===== */
  function initMonster(defId) {
    var ch = CHAPTERS[state.chapter - 1];
    var def = ch.monsters[defId];
    var hp = def.hp, atk = def.atk;
    if (state.bounty === 'greed') hp = Math.round(hp * BOUNTIES.greed.hpMult);
    if (state.bounty === 'death') atk += BOUNTIES.death.atkAdd;
    state.monster = {
      id: def.id, name: def.name, img: def.img, hp: hp, maxHp: hp, atk: atk,
      shield: 0, traits: def.traits.slice(), intents: def.intents.slice(),
      intentIdx: 0, stun: 0, burn: 0, phase2: false, gold: def.gold
    };
    if (hasRelic('sword')) state.player.soul = Math.min(TD.MAX_SOUL, state.player.soul + relic('sword').soulStart);
  }
  function curIntent() {
    var m = state.monster;
    return m.intents[m.intentIdx % m.intents.length];
  }
  function intentLabel() {
    var m = state.monster, it = curIntent();
    if (it === 'heavy') return '💀 蓄力重击 ' + m.atk + '（可弹反）';
    if (it === 'shield') return '🛡️ 举盾 +10';
    if (it === 'gaze') return '👁️ 血眼凝视';
    return '⚔️ 攻击 ' + m.atk;
  }

  /* ===== 出题器 ===== */
  function blankWord(w) {
    /* 挖空 30%~50%；decay 强制挖空元音；scroll 自动填首尾 */
    var word = w.word, n = word.length;
    var hide = Math.max(1, Math.round(n * (0.3 + Math.random() * 0.2)));
    var idxs = [];
    for (var i = 0; i < n; i++) idxs.push(i);
    shuffle(idxs);
    var mask = new Array(n);
    for (i = 0; i < n; i++) mask[i] = false;
    var k = 0;
    for (i = 0; i < idxs.length && k < hide; i++, k++) mask[idxs[i]] = true;
    if (hasTrait('decay')) for (i = 0; i < n; i++) if ('aeiou'.indexOf(word[i]) >= 0) mask[i] = true;
    if (hasRelic('scroll') && n > 2) { mask[0] = false; mask[n - 1] = false; }
    var disp = '';
    for (i = 0; i < n; i++) disp += mask[i] ? '_' : word[i];
    return { display: disp, mask: mask };
  }
  function hasTrait(t) { return state.monster && state.monster.traits.indexOf(t) >= 0; }

  function makeSpelling(w, skill) {
    var b = blankWord(w);
    var letters = b.display.split('');
    if (hasTrait('scramble')) letters = shuffle(letters.slice());
    state.question = {
      kind: 'spelling', skill: skill, word: w.word, cn: w.cn, phonetic: w.phonetic,
      display: b.display, mask: b.mask, typed: '', strikes: 0,
      maxStrikes: TD.MAX_STRIKES + (hasRelic('scroll') ? relic('scroll').strikesAdd : 0),
      hideEnglish: hasTrait('fog'), scrambled: hasTrait('scramble')
    };
  }
  function makeQuiz(w) {
    var correct = w.cn || '？';
    var distract = [], maxTries = 50, i;
    for (i = 0; i < maxTries && distract.length < 3; i++) {
      var c = state.allWords[Math.floor(Math.random() * state.allWords.length)];
      var cm = c && c.cn;
      if (cm && cm !== correct && distract.indexOf(cm) === -1) distract.push(cm);
    }
    while (distract.length < 3) distract.push('✕' + distract.length);
    var opts = shuffle([correct].concat(distract));
    var time = 6000;
    if (hasTrait('haste')) time = 4000;
    if (hasRelic('lens')) time += relic('lens').timeAdd * 1000;
    var exclude = -1;
    if (hasRelic('lens')) {
      for (i = 0; i < opts.length; i++) if (i !== opts.indexOf(correct)) { exclude = i; break; }
    }
    state.question = {
      kind: 'quiz', skill: 'guard', word: w.word, cn: w.cn, phonetic: w.phonetic,
      options: opts, correctIndex: opts.indexOf(correct), timeMs: time,
      hideEnglish: hasTrait('fog'), exclude: exclude
    };
    clearQuizTimer();
    quizLocked = false;
    quizTimer = setTimeout(function () { submitQuizOption(-1); }, time);
  }

  /* ===== 战斗流程 ===== */
  function startCombat() {
    state.phase = 'combat';
    state.quizSettled = false;
    state.player.shield = 0;
    var node = CHAPTERS[state.chapter - 1].nodes[state.stage - 1];
    var defId = node.monster || node.elite;
    initMonster(defId);
    emit('phase_change', { phase: 'combat' });
    emit('turn_start', { intent: intentLabel() });
    prepareMonsterAttack();
    saveRun();
  }
  function chooseBounty(bountyId) {
    if (state.phase !== 'bounty_select') return;
    state.bounty = bountyId;
    startCombat();
  }
  function enterBounty() {
    state.phase = 'bounty_select';
    emit('phase_change', { phase: 'bounty_select' });
  }

  function selectAction(actionId) {
    if (state.phase !== 'combat' || quizLocked) return;
    if (actionId === 'soul_burst') { useSoulBurst(); return; }
  }

  function useSoulBurst() {
    if (state.phase !== 'combat' || quizLocked) return;
    if (state.player.soul < SK.soul_burst.soulCost) return;
    state.player.soul -= SK.soul_burst.soulCost;
    clearQuizTimer();
    var dmg = SK.soul_burst.hitDmg + state.player.atkBonus + (hasRelic('sword') ? relic('sword').dmgAdd : 0);
    emit('soul_burst_hit', { dmg: dmg });
    dealToMonster(dmg, 'soul_burst', false);
    if (state.monster.hp <= 0) return;
    endPlayerAction();
  }

  function prepareMonsterAttack() {
    var m = state.monster;
    if (m.stun > 0) {
      var w = drawWord(false);
      state.question = {
        kind: 'spell', mode: 'punish', word: w.word, cn: w.cn, phonetic: w.phonetic,
        display: w.word, mask: new Array(w.word.length).fill(true), typed: '', strikes: 0,
        maxStrikes: TD.MAX_STRIKES, hideEnglish: false, scrambled: false
      };
      emit('question_ready', { kind: 'spell', mode: 'punish' });
      return;
    }
    var it = curIntent();
    if (it === 'heavy') {
      var w2 = drawWord(hasTrait('nemesis'));
      makeQuiz(w2);
      emit('question_ready', { kind: 'quiz', mode: 'parry' });
      return;
    }
    var w3 = drawWord(hasTrait('nemesis'));
    makeSpelling(w3, 'counter');
    emit('question_ready', { kind: 'spell', mode: 'counter' });
  }

  function nextComboWord() {
    var q = state.question;
    var w = drawShortWord();
    var b = blankWord(w);
    q.word = w.word; q.cn = w.cn; q.display = b.display; q.mask = b.mask; q.typed = ''; q.strikes = 0;
    q.maxStrikes = TD.MAX_STRIKES;
    emit('question_ready', { kind: 'combo', idx: q.idx });
  }

  function inputLetter(ch) {
    var q = state.question;
    if (!q || q.kind !== 'spelling' && q.kind !== 'combo' || quizLocked) return;
    ch = String(ch || '').toLowerCase();
    if (!/^[a-z]$/.test(ch)) return;
    /* 找到下一个待填位 */
    var pos = -1;
    for (var i = 0; i < q.mask.length; i++) if (q.mask[i] && !q.typed[i]) { pos = i; break; }
    if (pos < 0) return;
    if (ch === q.word[pos]) {
      q.typed[pos] = ch;
      emit('letter_hit', { pos: pos, ch: ch });
      if (q.kind === 'combo') {
        if (comboDone()) comboHit();
        return;
      }
      if (spellingDone()) finishSpelling(true);
    } else {
      q.strikes++;
      emit('letter_miss', { strikes: q.strikes });
      if (hasTrait('gaze')) hurtPlayer(1, 'gaze');
      if (q.strikes >= q.maxStrikes) failQuestion();
    }
  }
  function spellingDone() {
    var q = state.question;
    for (var i = 0; i < q.mask.length; i++) if (q.mask[i] && !q.typed[i]) return false;
    return true;
  }
  function comboDone() { return state.question.idx >= 2; }

  function finishSpelling(perfect) {
    var q = state.question;
    quizLocked = true;
    var m = state.monster;
    var it = curIntent();
    if (perfect) {
      var dmg = SK.strike.critDmg;
      if (m.stun > 0) dmg = Math.round(dmg * 1.5);
      state.player.soul = Math.min(TD.MAX_SOUL, state.player.soul + SK.strike.soulGain);
      dealToMonster(dmg, 'strike', true);
      if (hasRelic('quill')) dealToMonster(relic('quill').dmg, 'quill', false);
      if (m.stun > 0) m.stun = 0;
      endPlayerAction();
    } else {
      var d2 = Math.floor(SK.strike.baseDmg * 0.75);
      dealToMonster(d2, 'strike', false);
      if (it === 'shield') m.shield += 5;
      else hurtPlayer(Math.max(1, Math.floor(m.atk / 2)), 'counter');
      endPlayerAction();
    }
  }

  function comboHit() {
    var q = state.question;
    q.hits++;
    var d = SK.soul_burst.hitDmg + (hasRelic('sword') ? relic('sword').dmgAdd : 0);
    emit('soul_burst_hit', { idx: q.idx, dmg: d });
    dealToMonster(d, 'soul_burst', false);
    if (state.monster.hp <= 0) { endPlayerAction(); return; }
    if (q.idx >= 2) {
      if (q.hits >= 3) dealToMonster(SK.soul_burst.finishDmg, 'soul_burst_finish', false);
      endPlayerAction();
      return;
    }
    q.idx++;
    nextComboWord();
  }

  function submitQuizOption(idx) {
    var q = state.question;
    if (!q || q.kind !== 'quiz' || quizLocked) return;
    quizLocked = true;
    clearQuizTimer();
    var ok = idx === q.correctIndex;
    if (ok) {
      var dmg = SK.guard.parryDmg;
      var stun = hasRelic('hourglass') ? relic('hourglass').stunTurns : SK.guard.parryStun;
      state.monster.stun = stun;
      state.monster.intentIdx++;
      emit('parry_success', { dmg: dmg, stun: stun });
      dealToMonster(dmg, 'parry', false);
      if (hasRelic('ring')) healPlayer(relic('ring').heal);
      if (hasRelic('bracer')) dealToMonster(relic('bracer').dmg, 'thunder', false);
      endPlayerAction();
    } else {
      failQuestion();
    }
  }

  function skipQuestion() {
    var q = state.question;
    if (!q || quizLocked) return;
    if (q.kind === 'quiz') { quizLocked = true; clearQuizTimer(); }
    failQuestion();
  }

  function failQuestion() {
    var q = state.question;
    quizLocked = true;
    clearQuizTimer();
    var w = { word: q.word, meaning: q.cn };
    if (state.wrongWords.indexOf(q.word) === -1) state.wrongWords.push(q.word);
    if (hasTrait('nemesis') && state.nemesisWords.indexOf(q.word) === -1) state.nemesisWords.push(q.word);
    if (hasRelic('dice') && Math.random() < relic('dice').chance) {
      dealToMonster(relic('dice').dmg, 'dice', false);
      emit('question_failed', { word: w.word, meaning: w.meaning, exempt: true });
    } else {
      emit('question_failed', { word: w.word, meaning: w.meaning, exempt: false });
      var it = curIntent();
      if (it === 'shield') state.monster.shield += 10;
      else hurtPlayer(state.monster.atk, it);
      if (state.bounty === 'death') hurtPlayer(BOUNTIES.death.failHp, 'bounty');
    }
    clearFailTimer();
    failTimer = setTimeout(function () { failTimer = null; endPlayerAction(); }, 1400);
  }
  function clearQuizTimer() { if (quizTimer) { clearTimeout(quizTimer); quizTimer = null; } }
  function clearFailTimer() { if (failTimer) { clearTimeout(failTimer); failTimer = null; } }

  function dealToMonster(dmg, src, perfect, pierce) {
    var m = state.monster;
    var total = dmg + state.player.atkBonus;
    if (!pierce && m.shield > 0) {
      var ab = Math.min(m.shield, total);
      m.shield -= ab; total -= ab;
    }
    m.hp -= total;
    emit('player_attack', { skill: src, dmg: total, perfect: !!perfect });
    /* 处决：≤20% 血且完美 */
    if (m.hp > 0 && perfect && m.hp <= m.maxHp * TD.EXECUTE_THRESHOLD) {
      m.hp = 0;
      var g = 10 + (hasRelic('crown') ? relic('crown').goldBonus : 0);
      state.gold += g;
      emit('execute_kill', { gold: g });
    }
    if (m.hp <= 0) { monsterDefeated(); return; }
    if (hasTrait('phase2') && !m.phase2 && m.hp <= m.maxHp * 0.5) {
      m.phase2 = true; m.shield += 10; m.intents = ['heavy', 'heavy', 'atk']; m.intentIdx = 0;
      emit('monster_shield', { shield: 10, phase2: true });
    }
  }
  function hurtPlayer(dmg, src) {
    var p = state.player;
    if (p.shield > 0) {
      var ab = Math.min(p.shield, dmg);
      p.shield -= ab; dmg -= ab;
      if (hasRelic('badge') && dmg <= 0 && src !== 'gaze') dealToMonster(relic('badge').reflect, 'reflect', false);
    }
    if (dmg > 0) {
      p.hp -= dmg;
      emit('player_hurt', { dmg: dmg, src: src });
    }
    if (p.hp <= 0) { p.hp = 0; playerDefeated(); }
  }
  function healPlayer(n) {
    var p = state.player;
    p.hp = Math.min(p.maxHp, p.hp + n);
    emit('potion_used', { heal: n, free: true });
  }

  function endPlayerAction() {
    quizLocked = false;
    state.question = null;
    if (state.monster.hp <= 0) return; /* 已在 dealToMonster 结算 */
    if (state.player.hp <= 0) return;
    monsterTurn();
  }

  function monsterTurn() {
    var m = state.monster;
    /* 灼烧结算 */
    if (m.burn > 0) {
      m.burn--; m.hp -= relic('ink').burnDmg;
      emit('burn_tick', { dmg: relic('ink').burnDmg });
      if (m.hp <= 0) { monsterDefeated(); return; }
    }
    if (m.stun > 0) {
      m.stun--;
      emit('monster_attack', { stunned: true });
    } else {
      var it = curIntent();
      if (it === 'shield') {
        m.shield += 10;
        emit('monster_shield', { shield: 10 });
      } else if (it === 'gaze') {
        hurtPlayer(m.atk, 'gaze');
        emit('monster_attack', { dmg: m.atk, intent: 'gaze' });
      } else {
        hurtPlayer(m.atk, it);
        emit('monster_attack', { dmg: m.atk, intent: it });
      }
      m.intentIdx++;
    }
    /* 护盾保留（荆棘铁徽 50%） */
    if (!hasRelic('badge')) state.player.shield = 0;
    else state.player.shield = Math.floor(state.player.shield * relic('badge').shieldPct);
    if (state.player.hp <= 0) return;
    emit('turn_start', { intent: intentLabel() });
    saveRun();
  }

  /* ===== 击杀与奖励 ===== */
  function monsterDefeated() {
    var m = state.monster;
    emit('monster_defeated', { id: m.id });
    if (hasRelic('watch')) healPlayer(relic('watch').heal);
    var g = m.gold[0] + Math.floor(Math.random() * (m.gold[1] - m.gold[0] + 1));
    if (state.bounty !== 'none') g = Math.round(g * BOUNTIES[state.bounty].goldMult);
    if (state.bounty === 'death' && BOUNTIES.death.potionDrop) {
      if (state.player.potions < TD.POTION_MAX) state.player.potions += BOUNTIES.death.potionDrop;
      else g += 20;
    }
    if (hasRelic('eye') && state.bounty !== 'none') state.player.atkBonus += relic('eye').dmgAdd;
    state.gold += g;
    state.lastRewardGold = g;
    var node = CHAPTERS[state.chapter - 1].nodes[state.stage - 1];
    if (node.type === 'branch' && m.id === node.elite) {
      offerRelics(function () { state.gold += 50 + Math.floor(Math.random() * 16); });
      return;
    }
    if (node.type === 'boss') {
      offerRelics(function () {
        healPlayer(Math.round(state.player.maxHp * 0.5));
        state.player.potions = TD.POTION_MAX + (hasRelic('watch') ? 1 : 0);
        nextStage();
      });
      return;
    }
    if (node.type === 'normal') { nextStage(); return; }
    if (node.type === 'fog') { state.supplyOffer = shuffle(TD.SUPPLY_REWARDS.slice()); state.phase = 'supply_reward'; emit('phase_change', { phase: 'supply_reward' }); saveRun(); return; }
    nextStage();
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
    if (state.phase !== 'chest_reward') return;
    if (state.relicOffer && state.relicOffer.some(function (r) { return r.id === id; })) state.relics.push(id);
    state.relicOffer = null;
    var fn = state.relicAfter; state.relicAfter = null;
    if (fn) fn();
    emit('shop_updated', { relics: state.relics });
  }
  function skipReward() {
    if (state.phase === 'chest_reward') {
      state.relicOffer = null;
      var fn = state.relicAfter; state.relicAfter = null;
      if (fn) fn();
    } else if (state.phase === 'supply_reward') {
      state.supplyOffer = null; nextStage();
    }
  }
  function chooseSupply(id) {
    if (state.phase !== 'supply_reward') return;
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
    if (state.stage >= 5) {
      /* Boss 已结算（ch3 在 offerRelics 回调里走这里） */
      if (state.chapter >= 3) { state.phase = 'victory'; clearRun(); emit('phase_change', { phase: 'victory' }); return; }
      state.chapter++; state.stage = 1;
    } else state.stage++;
    state.player.potions = Math.min(TD.POTION_MAX + (hasRelic('watch') ? 1 : 0), state.player.potions + TD.POTION_MAX);
    var node = CHAPTERS[state.chapter - 1].nodes[state.stage - 1];
    if (node.type === 'shop') { state.phase = 'shop'; buildShop(); emit('phase_change', { phase: 'shop' }); saveRun(); return; }
    if (node.type === 'branch') { state.phase = 'branch'; emit('phase_change', { phase: 'branch' }); saveRun(); return; }
    enterBounty();
    saveRun();
  }

  /* ===== 分叉与营地 ===== */
  function chooseBranch(which) {
    if (state.phase !== 'branch') return;
    if (which === 'elite') { enterBounty(); return; }
    state.phase = 'camp';
    emit('phase_change', { phase: 'camp' });
    saveRun();
  }
  function chooseCampAction(id) {
    if (state.phase !== 'camp') return;
    var a = TD.CAMP_ACTIONS[id];
    if (!a) return;
    if (id === 'heal') healPlayer(Math.round(state.player.maxHp * a.pct));
    if (id === 'upgrade_potion') { state.player.potionHeal += a.healAdd; state.player.potions += a.potionAdd; }
    if (id === 'purify') {
      state.wrongWords = state.wrongWords.slice(2);
      state.nemesisWords = state.nemesisWords.slice(2);
      state.pendingSoul = a.soulGain;
    }
    state.stage++;
    enterBounty();
    saveRun();
  }

  /* ===== 黑市 ===== */
  function buildShop() {
    var owned = state.relics;
    var pool = TD.RELICS.filter(function (r) { return owned.indexOf(r.id) === -1; });
    var items = shuffle(pool).slice(0, 3).map(function (r, i) {
      return { id: 'relic_' + r.id, relicId: r.id, name: r.name, desc: r.desc, price: TD.SHOP_CONFIG.relicPrices[i] };
    });
    items.push({ id: 'potion', name: '暗黑圣水', desc: '+1 瓶', price: TD.SHOP_CONFIG.potionPrice });
    items.push({ id: 'forge_atk', name: '灵魂锻造·攻', desc: '永久伤害 +2', price: TD.SHOP_CONFIG.forgePrice });
    items.push({ id: 'forge_hp', name: '灵魂锻造·血', desc: '上限 +5 并回 5 血', price: TD.SHOP_CONFIG.forgePrice });
    items.push({ id: 'redeem', name: '错词赎罪', desc: '移除 2 错词', price: TD.SHOP_CONFIG.redeemPrice });
    state.shop = { items: items };
    emit('shop_updated', { items: items });
  }
  function shopPrice(base) {
    return hasRelic('crown') ? Math.round(base * relic('crown').discount) : base;
  }
  function buyShopItem(itemId) {
    if (state.phase !== 'shop' || !state.shop) return false;
    var it = null;
    for (var i = 0; i < state.shop.items.length; i++) if (state.shop.items[i].id === itemId) it = state.shop.items[i];
    if (!it) return false;
    var price = shopPrice(it.price);
    if (state.gold < price) return false;
    state.gold -= price;
    if (it.relicId) { state.relics.push(it.relicId); state.shop.items.splice(state.shop.items.indexOf(it), 1); }
    else if (itemId === 'potion') state.player.potions += 1;
    else if (itemId === 'forge_atk') state.player.atkBonus += 2;
    else if (itemId === 'forge_hp') { state.player.maxHp += 5; healPlayer(5); }
    else if (itemId === 'redeem') { state.wrongWords = state.wrongWords.slice(2); state.nemesisWords = state.nemesisWords.slice(2); }
    emit('shop_updated', { items: state.shop.items, bought: itemId });
    saveRun();
    return true;
  }
  function refreshShop() {
    if (state.phase !== 'shop') return false;
    if (state.gold < shopPrice(TD.SHOP_CONFIG.refreshPrice)) return false;
    state.gold -= shopPrice(TD.SHOP_CONFIG.refreshPrice);
    buildShop();
    saveRun();
    return true;
  }
  function leaveShop() {
    if (state.phase !== 'shop') return;
    state.stage++;
    enterBounty();
    saveRun();
  }

  /* ===== 免费喝药 ===== */
  function usePotion() {
    if (state.phase !== 'combat') return false;
    if (state.player.potions <= 0) return false;
    state.player.potions--;
    healPlayer(state.player.potionHeal);
    saveRun();
    return true;
  }

  /* ===== 符文盘 ===== */
  function getRunePadLetters() {
    var q = state.question;
    if (!q || !q.word) return [];
    var needed = [];
    for (var i = 0; i < q.word.length; i++) if (q.mask[i] && needed.indexOf(q.word[i]) === -1) needed.push(q.word[i]);
    var alpha = 'abcdefghijklmnopqrstuvwxyz';
    var distract = [];
    var maxTries = 50;
    while (distract.length < 8 - needed.length && maxTries-- > 0) {
      var c = alpha[Math.floor(Math.random() * 26)];
      if (needed.indexOf(c) === -1 && distract.indexOf(c) === -1) distract.push(c);
    }
    return shuffle(needed.concat(distract));
  }

  /* =====  Run 生命周期 ===== */
  function startNewRun(bookKey) {
    state = baseState(bookKey);
    loadWords(state.bookKey);
    if (state.pendingSoul) state.player.soul = state.pendingSoul;
    enterBounty();
    saveRun();
  }
  function resumeRun() {
    if (!hasSavedRun()) return false;
    try {
      var s = JSON.parse(localStorage.getItem(TD.SAVE_KEY));
      state = s.state;
      loadWords(state.bookKey);
      emit('phase_change', { phase: state.phase });
      return true;
    } catch (e) { return false; }
  }
  function abortRun() {
    clearRun();
    state = baseState();
    emit('phase_change', { phase: 'idle' });
  }
  function playerDefeated() {
    state.phase = 'defeat';
    clearRun();
    emit('player_defeated', {});
    emit('phase_change', { phase: 'defeat' });
  }

  window.TowerEngine = {
    on: function (fn) { listeners.push(fn); },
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