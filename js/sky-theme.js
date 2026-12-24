/* ===== sky-theme.js：动态天象主题控制器（无 ES6 import/export） =====
   职责：
   1. 注入 fixed 全屏底层容器 #sky-scene（样式见 css/sky-theme.css）；
   2. 按本地时间给 <body> 设 data-sky（morning/afternoon/evening/night），每 5 分钟检查；
   3. 右下角毛玻璃胶囊按钮：在「自动/清晨/午后/傍晚/深夜」间切换预览，localStorage 记忆。 */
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

  /* 远山剪影：两层内联 SVG 山脊，颜色由 CSS 按 data-sky 控制（currentColor） */
  var MOUNTAIN_SVG =
    '<svg class="sky-mountains" viewBox="0 0 1440 320" preserveAspectRatio="none" aria-hidden="true">' +
    '<path fill="currentColor" opacity="0.55" d="M0,220 L160,140 L320,210 L480,120 L640,200 L820,110 L1000,190 L1180,130 L1320,200 L1440,150 L1440,320 L0,320 Z"/>' +
    '<path fill="currentColor" d="M0,260 L200,190 L380,250 L560,180 L760,255 L960,185 L1160,250 L1320,205 L1440,245 L1440,320 L0,320 Z"/>' +
    '</svg>';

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

  /* 按天象阶段构建场景内容（纯 CSS + 内联 SVG，无外部资源） */
  function buildScene(phase) {
    var html = '';
    var i;
    if (phase === 'morning') {
      html += '<div class="sky-sun sky-sun-morning"></div>';
      html += cloud(8, 22, 180, 95) + cloud(20, 30, 130, 120) + cloud(4, 26, 220, 140);
    } else if (phase === 'afternoon') {
      html += '<div class="sky-sun sky-sun-afternoon"></div>';
      html += cloud(10, 26, 200, 110) + cloud(24, 34, 150, 135) + cloud(6, 22, 170, 150);
    } else if (phase === 'evening') {
      html += '<div class="sky-sun sky-sun-evening"></div>';
      html += cloud(14, 24, 190, 125) + cloud(28, 30, 140, 145);
    } else { /* night */
      html += '<div class="sky-moon"></div>';
      html += '<div class="sky-shooting"></div>';
      var count = 24 + Math.floor(Math.random() * 7); /* 24-30 颗错落星星 */
      for (i = 0; i < count; i++) {
        var size = (1 + Math.random() * 2.2).toFixed(1);
        var top = (Math.random() * 70).toFixed(1);
        var left = (Math.random() * 100).toFixed(1);
        var dur = (2 + Math.random() * 4).toFixed(1);
        var delay = (Math.random() * 5).toFixed(1);
        html += '<span class="sky-star" style="top:' + top + '%;left:' + left + '%;width:' + size + 'px;height:' + size + 'px;animation-duration:' + dur + 's;animation-delay:' + delay + 's"></span>';
      }
    }
    html += MOUNTAIN_SVG;
    return html;
  }

  /* 一朵云：top%、时长、宽、漂移时长 */
  function cloud(top, height, width, dur) {
    return '<div class="sky-cloud" style="top:' + top + '%;height:' + height + 'px;width:' + width + 'px;animation-duration:' + dur + 's;animation-delay:-' + Math.floor(dur * 0.4) + 's"></div>';
  }

  var sceneEl = null;
  var toggleEl = null;
  var currentPhase = null;

  function apply(phase) {
    if (!sceneEl) return;
    document.body.setAttribute('data-sky', phase);
    if (phase !== currentPhase) {
      currentPhase = phase;
      sceneEl.innerHTML = buildScene(phase);
    }
  }

  function refresh() {
    var mode = readMode();
    var phase = mode === 'auto' ? phaseFromHour(new Date().getHours()) : mode;
    apply(phase);
    if (toggleEl) toggleEl.textContent = MODE_LABELS[mode];
  }

  function cycleMode() {
    var idx = MODES.indexOf(readMode());
    var next = MODES[(idx + 1) % MODES.length];
    saveMode(next);
    refresh();
  }

  function init() {
    sceneEl = document.createElement('div');
    sceneEl.id = 'sky-scene';
    sceneEl.setAttribute('aria-hidden', 'true');
    document.body.insertBefore(sceneEl, document.body.firstChild);

    toggleEl = document.createElement('button');
    toggleEl.type = 'button';
    toggleEl.className = 'sky-toggle';
    toggleEl.title = '切换天象预览';
    toggleEl.addEventListener('click', cycleMode);
    document.body.appendChild(toggleEl);

    refresh();
    setInterval(refresh, 5 * 60 * 1000); /* 每 5 分钟按本地时间重新判定 */
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();