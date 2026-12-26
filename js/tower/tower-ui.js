/* 词塔试炼 v3.0 UI：纯回合制，串联 TowerEngine，无 rAF 循环 */
(function () {
  'use strict';
  var TD = window.TowerData, E = window.TowerEngine, A = window.TowerAudio;
  var root = null, bound = false, quizTimer = null, quizStart = 0, quizDur = 0;
  var lastBook = 'all', lastMute = false;

  function h(t, c, x) { var d = document.createElement(t); if (c) d.className = c; if (x != null) d.innerHTML = x; return d; }
  function q(s) { return root ? root.querySelector(s) : null; }
  function qa(s) { return root ? root.querySelectorAll(s) : null; }
  function st() { return E.getState() || { phase: 'idle' }; }
  function asset(k) {
    var parts = String(k).split('.'), cur = TD.ASSETS;
    for (var i = 0; i < parts.length && cur; i++) cur = cur[parts[i]];
    return cur || '';
  }
  function icon(n) { return '<img src="' + asset('icons.' + n) + '" alt="">'; }
  function relicOf(id) { for (var i = 0; i < TD.RELICS.length; i++) if (TD.RELICS[i].id === id) return TD.RELICS[i]; return null; }
  function clearQuizT() { if (quizTimer) { clearInterval(quizTimer); quizTimer = null; } }

  /* ===== 入口 ===== */
  function init() {
    if (bound || !root) return;
    bound = true;
    E.on(onEv);
    document.addEventListener('keydown', onKey);
    root.addEventListener('click', function () { if (A) A.unlock(); }, true);
  }
  function render(main) {
    root = main;
    init();
    draw();
  }
  function exitToPortal() {
    if (A) { A.stopBgm(); }
    if (window.App && App.pages && App.pages.go) App.pages.go('portal');
    else if (window.history && history.back) history.back();
  }

  /* ===== 事件分发 ===== */
  function onEv(ev) {
    var t = ev.type, p = ev.payload || {};
    if (t === 'phase_change') { draw(); return; }
    if (t === 'turn_start') { setIntent(p.intent); return; }
    if (t === 'question_ready') { renderQuestion(); return; }
    if (t === 'letter_hit') { var s = q('.tower-slot[data-pos="' + p.pos + '"]'); if (s) { s.textContent = p.ch; s.className = 'tower-slot is-typed'; } if (A) A.play('type'); return; }
    if (t === 'letter_miss') { markStrike(p.strikes); shake(); if (A) A.play('hurt'); return; }
    if (t === 'player_attack') {
      if (p.skill === 'guard') { updHud(); flash('parry'); vfx('parry'); if (A) A.play('parry'); return; }
      var cls = p.skill === 'heavy' ? 'thunder' : (p.skill === 'thunder' ? 'thunder' : 'slash');
      vfx(cls); floatNum('-' + p.dmg, p.perfect ? 'is-crit' : 'is-normal');
      monAnim('is-hit'); if (A) A.play('slash'); updMonster(); updHud(); return;
    }
    if (t === 'monster_attack') {
      if (p.stunned) { monAnim('is-stunned'); return; }
      monAnim('is-attack'); if (p.dmg) { floatNum('-' + p.dmg, 'is-hurt'); flash('hurt'); shake(); if (A) A.play('hurt'); }
      updHud(); return;
    }
    if (t === 'player_hurt') { updHud(); return; }
    if (t === 'monster_defeated') { monAnim('is-dying'); if (A) A.play('victory'); return; }
    if (t === 'execute_kill') { floatNum('处决 +' + p.gold, 'is-execute'); return; }
    if (t === 'parry_success') { floatNum('弹反!' , 'is-parry'); flash('parry'); return; }
    if (t === 'soul_burst_hit') { vfx('thunder'); floatNum('-' + p.dmg, 'is-crit'); monAnim('is-hit'); if (A) A.play('thunder'); updMonster(); return; }
    if (t === 'burn_tick') { floatNum('-' + p.dmg, 'is-normal'); updMonster(); return; }
    if (t === 'monster_shield') { updMonster(); return; }
    if (t === 'potion_used') { updHud(); if (A) A.play('heal'); return; }
    if (t === 'shop_updated') { if (st().phase === 'shop') drawShop(); updHud(); return; }
    if (t === 'question_failed') { reveal(p); return; }
    if (t === 'player_defeated') { if (A) A.play('defeat'); return; }
  }

  /* ===== 主绘制 ===== */
  function draw() {
    if (!root) return;
    clearQuizT();
    var s = st(), ph = s.phase;
    root.innerHTML = '';
    root.classList.remove('is-shake');
    var bg = ph === 'combat' ? (s.stage === 5 ? asset('bg.ch3') : asset('bg.ch' + s.chapter)) : (ph === 'camp' ? asset('bg.camp') : asset('bg.lobby'));
    var stage = h('div', 'tower-stage-bg' + (ph === 'combat' && s.stage === 5 ? ' is-boss' : '') + (ph === 'combat' && s.monster && s.monster.phase2 ? ' is-phase2' : ''));
    stage.style.backgroundImage = 'url(' + bg + ')';
    root.appendChild(stage);
    if (ph === 'idle') { drawLobby(); }
    else {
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
  }

  /* ===== HUD 与状态条 ===== */
  function hud() {
    var s = st(), p = s.player;
    var el = h('div', 'tower-hud');
    el.appendChild(h('span', 'tower-level-badge', '第' + s.chapter + '章 · ' + s.stage + '/5'));
    var bar = h('div', 'tower-hp-bar');
    var fill = h('div', 'tower-hp-fill'); fill.style.width = (p.hp / p.maxHp * 100) + '%';
    bar.appendChild(fill); bar.appendChild(h('span', 'tower-hp-text', p.hp + '/' + p.maxHp));
    el.appendChild(bar);
    if (p.shield > 0) el.appendChild(h('span', 'tower-shield-badge', icon('shield') + p.shield));
    el.appendChild(h('span', 'tower-coin', icon('coin') + s.gold));
    var pb = h('button', 'tower-potion-btn', icon('potion') + '<span class="tower-badge">×' + p.potions + '</span><span class="tower-key">Shift</span>');
    pb.onclick = function () { if (E.usePotion()) { floatNum('+' + p.potionHeal, 'is-parry'); } };
    el.appendChild(pb);
    var mb = h('button', 'tower-hud-btn', lastMute ? '🔇' : '🔊');
    mb.onclick = function () { lastMute = !lastMute; if (A) A.setMuted(lastMute); mb.textContent = lastMute ? '🔇' : '🔊'; };
    el.appendChild(mb);
    var xb = h('button', 'tower-hud-btn', '退出');
    xb.onclick = function () { E.abortRun(); exitToPortal(); };
    el.appendChild(xb);
    return el;
  }
  function statusStrip() {
    var s = st(), el = h('div', 'tower-status-strip');
    s.relics.forEach(function (id) {
      var r = relicOf(id); if (!r) return;
      var m = h('span', 'tower-relic-mini', '<img src="' + asset('icons.' + r.icon) + '" alt="' + r.name + '">');
      m.title = r.name + '：' + r.desc;
      el.appendChild(m);
    });
    var sb = h('div', 'tower-soul-bar');
    for (var i = 0; i < TD.MAX_SOUL; i++) {
      var o = h('span', 'tower-soul-orb' + (i < s.player.soul ? ' is-lit' : '') + (s.player.soul >= TD.MAX_SOUL ? ' is-full' : ''));
      sb.appendChild(o);
    }
    el.appendChild(sb);
    /* 魂火爆发按钮 */
    var soul = s.player.soul;
    var ready = soul >= 3;
    var bb = h('button', 'tower-soul-burst-btn' + (ready ? ' is-ready' : ' is-disabled'),
      '🔥 魂火爆发 <span class="tower-key">Space</span>' + (ready ? '' : ' (' + soul + '/3)'));
    bb.onclick = function () { if (ready) E.useSoulBurst(); };
    el.appendChild(bb);
    return el;
  }
  function updHud() {
    var s = st(), p = s.player;
    var f = q('.tower-hp-fill'), t = q('.tower-hp-text'), c = q('.tower-coin'), b = q('.tower-potion-btn .tower-badge');
    if (f) f.style.width = (p.hp / p.maxHp * 100) + '%';
    if (t) t.textContent = p.hp + '/' + p.maxHp;
    if (c) c.innerHTML = icon('coin') + s.gold;
    if (b) b.textContent = '×' + p.potions;
    var sb = q('.tower-shield-badge');
    if (p.shield > 0) { if (sb) sb.innerHTML = icon('shield') + p.shield; else { var hd = q('.tower-hud'); if (hd) hd.insertBefore(h('span', 'tower-shield-badge', icon('shield') + p.shield), hd.children[2]); } }
    else if (sb) sb.remove();
    var orbs = qa('.tower-soul-orb');
    for (var i = 0; i < orbs.length; i++) { orbs[i].className = 'tower-soul-orb' + (i < p.soul ? ' is-lit' : '') + (p.soul >= TD.MAX_SOUL ? ' is-full' : ''); }
  }

  /* ===== 大厅 ===== */
  function drawLobby() {
    var el = h('div', 'tower-lobby');
    el.style.backgroundImage = 'url(' + asset('bg.lobby') + ')';
    el.appendChild(h('div', 'tower-lobby-title', '词塔试炼'));
    el.appendChild(h('div', 'tower-lobby-sub', '回合制词魂爬塔 · 拼写即攻击'));
    var sel = h('select', 'tower-book-select');
    var opt = h('option'); opt.value = 'all'; opt.textContent = '全部词库（总词库）'; sel.appendChild(opt);
    var books = (window.App && App.words && App.words.getBooks) ? App.words.getBooks() : [];
    books.forEach(function (b) { var o = h('option'); o.value = b.id; o.textContent = b.name; sel.appendChild(o); });
    sel.value = lastBook;
    el.appendChild(sel);
    var btns = h('div', 'tower-lobby-btns');
    if (E.hasSavedRun()) {
      var cb = h('button', 'tower-lobby-btn', '继续上次进度');
      cb.onclick = function () { lastBook = st().bookKey || 'all'; E.resumeRun(); };
      btns.appendChild(cb);
    }
    var sb = h('button', 'tower-lobby-btn', '开始试炼');
    sb.onclick = function () { lastBook = sel.value; E.startNewRun(sel.value === 'all' ? '' : sel.value); };
    btns.appendChild(sb);
    var bb = h('button', 'tower-lobby-btn is-back', '返回');
    bb.onclick = exitToPortal;
    btns.appendChild(bb);
    el.appendChild(btns);
    root.appendChild(el);
  }

  /* ===== 悬赏 ===== */
  function drawBounty() {
    var el = h('div', 'tower-bounty-panel');
    el.appendChild(h('div', 'tower-panel-title', '血眼悬赏'));
    el.appendChild(h('div', 'tower-panel-sub', '选择本关赌注'));
    var defs = [
      { id: 'none', cls: 'is-safe', tag: '安全' },
      { id: 'greed', cls: 'is-greedy', tag: '贪婪' },
      { id: 'death', cls: 'is-deadly', tag: '死斗' }
    ];
    defs.forEach(function (d, i) {
      var b = TD.BOUNTIES[d.id];
      var c = h('button', 'tower-bounty-card ' + d.cls,
        '<span class="tower-key">' + (i + 1) + '</span><span class="tower-card-name">' + b.name + '</span>' +
        '<span class="tower-card-desc">' + b.desc + '</span><span class="tower-risk-tag">' + d.tag + '</span>');
      c.onclick = function () { E.chooseBounty(d.id); };
      el.appendChild(c);
    });
    root.appendChild(el);
  }

  /* ===== 战斗 ===== */
  function drawCombat() {
    var s = st(), m = s.monster;
    var ar = h('div', 'tower-arena');
    var img = h('img', 'tower-monster-img is-idle'); img.src = m.img; img.id = 'tw-mon';
    ar.appendChild(img);
    ar.appendChild(h('div', 'tower-intent-badge', intentText()));
    var bars = h('div', 'tower-monster-bars');
    var head = h('div', 'tower-monster-head');
    head.appendChild(h('span', 'tower-monster-name', m.name));
    (m.traits || []).forEach(function (t) { head.appendChild(h('span', 'tower-tag', t)); });
    if (m.shield > 0) head.appendChild(h('span', 'tower-mshield', icon('shield') + m.shield));
    bars.appendChild(head);
    var mb = h('div', 'tower-mhp-bar');
    var mf = h('div', 'tower-mhp-fill'); mf.style.width = (m.hp / m.maxHp * 100) + '%';
    mb.appendChild(mf); mb.appendChild(h('span', 'tower-mhp-text', m.hp + '/' + m.maxHp));
    bars.appendChild(mb);
    ar.appendChild(bars);
    ar.appendChild(h('div', 'tower-vfx-layer'));
    root.appendChild(ar);
    var bz = h('div', 'tower-bottom-zone'); bz.id = 'tw-bz';
    root.appendChild(bz);
    /* 进战立即渲染题目，不再等点击 */
    if (s.question) renderQuestion();
  }
  function intentText() {
    var s = st(), m = s.monster;
    if (m.stun > 0) return '💫 眩晕中';
    var it = m.intents[m.intentIdx % m.intents.length];
    if (it === 'heavy') return '💀 蓄力重击（可弹反）';
    if (it === 'shield') return '🛡️ 举盾 +10';
    if (it === 'gaze') return '👁️ 血眼凝视';
    return '⚔️ 攻击 ' + m.atk;
  }
  function setIntent(txt) {
    var b = q('.tower-intent-badge'); if (!b) return;
    var s = st(), m = s.monster;
    b.textContent = txt;
    b.className = 'tower-intent-badge' + (m.stun > 0 ? ' is-stunned' : '') +
      (txt.indexOf('重击') >= 0 ? ' is-parryable' : '') +
      (m.hp <= m.maxHp * TD.EXECUTE_THRESHOLD ? ' is-execute' : '');
  }
  function renderSkills() {
    var bz = q('#tw-bz'); if (!bz) return;
    bz.innerHTML = '';
    var g = h('div', 'tower-action-grid');
    ['strike', 'guard', 'heavy', 'soul_burst'].forEach(function (id) {
      var k = TD.SKILLS[id];
      var dis = id === 'soul_burst' && st().player.soul < k.soulCost;
      var rdy = id === 'soul_burst' && st().player.soul >= k.soulCost;
      var b = h('button', 'tower-skill-btn' + (dis ? ' is-disabled' : '') + (rdy ? ' is-ready' : ''),
        '<span class="tower-key">' + k.key + '</span><span class="tower-skill-name">' + k.name + '</span><span class="tower-skill-desc">' + k.desc + '</span>');
      b.onclick = function () { if (!dis) E.selectAction(id); };
      g.appendChild(b);
    });
    bz.appendChild(g);
  }
  function updMonster() {
    var s = st(), m = s.monster;
    var f = q('.tower-mhp-fill'), t = q('.tower-mhp-text'), ms = q('.tower-mshield');
    if (f) f.style.width = Math.max(0, m.hp / m.maxHp * 100) + '%';
    if (t) t.textContent = Math.max(0, m.hp) + '/' + m.maxHp;
    if (m.shield > 0) { if (ms) ms.innerHTML = icon('shield') + m.shield; else { var hd = q('.tower-monster-head'); if (hd) hd.appendChild(h('span', 'tower-mshield', icon('shield') + m.shield)); } }
    else if (ms) ms.remove();
    var ib = q('.tower-intent-badge');
    if (ib) setIntent(ib.textContent);
  }
  function monAnim(c) {
    var im = q('#tw-mon'); if (!im) return;
    im.className = 'tower-monster-img ' + c;
    if (c !== 'is-dying') setTimeout(function () { if (im.isConnected) im.className = 'tower-monster-img is-idle'; }, 500);
  }

  /* ===== 答题区 ===== */
  function renderQuestion() {
    var s = st(), qn = s.question, bz = q('#tw-bz');
    if (!bz || !qn) return;
    bz.innerHTML = '';
    var box = h('div', 'tower-question-box');
    /* 顶部状态条：容错心 + 反击类型 + 跳过 */
    var meta = h('div', 'tower-q-meta');
    var stk = h('span', 'tower-strikes');
    for (var i = 0; i < (qn.maxStrikes || 3); i++) stk.appendChild(h('span', 'tower-strike' + (i < (qn.strikes || 0) ? ' is-broken' : '')));
    meta.appendChild(stk);
    var sk = s.question.skill || '';
    var m = s.monster || {};
    if (sk === 'punish') meta.appendChild(h('span', 'tower-q-warn', '⚡ 眩晕追击 ×1.5'));
    else if (sk === 'parry') meta.appendChild(h('span', 'tower-q-warn', '🛡️ 红字重击·限时弹反'));
    else if (sk === 'counter') meta.appendChild(h('span', 'tower-q-warn', '⚔️ 破招反击' + ((m.traits || []).length ? ' · ' + m.traits.join('/') : '')));
    var skipBtn = h('button', 'tower-skip-btn', '跳过 [Esc]');
    skipBtn.onclick = function () { E.skipQuestion(); };
    meta.appendChild(skipBtn);
    box.appendChild(meta);
    if (qn.kind === 'quiz') { box.appendChild(quizTimerBar()); box.appendChild(quizBody(qn)); }
    else box.appendChild(spellBody(qn));
    bz.appendChild(box);
    if (A) A.speakWord(qn.word);
    /* flash 词条：1.2s 后隐藏英文原词，保留中文/字母槽/符文盘 */
    if (qn.hideEnglish) {
      setTimeout(function () {
        var wb = q('.tower-word-box'); if (wb) wb.classList.add('is-hidden');
      }, 1200);
    }
  }
  function quizTimerBar() {
    var s = st(), qn = s.question;
    quizDur = qn.timeMs; quizStart = Date.now();
    var bar = h('div', 'tower-quiz-timer');
    var f = h('div', 'tower-quiz-timer-fill'); f.style.width = '100%';
    bar.appendChild(f);
    clearQuizT();
    quizTimer = setInterval(function () {
      var left = 1 - (Date.now() - quizStart) / quizDur;
      if (left <= 0) { left = 0; clearQuizT(); }
      f.style.width = (left * 100) + '%';
    }, 100);
    return bar;
  }
  function quizBody(qn) {
    var el = h('div');
    var meta = h('div', 'tower-q-meta');
    meta.appendChild(h('span', 'tower-q-warn', '四选一 · 限时弹反'));
    var sk = h('button', 'tower-skip-btn', '跳过 [Esc]');
    sk.onclick = function () { E.skipQuestion(); };
    meta.appendChild(sk);
    el.appendChild(meta);
    var stem = h('div', 'tower-word-box');
    stem.appendChild(h('span', 'tower-word-en', qn.display));
    var sp = h('button', 'tower-replay-btn', '🔊');
    sp.onclick = function () { if (A) A.speakWord(qn.word); };
    stem.appendChild(sp);
    el.appendChild(stem);
    var opts = h('div', 'tower-quiz-opts');
    qn.options.forEach(function (o, i) {
      var b = h('button', 'tower-quiz-opt', '<span class="tower-keytag">' + (i + 1) + '</span>' + o);
      b.onclick = function () { E.submitQuizOption(i); };
      opts.appendChild(b);
    });
    el.appendChild(opts);
    return el;
  }
  function spellBody(qn) {
    var el = h('div');
    /* 单词提示卡 */
    var wb = h('div', 'tower-word-box' + (qn.hideEnglish ? ' is-hidden' : ''));
    wb.appendChild(h('span', 'tower-word-en', qn.display));
    if (qn.phonetic) wb.appendChild(h('span', 'tower-word-phonetic', qn.phonetic));
    wb.appendChild(h('span', 'tower-word-cn', qn.cn));
    var rp = h('button', 'tower-replay-btn', '🔊');
    rp.onclick = function () { if (A) A.speakWord(qn.word); };
    wb.appendChild(rp);
    el.appendChild(wb);
    if (qn.scrambled) {
      var sc = h('div', 'tower-scramble-chips');
      qn.display.split('').forEach(function (c) { sc.appendChild(h('span', 'tower-scramble-chip', c === ' ' ? '␣' : c)); });
      el.appendChild(sc);
    }
    /* 全部字母槽 */
    var sl = h('div', 'tower-slots');
    for (var j = 0; j < qn.mask.length; j++) {
      var cls = 'tower-slot';
      if (!qn.mask[j]) cls += ' is-given';
      else if (qn.typed[j]) cls += ' is-typed';
      sl.appendChild(h('span', cls, qn.mask[j] ? (qn.typed[j] || '') : qn.display[j]));
    }
    el.appendChild(sl);
    /* 完整 8 键符文盘 */
    var pad = h('div', 'tower-rune-pad');
    E.getRunePadLetters().forEach(function (ch) {
      var k = h('button', 'tower-rune-key', ch.toUpperCase());
      k.onclick = function () { E.inputLetter(ch); };
      pad.appendChild(k);
    });
    el.appendChild(pad);
    return el;
  }
  function markStrike(n) {
    var ss = qa('.tower-strike');
    for (var i = 0; i < ss.length; i++) ss[i].className = 'tower-strike' + (i < n ? ' is-broken' : '');
  }
  function reveal(p) {
    clearQuizT();
    var bz = q('#tw-bz'); if (!bz) return;
    var opts = qa('.tower-quiz-opt');
    for (var i = 0; i < opts.length; i++) opts[i].disabled = true;
    var b = h('div', 'tower-reveal-banner',
      '<span class="tower-reveal-word">' + p.word + '</span><span class="tower-reveal-cn">' + p.meaning + '</span>' +
      '<span class="tower-reveal-hint">' + (p.exempt ? '错词豁免' : '破招！') + '</span>');
    bz.appendChild(b);
    if (A) A.speakWord(p.word);
  }

  /* ===== 战后节点 ===== */
  function drawSupply() {
    var s = st(), el = h('div', 'tower-supply-panel');
    el.appendChild(h('div', 'tower-panel-title', '残火补给'));
    el.appendChild(h('div', 'tower-panel-sub', '三选一'));
    (s.supplyOffer || []).forEach(function (r) {
      var c = h('button', 'tower-supply-card', '<span class="tower-card-name">' + r.name + '</span><span class="tower-card-desc">' + r.desc + '</span>');
      c.onclick = function () { c.className += ' is-picked'; E.chooseSupply(r.id); };
      el.appendChild(c);
    });
    root.appendChild(el);
  }
  function drawChest() {
    var s = st(), el = h('div', 'tower-reward-panel');
    el.appendChild(h('img', 'tower-chest-img'));
    q('.tower-chest-img').src = asset('npc.chest');
    el.appendChild(h('div', 'tower-panel-title', '宝箱遗物'));
    var g = h('div', 'tower-quiz-opts');
    (s.relicOffer || []).forEach(function (r) {
      var c = h('button', 'tower-relic-card',
        '<img class="tower-relic-img" src="' + asset('icons.' + r.icon) + '" alt="">' +
        '<span class="tower-school-badge">' + r.build + '</span><span class="tower-card-name">' + r.name + '</span>' +
        '<span class="tower-card-desc">' + r.desc + '</span><span class="tower-reward-tag">' + r.price + '金</span>');
      c.onclick = function () { E.chooseRelic(r.id); };
      g.appendChild(c);
    });
    el.appendChild(g);
    var sk = h('button', 'tower-lobby-btn is-back', '跳过');
    sk.onclick = function () { E.skipReward(); };
    el.appendChild(sk);
    root.appendChild(el);
  }
  function drawBranch() {
    var el = h('div', 'tower-branch-panel');
    el.appendChild(h('div', 'tower-panel-title', '路线分叉'));
    var a = h('button', 'tower-branch-card', '<span class="tower-card-name">宿敌精英战</span><span class="tower-card-desc">高危高赏 · 额外金币</span>');
    a.onclick = function () { E.chooseBranch('elite'); };
    var b = h('button', 'tower-branch-card', '<span class="tower-card-name">残火营地</span><span class="tower-card-desc">休整 · 治疗 / 强化 / 净化</span>');
    b.onclick = function () { E.chooseBranch('camp'); };
    el.appendChild(a); el.appendChild(b);
    root.appendChild(el);
  }
  function drawCamp() {
    var el = h('div', 'tower-camp-panel');
    el.style.backgroundImage = 'url(' + asset('bg.camp') + ')';
    el.appendChild(h('div', 'tower-panel-title', '残火营地'));
    ['heal', 'upgrade_potion', 'purify'].forEach(function (id) {
      var a = TD.CAMP_ACTIONS[id];
      var c = h('button', 'tower-camp-card', '<span class="tower-card-name">' + a.name + '</span><span class="tower-card-desc">' + a.desc + '</span>');
      c.onclick = function () { E.chooseCampAction(id); };
      el.appendChild(c);
    });
    root.appendChild(el);
  }
  function drawShop() {
    var s = st(), el = h('div', 'tower-shop-panel');
    var hd = h('div', 'tower-shop-header');
    var im = h('img', 'tower-merchant-img'); im.src = asset('npc.merchant');
    hd.appendChild(im);
    hd.appendChild(h('div', 'tower-shop-talk', '「魂币换货，童叟无欺。」'));
    var meta = h('div', 'tower-shop-meta');
    meta.appendChild(h('span', 'tower-shop-coin', icon('coin') + s.gold));
    if (relicOf('crown')) meta.appendChild(h('span', 'tower-shop-discount', '王冠折扣'));
    hd.appendChild(meta);
    el.appendChild(hd);
    var g = h('div', 'tower-shop-grid');
    (s.shop ? s.shop.items : []).forEach(function (it) {
      var price = relicOf('crown') ? Math.round(it.price * relicOf('crown').discount) : it.price;
      var dis = s.gold < price;
      var c = h('button', 'tower-shop-card' + (dis ? ' is-disabled' : ''),
        (it.relicId ? '<img class="tower-shop-relic-img" src="' + asset('icons.' + relicOf(it.relicId).icon) + '" alt="">' : '') +
        '<span class="tower-shop-name">' + it.name + '</span><span class="tower-shop-desc">' + it.desc + '</span>' +
        '<span class="tower-shop-price">' + (price < it.price ? '<span class="is-discount">' + it.price + '</span>' : '') + price + '</span>');
      c.onclick = function () { if (!dis) E.buyShopItem(it.id); };
      g.appendChild(c);
    });
    el.appendChild(g);
    var sv = h('div', 'tower-shop-services');
    var r = h('button', 'tower-shop-svc', '刷新货架<span class="tower-svc-price">15</span>');
    r.onclick = function () { E.refreshShop(); };
    sv.appendChild(r);
    var lv = h('button', 'tower-shop-svc is-boss', '离开 → Boss 战');
    lv.onclick = function () { E.leaveShop(); };
    sv.appendChild(lv);
    el.appendChild(sv);
    root.appendChild(el);
  }
  function drawResult() {
    var s = st(), win = s.phase === 'victory';
    var el = h('div', 'tower-result-panel');
    el.appendChild(h('div', 'tower-result-title ' + (win ? 'is-win' : 'is-lose'), win ? '登顶词塔！' : '魂飞魄散…'));
    var stats = h('div', 'tower-result-stats');
    stats.appendChild(h('div', null, '进度：第' + s.chapter + '章 ' + s.stage + '/5'));
    stats.appendChild(h('div', null, '金币：' + s.gold));
    if (s.wrongWords.length) {
      stats.appendChild(h('div', null, '错词回顾：'));
      s.wrongWords.forEach(function (w) { stats.appendChild(h('div', null, '· ' + w.word)); });
    }
    el.appendChild(stats);
    var ag = h('div', 'tower-lobby-btns');
    var rb = h('button', 'tower-primary-btn', '再战');
    rb.onclick = function () { E.startNewRun(s.bookKey || lastBook); };
    ag.appendChild(rb);
    var hb = h('button', 'tower-lobby-btn is-back', '回大厅');
    hb.onclick = function () { E.abortRun(); draw(); };
    ag.appendChild(hb);
    el.appendChild(ag);
    root.appendChild(el);
  }

  /* ===== 特效 ===== */
  function vfx(kind) {
    var l = q('.tower-vfx-layer'); if (!l) return;
    var im = h('img', 'tower-vfx-img vfx-' + kind);
    im.src = asset('vfx.' + kind);
    l.appendChild(im);
    setTimeout(function () { if (im.isConnected) im.remove(); }, 700);
  }
  function floatNum(txt, cls) {
    var l = q('.tower-vfx-layer'); if (!l) return;
    var d = h('div', 'tower-float-num ' + (cls || ''), txt);
    l.appendChild(d);
    setTimeout(function () { if (d.isConnected) d.remove(); }, 950);
  }
  function flash(kind) {
    if (!root) return;
    var f = h('div', 'tower-flash-' + kind);
    root.appendChild(f);
    setTimeout(function () { if (f.isConnected) f.remove(); }, 500);
  }
  function shake() {
    if (!root) return;
    root.classList.add('is-shake');
    setTimeout(function () { root.classList.remove('is-shake'); }, 400);
  }

  /* ===== 键盘 ===== */
  function onKey(e) {
    if (!root || !root.isConnected || root.offsetParent === null) return;
    var s = st(), ph = s.phase;
    if (ph === 'bounty_select') {
      if (e.key === '1') E.chooseBounty('none');
      else if (e.key === '2') E.chooseBounty('greed');
      else if (e.key === '3') E.chooseBounty('death');
      return;
    }
    if (ph !== 'combat') return;
    if (e.key === 'Shift') { E.usePotion(); return; }
    if (e.key === ' ') { e.preventDefault(); if (s.player.soul >= 3) E.useSoulBurst(); return; }
    if (e.key === 'Escape') { E.skipQuestion(); return; }
    var qn = s.question;
    if (!qn) return;
    if (qn.kind === 'quiz') { if (e.key >= '1' && e.key <= '4') E.submitQuizOption(+e.key - 1); return; }
    if (/^[a-zA-Z]$/.test(e.key)) E.inputLetter(e.key);
  }

  window.TowerUI = { render: render, init: init };
})();