/* tower-ui.js：词塔试炼 视图层（大厅/准备/战斗/结算），挂 window.TowerUI，无 ES6 import/export。 */
(function () {
  /* 不在顶层静态缓存 window.TowerEngine/Audio/Data：加载时序不可控，
     改为每次使用时实时读取，彻底杜绝 undefined.getStats 类报错。 */
  function E() { return window.TowerEngine; }
  function A() { return window.TowerAudio; }
  function D() { return window.TowerData; }
  var root = null;
  var S = { view: 'lobby', run: null, mode: 'wrong', bookId: null, wrong: [], lock: false, spoke: '' };
  var BADGE = { normal: '声形', fog: '迷雾', nemesis: '宿敌', boss: 'BOSS' };

  function h(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }
  function st(t, c) { return h('span', c || 'tw-stat', t); }
  function num(t) { return '<span class="tw-num">' + t + '</span>'; }
  function goHome() {
    if (window.App && App.goHome) App.goHome();
    else history.back();
  }
  function to(view) { S.view = view; render(root); }

  /* 预载当前章节的其余怪物图，切换楼层零闪烁 */
  function preloadChapter(ch) {
    if (!ch) return;
    var imgs = [];
    if (ch.normal) ch.normal.forEach(function (n) { imgs.push(n.img); });
    if (ch.fog) imgs.push(ch.fog.img);
    if (ch.nemesis) imgs.push(ch.nemesis.img);
    if (ch.boss) imgs.push(ch.boss.img);
    imgs.forEach(function (src) { if (src) new Image().src = src; });
  }

  function render(container) {
    root = container;
    container.innerHTML = '';
    var app = h('div', 'tw-app');
    container.appendChild(app);
    if (S.view === 'lobby') lobby(app);
    else if (S.view === 'prep') prep(app);
    else if (S.view === 'battle') battle(app);
    else result(app);
    return app;
  }

  function topbar(label, fn) {
    var bar = h('div', 'tw-topbar');
    var b = h('button', 'tw-backbtn', label);
    b.onclick = fn;
    bar.appendChild(b);
    return bar;
  }

  function lobby(app) {
    app.appendChild(topbar('← 返回主页', goHome));
    var s = E().getStats();
    var list = h('div', 'tw-gamelist');
    var card = h('div', 'tw-glass tw-gamecard');
    card.innerHTML = '<div class="tw-game-title">⚔️ 词塔试炼</div>' +
      '<div class="tw-game-meta">最高层数：' + s.bestFloor + ' / ' + D().BALANCE.maxFloor +
      '<br>挑战 ' + s.runs + ' 次 · 通关 ' + s.wins + ' 次' +
      '<br>累计击杀 ' + s.totalKills + ' · 累计金币 ' + s.totalGold + '</div>';
    card.onclick = function () { to('prep'); };
    list.appendChild(card);
    app.appendChild(list);
  }

  function prep(app) {
    app.appendChild(topbar('← 返回大厅', function () { to('lobby'); }));
    var box = h('div', 'tw-glass tw-prep');
    box.appendChild(h('h2', null, '选择词池，开始爬塔'));

    if (E().hasSavedRun()) {
      var cont = h('button', 'tw-continuebtn', '▶ 继续爬塔');
      cont.onclick = function () {
        A().unlock();
        var r = E().loadRun();
        if (r) { S.run = r; S.wrong = []; S.spoke = ''; to('battle'); }
      };
      box.appendChild(cont);
    }

    var opts = h('div', 'tw-poolopts');
    var defs = [['wrong', '🎯 错词优先'], ['book', '📕 单本词书'], ['all', '📚 全词库']];
    defs.forEach(function (d) {
      var row = h('div', 'tw-poolopt' + (S.mode === d[0] ? ' is-active' : ''), d[1]);
      row.onclick = function () {
        S.mode = d[0];
        render(root);
      };
      opts.appendChild(row);
    });
    box.appendChild(opts);

    if (S.mode === 'book') {
      var books = (window.App && App.words.getBooks) ? App.words.getBooks() : [];
      var sel = h('select', 'tw-bookselect');
      if (!S.bookId && books.length) S.bookId = books[0].id;
      books.forEach(function (b) {
        var o = h('option', null, b.name || b.id);
        o.value = b.id;
        if (b.id === S.bookId) o.selected = true;
        sel.appendChild(o);
      });
      sel.onchange = function () { S.bookId = sel.value; };
      box.appendChild(sel);
    }

    var start = h('button', 'tw-startbtn', '开 始 挑 战');
    start.onclick = function () {
      A().unlock(); /* 点击手势内同步解锁音频 */
      if (S.mode === 'book' && App.words.ensureBook)
        App.words.ensureBook(S.bookId);
      if (S.mode === 'all' && App.words.ensureBooks)
        App.words.ensureBooks();
      S.run = E().createRun({ mode: S.mode, bookId: S.bookId }).start();
      S.wrong = []; S.spoke = '';
      to('battle');
    };
    box.appendChild(start);
    app.appendChild(box);
  }

  function battle(app) {
    var run = S.run;
    if (!run) { to('lobby'); return; }

    /* 动态设置舞台背景图 */
    if (run.chapter && run.chapter.bg) {
      app.style.backgroundImage = 'url(' + run.chapter.bg + ')';
      preloadChapter(run.chapter);
    }

    var bar = h('div', 'tw-glass tw-statusbar');
    bar.appendChild(st('🏰 ' + num(run.floor + '/' + run.maxFloor)));
    bar.appendChild(st('❤️ ' + num(run.hp),
      run.hp <= 3 ? 'tw-stat tw-hp-low' : null));
    if (run.shield > 0) bar.appendChild(st('🛡️ ' + num(run.shield)));
    if (run.combo > 1) bar.appendChild(st('🔥 ' + num(run.combo), 'tw-stat tw-combo-hot'));
    bar.appendChild(st('🪙 ' + num(run.gold)));
    bar.appendChild(st('', 'tw-spacer'));
    var mute = h('button', 'tw-iconbtn', A().isMuted() ? '🔇' : '🔊');
    mute.onclick = function () { A().setMuted(!A().isMuted()); render(root); };
    bar.appendChild(mute);
    var back = h('button', 'tw-iconbtn', '↩');
    back.onclick = function () { run.saveRun(); to('lobby'); };
    bar.appendChild(back);
    app.appendChild(bar);

    /* 遗物栏：小徽章展示本局已获得的遗物图标 */
    if (run.relics.length > 0) {
      var relicbar = h('div', 'tw-relicbar');
      run.relics.forEach(function (id) {
        for (var i = 0; i < D().RELICS.length; i++) {
          if (D().RELICS[i].id === id) {
            var badge = h('span', 'tw-relic-badge', D().RELICS[i].icon);
            badge.setAttribute('data-desc', D().RELICS[i].desc);
            relicbar.appendChild(badge);
            break;
          }
        }
      });
      app.appendChild(relicbar);
    }

    var m = run.monster;
    var stage = h('div', 'tw-stage');
    if (m) {
      var card = h('div', 'tw-glass tw-monster');
      card.id = 'tw-mon';

      /* 怪物立绘 <img> */
      if (m.img) {
        var img = h('img', 'tw-monster-img');
        img.src = m.img;
        img.alt = m.name;
        if (m.type === 'fog') img.classList.add('tw-fog-glow');
        if (m.type === 'nemesis') img.classList.add('tw-nemesis-glow');
        card.appendChild(img);
      }

      var head = h('div', 'tw-monster-head');
      head.appendChild(h('span', 'tw-monster-name', m.name));
      head.appendChild(h('span', 'tw-badge tw-badge-' + m.type, BADGE[m.type]));
      card.appendChild(head);

      /* 怪物意图标签（如 ⚔️ 攻击 1） */
      var intent = h('div', 'tw-monster-intent', '⚔️ 攻击 1');
      card.appendChild(intent);

      var hpbar = h('div', 'tw-hpbar');
      var fill = h('div', 'tw-hpbar-fill');
      fill.style.width = (m.hp / m.maxHp * 100) + '%';
      hpbar.appendChild(fill);
      card.appendChild(hpbar);

      var blind = m.blind && !m.dispersed;
      if (blind) {
        card.appendChild(h('div', 'tw-fogmask', '🌫️ 迷雾笼罩 · 听音辨词'));
      } else {
        card.appendChild(h('div', 'tw-word', m.question.word));
        if (m.question.phonetic) card.appendChild(h('div', 'tw-phonetic', m.question.phonetic));
      }
      var btns = h('div', 'tw-wordbtns');
      var sp = h('button', 'tw-speakbtn', '🔊 再听一遍');
      sp.onclick = function () { A().speakWord(m.question.word); };
      btns.appendChild(sp);
      if (blind) {
        var dp = h('button', 'tw-dispelbtn', '✨ 驱散迷雾');
        dp.onclick = function () {
          if (run.disperse()) {
            A().play('reward');
            var mask = card.querySelector('.tw-fogmask');
            if (mask) {
              mask.classList.add('tw-fadeout');
              setTimeout(function () { render(root); }, 300);
            } else {
              render(root);
            }
          }
        };
        btns.appendChild(dp);
      }
      card.appendChild(btns);
      stage.appendChild(card);
    } else {
      stage.appendChild(h('div', 'tw-glass tw-monster', '⏳ 下一层即将来袭…'));
    }
    app.appendChild(stage);

    if (m) {
      var grid = h('div', 'tw-options');
      m.question.options.forEach(function (opt, i) {
        var b = h('button', 'tw-opt', opt);
        b.onclick = function () { onAnswer(i, b, grid, app); };
        grid.appendChild(b);
      });
      app.appendChild(grid);
    }

    if (m && S.spoke !== m.question.word) {
      S.spoke = m.question.word;
      A().speakWord(m.question.word);
    }

    if (run.relicOffer) relicModal(app, run);
  }

  function onAnswer(i, btn, grid, app) {
    if (S.lock) return;
    var run = S.run;
    var res = run.answer(i);
    if (!res) return;
    if (res.correct) {
      A().play(res.crit ? 'crit' : 'hit');
      var mon = app.querySelector('#tw-mon');
      if (mon) mon.classList.add('tw-hit');
      if (res.crit) {
        var f = h('div', 'tw-critfloat' + (res.damage > 3 ? ' tw-crit-red' : ''), '暴击 -' + res.damage);
        app.appendChild(f);
        setTimeout(function () { f.remove(); }, 900);
      }
      if (run.over) { to('result'); return; }
      render(root);
    } else {
      var q = run.monster.question;
      A().play('hurt');
      S.wrong.push(res.word);
      app.classList.add('tw-hurtflash');
      grid.classList.add('tw-locked');
      btn.classList.add('tw-wrongpick');
      grid.children[q.correctIndex].classList.add('tw-correct');
      A().speakWord(res.word);
      S.lock = true;
      setTimeout(function () {
        S.lock = false;
        app.classList.remove('tw-hurtflash');
        if (run.over) to('result'); else render(root);
      }, 1500);
    }
  }

  function relicModal(app, run) {
    var ov = h('div', 'tw-relic-overlay');
    var box = h('div', 'tw-glass tw-relic-box');
    box.appendChild(h('div', 'tw-relic-title', '✨ 选择一件遗物'));
    var grid = h('div', 'tw-relic-grid');
    run.relicOffer.forEach(function (r) {
      var c = h('div', 'tw-relic-card');
      c.innerHTML = '<div class="tw-relic-icon">' + r.icon + '</div>' +
        '<div class="tw-relic-name">' + r.name + '</div>' +
        '<div class="tw-relic-desc">' + r.desc + '</div>';
      c.onclick = function () { A().play('reward'); run.pickRelic(r.id); render(root); };
      grid.appendChild(c);
    });
    box.appendChild(grid);
    ov.appendChild(box);
    app.appendChild(ov);
  }

  function result(app) {
    var run = S.run;
    E().recordRun(run);
    E().clearRun();
    var kills = Math.max(0, run.floor - (run.won ? 0 : 1));
    var box = h('div', 'tw-glass tw-result');
    box.appendChild(h('div', 'tw-result-title ' + (run.won ? 'is-win' : 'is-lose'),
      run.won ? '🎉 通关！' : '💀 挑战失败'));
    box.appendChild(h('div', 'tw-result-stats',
      '到达层数：' + run.floor + ' / ' + run.maxFloor +
      '<br>击杀怪物：' + kills + ' · 金币：' + run.gold));
    if (S.wrong.length) {
      box.appendChild(h('div', 'tw-result-stats', '本局错词（点击发音）：'));
      var list = h('div', 'tw-nemesis-list');
      var seen = {};
      S.wrong.forEach(function (w) {
        if (seen[w]) return;
        seen[w] = 1;
        var chip = h('button', 'tw-nemesis-chip', w);
        chip.onclick = function () { A().speakWord(w); };
        list.appendChild(chip);
      });
      box.appendChild(list);
    }
    var btns = h('div', 'tw-result-btns');
    var again = h('button', 'tw-againbtn', '再来一局');
    again.onclick = function () { S.run = null; to('prep'); };
    var toLobby = h('button', 'tw-tolobbybtn', '返回大厅');
    toLobby.onclick = function () { S.run = null; to('lobby'); };
    btns.appendChild(again);
    btns.appendChild(toLobby);
    box.appendChild(btns);
    app.appendChild(box);
    if (run.won) A().play('victory');
  }

  window.TowerUI = { render: render };
})();