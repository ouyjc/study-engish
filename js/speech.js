/* ===== speech.js：全站统一发音模块，挂载到 window.App.speech =====
   公共接口：App.speech.speak(text, rate)
   架构（在线音频优先 + 浏览器语音兜底）：
   1) 只用单个复用的 HTML5 Audio 播放有道 HTTPS 在线发音
      （国内直连免代理，单词/例句均可），type=2 为美音；
   2) 文本先经 cleanText 严格清洗：去 HTML 标签（<b>/<span>/<mark> 等）、
      HTML 实体、换行符、多余空格、中文字符（[\u4e00-\u9fa5] 及扩展区）
      与中文标点；弯引号/破折号/全角符号替换为标准英文半角符号；
   3) 清洗后超过 140 字符时，按句号/逗号/空格截断在 140 字符以内
      （有道 dictvoice 对过长文本会报错），再 encodeURIComponent；
   4) 每次触发在用户 click 事件内**同步**执行：
      audio.pause(); audio.currentTime = 0; audio.src = url;
      audio.play().catch(...)——play() 之前绝不 await 任何异步操作，
      不加 setTimeout，避免夸克/Safari 拦截非用户手势音频；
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
  var MAX_LEN = 140; // 有道 dictvoice 单条音频文本上限，超出按标点/空格截断

  /* ===== 全角/弯引号 → 标准英文半角符号 ===== */
  var SYMBOL_MAP = {
    '\u2018': "'", '\u2019': "'",   /* ' ' 弯单引号 */
    '\u201c': '"', '\u201d': '"',   /* “ ” 弯双引号 */
    '\u2013': '-', '\u2014': '-',   /* – — 破折号 */
    '\u2026': '...',                /* … 省略号 */
    '\u3002': '.', '\uFF01': '!', '\uFF1F': '?', '\uFF1B': ';',
    '\uFF0C': ',', '\uFF1A': ':', '\uFF08': '(', '\uFF09': ')',
    '\u300A': '"', '\u300B': '"', '\u3001': ',', '\u00B7': ' ',
    '\u3000': ' '                   /* 全角空格 */
  };

  /* ===== 文本清洗：去 HTML 标签 / 实体 / 换行 / 中文 / 全角符号，
     弯引号破折号等替换为标准半角，压缩多余空格 ===== */
  function cleanText(text) {
    var s = String(text == null ? '' : text);
    s = s.replace(/<[^>]*>/g, ' ');                 // HTML 标签（<b> <span> <mark> 等）
    s = s.replace(/&[a-zA-Z#0-9]+;/g, ' ');         // HTML 实体（&amp; &#39; 等）
    s = s.replace(/[\r\n\t]+/g, ' ');               // 换行/制表符
    s = s.replace(/[\u4e00-\u9fa5\u3400-\u4dbf\uf900-\ufaff]/g, ' '); // 中文字符
    var out = '';
    for (var i = 0; i < s.length; i++) {
      var c = s.charAt(i);
      if (SYMBOL_MAP.hasOwnProperty(c)) { out += SYMBOL_MAP[c]; continue; }
      if (c >= '\u3000' && c <= '\u303f') { out += ' '; continue; } // 其余中文标点
      if (c >= '\uff00' && c <= '\uffef') { out += ' '; continue; } // 其余全角符号
      out += c;
    }
    s = out;
    s = s.replace(/\s+/g, ' ').trim();              // 多余空格
    return s;
  }

  /* ===== 超长截断：优先在句末标点处切，其次逗号，再次空格，最后硬切 ===== */
  function truncate(text) {
    if (text.length <= MAX_LEN) return text;
    var i, c;
    for (i = MAX_LEN; i > 0; i--) {               // 从上限往前找句末标点
      c = text.charAt(i - 1);
      if (c === '.' || c === '!' || c === '?' || c === ';') return text.slice(0, i).trim();
    }
    for (i = MAX_LEN; i > 0; i--) {               // 退而求其次找逗号
      if (text.charAt(i - 1) === ',') return text.slice(0, i).trim();
    }
    for (i = MAX_LEN; i > 0; i--) {               // 再退一步找空格
      if (text.charAt(i - 1) === ' ') return text.slice(0, i).trim();
    }
    return text.slice(0, MAX_LEN).trim();         // 兜底硬切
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

  /* 统一播放入口：清洗 → 截断 140 → 用户手势内同步 pause/src/play，
     在线音频优先，失败降级浏览器语音 */
  function speak(text, rate) {
    if (!text) return;
    var clean = cleanText(text);
    if (!clean) return;
    var now = Date.now();
    if (clean === lastText && now - lastTime < DEBOUNCE_MS) return; /* 连点防抖 */
    lastText = clean;
    lastTime = now;

    var chunk = truncate(clean);
    var url = 'https://dict.youdao.com/dictvoice?audio=' +
      encodeURIComponent(chunk) + '&type=2';

    try {
      /* 以下四步必须同步执行（在 click 事件内），play() 前不 await 任何异步 */
      audio.onerror = function () { audio.onerror = null; speakFallback(clean, rate); };
      audio.pause();
      audio.currentTime = 0;
      audio.src = url;
      var p = audio.play();
      if (p && typeof p.catch === 'function') {
        p.catch(function () { speakFallback(clean, rate); });
      }
    } catch (e) {
      speakFallback(clean, rate);
    }
  }

  App.speech = { speak: speak, cleanText: cleanText };
  initSynth();
})();