/* ===== home.js：首页进度看板，动态账号卡片 + 密码登录 + 实时打卡 ===== */
(function () {
  window.App = window.App || {};

  function pctClass(learned, total) {
    var p = Math.round((learned / total) * 100 / 5) * 5;
    if (p > 100) p = 100;
    return 'pct-' + p;
  }

  /* 全局短提示 */
  function toast(msg) {
    var t = document.createElement('div');
    t.className = 'toast';
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(function () { t.classList.add('is-shown'); }, 20);
    setTimeout(function () {
      t.classList.remove('is-shown');
      setTimeout(function () {
        if (t.parentNode) t.parentNode.removeChild(t);
      }, 300);
    }, 1800);
  }

  /* 全部词书的真实总词数（所有已注册词书 words 长度之和） */
  function totalWords() {
    var books = App.words.getBooks();
    var n = 0;
    for (var i = 0; i < books.length; i++) n += (books[i].words || []).length;
    return n;
  }

  /* 空状态：还没有任何注册账号时的清爽提示 + 注册入口 */
  function buildEmptyState() {
    var wrap = document.createElement('div');
    wrap.className = 'card empty-state';

    var tip = document.createElement('div');
    tip.className = 'empty-state-tip';
    tip.textContent = '还没有账号，点击下方或右上角注册一个吧';
    wrap.appendChild(tip);

    var btn = document.createElement('button');
    btn.className = 'btn btn-primary';
    btn.textContent = '立即注册 / 登录';
    btn.addEventListener('click', function () {
      if (App.authModal && App.authModal.open) App.authModal.open('register');
    });
    wrap.appendChild(btn);
    return wrap;
  }

  function buildCard(user, progress, handlers, total) {
    var learned = progress.learnedWords.length;
    var isMe = App.storage.getLogin() === user.id;
    var stats = App.storage.getTodayStats(user.id); /* 当天新学/复习统计（打卡门槛 20 词） */

    var card = document.createElement('div');
    card.className = 'card';
    if (isMe) card.classList.add('is-logged');

    var name = document.createElement('div');
    name.className = 'card-name';
    name.textContent = '用户 ' + user.name;
    if (isMe) {
      var tag = document.createElement('span');
      tag.className = 'tag-current';
      tag.textContent = '当前登录';
      name.appendChild(tag);
    }

    var counts = document.createElement('div');
    counts.className = 'card-counts';
    counts.innerHTML = '已学 <strong>' + learned + '</strong> / 剩余 <strong>' +
      (total - learned) + '</strong> / 共 ' + total + ' 词';

    /* 今日统计行：新学 + 复习合计，满 20 词才可打卡 */
    var today = document.createElement('div');
    today.className = 'card-today';
    today.innerHTML = '今日已学 <strong>' + stats.learnedCount + '</strong> 词 · 复习 <strong>' +
      stats.reviewedCount + '</strong> 词（合计 ' + stats.totalCount + ' / 20 词）';

    var track = document.createElement('div');
    track.className = 'progress-track';
    var fill = document.createElement('div');
    fill.className = 'progress-fill ' + pctClass(learned, total);
    track.appendChild(fill);

    var status = document.createElement('div');
    status.className = 'card-status';
    var badge = document.createElement('span');
    badge.className = 'badge ' + (progress.checkedIn ? 'badge-ok' : 'badge-off');
    badge.textContent = progress.checkedIn ? '今日已打卡' : '今日未打卡';
    status.appendChild(badge);

    /* 仅当前登录账号卡片保留操作：打卡 / 取消打卡 + 退出登录 */
    if (isMe) {
      var checkBtn = document.createElement('button');
      if (progress.checkedIn) {
        checkBtn.className = 'btn btn-ghost';
        checkBtn.textContent = '取消打卡';
      } else if (stats.totalCount >= 20) {
        checkBtn.className = 'btn btn-checkin'; /* 满 20 词：高亮可点击 */
        checkBtn.textContent = '打卡';
      } else {
        checkBtn.className = 'btn btn-ghost';
        checkBtn.textContent = '打卡';
        checkBtn.disabled = true; /* 未满 20 词：置灰禁用 */
        var hint = document.createElement('span');
        hint.className = 'card-today-hint';
        hint.textContent = '还差 ' + (20 - stats.totalCount) + ' 词可打卡';
        status.appendChild(hint);
      }
      checkBtn.addEventListener('click', async function (e) {
        e.stopPropagation();
        var res = await App.storage.toggleCheckIn(user.id);
        if (res && res.ok === false) toast(res.error || '打卡失败');
        handlers.refresh();
      });
      status.appendChild(checkBtn);

      var logoutBtn = document.createElement('button');
      logoutBtn.className = 'btn btn-ghost';
      logoutBtn.textContent = '退出登录';
      logoutBtn.addEventListener('click', async function (e) {
        e.stopPropagation();
        await App.storage.logout();
        App.pages.refreshLogin();
        handlers.refresh();
        toast('已退出登录');
      });
      status.appendChild(logoutBtn);
    }

    card.appendChild(name);
    card.appendChild(counts);
    card.appendChild(today);
    card.appendChild(track);
    card.appendChild(status);
    return card;
  }

  function renderPage(container, isRefresh) {
    var seq = App._renderSeq; /* 竞态快照：异步回调操作 DOM 前必须比对 */
    container.innerHTML = '';
    var total = totalWords(); /* 动态统计全部词书真实总词数 */
    Promise.all([App.storage.getUsers(), App.storage.getAllProgress()]).then(function (res) {
      if (seq !== App._renderSeq) return; /* 页面已切走/重渲，丢弃本次结果 */
      var users = res[0];
      var progressMap = res[1];
      /* 先组装到 DocumentFragment，验证 seq 后一次性挂入，杜绝两页 DOM 拼接 */
      var frag = document.createDocumentFragment();
      var title = document.createElement('h1');
      title.className = 'page-title';
      title.textContent = '进度看板';
      frag.appendChild(title);

      var handlers = {
        /* 防递归：手动/回调触发的刷新都带 isRefresh=true，
           不再重复触发下方后台自动同步，避免 renderPage→refresh→renderPage 死循环 */
        refresh: function () { renderPage(container, true); }
      };

      /* 顶部小巧的「刷新进度」按钮：手动拉云端并静默重渲染卡片 */
      var refreshBtn = document.createElement('button');
      refreshBtn.className = 'btn btn-ghost cloud-refresh-btn';
      refreshBtn.textContent = '🔄 刷新进度';
      refreshBtn.addEventListener('click', function () {
        refreshBtn.disabled = true;
        App.storage.syncFromCloud().then(function () {
          refreshBtn.disabled = false;
          handlers.refresh();
          toast('已同步云端最新进度');
        });
      });
      frag.appendChild(refreshBtn);

      if (!users.length) {
        /* 0 个账号：清爽空状态 + 注册入口 */
        frag.appendChild(buildEmptyState());
      } else {
        var row = document.createElement('div');
        row.className = 'cards-row';
        users.forEach(function (u) {
          var p = progressMap[u.id] || { learnedWords: [], checkedIn: false };
          row.appendChild(buildCard(u, p, handlers, total));
        });
        frag.appendChild(row);
      }
      frag.appendChild(buildDataManage(renderPage, container));

      /* 验证 seq 后一次性挂入，避免与在途的旧渲染拼接出双份卡片 */
      if (seq !== App._renderSeq) return;
      container.innerHTML = '';
      container.appendChild(frag);

      /* 本地缓存已秒渲染；后台再静默拉一次云端，有新数据则无感刷新卡片，
         确保实时看到朋友最新的背词和打卡进度 */
      if (!isRefresh && App.cloud && App.storage.syncFromCloud) {
        App.storage.syncFromCloud().then(function (changed) {
          if (seq !== App._renderSeq) return;
          if (changed === true) handlers.refresh(); /* 仅首次进入且确有变化时刷新一次 */
        });
      }
    });
  }

  /* 数据管理区：导出备份 / 导入恢复 / 清空当前账号进度 */
  function buildDataManage(rerender, container) {
    var manage = document.createElement('div');
    manage.className = 'data-manage';

    /* 导出：账号列表 + 全部进度打包成带当天日期的 JSON 下载 */
    var exportBtn = document.createElement('button');
    exportBtn.className = 'btn btn-ghost data-manage-btn';
    exportBtn.textContent = '导出进度备份';
    exportBtn.addEventListener('click', function () {
      App.storage.exportBackup().then(function (data) {
        var d = new Date();
        var ds = d.getFullYear() + '-' +
          String(d.getMonth() + 1).padStart(2, '0') + '-' +
          String(d.getDate()).padStart(2, '0');
        var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = 'english-backup-' + ds + '.json';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
        toast('已导出备份 english-backup-' + ds + '.json');
      });
    });

    /* 导入：文件选择器读取 JSON，校验格式 + confirm 二次确认后写回 */
    var fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = '.json,application/json';
    fileInput.className = 'hidden-file-input';
    fileInput.addEventListener('change', function () {
      var f = fileInput.files && fileInput.files[0];
      fileInput.value = '';
      if (!f) return;
      var reader = new FileReader();
      reader.onload = function () {
        var data = null;
        try { data = JSON.parse(reader.result); } catch (e) { data = null; }
        if (!data || !Array.isArray(data.users) ||
            !data.progress || typeof data.progress !== 'object') {
          toast('备份文件格式不正确，导入失败');
          return;
        }
        if (!window.confirm('确认用该备份覆盖当前全部账号与进度？\n（账号列表、已学词、SRS 复习档案、打卡记录都会被替换）')) return;
        App.storage.importBackup(data).then(function () {
          rerender(container, true);
          toast('备份导入成功，进度已恢复');
        });
      };
      reader.readAsText(f);
    });

    var importBtn = document.createElement('button');
    importBtn.className = 'btn btn-ghost data-manage-btn';
    importBtn.textContent = '导入进度恢复';
    importBtn.addEventListener('click', function () { fileInput.click(); });

    /* 清空：仅已登录可用，confirm 明确提示当前用户且不影响其他账号和词库 */
    var clearBtn = document.createElement('button');
    clearBtn.className = 'btn btn-ghost btn-danger-soft data-manage-btn';
    clearBtn.textContent = '清空当前账号进度';
    if (!App.storage.getLogin()) clearBtn.disabled = true;
    clearBtn.addEventListener('click', function () {
      var me = App.storage.getLogin();
      if (!me) return;
      if (!window.confirm('确定清空当前登录账号的进度吗？\n只会清空该账号的已学词、SRS 复习记录和打卡状态，不影响其他账号和词库。')) return;
      App.storage.clearUser(me).then(function () {
        rerender(container, true);
        toast('当前账号进度已清空');
      });
    });

    manage.appendChild(exportBtn);
    manage.appendChild(importBtn);
    manage.appendChild(clearBtn);
    manage.appendChild(fileInput);
    return manage;
  }

  App.pages.register({
    id: 'home',
    title: '首页',
    icon: '🏠',
    render: renderPage
  });
})();