/* ===== speech.js：全站统一发音模块，挂载到 window.App.speech =====
   公共接口：App.speech.speak(text, rate)
   架构（在线音频优先 + 浏览器语音兜底）：
   1) 优先用单个复用的 HTML5 Audio 播放有道 HTTPS 在线发音
      （国内直连免代理，单词/例句均可），type=2 为美音；
   2) 每次触发先 pause() + currentTime=0，重设 src 后**同步**调用 play()，
      不加 setTimeout/async 延迟，避免夸克/Safari 拦截非用户手势音频；
   3) 仅当 audio.onerror 或 play() Promise reject（如断网）时，
      降级到 window.speechSynthesis（try/catch + 'speechSynthesis' in window 判断）；
   4) 保留 250ms 连点防抖。
   约定：不使用 ES6 import/export，不使用 element.style。 */
(function () {
  window.App = window.App || {};

  var audio = new Audio();
  audio.preload = 'auto';

  var lastText = '';
  var lastTime = 0;
  var DEBOUNCE_MS = 250;

  /* ===== 兜底：浏览器 speechSynthesis（夸克可能无语音包） ===== */
  var synth = ('speechSynthesis' in window) ? window.speechSynthesis : null;
  var chosenVoice = null;
  var logged = false;

  function pickVoice() {
    var voices = (synth && synth.getVoices()) || [];
    var i, v;
    for (i = 0; i < voices.length; i++) {
      v = voices[i];
      if (v.localService === true && /^en(-|_)US/i.test(v.lang || '')) return v;
    }
    for (i = 0; i < voices.length; i++) {
      v = voices[i];
      if (v.localService === true && /^en(-|_)GB/i.test(v.lang || '')) return v;
    }
    for (i = 0; i < voices.length; i++) {
      v = voices[i];
      if (v.localService === true && /^en(-|_)/i.test(v.lang || '')) return v;
    }
    for (i = 0; i < voices.length; i++) {
      v = voices[i];
      if (/^en(-|_)US/i.test(v.lang || '')) return v;
    }
    for (i = 0; i < voices.length; i++) {
      v = voices[i];
      if (/^en(-|_)/i.test(v.lang || '')) return v;
    }
    return null;
  }

  function logVoice() {
    if (logged || !chosenVoice) return;
    logged = true;
    console.log('[speech] 兜底语音: ' + chosenVoice.name +
      ' | localService=' + chosenVoice.localService +
      ' | lang=' + chosenVoice.lang);
  }

  function initSynth() {
    if (!synth) return;
    chosenVoice = pickVoice();
    logVoice();
    synth.onvoiceschanged = function () {
      chosenVoice = pickVoice();
      logged = false;
      logVoice();
    };
  }

  /* 降级：浏览器语音合成（断网/音频加载失败时） */
  function speakFallback(text, rate) {
    if (!synth) return;
    try {
      if (synth.speaking || synth.pending) synth.cancel();
      var u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-US';
      u.rate = rate || 0.95;
      if (!chosenVoice) chosenVoice = pickVoice();
      if (chosenVoice) u.voice = chosenVoice;
      synth.speak(u);
    } catch (e) { /* 不支持则静默 */ }
  }

  /* 统一播放入口：在线音频优先，失败降级浏览器语音 */
  function speak(text, rate) {
    if (!text) return;
    var now = Date.now();
    if (text === lastText && now - lastTime < DEBOUNCE_MS) return; /* 连点防抖 */
    lastText = text;
    lastTime = now;

    try {
      audio.pause();
      audio.currentTime = 0;
      audio.onerror = function () { speakFallback(text, rate); };
      audio.src = 'https://dict.youdao.com/dictvoice?audio=' +
        encodeURIComponent(text) + '&type=2';
      /* 同步调用 play()，不加任何延迟，保证在用户手势内不被拦截 */
      var p = audio.play();
      if (p && typeof p.catch === 'function') {
        p.catch(function () { speakFallback(text, rate); });
      }
    } catch (e) {
      speakFallback(text, rate);
    }
  }

  App.speech = { speak: speak };
  initSynth();
})();