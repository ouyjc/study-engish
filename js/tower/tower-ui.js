/* 词塔试炼 v3.1 UI：纯回合制（怪物直接甩词 → 玩家破招反击），串联 TowerEngine */
(function () {
  'use strict';
  var TD = window.TowerData, E = window.TowerEngine, A = window.TowerAudio;
  var root = null, bound = false;
  var quizTimer = null, quizStart = 0, quizDur = 0, flashTimer = null;
  var lastBook = 'all', lastMute = false;

  var TRAIT_NAMES = {
    flash: '瞬闪隐匿',
    decay: '腐朽挖空',
    scramble: '乱序魔咒',
    fog: '迷雾盲听',
    gaze: '血眼凝视',
    haste: '时间压缩',
    nemesis: '宿敌错词',
    intent_heavy: '蓄力重击',
    phase2: '二阶段'
  };

  function h(t, c, x) { var d = document.createElement(t); if (c) d.className = c; if (x != null) d.innerHTML = x; return d; }
  function q(s) { return root ? root.querySelector(s) : null; }
  function qa(s) { return root ? root.querySelectorAll(s) : []; }
  function st() { return E.getState() || { phase: 'idle' }; }
  function asset(k) {
    var parts = String(k).split('.'), cur = TD.ASSETS;
    for (var i = 0; i < parts.length && cur; i++) cur = cur[parts[i]];
    return cur || '';
  }
  function resolveIcon(val) {
    if (!val) return '';
    if (String(val).indexOf('/') >= 0) return val;
    return asset('icons.' + val) || ('assets/tower/icons/' + val + '.webp');
  }
  function icon(n) { return '<img src="' + resolveIcon(n) + '" alt="">'; }
  function relicOf(id) {
    for (var i = 0; i < TD.RELICS.length; i++) if (TD.RELICS[i].id === id) return TD.RELICS[i];
    return null;
  }
  function hasOwnedRelic(id) {
    var s = st();
    return !!(s.relics && s.relics.indexOf(id) >= 0);
  }
  function clearUiTimers() {
    if (quizTimer) { clearInterval(quizTimer); quizTimer = null; }
    if (flashTimer) { clearTimeout(flashTimer); flashTimer = null; }
  }
  function traitText(t) { return TRAIT_NAMES[t] || t; }

  /* ===== 入口 ===== */
  function ensureHost(main) {
    if (!main) return null;
    if (main.classList && main.classList.contains('tw-app')) return main;
    main.innerHTML = '';
    var wrap = document.createElement('div');
    wrap.className = 'tw-app';
    main.appendChild(wrap);
    return wrap;
  }
  function init() {
    if (bound || !root) return;
    bound = true;
    E.on(onEv);
    document.addEventListener('keydown', onKey);
  }
  function render(main) {
    root = ensureHost(main);
    if (!root) return;
    root.addEventListener('click', function () { if (A && A.unlock) A.unlock(); }, true);
    init();
    draw();
  }
  function exitToPortal() {
    clearUiTimers();
    if (A && A.stopBgm) A.stopBgm();
    if (window.App && App.pages && App.pages.go) App.pages.go('portal');
    else if (window.history && history.back) history.back();
  }

  /* ===== 事件分发 ===== */
  function onEv(ev) {
    if (!root || !root.isConnected) return;
    var t = ev.type, p = ev.payload || {};
    if (t === 'phase_change') { draw(); return; }
    if (t === 'turn_start') { setIntent(p.intent); updHud(); updMonster(); return; }
    if (t === 'question_ready') { renderQuestion(); return; }
    if (t === 'letter_hit') {
      var slot = q('.tower-slot[data-pos="' + p.pos + '"]');
      if (slot) { slot.textContent = p.ch.toUpperCase(); slot.className = 'tower-slot is-typed'; }
      var cur = q('.tower-slot.is-current');
      if (cur) cur.classList.remove('is-current');
      if (p.nextPos >= 0) {
        var nxt = q('.tower-slot[data-pos="' + p.nextPos + '"]');
        if (nxt) nxt.classList.add('is-current');
      }
      if (A) A.play('type');
      return;
    }
    if (t === 'letter_miss') {
      markStrike(p.strikes);
      var errSlot = q('.tower-slot[data-pos="' + p.pos + '"]');
      if (errSlot) {
        errSlot.classList.remove('is-error');
        void errSlot.offsetWidth;
        errSlot.classList.add('is-error');
      }
      shake();
      if (A) A.play('hurt');
      return;
    }
    if (t === 'player_attack') {
      var cls = (p.skill === 'heavy' || p.skill === 'thunder' || p.skill === 'soul_burst') ? 'thunder' : (p.skill === 'parry' ? 'parry' : 'slash');
      vfx(cls);
      floatNum('-' + p.dmg, p.perfect ? 'is-crit' : 'is-normal');
      monAnim('is-hit');
      if (A) A.play(cls === 'parry' ? 'parry' : 'slash');
      updMonster();
      updHud();
      return;
    }
    if (t === 'monster_attack') {
      if (p.stunned) { monAnim('is-stunned'); return; }
      monAnim('is-attack');
      vfx('claw');
      if (p.dmg) {
        floatNum('-' + p.dmg, 'is-hurt');
        flash('hurt');
        shake();
        if (A) A.play('hurt');
      }
      updHud();
      return;
    }
    if (t === 'player_hurt') { updHud(); return; }
    if (t === 'monster_defeated') {
      clearUiTimers();
      updMonster();
      updHud();
      monAnim('is-dying');
      var bz = q('#tw-bz');
      if (bz) {
        bz.innerHTML = '<div class="tower-kill-banner">' + (p.isBoss ? '👑 BOSS 讨伐成功！' : '⚔️ 击破 ' + (p.name || '敌人') + '！') + ' +' + (p.gold || 0) + ' 金币</div>';
      }
      if (A) A.play('coin');
      return;
    }
    if (t === 'execute_kill') {
      vfx('parry');
      floatNum('处决 +' + p.gold + '金', 'is-execute');
      if (A) A.play('parry');
      updHud();
      return;
    }
    if (t === 'parry_success') {
      clearUiTimers();
      markQuizResult(p.correctIndex, p.chosenIndex);
      vfx('parry');
      floatNum('极限弹反!', 'is-parry');
      flash('parry');
      monAnim('is-stunned');
      if (A) A.play('parry');
      updHud();
      updMonster();
      return;
    }
    if (t === 'soul_burst_hit') {
      clearUiTimers();
      vfx('thunder');
      floatNum('天雷 -' + p.dmg, 'is-crit');
      flash('parry');
      monAnim('is-hit');
      if (A) A.play('stun');
      updHud();
      updMonster();
      return;
    }
    if (t === 'burn_tick') { floatNum('灼烧 -' + p.dmg, 'is-normal'); updMonster(); return; }
    if (t === 'monster_shield') {
      if (p.phase2) {
        var bg = q('.tower-stage-bg');
        if (bg) bg.classList.add('is-phase2');
        floatNum('二阶段觉醒!', 'is-execute');
      }
      updMonster();
      return;
    }
    if (t === 'potion_used') {
      updHud();
      if (p.heal) floatNum('+' + p.heal + ' HP', 'is-parry');
      if (A) A.play('heal');
      return;
    }
    if (t === 'shop_updated') {
      if (st().phase === 'shop') {
        var old = q('.tower-shop-panel');
        if (old) old.remove();
        drawShop();
      }
      updHud();
      if (p.bought && A) A.play('coin');
      return;
    }
    if (t === 'question_failed') {
      markQuizResult(p.correctIndex, p.chosenIndex);
      reveal(p);
      return;
    }
    if (t === 'player_defeated') {
      clearUiTimers();
      var cbtn = q('.tower-continue-btn');
      if (cbtn) cbtn.remove();
      updHud();
      flash('hurt');
      shake();
      if (A) A.play('defeat');
      return;
    }
  }

  /* ===== 主绘制 ===== */
  function draw() {
    if (!root) return;
    clearUiTimers();
    var s = st(), ph = s.phase;
    root.innerHTML = '';
    root.classList.remove('is-shake');

    var bg = asset('bg.lobby');
    if (ph === 'combat' || ph === 'bounty_select' || ph === 'supply_reward' || ph === 'chest_reward' || ph === 'branch' || ph === 'shop') {
      bg = asset('bg.ch' + (s.chapter || 1)) || asset('bg.ch1');
    } else if (ph === 'camp') {
      bg = asset('bg.camp');
    }
    var stage = h('div', 'tower-stage-bg' + (ph === 'combat' && s.stage === 5 ? ' is-boss' : '') + (ph === 'combat' && s.monster && s.monster.phase2 ? ' is-phase2' : ''));
    if (bg) stage.style.backgroundImage = 'url("' + bg + '")';
    root.appendChild(stage);

    if (A && A.playBgm && A.stopBgm) {
      if (ph === 'combat') A.playBgm(s.stage === 5 ? 'boss' : 'battle');
      else if (ph === 'idle' || ph === 'victory' || ph === 'defeat') A.stopBgm();
    }

    if (ph === 'idle') {
      drawLobby();
      return;
    }
    root.appendChild(hud());
    root.appendChild(statusStrip());
    if (ph === 'bounty_select') drawBounty();
    else if (ph === 'combat') drawCombat();
    else if (ph === 'supply_reward') drawSupply();
    else if (ph === 'chest_reward') drawChest();
    else if (ph === 'branch') drawBranch();
    else if (ph === 'camp') drawCamp();
    else if (ph === 'shop') drawShop();
    else if (ph === 'victory' || ph === 'defeat') drawResult();
  }

  /* ===== HUD 与状态条 ===== */
  function hud() {
    var s = st(), p = s.player;
    var el = h('div', 'tower-hud');
    el.appendChild(h('span', 'tower-level-badge', '第' + s.chapter + '章 · ' + s.stage + '/5'));
    var bar = h('div', 'tower-hp-bar');
    var fill = h('div', 'tower-hp-fill');
    fill.style.width = Math.max(0, Math.min(100, (p.hp / p.maxHp) * 100)) + '%';
    bar.appendChild(fill);
    bar.appendChild(h('span', 'tower-hp-text', p.hp + '/' + p.maxHp));
    el.appendChild(bar);
    if (p.shield > 0) el.appendChild(h('span', 'tower-shield-badge', icon('shield') + p.shield));
    el.appendChild(h('span', 'tower-coin', icon('coin') + s.gold));
    var pb = h('button', 'tower-potion-btn', icon('potion') + '<span class="tower-badge">×' + p.potions + '</span><span class="tower-key">Shift</span>');
    pb.onclick = function () { E.usePotion(); };
    el.appendChild(pb);
    var mb = h('button', 'tower-hud-btn', lastMute ? '🔇' : '🔊');
    mb.onclick = function () { lastMute = !lastMute; if (A && A.setMuted) A.setMuted(lastMute); mb.textContent = lastMute ? '🔇' : '🔊'; };
    el.appendChild(mb);
    var xb = h('button', 'tower-hud-btn', '退出');
    xb.onclick = function () { E.abortRun(); exitToPortal(); };
    el.appendChild(xb);
    return el;
  }

  function statusStrip() {
    var s = st(), el = h('div', 'tower-status-strip');
    (s.relics || []).forEach(function (id) {
      var r = relicOf(id);
      if (!r) return;
      var m = h('span', 'tower-relic-mini', '<img src="' + resolveIcon(r.icon) + '" alt="' + r.name + '">');
      m.title = r.name + '：' + r.desc;
      el.appendChild(m);
    });
    var soul = s.player ? s.player.soul : 0;
    var ready = soul >= TD.MAX_SOUL;
    var sb = h('div', 'tower-soul-bar' + (ready ? ' is-full' : ''));
    for (var i = 0; i < TD.MAX_SOUL; i++) {
      sb.appendChild(h('span', 'tower-soul-orb' + (i < soul ? ' is-lit' : '')));
    }
    el.appendChild(sb);
    var bb = h('button', 'tower-soul-btn' + (ready ? ' is-ready' : ' is-disabled'),
      ready ? '🔥 魂火爆发 [Space]' : '🔥 魂火 (' + soul + '/' + TD.MAX_SOUL + ')');
    bb.disabled = !ready;
    bb.onclick = function () {
      var cur = st();
      if (cur.player && cur.player.soul >= TD.MAX_SOUL) E.useSoulBurst();
    };
    el.appendChild(bb);
    return el;
  }

  function updHud() {
    var s = st(), p = s.player;
    if (!p) return;
    var f = q('.tower-hp-fill'), t = q('.tower-hp-text'), c = q('.tower-coin'), b = q('.tower-potion-btn .tower-badge');
    if (f) f.style.width = Math.max(0, Math.min(100, (p.hp / p.maxHp) * 100)) + '%';
    if (t) t.textContent = Math.max(0, p.hp) + '/' + p.maxHp;
    if (c) c.innerHTML = icon('coin') + s.gold;
    if (b) b.textContent = '×' + p.potions;
    var sb = q('.tower-shield-badge');
    if (p.shield > 0) {
      if (sb) sb.innerHTML = icon('shield') + p.shield;
      else { var hd = q('.tower-hud'); if (hd) hd.insertBefore(h('span', 'tower-shield-badge', icon('shield') + p.shield), hd.children[2]); }
    } else if (sb) sb.remove();

    var ready = p.soul >= TD.MAX_SOUL;
    var sbar = q('.tower-soul-bar');
    if (sbar) sbar.className = 'tower-soul-bar' + (ready ? ' is-full' : '');
    var orbs = qa('.tower-soul-orb');
    for (var i = 0; i < orbs.length; i++) orbs[i].className = 'tower-soul-orb' + (i < p.soul ? ' is-lit' : '');
    var sbtn = q('.tower-soul-btn');
    if (sbtn) {
      sbtn.className = 'tower-soul-btn' + (ready ? ' is-ready' : ' is-disabled');
      sbtn.disabled = !ready;
      sbtn.textContent = ready ? '🔥 魂火爆发 [Space]' : '🔥 魂火 (' + p.soul + '/' + TD.MAX_SOUL + ')';
    }
  }

  /* ===== 大厅 ===== */
  function drawLobby() {
    var el = h('div', 'tower-lobby');
    el.appendChild(h('div', 'tower-lobby-title', '词塔试炼'));
    el.appendChild(h('div', 'tower-lobby-sub', '暗黑回合制爬塔 · 见招拆招 · 拼写即反击'));
    var sel = h('select', 'tower-book-select');
    var opt = h('option'); opt.value = 'all'; opt.textContent = '全部词库（总词库）'; sel.appendChild(opt);
    var books = (window.App && App.words && App.words.getBooks) ? App.words.getBooks() : [];
    books.forEach(function (b) { var o = h('option'); o.value = b.id; o.textContent = b.name; sel.appendChild(o); });
    sel.value = lastBook;
    el.appendChild(sel);
    var btns = h('div', 'tower-lobby-btns');
    if (E.hasSavedRun()) {
      var cb = h('button', 'tower-lobby-btn', '继续上次进度');
      cb.onclick = function () { cb.disabled = true; E.resumeRun(); };
      btns.appendChild(cb);
    }
    var sb = h('button', 'tower-lobby-btn', '开始试炼');
    sb.onclick = function () { sb.disabled = true; lastBook = sel.value || 'all'; E.startNewRun(lastBook); };
    btns.appendChild(sb);
    var bb = h('button', 'tower-lobby-btn is-back', '返回主站');
    bb.onclick = exitToPortal;
    btns.appendChild(bb);
    el.appendChild(btns);
    root.appendChild(el);
  }

  /* ===== 战前血眼悬赏 ===== */
  function drawBounty() {
    var el = h('div', 'tower-bounty-panel');
    el.appendChild(h('div', 'tower-panel-title', '血眼悬赏'));
    el.appendChild(h('div', 'tower-panel-sub', '按键 [1][2][3] 或点击选择本战赌注'));
    var row = h('div', 'tower-card-row');
    var defs = [
      { id: 'none', cls: 'is-safe', tag: '稳健' },
      { id: 'greed', cls: 'is-greedy', tag: '贪婪 · 金币×1.6' },
      { id: 'death', cls: 'is-deadly', tag: '死斗 · 金币×2.2' }
    ];
    defs.forEach(function (d, i) {
      var b = TD.BOUNTIES[d.id];
      var c = h('button', 'tower-bounty-card ' + d.cls,
        '<span class="tower-key">[' + (i + 1) + ']</span><span class="tower-card-name">' + b.name + '</span>' +
        '<span class="tower-card-desc">' + b.desc + '</span><span class="' + (d.id === 'death' ? 'tower-risk-tag' : 'tower-reward-tag') + '">' + d.tag + '</span>');
      c.onclick = function () { E.chooseBounty(d.id); };
      row.appendChild(c);
    });
    el.appendChild(row);
    root.appendChild(el);
  }

  /* ===== 战斗舞台 ===== */
  function drawCombat() {
    var s = st(), m = s.monster;
    if (!m) return;
    var ar = h('div', 'tower-arena');
    var img = h('img', 'tower-monster-img ' + (m.stun > 0 ? 'is-stunned' : 'is-idle'));
    img.src = m.img;
    img.id = 'tw-mon';
    ar.appendChild(img);
    ar.appendChild(h('div', 'tower-intent-badge', ''));
    var bars = h('div', 'tower-monster-bars');
    var head = h('div', 'tower-monster-head');
    head.appendChild(h('span', 'tower-monster-name', m.name));
    (m.traits || []).forEach(function (t) { head.appendChild(h('span', 'tower-tag', traitText(t))); });
    if (m.shield > 0) head.appendChild(h('span', 'tower-mshield', icon('shield') + m.shield));
    bars.appendChild(head);
    var mb = h('div', 'tower-mhp-bar');
    var mf = h('div', 'tower-mhp-fill');
    mf.style.width = Math.max(0, (m.hp / m.maxHp) * 100) + '%';
    mb.appendChild(mf);
    mb.appendChild(h('span', 'tower-mhp-text', Math.max(0, m.hp) + '/' + m.maxHp));
    bars.appendChild(mb);
    ar.appendChild(bars);
    ar.appendChild(h('div', 'tower-vfx-layer'));
    root.appendChild(ar);

    var bz = h('div', 'tower-bottom-zone');
    bz.id = 'tw-bz';
    root.appendChild(bz);

    setIntent(intentText());
    if (s.question) renderQuestion();
  }

  function intentText() {
    var s = st(), m = s.monster;
    if (!m) return '';
    if (m.stun > 0) return '💫 眩晕破防（追击 ×1.5）';
    var it = m.intents[m.intentIdx % m.intents.length];
    if (it === 'heavy') return '💀 蓄力重击 ' + Math.round(m.atk * 1.4) + '（四选一弹反）';
    if (it === 'shield') return '🛡️ 举盾 +10（破招打断）';
    if (it === 'gaze') return '👁️ 血眼凝视（错字受击）';
    return '⚔️ 攻击 ' + m.atk;
  }

  function setIntent(txt) {
    var b = q('.tower-intent-badge');
    if (!b) return;
    var s = st(), m = s.monster;
    if (!m) return;
    var text = txt || intentText();
    var isExec = m.hp > 0 && m.hp <= m.maxHp * TD.EXECUTE_THRESHOLD;
    b.textContent = isExec ? ('🩸 可处决 · ' + text) : text;
    b.className = 'tower-intent-badge' +
      (m.stun > 0 ? ' is-stunned' : '') +
      (text.indexOf('重击') >= 0 ? ' is-parryable' : '') +
      (isExec ? ' is-execute' : '');
  }

  function updMonster() {
    var s = st(), m = s.monster;
    if (!m) return;
    var f = q('.tower-mhp-fill'), t = q('.tower-mhp-text'), ms = q('.tower-mshield');
    if (f) f.style.width = Math.max(0, (m.hp / m.maxHp) * 100) + '%';
    if (t) t.textContent = Math.max(0, m.hp) + '/' + m.maxHp;
    if (m.shield > 0) {
      if (ms) ms.innerHTML = icon('shield') + m.shield;
      else { var hd = q('.tower-monster-head'); if (hd) hd.appendChild(h('span', 'tower-mshield', icon('shield') + m.shield)); }
    } else if (ms) ms.remove();
    setIntent(intentText());
  }

  function monAnim(c) {
    var im = q('#tw-mon');
    if (!im) return;
    im.className = 'tower-monster-img ' + c;
    if (c !== 'is-dying') {
      setTimeout(function () {
        if (!im.isConnected) return;
        var m = st().monster;
        im.className = 'tower-monster-img ' + (m && m.stun > 0 ? 'is-stunned' : 'is-idle');
      }, 460);
    }
  }

  /* ===== 答题区（进战即显示） ===== */
  function renderQuestion() {
    clearUiTimers();
    var s = st(), qn = s.question, bz = q('#tw-bz');
    if (!bz || !qn) return;
    bz.innerHTML = '';
    var box = h('div', 'tower-question-box');

    var meta = h('div', 'tower-q-meta');
    if (qn.kind === 'spell') {
      var stk = h('span', 'tower-strikes');
      for (var i = 0; i < (qn.maxStrikes || 3); i++) {
        stk.appendChild(h('span', 'tower-strike' + (i < (qn.strikes || 0) ? ' is-broken' : '')));
      }
      meta.appendChild(stk);
    }
    var m = s.monster || {};
    var warnTxt = '⚔️ 破招反击';
    if (qn.mode === 'punish') warnTxt = '⚡ 眩晕追击 · 伤害 ×1.5';
    else if (qn.mode === 'parry') warnTxt = '🛡️ 红字重击 · 限时四选一弹反';
    else if (qn.isNemesisWord) warnTxt = '💀 宿敌错词 · 完美净化 ×2 伤';
    else if ((m.traits || []).length) warnTxt = '⚔️ 破招反击 · ' + m.traits.map(traitText).join(' / ');
    meta.appendChild(h('span', 'tower-q-warn', warnTxt));

    var skipBtn = h('button', 'tower-skip-btn', '跳过 [Esc]');
    skipBtn.onclick = function () { E.skipQuestion(); };
    meta.appendChild(skipBtn);
    box.appendChild(meta);

    if (qn.kind === 'quiz') {
      box.appendChild(quizTimerBar(qn));
      box.appendChild(quizBody(qn));
    } else {
      box.appendChild(spellBody(qn));
    }
    bz.appendChild(box);

    if (A && A.speakWord) A.speakWord(qn.word);

    if (qn.kind === 'spell' && qn.isFlash) {
      flashTimer = setTimeout(function () {
        flashTimer = null;
        var wb = q('.tower-word-box');
        if (wb) wb.classList.add('is-hidden');
      }, 1300);
    }
  }

  function quizTimerBar(qn) {
    quizDur = qn.timeMs || 6000;
    quizStart = Date.now();
    var bar = h('div', 'tower-quiz-timer');
    var f = h('div', 'tower-quiz-timer-fill');
    f.style.width = '100%';
    bar.appendChild(f);
    quizTimer = setInterval(function () {
      var left = 1 - (Date.now() - quizStart) / quizDur;
      if (left <= 0) { left = 0; clearInterval(quizTimer); quizTimer = null; }
      f.style.width = (left * 100) + '%';
    }, 60);
    return bar;
  }

  function quizBody(qn) {
    var el = h('div');
    var stem = h('div', 'tower-word-box');
    stem.appendChild(h('span', 'tower-word-en', qn.hideEnglish ? '🌫️ 迷雾盲听' : qn.word));
    if (!qn.hideEnglish && qn.phonetic) stem.appendChild(h('div', 'tower-word-phonetic', qn.phonetic));
    var sp = h('button', 'tower-replay-btn', '🔊 重听发音');
    sp.onclick = function () { if (A && A.speakWord) A.speakWord(qn.word); };
    stem.appendChild(sp);
    el.appendChild(stem);

    var opts = h('div', 'tower-quiz-opts');
    (qn.options || []).forEach(function (o, i) {
      var excluded = i === qn.exclude;
      var b = h('button', 'tower-quiz-opt' + (excluded ? ' is-disabled' : ''),
        '<span class="tower-keytag">' + (i + 1) + '</span>' + (excluded ? '（透镜已排除）' : o));
      b.dataset.idx = String(i);
      if (excluded) b.disabled = true;
      b.onclick = function () { if (!excluded) E.submitQuizOption(i); };
      opts.appendChild(b);
    });
    el.appendChild(opts);
    return el;
  }

  function markQuizResult(correctIdx, chosenIdx) {
    var opts = qa('.tower-quiz-opt');
    for (var i = 0; i < opts.length; i++) {
      opts[i].disabled = true;
      if (i === correctIdx) opts[i].classList.add('is-correct');
      else if (i === chosenIdx) opts[i].classList.add('is-wrong');
    }
  }

  function spellBody(qn) {
    var el = h('div');
    var wb = h('div', 'tower-word-box');
    if (qn.hideEnglish) {
      wb.appendChild(h('div', 'tower-word-en', '🌫️ 听音拼写'));
    } else if (qn.scrambled) {
      wb.appendChild(h('div', 'tower-word-phonetic', '🌀 乱序魔咒 · 重组正确拼写'));
      var sc = h('div', 'tower-scramble-chips');
      (qn.scrambleLetters || qn.word.split('')).forEach(function (c) {
        sc.appendChild(h('span', 'tower-scramble-chip', c.toUpperCase()));
      });
      wb.appendChild(sc);
    } else {
      wb.appendChild(h('div', 'tower-word-en', qn.isFlash ? qn.word : qn.display));
      if (qn.phonetic) wb.appendChild(h('div', 'tower-word-phonetic', qn.phonetic));
    }
    var cnRow = h('div', 'tower-word-cn-row');
    cnRow.appendChild(h('span', 'tower-word-cn', qn.cn || ''));
    var rp = h('button', 'tower-replay-btn', '🔊');
    rp.onclick = function () { if (A && A.speakWord) A.speakWord(qn.word); };
    cnRow.appendChild(rp);
    wb.appendChild(cnRow);
    el.appendChild(wb);

    var sl = h('div', 'tower-slots');
    var firstCur = -1;
    for (var j = 0; j < qn.mask.length; j++) {
      if (qn.mask[j] && !qn.typed[j] && firstCur < 0) firstCur = j;
    }
    for (var k = 0; k < qn.mask.length; k++) {
      var cls = 'tower-slot';
      var chText = '';
      if (!qn.mask[k]) {
        cls += ' is-given';
        chText = qn.word[k].toUpperCase();
      } else if (qn.typed[k]) {
        cls += ' is-typed';
        chText = qn.typed[k].toUpperCase();
      } else if (k === firstCur) {
        cls += ' is-current';
      }
      var slotEl = h('span', cls, chText);
      slotEl.dataset.pos = String(k);
      sl.appendChild(slotEl);
    }
    el.appendChild(sl);

    var pad = h('div', 'tower-rune-pad');
    E.getRunePadLetters().forEach(function (ch) {
      var btn = h('button', 'tower-rune-key', ch.toUpperCase());
      btn.onclick = function () { E.inputLetter(ch); };
      pad.appendChild(btn);
    });
    el.appendChild(pad);
    return el;
  }

  function markStrike(n) {
    var ss = qa('.tower-strike');
    for (var i = 0; i < ss.length; i++) ss[i].className = 'tower-strike' + (i < n ? ' is-broken' : '');
  }

  function reveal(p) {
    clearUiTimers();
    var bz = q('#tw-bz');
    if (!bz) return;
    var host = bz.querySelector('.tower-question-box') || bz;
    var old = host.querySelector('.tower-reveal-banner');
    if (old) old.remove();
    var wb = host.querySelector('.tower-word-box');
    if (wb) wb.classList.remove('is-hidden');
    var pad = host.querySelector('.tower-rune-pad');
    if (pad) pad.style.display = 'none';
    var skip = host.querySelector('.tower-skip-btn');
    if (skip) skip.disabled = true;
    var b = h('div', 'tower-reveal-banner');
    var head = h('div', 'tower-reveal-head');
    head.appendChild(h('span', 'tower-reveal-word', p.word));
    if (p.phonetic) head.appendChild(h('span', 'tower-reveal-phonetic', p.phonetic));
    var rp = h('button', 'tower-replay-btn', '🔊 重听 [R]');
    rp.onclick = function () { if (A && A.speakWord) A.speakWord(p.word); };
    head.appendChild(rp);
    b.appendChild(head);
    b.appendChild(h('div', 'tower-reveal-cn', p.meaning || ''));
    b.appendChild(h('div', 'tower-reveal-hint', p.exempt ? '🎲 命运魔骰触发：豁免惩罚并反击！' : '破招受击 · 已记入宿敌错词本'));
    var btn = h('button', 'tower-continue-btn', '记住了，继续战斗 [Enter / 空格]');
    btn.onclick = function () { E.continueAfterFail(); };
    b.appendChild(btn);
    host.appendChild(b);
    if (A && A.speakWord) A.speakWord(p.word);
  }

  /* ===== 战后与特色节点 ===== */
  function drawSupply() {
    var s = st(), el = h('div', 'tower-supply-panel');
    el.appendChild(h('div', 'tower-panel-title', '战后补给'));
    el.appendChild(h('div', 'tower-panel-sub', '本战获 ' + (s.lastRewardGold || 0) + ' 金币 · 三选一强化'));
    var row = h('div', 'tower-card-row');
    (s.supplyOffer || []).forEach(function (r) {
      var c = h('button', 'tower-supply-card', '<span class="tower-card-name">' + r.name + '</span><span class="tower-card-desc">' + r.desc + '</span>');
      c.onclick = function () { E.chooseSupply(r.id); };
      row.appendChild(c);
    });
    el.appendChild(row);
    root.appendChild(el);
  }

  function drawChest() {
    var s = st(), el = h('div', 'tower-reward-panel');
    var chestImg = h('img', 'tower-chest-img');
    chestImg.src = asset('npc.chest');
    chestImg.alt = '宝箱';
    el.appendChild(chestImg);
    el.appendChild(h('div', 'tower-panel-title', '圣遗物宝箱'));
    el.appendChild(h('div', 'tower-panel-sub', '择一纳入构筑'));
    var row = h('div', 'tower-card-row');
    (s.relicOffer || []).forEach(function (r) {
      var c = h('button', 'tower-relic-card',
        '<img class="tower-relic-img" src="' + resolveIcon(r.icon) + '" alt="">' +
        '<span class="tower-card-name">' + r.name + '</span>' +
        '<span class="tower-school-badge">' + (r.build || '遗物') + '</span>' +
        '<span class="tower-card-desc">' + r.desc + '</span>');
      c.onclick = function () { E.chooseRelic(r.id); };
      row.appendChild(c);
    });
    el.appendChild(row);
    var sk = h('button', 'tower-lobby-btn is-back', '跳过宝箱');
    sk.onclick = function () { E.skipReward(); };
    el.appendChild(sk);
    root.appendChild(el);
  }

  function drawBranch() {
    var el = h('div', 'tower-branch-panel');
    el.appendChild(h('div', 'tower-panel-title', '路线分叉'));
    el.appendChild(h('div', 'tower-panel-sub', '选择前往高危宿敌战，或前往残火营地休整'));
    var row = h('div', 'tower-card-row is-two');
    var a = h('button', 'tower-branch-card', '<span class="tower-card-name">⚔️ 宿敌精英战</span><span class="tower-card-desc">高危强敌 · 专抽错词 · 胜后必开圣遗物宝箱与高额金币</span>');
    a.onclick = function () { E.chooseBranch('elite'); };
    var b = h('button', 'tower-branch-card', '<span class="tower-card-name">🔥 残火营地</span><span class="tower-card-desc">休整回血 / 强化暗黑圣水 / 净化宿敌错词并攒魂火</span>');
    b.onclick = function () { E.chooseBranch('camp'); };
    row.appendChild(a);
    row.appendChild(b);
    el.appendChild(row);
    root.appendChild(el);
  }

  function drawCamp() {
    var el = h('div', 'tower-camp-panel');
    el.appendChild(h('div', 'tower-panel-title', '残火营地'));
    el.appendChild(h('div', 'tower-panel-sub', '在黑市与城主决战前择一休整'));
    var row = h('div', 'tower-card-row');
    ['heal', 'upgrade_potion', 'purify'].forEach(function (id) {
      var a = TD.CAMP_ACTIONS[id];
      if (!a) return;
      var c = h('button', 'tower-camp-card', '<span class="tower-card-name">' + a.name + '</span><span class="tower-card-desc">' + a.desc + '</span>');
      c.onclick = function () { E.chooseCampAction(id); };
      row.appendChild(c);
    });
    el.appendChild(row);
    root.appendChild(el);
  }

  function drawShop() {
    var s = st(), el = h('div', 'tower-shop-panel');
    var hasCrown = hasOwnedRelic('crown');
    var crown = hasCrown ? relicOf('crown') : null;
    var disc = crown ? (crown.discount || 0.7) : 1;
    function calcP(p) { return hasCrown ? Math.round(p * disc) : p; }

    var hd = h('div', 'tower-shop-header');
    var im = h('img', 'tower-merchant-img');
    im.src = asset('npc.merchant');
    im.alt = '黑市商人';
    hd.appendChild(im);
    var info = h('div', 'tower-shop-talk');
    info.innerHTML = '「魂币换货，童叟无欺。Boss 就在前头，买点家伙事吧。」';
    var meta = h('div', 'tower-shop-meta');
    meta.appendChild(h('span', 'tower-shop-coin', icon('coin') + ' ' + s.gold + ' 金币'));
    if (hasCrown) meta.appendChild(h('span', 'tower-shop-discount', '👑 荆棘王冠 · 全场 7 折'));
    info.appendChild(meta);
    hd.appendChild(info);
    el.appendChild(hd);

    var items = (s.shop && s.shop.items) ? s.shop.items : [];
    var relicItems = items.filter(function (it) { return !!it.relicId; });
    var svcItems = items.filter(function (it) { return !it.relicId; });

    var g = h('div', 'tower-shop-grid');
    relicItems.forEach(function (it) {
      var r = relicOf(it.relicId);
      var price = calcP(it.price);
      var sold = !!it.sold;
      var dis = !sold && s.gold < price;
      var c = h('button', 'tower-shop-card' + (sold ? ' is-sold' : '') + (dis ? ' is-disabled' : ''),
        (r ? '<img class="tower-shop-relic-img" src="' + resolveIcon(r.icon) + '" alt="">' : '') +
        '<span class="tower-shop-name">' + it.name + '</span>' +
        '<span class="tower-shop-desc">' + it.desc + '</span>' +
        '<span class="tower-shop-price">' + (price < it.price ? '<span class="is-discount">' + it.price + '</span>' : '') + price + ' 金</span>');
      c.disabled = sold || dis;
      c.onclick = function () { if (!sold && !dis) E.buyShopItem(it.id); };
      g.appendChild(c);
    });
    el.appendChild(g);

    var sv = h('div', 'tower-shop-services');
    svcItems.forEach(function (it) {
      var price = calcP(it.price);
      var sold = !!it.sold;
      var dis = !sold && s.gold < price;
      var btn = h('button', 'tower-shop-svc' + (sold || dis ? ' is-disabled' : ''),
        (sold ? '✓ ' + it.name : it.name) + '<span class="tower-svc-price">' + price + '</span>');
      btn.title = it.desc;
      btn.disabled = sold || dis;
      btn.onclick = function () { if (!sold && !dis) E.buyShopItem(it.id); };
      sv.appendChild(btn);
    });
    var refPrice = calcP(TD.SHOP_CONFIG.refreshPrice);
    var refBtn = h('button', 'tower-shop-svc' + (s.gold < refPrice ? ' is-disabled' : ''),
      '🔄 刷新货架<span class="tower-svc-price">' + refPrice + '</span>');
    refBtn.disabled = s.gold < refPrice;
    refBtn.onclick = function () { E.refreshShop(); };
    sv.appendChild(refBtn);

    var lv = h('button', 'tower-shop-svc is-boss', '离开 → 挑战 Boss 👑');
    lv.onclick = function () { E.leaveShop(); };
    sv.appendChild(lv);
    el.appendChild(sv);
    root.appendChild(el);
  }

  function drawResult() {
    var s = st(), win = s.phase === 'victory';
    var el = h('div', 'tower-result-panel');
    el.appendChild(h('div', 'tower-result-title ' + (win ? 'is-win' : 'is-lose'), win ? '👑 登顶词塔！' : '💀 魂飞魄散…'));
    var stats = h('div', 'tower-result-stats');
    stats.appendChild(h('div', null, '抵达进度：第 ' + s.chapter + ' 章 · ' + s.stage + '/5'));
    stats.appendChild(h('div', null, '结余金币：' + s.gold + ' · 圣遗物：' + (s.relics ? s.relics.length : 0) + ' 件'));
    if (s.wrongWords && s.wrongWords.length) {
      var wl = h('div', 'tower-wrong-list');
      wl.appendChild(h('div', 'tower-wrong-head', '本局错词回顾（' + s.wrongWords.length + '）：'));
      s.wrongWords.slice(0, 10).forEach(function (w) {
        var word = typeof w === 'string' ? w : w.word;
        var cn = typeof w === 'string' ? '' : (w.cn || w.meaning || '');
        wl.appendChild(h('div', 'tower-wrong-item', '<b>' + word + '</b> ' + cn));
      });
      stats.appendChild(wl);
    }
    el.appendChild(stats);
    var ag = h('div', 'tower-lobby-btns');
    var rb = h('button', 'tower-primary-btn', '再战一局');
    rb.onclick = function () { E.startNewRun(s.bookKey || lastBook || 'all'); };
    ag.appendChild(rb);
    var hb = h('button', 'tower-lobby-btn is-back', '返回大厅');
    hb.onclick = function () { E.abortRun(); };
    ag.appendChild(hb);
    el.appendChild(ag);
    root.appendChild(el);
  }

  /* ===== 特效 ===== */
  function vfx(kind) {
    var l = q('.tower-vfx-layer');
    if (!l) return;
    var src = asset('vfx.' + kind);
    if (!src) return;
    var im = h('img', 'tower-vfx-img vfx-' + kind);
    im.src = src;
    l.appendChild(im);
    setTimeout(function () { if (im.isConnected) im.remove(); }, 550);
  }
  function floatNum(txt, cls) {
    var l = q('.tower-vfx-layer');
    if (!l) return;
    var d = h('div', 'tower-float-num ' + (cls || 'is-normal'), txt);
    l.appendChild(d);
    setTimeout(function () { if (d.isConnected) d.remove(); }, 950);
  }
  function flash(kind) {
    if (!root) return;
    var f = h('div', 'tower-flash-' + kind);
    root.appendChild(f);
    setTimeout(function () { if (f.isConnected) f.remove(); }, 420);
  }
  function shake() {
    if (!root) return;
    root.classList.remove('is-shake');
    void root.offsetWidth;
    root.classList.add('is-shake');
    setTimeout(function () { if (root) root.classList.remove('is-shake'); }, 380);
  }

  /* ===== 键盘 ===== */
  function onKey(e) {
    if (!root || !root.isConnected || root.offsetParent === null) return;
    var tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    var s = st(), ph = s.phase;
    if (ph === 'bounty_select') {
      if (e.key === '1') E.chooseBounty('none');
      else if (e.key === '2') E.chooseBounty('greed');
      else if (e.key === '3') E.chooseBounty('death');
      return;
    }
    if (ph !== 'combat') return;
    if (e.key === 'Shift') { E.usePotion(); return; }
    if (s.waitingContinue) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        E.continueAfterFail();
      } else if (e.key === 'r' || e.key === 'R') {
        if (A && A.speakWord && s.question && s.question.word) A.speakWord(s.question.word);
      }
      return;
    }
    if (e.key === ' ') {
      e.preventDefault();
      if (s.player && s.player.soul >= TD.MAX_SOUL) E.useSoulBurst();
      return;
    }
    if (e.key === 'Escape') { E.skipQuestion(); return; }
    var qn = s.question;
    if (!qn) return;
    if (qn.kind === 'quiz') {
      if (e.key >= '1' && e.key <= '4') E.submitQuizOption(+e.key - 1);
      return;
    }
    if (/^[a-zA-Z]$/.test(e.key) && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault();
      E.inputLetter(e.key);
    }
  }

  window.TowerUI = { render: render, init: init };
})();
