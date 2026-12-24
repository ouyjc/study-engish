/* ===== speech.js：全站统一发音模块，挂载到 window.App.speech =====
   公共接口：App.speech.speak(text, rate)
   架构（在线音频优先 + 浏览器语音兜底）：
   1) 优先用单个复用的 HTML5 Audio 播放有道 HTTPS 在线发音
      （国内直连免代理，单词/例句均可），type=2 为美音；
   2) 文本先经 cleanText 清洗：去 HTML 标签（<b>/<span>/<mark> 等）、
      换行符、多余空格、混入的中文字符与全角标点，只留干净英文；
   3) 清洗后超过 180 字符时按标点（. ! ? ;）切段，逐段顺序播放
      （有道接口对过长文本会报错），无标点则按空格/硬切；
   4) 每次触发先 pause() + currentTime=0，重设 src 后**同步**调用 play()，
      不加 setTimeout/async 延迟，避免夸克/Safari 拦截非用户手势音频；
   5) 仅当 audio.onerror 或 play() Promise reject（如断网）时，
      降级到 window.speechSynthesis（try/catch + 'speechSynthesis' in window 判断）；
   6) 保留 250ms 连点防抖。
   约定：不使用 ES6 import/export，不使用 element.style。 */
(function () {
  window.App = window.App || {};

  var audio = new Audio();
  audio.preload = 'auto';

  var lastText = '';
  var lastTime = 0;
  var DEBOUNCE_MS = 250;
  var MAX_LEN = 180; // 有道 dictvoice 单条音频文本上限，超出按标点切段

  /* ===== 文本清洗：去 HTML 标签 / 换行 / 多余空格 / 中文字符 ===== */
  function cleanText(text) {
    var s = String(text == null ? '' : text);
    s = s.replace(/<[^>]*>/g, ' ');                 // HTML 标签（<b> <span> <mark> 等）
    s = s.replace(/&[a-zA-Z#0-9]+;/g, ' ');         // HTML 实体（&amp; &#39; 等）
    s = s.replace(/[\r\n\t]+/g, ' ');               // 换行/制表符
    s = s.replace(/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g, ' '); // 中文字符
    s = s.replace(/[\u3000-\u303f\uff00-\uffef]/g, ' ');             // 中文/全角标点
    s = s.replace(/\s+/g, ' ').trim();              // 多余空格
    return s;
  }

  /* ===== 超长切段：优先在句末标点处切，其次空格处，最后硬切 ===== */
  function splitText(text) {
    if (text.length <= MAX_LEN) return [text];
    var chunks = [];
    var rest = text;
    var i, cut, c;
    while (rest.length > MAX_LEN) {
      cut = -1;
      for (i = MAX_LEN; i > 0; i--) {           // 从上限往前找句末标点
        c = rest.charAt(i - 1);
        if (c === '.' || c === '!' || c === '?' || c === ';') { cut = i; break; }
      }
      if (cut < 0) {
        for (i = MAX_LEN; i > 0; i--) {         // 退而求其次找空格
          if (rest.charAt(i - 1) === ' ') { cut = i; break; }
        }
      }
      if (cut < 0) cut = MAX_LEN;               // 兜底硬切
      chunks.push(rest.slice(0, cut).trim());
      rest = rest.slice(cut).trim();
    }
    if (rest) chunks.push(rest);
    return chunks;
  }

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

  /* 播放单段；失败降级浏览器语音（用清洗后的完整原文兜底） */
  function playChunk(chunk, fullText, rate) {
    audio.onerror = function () { audio.onerror = null; speakFallback(fullText, rate); };
    audio.src = 'https://dict.youdao.com/dictvoice?audio=' +
      encodeURIComponent(chunk) + '&type=2';
    /* 同步调用 play()，不加任何延迟，保证在用户手势内不被拦截 */
    var p = audio.play();
    if (p && typeof p.catch === 'function') {
      p.catch(function () { speakFallback(fullText, rate); });
    }
  }

  /* 统一播放入口：清洗 → 超长切段 → 在线音频优先，失败降级浏览器语音 */
  function speak(text, rate) {
    if (!text) return;
    var clean = cleanText(text);
    if (!clean) return;
    var now = Date.now();
    if (clean === lastText && now - lastTime < DEBOUNCE_MS) return; /* 连点防抖 */
    lastText = clean;
    lastTime = now;

    try {
      audio.pause();
      audio.currentTime = 0;
      var chunks = splitText(clean);
      if (chunks.length === 1) {
        playChunk(chunks[0], clean, rate);
        return;
      }
      /* 多段：播完一段自动接下一段（onended 链） */
      var idx = 0;
      audio.onended = function () {
        audio.onended = null;
        idx++;
        if (idx < chunks.length) playChunk(chunks[idx], clean, rate);
      };
      playChunk(chunks[0], clean, rate);
    } catch (e) {
      speakFallback(clean, rate);
    }
  }

  App.speech = { speak: speak, cleanText: cleanText };
  initSynth();
})();