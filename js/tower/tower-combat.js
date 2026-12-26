/* ===== tower-combat.js：词塔试炼 v2.0 实时战斗主循环，挂载到 window.TowerCombat =====
   职责：requestAnimationFrame 驱动怪物攻速读条、闪记词显隐、字母输入判定、弹反/眩晕/灼烧结算。
   约定：不使用 ES6 import/export，全部挂 window.TowerCombat。 */
(function () {
  var TD = window.TowerData || {};
  var BAL = TD.BALANCE || { parryWindowMs: 1200, stunDurationMs: 4800, stunWordFinishBonus: 2 };

  /* ===== 内部状态（单局战斗） ===== */
  var ctx = null;          // { monster, player, buffs, relics, wordProvider, onEmit }
  var cbs = null;          // { onMonsterDead, onPlayerDead }
  var rafId = null;
  var lastTs = 0;
  var paused = false;
  var running = false;

  var atkProgress = 0;     // 怪物攻击读条 0->1
  var letterCombo = 0;     // 连续敲对计数
  var stunned = false;     // 眩晕中
  var stunLeftMs = 0;      // 眩晕剩余
  var burnLeftMs = 0;      // 灼烧剩余
  var burnAccMs = 0;       // 灼烧 tick 累积
  var currentWord = '';    // 当前闪记词
  var currentCn = '';      // 当前词中文释义
  var currentPhonetic = ''; // 当前词音标
  var typedIndex = 0;      // 已敲对位置
  var wordStartTs = 0;     // 完词计时起点
  var wordVisible = false;
  var flashLeftMs = 0;     // 闪记剩余显示时间
  var wrongWord = '';      // 最近错词记录

  /* ===== 工具：遗物/增益查询 ===== */
  function has(id) { return ctx && ctx.relics && ctx.relics.indexOf(id) >= 0; }
  function buff(k) { return ctx && ctx.buffs && ctx.buffs[k] ? ctx.buffs[k] : 0; }
  function emit(ev, data) { if (ctx && ctx.onEmit) ctx.onEmit(ev, data || {}); }

  /* ===== 取词：优先 wordProvider，否则按词长范围随机 =====
     wordProvider.next() 可返回字符串或 {word, cn, phonetic}；统一归一化为对象。 */
  function normWord(w) {
    if (w && typeof w === 'object') {
      return { word: String(w.word || '').toLowerCase(), cn: String(w.cn || ''), phonetic: String(w.phonetic || '') };
    }
    return { word: String(w || '').toLowerCase(), cn: '', phonetic: '' };
  }
  function pickWord() {
    var w = null;
    if (ctx && ctx.wordProvider && ctx.wordProvider.next) w = ctx.wordProvider.next();
    if (!w || !String((w && w.word) || w)) w = 'tower';
    return normWord(w);
  }
  function pickShortWord() {
    var w = null;
    if (ctx && ctx.wordProvider && ctx.wordProvider.short) w = ctx.wordProvider.short();
    if (!w || !String((w && w.word) || w)) w = 'cat';
    return normWord(w);
  }

  /* ===== 闪记词装载：scroll 自动填首尾 ===== */
  function loadWord(w) {
    var nw = normWord(w);
    currentWord = nw.word;
    currentCn = nw.cn;
    currentPhonetic = nw.phonetic;
    typedIndex = 0;
    wordStartTs = performance.now();
    var flashMs = (ctx && ctx.monster && ctx.monster.flashMs) || 2400;
    if (has('watch')) flashMs += 400;
    flashLeftMs = flashMs;
    wordVisible = true;
    emit('word_show', { word: nw.word, cn: nw.cn, phonetic: nw.phonetic });
  }

  /* ===== 伤害结算 ===== */
  function dmgMult() {
    var m = 1 + (Number(buff('damagePct')) || 0);
    if (has('badge')) m *= 1.5;
    if (has('eye')) m += 0.2;
    return m;
  }
  function hurtMonster(dmg) {
    if (!ctx || !ctx.monster) return;
    var d = Number(dmg); if (!isFinite(d) || d <= 0) d = 1;
    ctx.monster.hp -= d;
    emit('monster_hurt', { dmg: d, hp: ctx.monster.hp });
    if (ctx.monster.hp <= 0) {
      stop();
      if (cbs && cbs.onMonsterDead) cbs.onMonsterDead();
    }
  }
  function hurtPlayer(dmg) {
    if (!ctx || !ctx.player) return;
    var p = ctx.player;
    if (p.shield > 0) { var s = Math.min(p.shield, dmg); p.shield -= s; dmg -= s; }
    if (dmg > 0) p.hp -= dmg;
    emit('player_hurt', { hp: p.hp, shield: p.shield });
    if (p.hp <= 0) { stop(); if (cbs && cbs.onPlayerDead) cbs.onPlayerDead(); }
  }

  /* ===== 眩晕进入/结束 ===== */
  function enterStun() {
    stunned = true;
    stunLeftMs = BAL.stunDurationMs + (has('hourglass') ? 1500 : 0);
    atkProgress = 0;
    emit('stun_start', { ms: stunLeftMs });
  }

  /* ===== 完词结算 ===== */
  function finishWord() {
    var base = Number(currentWord.length) || 4;
    var mult = dmgMult();
    if (stunned) {
      hurtMonster(2);
      emit('stun_word_finish', {});
      loadWord(pickShortWord());
      return;
    }
    var remainMs = (1 - atkProgress) * ((ctx.monster && ctx.monster.atkIntervalMs) || 7000);
    var windowMs = BAL.parryWindowMs * (has('lens') ? 1.4 : 1);
    if (remainMs <= windowMs) {
      atkProgress = 0;
      hurtMonster(Math.round(base * 2.2 * mult));
      if (has('ring')) { ctx.player.hp = Math.min(ctx.player.maxHp || 20, ctx.player.hp + 1); emit('ring_heal', {}); }
      if (has('bracer')) hurtMonster(6);
      enterStun();
      emit('parry', {});
    } else {
      hurtMonster(Math.round(base * mult));
      atkProgress = Math.min(1, atkProgress + 0.18);
      var bal = (ctx.buffs && ctx.buffs.balance) || 0;
      bal += 35;
      if (ctx.buffs) ctx.buffs.balance = bal;
      if (bal >= 100) enterStun();
      emit('word_complete', {});
    }
    if (has('ink') && (performance.now() - wordStartTs) <= 2500) {
      burnLeftMs = 4000; burnAccMs = 0;
      emit('burn_start', {});
    }
    loadWord(pickWord());
  }

  /* ===== 字母输入 ===== */
  function inputLetter(ch) {
    if (!running || paused || !currentWord) return;
    ch = String(ch).toLowerCase();
    if (ch.length !== 1 || ch < 'a' || ch > 'z') return;
    var expect = currentWord[typedIndex];
    if (ch === expect) {
      typedIndex++;
      letterCombo++;
      emit('letter_hit', { ch: ch, idx: typedIndex });
      if (has('quill') && letterCombo % 8 === 0) { hurtMonster(5); emit('quill_slash', {}); }
      if (stunned) hurtMonster(1 + (has('sword') ? 1 : 0));
      if (typedIndex >= currentWord.length) finishWord();
    } else {
      letterCombo = 0;
      wrongWord = currentWord;
      if (!stunned) atkProgress = Math.min(1, atkProgress + 0.10);
      if (ctx && ctx.buffs && ctx.buffs.tier3Fail) hurtPlayer(1);
      emit('letter_miss', { ch: ch, expect: expect });
    }
  }

  /* ===== 闪回 ===== */
  function triggerFlashback() {
    if (!running || paused) return;
    wordVisible = true;
    flashLeftMs = 1000;
    atkProgress = Math.min(1, atkProgress + (has('watch') ? 0.10 : 0.20));
    emit('flashback', {});
  }

  /* ===== 符文键盘字母 ===== */
  function getRunePadLetters() {
    if (!currentWord) return [];
    var need = currentWord.slice(typedIndex).split('');
    var seen = {}; var out = [];
    for (var i = 0; i < need.length; i++) { if (!seen[need[i]]) { seen[need[i]] = 1; out.push(need[i]); } }
    var alpha = 'abcdefghijklmnopqrstuvwxyz';
    var minTotal = 8, maxTotal = 10;
    var target = Math.min(maxTotal, Math.max(minTotal, out.length + 2 + Math.floor(Math.random() * 2)));
    var added = 0, maxTries = 50;
    while (out.length < target && maxTries-- > 0) {
      var c = alpha[Math.floor(Math.random() * 26)];
      if (!seen[c]) { seen[c] = 1; out.push(c); added++; }
    }
    for (var j = out.length - 1; j > 0; j--) { var k = Math.floor(Math.random() * (j + 1)); var t = out[j]; out[j] = out[k]; out[k] = t; }
    return out;
  }

  /* ===== 快照 ===== */
  function getSnapshot() {
    if (!ctx) return null;
    return {
      monster: ctx.monster || null,
      currentWord: currentWord,
      currentCn: currentCn,
      atkProgress: atkProgress,
      inParryWindow: atkProgress >= (1 - BAL.parryWindowMs / ((ctx.monster && ctx.monster.atkIntervalMs) || 7000)),
      stunned: stunned,
      stunLeftMs: stunLeftMs,
      letterCombo: letterCombo
    };
  }

  /* ===== 主循环 ===== */
  function frame(ts) {
    if (!running) return;
    rafId = requestAnimationFrame(frame);
    if (paused) { lastTs = ts; return; }
    var dt = Math.min(100, ts - lastTs); lastTs = ts;
    if (dt <= 0) return;

    /* 闪记显隐 */
    if (wordVisible) {
      flashLeftMs -= dt;
      if (flashLeftMs <= 0) { wordVisible = false; emit('word_hide', {}); }
    }

    /* 眩晕计时 */
    if (stunned) {
      stunLeftMs -= dt;
      if (stunLeftMs <= 0) { stunned = false; emit('stun_end', {}); }
    }

    /* 灼烧 tick */
    if (burnLeftMs > 0) {
      burnAccMs += dt; burnLeftMs -= dt;
      while (burnAccMs >= 1000) { burnAccMs -= 1000; hurtMonster(1); emit('burn_tick', {}); }
    }

    /* 怪物攻速读条 */
    if (!stunned && ctx && ctx.monster) {
      var interval = ctx.monster.atkIntervalMs || 7000;
      var spd = 1 + buff('attackSpeedPct');
      if (has('scroll')) spd *= 1.2;
      atkProgress += (dt / interval) * spd;
      if (atkProgress >= 1) {
        atkProgress = 0;
        emit('monster_attack', {});
        hurtPlayer(ctx.monster.atkDmg || 2);
      }
    }
  }

  /* ===== 启停控制 ===== */
  function start(c, callbacks) {
    stop();
    ctx = c; cbs = callbacks || {};
    atkProgress = 0; letterCombo = 0; stunned = false; stunLeftMs = 0;
    burnLeftMs = 0; burnAccMs = 0; wrongWord = '';
    running = true; paused = false; lastTs = performance.now();
    loadWord(pickWord());
    rafId = requestAnimationFrame(frame);
  }
  function stop() {
    running = false;
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
  }
  function pause() { paused = true; }
  function resume() { paused = false; lastTs = performance.now(); }

  window.TowerCombat = {
    start: start,
    stop: stop,
    pause: pause,
    resume: resume,
    inputLetter: inputLetter,
    triggerFlashback: triggerFlashback,
    getRunePadLetters: getRunePadLetters,
    getSnapshot: getSnapshot
  };
})();