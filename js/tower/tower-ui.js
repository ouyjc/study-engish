/* 词塔 UI v5：阶段渲染 + 事件联动 + rAF 只改宽度/类名 */
(function () {
  var root = null, app = null, S = { bookId: null, muted: false, keyHandler: null, quizIv: null, raf: 0, bound: false, lastPhase: null };
  function D() { return window.TowerData; } function A() { return window.TowerAudio; } function E() { return window.TowerEngine; }
  function h(t, c, x) { var e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function goHome() { if (window.App && App.pages && App.pages.go) App.pages.go('portal'); else history.back(); }
  function clearTimers() { if (S.quizIv) { clearInterval(S.quizIv); S.quizIv = null; } }
  function closeAll() {
    clearTimers();
    if (S.raf) { cancelAnimationFrame(S.raf); S.raf = 0; }
    if (S.keyHandler) { window.removeEventListener('keydown', S.keyHandler); S.keyHandler = null; }
    A().stopBgm();
  }
  function shake() { if (!app) return; app.classList.remove('is-shake'); void app.offsetWidth; app.classList.add('is-shake'); }
  function flash(cls) { if (!app) return; var f = h('div', cls); app.appendChild(f); setTimeout(function () { f.remove(); }, 420); }
  function floatNum(txt, cls) {
    var ar = app && app.querySelector('.tower-arena'); if (!ar) return;
    var f = h('span', 'tower-float-num ' + (cls || 'is-normal'), txt);
    ar.appendChild(f); setTimeout(function () { f.remove(); }, 950);
  }
  function vfx(kind) {
    var layer = app && app.querySelector('.tower-vfx-layer'); if (!layer) return;
    var img = h('img', 'tower-vfx-img vfx-' + kind); img.src = D().ASSETS.vfx[kind];
    layer.appendChild(img); setTimeout(function () { img.remove(); }, 700);
  }
  function monsterImg(st) {
    var m = st.monster; if (!m) return '';
    if (m.img) return m.img;
    var ch = D().CHAPTERS[st.chapter - 1] || D().CHAPTERS[0];
    if (m.type === 'normal') return ch.normal[0].img;
    return ch[m.type] ? ch[m.type].img : ch.normal[0].img;
  }
  /* 轻量 HUD 刷新：只改 width/textContent，绝不重绘 innerHTML */
  function updatePlayerHud(st) {
    if (!app || !app.isConnected || !st) return;
    var fill = app.querySelector('.tower-hp-fill');
    if (fill) fill.style.width = Math.max(0, Math.min(100, st.hp / st.maxHp * 100)) + '%';
    var bar = app.querySelector('.tower-hp-bar');
    if (bar) {
      var txt = bar.querySelector('.tower-hp-text');
      if (!txt) { txt = h('span', 'tower-hp-text'); bar.appendChild(txt); }
      txt.textContent = st.hp + '/' + st.maxHp + (st.shield > 0 ? ' +' + st.shield + '🛡' : '');
    }
    var potBadge = app.querySelector('.tower-potion-btn .tower-badge');
    if (potBadge) potBadge.textContent = 'x' + st.potions;
    var coinSpan = app.querySelector('.tower-coin span:last-child');
    if (coinSpan) coinSpan.textContent = st.gold;
  }

  function parryRatio(st) {
    var m = st.combat && st.combat.monster; if (!m) return 0;
    var w = D().BALANCE.parryWindowMs * (st.relics.indexOf('lens') >= 0 ? 1.4 : 1);
    return Math.min(1, w / m.atkIntervalMs);
  }

  /* ===== 渲染入口 ===== */
  function render(container) {
    root = container; root.innerHTML = ''; closeAll();
    if (!S.bound) { S.bound = true; init(); }
    app = h('div', 'tw-app'); root.appendChild(app);
    var st = E().getState() || { phase: 'idle', monster: null, combat: null, relics: [], chapter: 1 };
    var ph = st.phase;
    if (ph === 'idle') lobby(app);
    else if (ph === 'bet_select') betSelect(app, st);
    else if (ph === 'bet_quiz') betQuiz(app, st);
    else if (ph === 'combat') combat(app, st);
    else if (ph === 'reward') reward(app, st);
    else if (ph === 'branch') branch(app, st);
    else if (ph === 'camp') camp(app, st);
    else result(app, st);
    bindKeys();
  }

  function hud(a, st) {
    var bar = h('div', 'tower-hud');
    bar.appendChild(h('span', null, st.chapter + '-' + st.stage));
    var hp = h('div', 'tower-hp-bar'); var f = h('div', 'tower-hp-fill'); f.style.width = (st.hp / st.maxHp * 100) + '%'; hp.appendChild(f); hp.appendChild(h('span', 'tower-hp-text', st.hp + '/' + st.maxHp)); bar.appendChild(hp);
    if (st.shield > 0) bar.appendChild(h('span', 'tower-shield-badge', '🛡' + st.shield));
    var coin = h('span', 'tower-coin'); var ci = h('img', 'tower-hud-icon'); ci.src = D().ASSETS.icons.coin; coin.appendChild(ci); coin.appendChild(h('span', null, st.gold)); bar.appendChild(coin);
    var pot = h('button', 'tower-potion-btn'); var pi = h('img', 'tower-hud-icon'); pi.src = D().ASSETS.icons.potion; pot.appendChild(pi);
    pot.appendChild(h('span', 'tower-badge', 'x' + st.potions)); pot.appendChild(h('span', 'tower-key', 'Shift'));
    pot.onclick = function () { A().unlock(); E().usePotion(); }; bar.appendChild(pot);
    var mute = h('button', 'tower-hud-btn', S.muted ? '🔇' : '🔊');
    mute.onclick = function () { S.muted = !S.muted; A().setMuted(S.muted); render(root); }; bar.appendChild(mute);
    var quit = h('button', 'tower-hud-btn', '退'); quit.onclick = function () { E().pause(); A().stopBgm(); render(root); }; bar.appendChild(quit);
    a.appendChild(bar);
    var strip = h('div', 'tower-status-strip');
    st.relics.forEach(function (id) {
      for (var i = 0; i < D().RELICS.length; i++) if (D().RELICS[i].id === id) {
        var img = h('img', 'tower-relic-mini'); img.src = D().RELICS[i].icon; img.title = D().RELICS[i].name + '：' + D().RELICS[i].desc; strip.appendChild(img);
      }
    });
    if (st.debuffCount > 0) strip.appendChild(h('span', 'tower-pill is-debuff', '负buff×' + st.debuffCount));
    var b = st.buffs || {};
    if (b.damagePct) strip.appendChild(h('span', 'tower-pill is-buff', '伤害+' + Math.round(b.damagePct * 100) + '%'));
    if (b.goldPct) strip.appendChild(h('span', 'tower-pill is-buff', '金币+' + Math.round(b.goldPct * 100) + '%'));
    a.appendChild(strip);
  }

  function lobby(a) {
    var bg = h('div', 'tower-stage-bg'); bg.style.backgroundImage = 'url(' + D().ASSETS.bg.lobby + ')'; a.appendChild(bg);
    var box = h('div', 'tower-lobby');
    box.appendChild(h('div', 'tower-lobby-title', '词塔试炼'));
    var sel = h('select', 'tower-book-select');
    var allOpt = h('option', null, '全部词库（总词库）'); allOpt.value = 'all'; sel.appendChild(allOpt);
    var books = (window.App && App.words.getBooks) ? App.words.getBooks() : [];
    books.forEach(function (b) { var o = h('option', null, b.name); o.value = b.id; sel.appendChild(o); });
    box.appendChild(sel);
    if (E().hasSavedRun()) {
      var cont = h('button', 'tower-start-btn', '继续上次进度');
      cont.onclick = function () { A().unlock(); E().resumeRun(); }; box.appendChild(cont);
    }
    var start = h('button', 'tower-start-btn', '开始试炼');
    start.onclick = function () { A().unlock(); S.bookId = sel.value; E().startNewRun(S.bookId); }; box.appendChild(start);
    var back = h('button', 'tower-hud-btn', '返回'); back.onclick = goHome; box.appendChild(back);
    a.appendChild(box);
  }

  function betSelect(a, st) {
    var ch = D().CHAPTERS[st.chapter - 1];
    var bg = h('div', 'tower-stage-bg'); bg.style.backgroundImage = 'url(' + ch.bg + ')'; a.appendChild(bg);
    hud(a, st);
    var p = h('div', 'tower-bet-panel');
    p.appendChild(h('div', null, '第' + st.chapter + '章 · 押注'));
    var grid = h('div', 'tower-bet-grid');
    [['一档试探 8s', 'tier1', '', '成功：护盾+2/闪记+0.5s｜失败：怪攻+10%'],
     ['二档贪婪 6s', 'tier2', 'is-greed', '成功：伤害+40%/金币+50%｜失败：闪记时间减半'],
     ['三档死斗 4s', 'tier3', 'is-death', '成功：伤害翻倍/眩晕开局/金币翻倍｜失败：怪攻+1/错字扣血'],
     ['跳过直打', 'skip', 'is-skip', '无奖惩，直接开战']].forEach(function (c) {
      var b = h('button', 'tower-bet-card ' + c[2]);
      b.appendChild(h('div', null, c[0])); b.appendChild(h('div', 'tower-risk', c[3]));
      b.onclick = function () { A().unlock(); E().chooseBetTier(c[1]); }; grid.appendChild(b);
    });
    p.appendChild(grid); a.appendChild(p);
  }

  function betQuiz(a, st) {
    hud(a, st);
    var p = h('div', 'tower-quiz-panel');
    var t = h('div', 'tower-quiz-timer'); var tf = h('div', 'tower-quiz-timer-fill'); t.appendChild(tf); p.appendChild(t);
    p.appendChild(h('div', 'tower-quiz-target', st.betQuestion.word));
    var rep = h('button', 'tower-quiz-replay', '🔊'); rep.onclick = function () { A().speakWord(st.betQuestion.word); }; p.appendChild(rep);
    var opts = h('div', 'tower-quiz-opts');
    st.betQuestion.options.forEach(function (o, i) {
      var b = h('button', 'tower-quiz-opt');
      b.appendChild(h('span', 'tower-keytag', '[' + (i + 1) + ']')); b.appendChild(document.createTextNode(o));
      b.onclick = function () { E().submitBetAnswer(i); }; opts.appendChild(b);
    });
    p.appendChild(opts); a.appendChild(p);
    var limit = D().BET_TIERS[st.betTier].timeLimitMs, start = Date.now();
    S.quizIv = setInterval(function () { tf.style.width = Math.max(0, 100 - (Date.now() - start) / limit * 100) + '%'; }, 50);
    A().speakWord(st.betQuestion.word);
  }

  function combat(a, st) {
    var ch = D().CHAPTERS[st.chapter - 1];
    var isBoss = st.monster && st.monster.type === 'boss';
    var bg = h('div', 'tower-stage-bg' + (isBoss ? ' is-boss' : '')); bg.style.backgroundImage = 'url(' + ch.bg + ')'; a.appendChild(bg);
    hud(a, st);
    var arena = h('div', 'tower-arena');
    var img = h('img', 'tower-monster-img is-idle'); img.src = monsterImg(st); arena.appendChild(img);
    var layer = h('div', 'tower-vfx-layer'); arena.appendChild(layer);
    var bars = h('div', 'tower-monster-bars');
    var head = h('div', 'tower-monster-head');
    head.appendChild(h('span', 'tower-monster-name', st.monster ? st.monster.name || '' : ''));
    if (isBoss) head.appendChild(h('span', 'tower-tag', 'BOSS'));
    bars.appendChild(head);
    var mhp = h('div', 'tower-mhp-bar'); var mf = h('div', 'tower-mhp-fill'); mhp.appendChild(mf); bars.appendChild(mhp);
    var stagger = h('div', 'tower-stagger-bar'); var sf = h('div', 'tower-stagger-fill'); stagger.appendChild(sf); bars.appendChild(stagger);
    var atk = h('div', 'tower-atk-bar'); var af = h('div', 'tower-atk-fill'); atk.appendChild(af);
    var pz = h('div', 'tower-parry-zone'); pz.style.width = (parryRatio(st) * 100) + '%'; atk.appendChild(pz); bars.appendChild(atk);
    var stunB = h('div', 'tower-stun-bar'); var stf = h('div', 'tower-stun-fill'); stunB.appendChild(stf); stunB.style.display = 'none'; bars.appendChild(stunB);
    arena.appendChild(bars); a.appendChild(arena);

    var iz = h('div', 'tower-input-zone');
    var wb = h('div', 'tower-word-box');
    wb.appendChild(h('div', 'tower-word-en', st.combat ? st.combat.currentWord || '' : ''));
    wb.appendChild(h('div', 'tower-word-phonetic', ''));
    wb.appendChild(h('div', 'tower-word-cn', (st.combat && st.combat.currentCn) || ''));
    iz.appendChild(wb);
    var slots = h('div', 'tower-slots');
    ((st.combat && st.combat.currentWord) || '').split('').forEach(function (c, i) {
      var s = h('div', 'tower-slot' + (i === 0 ? ' is-current' : ''), c); slots.appendChild(s);
    });
    iz.appendChild(slots);
    var ab = h('div', 'tower-action-bar');
    var fb = h('button', 'tower-flashback-btn', '闪回 Tab'); fb.onclick = function () { E().triggerFlashback(); }; ab.appendChild(fb);
    ab.appendChild(h('span', 'tower-combo-badge', 'x' + (st.combat ? st.combat.letterCombo || 0 : 0)));
    iz.appendChild(ab);
    var pad = h('div', 'tower-rune-pad');
    function fillPad() {
      pad.innerHTML = '';
      E().getRunePadLetters().forEach(function (c) {
        var k = h('button', 'tower-rune-key', c);
        k.onclick = function (ev) { ev.preventDefault(); A().unlock(); E().inputLetter(c); };
        pad.appendChild(k);
      });
    }
    fillPad(); iz.appendChild(pad); a.appendChild(iz);

    function tick() {
      if (!app || !app.isConnected) { S.raf = 0; return; }
      var cs = E().getState().combat;
      if (!cs || !cs.monster) { S.raf = 0; return; }
      af.style.width = (cs.atkProgress * 100) + '%';
      mf.style.width = Math.max(0, cs.monster.hp / cs.monster.maxHp * 100) + '%';
      sf.style.width = Math.min(100, (cs.letterCombo || 0) * 5) + '%';
      if (cs.inParryWindow) img.classList.add('is-parry-window'); else img.classList.remove('is-parry-window');
      if (cs.stunned) { bars.classList.add('is-stunned'); stf.style.width = (cs.stunLeftMs / D().BALANCE.stunDurationMs * 100) + '%'; }
      else bars.classList.remove('is-stunned');
      updatePlayerHud(E().getState());
      S.raf = requestAnimationFrame(tick);
    }
    S.raf = requestAnimationFrame(tick);
    a._pad = fillPad; a._slots = slots; a._wb = wb; a._img = img;
  }

  function reward(a, st) {
    var p = h('div', 'tower-reward-panel');
    var ci = h('img', 'tower-chest-img'); ci.src = D().ASSETS.npc.chest; p.appendChild(ci);
    var grid = h('div', 'tower-relic-grid');
    (st.relicOffer || []).forEach(function (r) {
      var c = h('button', 'tower-relic-card');
      var ic = h('img', 'tower-relic-icon'); ic.src = r.icon; c.appendChild(ic);
      c.appendChild(h('div', 'tower-school', r.build)); c.appendChild(h('div', 'tower-relic-name', r.name));
      c.appendChild(h('div', 'tower-relic-desc', r.desc));
      c.onclick = function () { A().play('coin'); E().chooseRelic(r.id); }; grid.appendChild(c);
    });
    p.appendChild(grid);
    var skip = h('button', 'tower-hud-btn', '跳过'); skip.onclick = function () { E().skipRelic(); }; p.appendChild(skip);
    a.appendChild(p);
  }

  function branch(a, st) {
    var p = h('div', 'tower-branch-panel');
    var b1 = h('button', 'tower-choice-btn'); b1.appendChild(h('div', null, '宿敌精英战')); b1.appendChild(h('div', 'tower-risk', '直面宿敌，高风险高回报')); b1.onclick = function () { E().chooseBranch('battle'); }; p.appendChild(b1);
    var b2 = h('button', 'tower-choice-btn'); b2.appendChild(h('div', null, '残火营地')); b2.appendChild(h('div', 'tower-risk', '休整回血，三选一')); b2.onclick = function () { E().chooseBranch('camp'); }; p.appendChild(b2);
    a.appendChild(p);
  }

  function camp(a, st) {
    var bg = h('div', 'tower-stage-bg'); bg.style.backgroundImage = 'url(' + D().ASSETS.bg.camp + ')'; a.appendChild(bg);
    var p = h('div', 'tower-camp-panel');
    [['回血 40%', 'heal'], ['强化圣水', 'upgrade_potion'], ['净化错词', 'purify']].forEach(function (c) {
      var b = h('button', 'tower-choice-btn', c[0]); b.onclick = function () { E().chooseCampAction(c[1]); }; p.appendChild(b);
    });
    a.appendChild(p);
  }

  function result(a, st) {
    var win = st.phase === 'victory';
    var p = h('div', 'tower-result-panel');
    p.appendChild(h('div', 'tower-result-title ' + (win ? 'is-win' : 'is-lose'), win ? '通关！' : '战败'));
    var stats = '进度：' + st.chapter + '-' + st.stage + '<br>金币：' + st.gold;
    if (st.wrongWords && st.wrongWords.length) stats += '<br>错词：' + st.wrongWords.slice(0, 10).join('、');
    var statsEl = h('div', 'tower-result-stats'); statsEl.innerHTML = stats; p.appendChild(statsEl);
    var btns = h('div', 'tower-result-btns');
    var again = h('button', 'tower-again-btn', '再战'); again.onclick = function () { A().unlock(); E().startNewRun(S.bookId || 'all'); }; btns.appendChild(again);
    var lb = h('button', 'tower-lobby-btn', '回大厅'); lb.onclick = function () { closeAll(); E().abortRun(); render(root); }; btns.appendChild(lb);
    p.appendChild(btns); a.appendChild(p);
  }

  /* ===== 键盘（仅打开时） ===== */
  function bindKeys() {
    if (S.keyHandler) return;
    S.keyHandler = function (ev) {
      if (!app || !app.isConnected) return;
      var st = E().getState(), ph = st.phase;
      if (ph === 'bet_select') {
        if (ev.key === '1') E().chooseBetTier('tier1');
        else if (ev.key === '2') E().chooseBetTier('tier2');
        else if (ev.key === '3') E().chooseBetTier('tier3');
        else if (ev.key === '4' || ev.key === ' ') { ev.preventDefault(); E().chooseBetTier('skip'); }
      } else if (ph === 'bet_quiz') {
        var n = parseInt(ev.key, 10); if (n >= 1 && n <= 4) E().submitBetAnswer(n - 1);
      } else if (ph === 'combat') {
        if (ev.key === 'Tab') { ev.preventDefault(); E().triggerFlashback(); }
        else if (ev.key === 'Shift') E().usePotion();
        else if (/^[a-zA-Z]$/.test(ev.key)) E().inputLetter(ev.key.toLowerCase());
      }
    };
    window.addEventListener('keydown', S.keyHandler);
  }

  /* ===== 引擎事件 → 音效/VFX/飘字 ===== */
  function onEvent(ev) {
    if (!app || !app.isConnected) return;
    var t = ev.type, p = ev.payload || {}, st = ev.state || E().getState();
    /* 阶段切换事件：立即完整重绘，绝不依赖用户点击才刷新 */
    if (t === 'bet_select' || t === 'bet_quiz' || t === 'combat' || t === 'combat_start' || t === 'reward' || t === 'branch' || t === 'camp' || t === 'victory' || t === 'defeat' || t === 'abort') {
      clearTimers(); render(root);
      S.lastPhase = st.phase;
      if (t === 'combat' || t === 'combat_start') { A().playBgm(st.monster && st.monster.type === 'boss' ? 'boss' : 'battle'); }
      if (t === 'victory') A().play('victory'); if (t === 'defeat') A().play('defeat');
      return;
    }
    /* 非阶段事件：若检测到 phase 变化（如 combat 内部切词），也强制重绘 */
    if (st.phase !== S.lastPhase) { clearTimers(); render(root); S.lastPhase = st.phase; return; }
    if (t === 'word_show') {
      A().speakWord(p.word);
      var wb = app.querySelector('.tower-word-box');
      if (wb) {
        wb.classList.remove('is-hidden');
        var en = wb.querySelector('.tower-word-en'); if (en) en.textContent = p.word;
        var cn = wb.querySelector('.tower-word-cn'); if (cn) cn.textContent = p.cn || '';
        var ph = wb.querySelector('.tower-word-phonetic'); if (ph) ph.textContent = p.phonetic || '';
      }
      var sl = app.querySelector('.tower-slots'); if (sl) { sl.innerHTML = ''; p.word.split('').forEach(function (c, i) { sl.appendChild(h('div', 'tower-slot' + (i === 0 ? ' is-current' : ''), c)); }); }
      if (app._pad) app._pad();
    }
    else if (t === 'word_hide') { var wb2 = app.querySelector('.tower-word-box'); if (wb2) wb2.classList.add('is-hidden'); }
    else if (t === 'letter_hit') {
      A().play('type', { rate: Math.min(1.5, 1 + (st.combat ? st.combat.letterCombo : 0) * 0.04) });
      var sl2 = app.querySelector('.tower-slots'); if (sl2) { var ss = sl2.children; for (var i = 0; i < p.idx; i++) ss[i].classList.add('is-typed'); if (ss[p.idx]) ss[p.idx].classList.add('is-current'); }
      var cb = app.querySelector('.tower-combo-badge'); if (cb) cb.textContent = 'x' + (st.combat ? st.combat.letterCombo : 0);
      if (st.combat && st.combat.stunned) { floatNum(p.ch.toUpperCase(), 'is-stun'); var im = app.querySelector('.tower-monster-img'); if (im) { im.classList.remove('is-hit'); void im.offsetWidth; im.classList.add('is-hit'); } }
      if (app._pad) app._pad();
    }
    else if (t === 'letter_miss') { A().play('hurt', { volume: 0.45 }); var sl3 = app.querySelector('.tower-slots'); if (sl3) { var cur = sl3.querySelector('.is-current') || sl3.children[p.idx]; if (cur) { cur.classList.remove('is-error'); void cur.offsetWidth; cur.classList.add('is-error'); } } updatePlayerHud(st); }
    else if (t === 'parry') {
      A().play('parry'); A().play('stun'); vfx('parry'); vfx('thunder'); flash('tower-flash-parry'); shake(); floatNum('弹反!', 'is-parry');
      var bg = app.querySelector('.tower-stage-bg'); if (bg) bg.classList.add('is-stun-mode');
      updatePlayerHud(st);
    }
    else if (t === 'stun_end') { var bg2 = app.querySelector('.tower-stage-bg'); if (bg2) bg2.classList.remove('is-stun-mode'); }
    else if (t === 'word_complete' || t === 'quill_slash') { A().play('slash'); vfx('slash'); floatNum('斩!', 'is-normal'); }
    else if (t === 'monster_attack' || t === 'player_hurt') {
      A().play('hurt'); vfx('claw'); flash('tower-flash-hurt'); shake();
      var im2 = app.querySelector('.tower-monster-img'); if (im2) { im2.classList.remove('is-attack'); void im2.offsetWidth; im2.classList.add('is-attack'); }
      if (t === 'player_hurt') floatNum('-' + (p.shield != null ? p.shield : '?'), 'is-hurt');
      updatePlayerHud(st);
    }
    else if (t === 'stun_start') { var wb3 = app.querySelector('.tower-word-box'); if (wb3) wb3.classList.add('is-burst'); }
    else if (t === 'stun_end') { var wb4 = app.querySelector('.tower-word-box'); if (wb4) wb4.classList.remove('is-burst'); }
    else if (t === 'potion_used') { A().play('heal'); updatePlayerHud(st); }
    else if (t === 'monster_defeated') {
      A().play(p.isBoss ? 'victory' : 'slash');
      var mf2 = app.querySelector('.tower-mhp-fill'); if (mf2) mf2.style.width = '0%';
      var im3 = app.querySelector('.tower-monster-img'); if (im3) { im3.classList.remove('is-idle', 'is-attack', 'is-hit', 'is-parry-window', 'is-stunned'); im3.classList.add('is-dying'); }
      var arena3 = app.querySelector('.tower-arena') || app.querySelector('.tw-app');
      if (arena3) { var bn = h('div', 'tower-kill-banner', p.isBoss ? 'BOSS 讨伐成功！' : ('击破！+' + p.goldEarned + ' 金币')); arena3.appendChild(bn); setTimeout(function () { if (bn.parentNode) bn.parentNode.removeChild(bn); }, 950); }
    }
    else if (t === 'player_defeated') {
      var hpF = app.querySelector('.tower-hp-fill'); if (hpF) hpF.style.width = '0%';
      var hpT = app.querySelector('.tower-hp-text'); if (hpT) hpT.textContent = '0/' + st.maxHp;
      flash('tower-flash-hurt'); shake();
    }
    else if (t === 'bet_result') {
      if (p.success) A().play('coin');
      /* 锁定选项 + 对错高亮 + 结果提示条 */
      var opts = app.querySelectorAll('.tower-quiz-opt');
      for (var oi = 0; oi < opts.length; oi++) {
        opts[oi].disabled = true;
        if (oi === p.correctIndex) opts[oi].classList.add('is-correct');
        if (oi === p.chosenIndex && !p.success) opts[oi].classList.add('is-wrong');
      }
      var panel = app.querySelector('.tower-quiz-panel');
      if (panel) {
        var toast = h('div', 'tower-bet-toast ' + (p.success ? 'is-success' : 'is-fail'));
        toast.textContent = p.success ? ('押注成功：' + p.effectText) : ('押注失败：' + p.effectText + '（正解：' + p.correctText + '）');
        panel.appendChild(toast);
      }
    }
    else if (t === 'flashback') A().play('stun');
  }

  function init() { E().on(onEvent); }
  window.TowerUI = { render: render, init: init };
})();