/* ===== speech.js：全站统一发音模块，挂载到 window.App.speech =====
   公共接口：App.speech.speak(text, rate)
   设计要点（解决点击后 2~3 秒延迟）：
   1) 页面初始化即缓存语音列表，并监听 onvoiceschanged 补取；
   2) 严格优先本地离线语音（localService === true 且 en-US / en-GB），
      避开需要联网等待的 Online / Natural 云端语音；完全没有本地英语语音时才降级；
   3) 仅在 speaking || pending 时才 cancel()，避免空闲 cancel 引起 Chromium 卡顿；
   4) 短文本防抖：250ms 内重复点击同一文本直接忽略，防止连点卡死队列。
   约定：不使用 ES6 import/export，不使用 element.style。 */
(function () {
  window.App = window.App || {};

  var synth = window.speechSynthesis || null;
  var chosenVoice = null;
  var logged = false;
  var lastText = '';
  var lastTime = 0;
  var DEBOUNCE_MS = 250;

  /* 选语音：本地离线英语优先，云端英语兜底 */
  function pickVoice() {
    var voices = (synth && synth.getVoices()) || [];
    var i, v;
    /* 1) 本地离线 en-US */
    for (i = 0; i < voices.length; i++) {
      v = voices[i];
      if (v.localService === true && /^en(-|_)US/i.test(v.lang || '')) return v;
    }
    /* 2) 本地离线 en-GB */
    for (i = 0; i < voices.length; i++) {
      v = voices[i];
      if (v.localService === true && /^en(-|_)GB/i.test(v.lang || '')) return v;
    }
    /* 3) 本地离线任意英语 */
    for (i = 0; i < voices.length; i++) {
      v = voices[i];
      if (v.localService === true && /^en(-|_)/i.test(v.lang || '')) return v;
    }
    /* 4) 降级：云端 en-US */
    for (i = 0; i < voices.length; i++) {
      v = voices[i];
      if (/^en(-|_)US/i.test(v.lang || '')) return v;
    }
    /* 5) 降级：云端任意英语 */
    for (i = 0; i < voices.length; i++) {
      v = voices[i];
      if (/^en(-|_)/i.test(v.lang || '')) return v;
    }
    return null;
  }

  function logVoice() {
    if (logged || !chosenVoice) return;
    logged = true;
    console.log('[speech] 选中语音: ' + chosenVoice.name +
      ' | localService=' + chosenVoice.localService +
      ' | lang=' + chosenVoice.lang);
  }

  function init() {
    if (!synth) return;
    chosenVoice = pickVoice();
    logVoice();
    /* 首次加载语音列表可能为空，voiceschanged 后重新选取并打日志核验 */
    synth.onvoiceschanged = function () {
      chosenVoice = pickVoice();
      logged = false;
      logVoice();
    };
  }

  /* 统一播放入口：rate 默认 0.95 */
  function speak(text, rate) {
    if (!synth || !text) return;
    var now = Date.now();
    if (text === lastText && now - lastTime < DEBOUNCE_MS) return; /* 连点防抖 */
    lastText = text;
    lastTime = now;
    try {
      if (synth.speaking || synth.pending) synth.cancel(); /* 仅忙时打断 */
      var u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-US';
      u.rate = rate || 0.95;
      if (!chosenVoice) chosenVoice = pickVoice();
      if (chosenVoice) u.voice = chosenVoice;
      synth.speak(u);
    } catch (e) { /* 浏览器不支持则静默 */ }
  }

  App.speech = { speak: speak };
  init();
})();