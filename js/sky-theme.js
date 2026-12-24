/* ===== sky-theme.js：写实大气光影天象主题控制器（无 ES6 import/export） =====
   职责：
   1. 注入 fixed 全屏底层容器 #sky-scene + 全屏低帧率 Canvas #sky-canvas；
   2. 按本地时间给 <body> 设 data-sky（morning/afternoon/evening/night），每 5 分钟检查；
   3. 右下角毛玻璃胶囊按钮：在「自动/清晨/午后/傍晚/深夜」间切换预览，localStorage 记忆。
   渲染：纯本地 Canvas——非线性大气散射渐变 + 地平线薄雾、多层软云（受光/背光染色、
   远近两层横移）、写实天体光晕、真实感星空/银河/流星/月亮、3 层空气透视远山。
   性能：约 26fps 上限、页面切后台自动暂停、静态层（天空/远山/银河）离屏预渲染、
   云精灵离屏预渲染，DPR 上限 1.5，保证手机端省电流畅。 */
(function () {
  'use strict';

  var MODES = ['auto', 'morning', 'afternoon', 'evening', 'night'];
  var MODE_LABELS = {
    auto: '🌈 自动',
    morning: '🌅 清晨',
    afternoon: '☀️ 午后',
    evening: '🌇 傍晚',
    night: '🌙 深夜'
  };
  var STORE_KEY = 'sky-theme-mode';
  var FRAME_MS = 1000 / 26; /* 约 26fps 上限，省电 */

  /* ---------- 各时段写实配色 ---------- */
  /* sky: 5 段非线性大气散射渐变（天顶深邃→近地平线柔和发亮） */
  var PHASES = {
    morning: {
      sky: [[0, [70, 108, 168]], [0.28, [122, 152, 200]], [0.55, [186, 178, 198]], [0.78, [238, 196, 170]], [1, [255, 216, 160]]],
      haze: [255, 222, 182, 0.34],
      cloudLight: [255, 244, 224], cloudShadow: [214, 176, 190], cloudAlpha: 0.8,
      sun: { x: 0.18, y: 0.7, r: 0.055, core: [255, 250, 224], glow: [255, 208, 140], rays: true },
      mtn: [[201, 212, 234, 0.55], [147, 168, 204, 0.75], [92, 112, 153, 0.95]]
    },
    afternoon: {
      sky: [[0, [42, 118, 200]], [0.3, [86, 160, 224]], [0.58, [140, 198, 240]], [0.8, [198, 228, 250]], [1, [238, 248, 255]]],
      haze: [235, 245, 252, 0.28],
      cloudLight: [255, 255, 255], cloudShadow: [188, 204, 218], cloudAlpha: 0.9,
      sun: { x: 0.72, y: 0.16, r: 0.05, core: [255, 255, 250], glow: [255, 244, 190], rays: false },
      mtn: [[207, 226, 240, 0.5], [143, 180, 212, 0.72], [79, 115, 150, 0.95]]
    },
    evening: {
      sky: [[0, [52, 42, 100]], [0.26, [112, 66, 128]], [0.52, [190, 92, 116]], [0.76, [240, 138, 90]], [1, [255, 196, 107]]],
      haze: [255, 170, 120, 0.3],
      cloudLight: [255, 217, 168], cloudShadow: [176, 80, 110], cloudAlpha: 0.88,
      sun: { x: 0.8, y: 0.76, r: 0.06, core: [255, 236, 200], glow: [255, 140, 80], rays: false },
      mtn: [[138, 95, 134, 0.55], [92, 63, 110, 0.78], [46, 34, 71, 0.96]]
    },
    night: {
      sky: [[0, [2, 4, 10]], [0.3, [6, 11, 30]], [0.58, [11, 20, 48]], [0.8, [16, 28, 64]], [1, [26, 42, 85]]],
      haze: [40, 60, 110, 0.22],
      cloudLight: [58, 74, 112], cloudShadow: [24, 33, 58], cloudAlpha: 0.35,
      moon: { x: 0.78, y: 0.2, r: 0.045 },
      mtn: [[20, 29, 58, 0.6], [12, 20, 40, 0.8], [5, 8, 15, 0.98]]
    }
  };
  /* 星星色温：冷白 / 淡蓝 / 微暖黄 */
  var STAR_COLORS = [[255, 255, 255], [207, 224, 255], [255, 233, 196], [255, 246, 224]];

  function phaseFromHour(h) {
    if (h >= 6 && h <= 10) return 'morning';
    if (h >= 11 && h <= 16) return 'afternoon';
    if (h >= 17 && h <= 19) return 'evening';
    return 'night';
  }
  function readMode() {
    try {
      var m = localStorage.getItem(STORE_KEY);
      if (m && MODES.indexOf(m) !== -1) return m;
    } catch (e) { /* 隐私模式下忽略 */ }
    return 'auto';
  }
  function saveMode(m) {
    try { localStorage.setItem(STORE_KEY, m); } catch (e) { /* 忽略 */ }
  }
  function rgba(c, a) { return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')'; }

  /* ---------- Canvas 状态 ---------- */
  var sceneEl = null, toggleEl = null, canvas = null, ctx = null;
  var currentPhase = null;
  var W = 0, H = 0, dpr = 1;
  var staticLayer = null;   /* 离屏：天空渐变+薄雾+银河+远山（阶段/尺寸变化时重建） */
  var clouds = [];          /* 云精灵 + 位置/速度（远近两层） */
  var stars = [];           /* 星星（仅 night） */
  var shooting = null;      /* 流星状态 */
  var nextShootAt = 0;
  var rafId = 0, lastFrame = 0, running = false;
  var reducedMotion = false;

  /* 山脊参数（每层一组正弦叠加，保证起伏自然且可复现） */
  function ridgeY(x, layer) {
    var s = layer * 1.7 + 0.6;
    var base = H * (0.14 + layer * 0.075);
    return H - base * (0.62 +
      0.24 * Math.sin(x * 0.004 + s * 3.1) +
      0.16 * Math.sin(x * 0.0093 + s * 7.7) +
      0.09 * Math.sin(x * 0.021 + s * 13.3) +
      0.05 * Math.sin(x * 0.047 + s * 23.9));
  }

  function buildStatic(phase) {
    var cfg = PHASES[phase];
    staticLayer = document.createElement('canvas');
    staticLayer.width = Math.max(1, Math.round(W * dpr));
    staticLayer.height = Math.max(1, Math.round(H * dpr));
    var g = staticLayer.getContext('2d');
    g.scale(dpr, dpr);
    /* 非线性大气散射渐变（5 段） */
    var grad = g.createLinearGradient(0, 0, 0, H);
    for (var i = 0; i < cfg.sky.length; i++) {
      grad.addColorStop(cfg.sky[i][0], rgba(cfg.sky[i][1], 1));
    }
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);
    /* 地平线薄雾 */
    var haze = g.createLinearGradient(0, H * 0.62, 0, H);
    haze.addColorStop(0, rgba(cfg.haze, 0));
    haze.addColorStop(1, rgba(cfg.haze, 1));
    g.fillStyle = haze;
    g.fillRect(0, H * 0.62, W, H * 0.38);
    /* 深夜：极淡斜向银河微光带 + 带内细碎星尘 */
    if (phase === 'night') {
      g.save();
      g.translate(W * 0.5, H * 0.42);
      g.rotate(-0.5);
      var band = g.createLinearGradient(0, -H * 0.16, 0, H * 0.16);
      band.addColorStop(0, 'rgba(190,205,240,0)');
      band.addColorStop(0.5, 'rgba(190,205,240,0.07)');
      band.addColorStop(1, 'rgba(190,205,240,0)');
      g.fillStyle = band;
      g.fillRect(-W, -H * 0.16, W * 2, H * 0.32);
      for (var d = 0; d < 90; d++) {
        var dx = (Math.random() * 2 - 1) * W;
        var dy = (Math.random() * 2 - 1) * H * 0.13 * (1 - Math.abs(dx) / (W * 1.2));
        g.fillStyle = 'rgba(220,230,250,' + (0.05 + Math.random() * 0.12).toFixed(2) + ')';
        g.fillRect(dx, dy, 1, 1);
      }
      g.restore();
    }
    /* 3 层空气透视远山：远景淡化融入薄雾、中景灰蓝、近景深色清晰 */
    for (var L = 0; L < 3; L++) {
      var c = cfg.mtn[L];
      g.fillStyle = rgba([c[0], c[1], c[2]], c[3]);
      g.beginPath();
      g.moveTo(0, H);
      for (var x = 0; x <= W; x += 6) g.lineTo(x, ridgeY(x, L));
      g.lineTo(W, H);
      g.closePath();
      g.fill();
    }
  }

  /* 云精灵：多层柔和径向雾团，受光亮面在上、背光暗部在下 */
  function puff(g, x, y, r, color, a) {
    var gr = g.createRadialGradient(x, y - r * 0.3, r * 0.12, x, y, r);
    gr.addColorStop(0, rgba(color, a));
    gr.addColorStop(0.65, rgba(color, a * 0.55));
    gr.addColorStop(1, rgba(color, 0));
    g.fillStyle = gr;
    g.beginPath();
    g.arc(x, y, r, 0, 6.2832);
    g.fill();
  }
  function makeCloudSprite(scale, cfg) {
    var w = Math.max(64, Math.round(340 * scale));
    var h = Math.max(40, Math.round(150 * scale));
    var c = document.createElement('canvas');
    c.width = w; c.height = h;
    var g = c.getContext('2d');
    var n = 7 + Math.floor(Math.random() * 4);
    var i, px, py, pr;
    for (i = 0; i < n; i++) { /* 背光暗部（偏下） */
      px = w * (0.14 + 0.72 * Math.random());
      py = h * (0.52 + 0.2 * Math.random());
      pr = h * (0.3 + 0.3 * Math.random());
      puff(g, px, py + pr * 0.22, pr, cfg.cloudShadow, cfg.cloudAlpha * 0.7);
    }
    for (i = 0; i < n; i++) { /* 受光亮面（偏上） */
      px = w * (0.14 + 0.72 * Math.random());
      py = h * (0.42 + 0.18 * Math.random());
      pr = h * (0.28 + 0.3 * Math.random());
      puff(g, px, py - pr * 0.16, pr, cfg.cloudLight, cfg.cloudAlpha);
    }
    return c;
  }
  function buildClouds(phase) {
    var cfg = PHASES[phase];
    clouds = [];
    var i, n;
    n = phase === 'night' ? 3 : 5; /* 远层 */
    for (i = 0; i < n; i++) {
      var sc = 0.5 + Math.random() * 0.4;
      clouds.push({
        sprite: makeCloudSprite(sc, cfg),
        x: Math.random() * W,
        y: H * (0.06 + Math.random() * 0.3),
        speed: 3 + Math.random() * 3, /* 远层慢 */
        alpha: 0.55 + Math.random() * 0.25
      });
    }
    n = phase === 'night' ? 2 : 4; /* 近层 */
    for (i = 0; i < n; i++) {
      var sc2 = 0.9 + Math.random() * 0.7;
      clouds.push({
        sprite: makeCloudSprite(sc2, cfg),
        x: Math.random() * W,
        y: H * (0.16 + Math.random() * 0.34),
        speed: 7 + Math.random() * 5, /* 近层快 */
        alpha: 0.8 + Math.random() * 0.2
      });
    }
  }

  function buildStars() {
    stars = [];
    var count = 130 + Math.floor(Math.random() * 50);
    for (var i = 0; i < count; i++) {
      var mag = Math.random();
      stars.push({
        x: Math.random(), y: Math.random() * 0.72,
        r: 0.4 + mag * mag * 1.6, /* 按大小自然分布：暗星多、亮星少 */
        c: STAR_COLORS[Math.floor(Math.random() * STAR_COLORS.length)],
        tw: 0.5 + Math.random() * 1.6,   /* 闪烁速度 */
        ph: Math.random() * 6.2832,      /* 相位 */
        base: 0.35 + mag * 0.6
      });
    }
  }

  /* ---------- 天体绘制 ---------- */
  function drawSun(g, cfg, t) {
    var s = cfg.sun;
    var x = W * s.x, y = H * s.y, r = Math.min(W, H) * s.r;
    var breathe = 1 + 0.03 * Math.sin(t * 0.0006);
    /* 多层微弱大气光晕 */
    var halo = g.createRadialGradient(x, y, r * 0.4, x, y, r * 7 * breathe);
    halo.addColorStop(0, rgba(s.glow, 0.5));
    halo.addColorStop(0.35, rgba(s.glow, 0.18));
    halo.addColorStop(1, rgba(s.glow, 0));
    g.fillStyle = halo;
    g.fillRect(x - r * 7, y - r * 7, r * 14, r * 14);
    /* 清晨：斜射微光（低角度光束） */
    if (s.rays) {
      g.save();
      g.translate(x, y);
      for (var i = 0; i < 5; i++) {
        g.save();
        g.rotate(0.5 + i * 0.22 + 0.02 * Math.sin(t * 0.0004 + i));
        var ray = g.createLinearGradient(0, 0, W * 0.9, 0);
        ray.addColorStop(0, rgba(s.glow, 0.14));
        ray.addColorStop(1, rgba(s.glow, 0));
        g.fillStyle = ray;
        g.beginPath();
        g.moveTo(0, 0);
        g.lineTo(W * 0.9, -W * 0.05);
        g.lineTo(W * 0.9, W * 0.05);
        g.closePath();
        g.fill();
        g.restore();
      }
      g.restore();
    }
    /* 日盘：柔和边缘 */
    var disc = g.createRadialGradient(x, y, 0, x, y, r * 1.6);
    disc.addColorStop(0, rgba(s.core, 0.95));
    disc.addColorStop(0.45, rgba(s.core, 0.85));
    disc.addColorStop(0.72, rgba(s.glow, 0.5));
    disc.addColorStop(1, rgba(s.glow, 0));
    g.fillStyle = disc;
    g.beginPath();
    g.arc(x, y, r * 1.6, 0, 6.2832);
    g.fill();
  }

  function drawMoon(g, cfg, t) {
    var m = cfg.moon;
    var x = W * m.x, y = H * m.y, r = Math.min(W, H) * m.r;
    /* 柔和月晕 */
    var halo = g.createRadialGradient(x, y, r * 0.6, x, y, r * 5);
    halo.addColorStop(0, 'rgba(240,240,220,0.3)');
    halo.addColorStop(0.4, 'rgba(220,228,245,0.1)');
    halo.addColorStop(1, 'rgba(220,228,245,0)');
    g.fillStyle = halo;
    g.fillRect(x - r * 5, y - r * 5, r * 10, r * 10);
    /* 月盘：微渐变模拟微弱阴影质感 */
    var disc = g.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.2, x, y, r);
    disc.addColorStop(0, '#fdfaee');
    disc.addColorStop(0.75, '#efe9d2');
    disc.addColorStop(1, '#d8d2bc');
    g.fillStyle = disc;
    g.beginPath();
    g.arc(x, y, r, 0, 6.2832);
    g.fill();
    /* 月海暗斑 */
    g.fillStyle = 'rgba(190,185,165,0.35)';
    g.beginPath(); g.arc(x - r * 0.3, y - r * 0.15, r * 0.22, 0, 6.2832); g.fill();
    g.beginPath(); g.arc(x + r * 0.25, y + r * 0.3, r * 0.16, 0, 6.2832); g.fill();
    g.beginPath(); g.arc(x + r * 0.1, y - r * 0.4, r * 0.12, 0, 6.2832); g.fill();
  }

  function drawShooting(g, dt) {
    if (!shooting && performance.now() > nextShootAt) {
      shooting = {
        x: W * (0.3 + Math.random() * 0.65),
        y: H * (0.05 + Math.random() * 0.3),
        vx: -(0.35 + Math.random() * 0.3) * W * 0.001,
        vy: (0.16 + Math.random() * 0.14) * H * 0.001,
        life: 0, max: 900 + Math.random() * 500
      };
    }
    if (!shooting) return;
    shooting.life += dt;
    var k = shooting.life / shooting.max;
    if (k >= 1) {
      shooting = null;
      nextShootAt = performance.now() + 4000 + Math.random() * 6000; /* 偶发 */
      return;
    }
    shooting.x += shooting.vx * dt;
    shooting.y += shooting.vy * dt;
    /* 自然衰减长尾 */
    var tail = Math.min(W, H) * 0.22 * (1 - k * 0.4);
    var tx = shooting.x - shooting.vx * dt * tail * 4;
    var ty = shooting.y - shooting.vy * dt * tail * 4;
    var fade = k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85;
    var grad = g.createLinearGradient(shooting.x, shooting.y, tx, ty);
    grad.addColorStop(0, 'rgba(255,255,255,' + (0.9 * fade).toFixed(2) + ')');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.strokeStyle = grad;
    g.lineWidth = 1.6;
    g.beginPath();
    g.moveTo(shooting.x, shooting.y);
    g.lineTo(tx, ty);
    g.stroke();
  }

  /* ---------- 主循环 ---------- */
  function frame(t) {
    if (!running) return;
    rafId = requestAnimationFrame(frame);
    if (t - lastFrame < FRAME_MS) return; /* 帧率上限 */
    var dt = Math.min(64, t - lastFrame);
    lastFrame = t;
    var cfg = PHASES[currentPhase];
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(staticLayer, 0, 0, W, H);
    /* 天体 */
    if (cfg.sun) drawSun(ctx, cfg, t);
    if (cfg.moon) drawMoon(ctx, cfg, t);
    /* 云：远近两层不同速度横移，出界回卷 */
    var i, c, sw;
    for (i = 0; i < clouds.length; i++) {
      c = clouds[i];
      c.x += c.speed * dt * 0.001 * 60 * 0.35;
      sw = c.sprite.width;
      if (c.x > W + 20) c.x = -sw - 20;
      ctx.globalAlpha = c.alpha;
      ctx.drawImage(c.sprite, c.x, c.y);
    }
    ctx.globalAlpha = 1;
    /* 星星：按色温/大小自然微闪烁 */
    if (currentPhase === 'night') {
      for (i = 0; i < stars.length; i++) {
        var s = stars[i];
        var a = s.base * (0.72 + 0.28 * Math.sin(t * 0.001 * s.tw + s.ph));
        ctx.fillStyle = rgba(s.c, a.toFixed(2));
        ctx.beginPath();
        ctx.arc(s.x * W, s.y * H, s.r, 0, 6.2832);
        ctx.fill();
      }
      drawShooting(ctx, dt);
    }
  }

  function startLoop() {
    if (running || reducedMotion) return;
    running = true;
    lastFrame = performance.now();
    rafId = requestAnimationFrame(frame);
  }
  function stopLoop() {
    running = false;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
  }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 1.5); /* DPR 上限省电 */
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = Math.max(1, Math.round(W * dpr));
    canvas.height = Math.max(1, Math.round(H * dpr));
    if (currentPhase) {
      buildStatic(currentPhase);
      buildClouds(currentPhase);
      if (reducedMotion) { lastFrame = performance.now(); frame(performance.now() + 16); }
    }
  }

  function apply(phase) {
    document.body.setAttribute('data-sky', phase);
    if (phase === currentPhase) return;
    currentPhase = phase;
    buildStatic(phase);
    buildClouds(phase);
    if (phase === 'night') { if (!stars.length) buildStars(); }
    shooting = null;
    nextShootAt = performance.now() + 2500 + Math.random() * 4000;
    if (reducedMotion) frame(performance.now() + 16);
  }

  function refresh() {
    var mode = readMode();
    var phase = mode === 'auto' ? phaseFromHour(new Date().getHours()) : mode;
    apply(phase);
    if (toggleEl) toggleEl.textContent = MODE_LABELS[mode];
  }

  function cycleMode() {
    var idx = MODES.indexOf(readMode());
    saveMode(MODES[(idx + 1) % MODES.length]);
    refresh();
  }

  function init() {
    reducedMotion = window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    sceneEl = document.createElement('div');
    sceneEl.id = 'sky-scene';
    sceneEl.setAttribute('aria-hidden', 'true');
    canvas = document.createElement('canvas');
    canvas.id = 'sky-canvas';
    sceneEl.appendChild(canvas);
    document.body.insertBefore(sceneEl, document.body.firstChild);
    ctx = canvas.getContext('2d');

    toggleEl = document.createElement('button');
    toggleEl.type = 'button';
    toggleEl.className = 'sky-toggle';
    toggleEl.title = '切换天象预览';
    toggleEl.addEventListener('click', cycleMode);
    document.body.appendChild(toggleEl);

    var resizeTimer = 0;
    window.addEventListener('resize', function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(resize, 180);
    });
    /* 页面切后台自动暂停渲染，回前台恢复（省电） */
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) stopLoop();
      else startLoop();
    });

    resize();
    refresh();
    startLoop();
    setInterval(refresh, 5 * 60 * 1000); /* 每 5 分钟按本地时间重新判定 */
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();