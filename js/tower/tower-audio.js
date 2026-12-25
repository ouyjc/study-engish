/* ===== tower-audio.js：词塔试炼 音频模块，挂载到 window.TowerAudio =====
   1) speakWord(word)：复用项目现有 App.speech.speak 英文发音接口，
      必须在用户点击手势内同步调用（内部不做任何 await/setTimeout）。
      播放单词时把当前 BGM 临时压低到 0.08，约 1.2 秒后恢复 0.25。
   2) 真实 MP3 音效：9 个短音效（assets/tower/audio/{parry,slash,type,stun,hurt,heal,coin,victory,defeat}.mp3），
      Web Audio API fetch + decodeAudioData 内存缓存，按需加载，支持高频并发。
      play(name, opts) 支持 opts.rate（变速升调，供打字连击用）与 opts.volume；
      音频未就绪或加载失败时降级用原简易合成音兜底，不报错。
   3) BGM：2 首（bgm_battle.mp3 / bgm_boss.mp3），HTML5 Audio 循环播放，
      playBgm('battle'|'boss') / stopBgm()，默认音量 0.25，切换时先停旧曲不重叠。
   4) 静音开关 setMuted(true/false)，同时控制 SFX 和 BGM；默认开启声音。
      手机端首次点击自动 resume AudioContext。
   约定：不使用 ES6 import/export。 */
(function () {
  window.TowerAudio = window.TowerAudio || {};

  var ctx = null;          /* 延迟创建的 AudioContext */
  var muted = false;       /* 默认开启声音 */
  var resumed = false;     /* 是否已完成首次 resume */

  var AUDIO_BASE = 'assets/tower/audio/';
  var SFX_NAMES = ['parry', 'slash', 'type', 'stun', 'hurt', 'heal', 'coin', 'victory', 'defeat'];
  var BGM_NAMES = { battle: 'bgm_battle.mp3', boss: 'bgm_boss.mp3' };
  var BGM_DEFAULT_VOL = 0.25;
  var BGM_DUCK_VOL = 0.08;
  var BGM_DUCK_MS = 1200;

  var sfxCache = {};       /* name -> AudioBuffer */
  var sfxLoading = {};     /* name -> Promise */
  var bgmEls = {};         /* name -> HTMLAudioElement */
  var bgmCurrent = null;   /* 当前 BGM 名称 */
  var duckTimer = null;

  function getCtx() {
    if (!ctx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    return ctx;
  }

  /* 手机端首次用户点击时同步 resume（在点击回调里调用一次即可） */
  function unlock() {
    var c = getCtx();
    if (c && !resumed && c.state === 'suspended') {
      resumed = true;
      c.resume();
    }
    return c;
  }

  /* ===== 单词发音：直接复用 App.speech.speak，同步触发 ===== */
  function speakWord(word) {
    if (!word) return;
    duckBgm();
    if (window.App && window.App.speech && typeof window.App.speech.speak === 'function') {
      window.App.speech.speak(String(word));
    }
  }

  /* ===== BGM 临时压低：speakWord 时调用 ===== */
  function duckBgm() {
    if (!bgmCurrent || !bgmEls[bgmCurrent]) return;
    var el = bgmEls[bgmCurrent];
    try { el.volume = BGM_DUCK_VOL; } catch (e) { /* ignore */ }
    if (duckTimer) clearTimeout(duckTimer);
    duckTimer = setTimeout(function () {
      duckTimer = null;
      if (bgmCurrent && bgmEls[bgmCurrent]) {
        try { bgmEls[bgmCurrent].volume = BGM_DEFAULT_VOL; } catch (e) { /* ignore */ }
      }
    }, BGM_DUCK_MS);
  }

  /* ===== SFX 按需加载：fetch + decodeAudioData，内存缓存 ===== */
  function loadSfx(name) {
    if (sfxCache[name]) return Promise.resolve(sfxCache[name]);
    if (sfxLoading[name]) return sfxLoading[name];
    var c = getCtx();
    if (!c || typeof fetch !== 'function') return Promise.reject(new Error('no ctx/fetch'));
    sfxLoading[name] = fetch(AUDIO_BASE + name + '.mp3')
      .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.arrayBuffer(); })
      .then(function (buf) { return new Promise(function (res, rej) { c.decodeAudioData(buf, res, rej); }); })
      .then(function (audioBuf) { sfxCache[name] = audioBuf; return audioBuf; })
      .catch(function (e) { delete sfxLoading[name]; throw e; });
    return sfxLoading[name];
  }

  /* ===== 合成基元：一段带包络的振荡器（降级兜底用） ===== */
  function tone(c, opts) {
    var t0 = c.currentTime + (opts.delay || 0);
    var osc = c.createOscillator();
    var gain = c.createGain();
    osc.type = opts.type || 'sine';
    osc.frequency.setValueAtTime(opts.freq, t0);
    if (opts.slide) osc.frequency.exponentialRampToValueAtTime(Math.max(1, opts.slide), t0 + opts.dur);
    var vol = opts.vol == null ? 0.18 : opts.vol;
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + opts.dur);
    osc.connect(gain); gain.connect(c.destination);
    osc.start(t0); osc.stop(t0 + opts.dur + 0.02);
  }

  /* ===== 降级兜底合成音：音频未就绪/加载失败时用 ===== */
  var FALLBACK = {
    parry:   function (c) { tone(c, { freq: 880,  dur: 0.09, type: 'triangle', vol: 0.2 }); tone(c, { freq: 1320, dur: 0.10, type: 'triangle', vol: 0.16, delay: 0.05 }); },
    slash:   function (c) { tone(c, { freq: 660,  dur: 0.08, type: 'square',   vol: 0.14 }); tone(c, { freq: 990,  dur: 0.08, type: 'square',   vol: 0.14, delay: 0.06 }); tone(c, { freq: 1470, dur: 0.14, type: 'square',   vol: 0.16, delay: 0.12 }); },
    type:    function (c) { tone(c, { freq: 1200, dur: 0.05, type: 'sine',     vol: 0.12 }); },
    stun:    function (c) { tone(c, { freq: 440, slide: 220, dur: 0.18, type: 'sawtooth', vol: 0.14 }); },
    hurt:    function (c) { tone(c, { freq: 300, slide: 110, dur: 0.22, type: 'sawtooth', vol: 0.16 }); },
    heal:    function (c) { tone(c, { freq: 784,  dur: 0.10, type: 'triangle', vol: 0.18 }); tone(c, { freq: 1175, dur: 0.14, type: 'triangle', vol: 0.18, delay: 0.09 }); },
    coin:    function (c) { tone(c, { freq: 1568, dur: 0.08, type: 'sine',     vol: 0.14 }); tone(c, { freq: 2093, dur: 0.12, type: 'sine',     vol: 0.12, delay: 0.07 }); },
    victory: function (c) { var seq = [523, 659, 784, 1047, 1319]; for (var i = 0; i < seq.length; i++) { tone(c, { freq: seq[i], dur: 0.16, type: 'triangle', vol: 0.16, delay: i * 0.11 }); } tone(c, { freq: 2093, dur: 0.35, type: 'sine', vol: 0.10, delay: seq.length * 0.11 }); },
    defeat:  function (c) { tone(c, { freq: 392, slide: 196, dur: 0.30, type: 'sawtooth', vol: 0.16 }); tone(c, { freq: 261, slide: 130, dur: 0.40, type: 'sawtooth', vol: 0.14, delay: 0.20 }); }
  };

  /* ===== 播放音效：play(name, opts) =====
     opts.rate   变速升调（playbackRate），供打字连击用，默认 1
     opts.volume 音量，默认 1 */
  function play(name, opts) {
    if (muted) return;
    var c = unlock();
    if (!c) return;
    if (c.state === 'suspended') c.resume();
    var rate = (opts && opts.rate) || 1;
    var vol = (opts && opts.volume != null) ? opts.volume : 1;
    if (sfxCache[name]) {
      try {
        var src = c.createBufferSource();
        var g = c.createGain();
        src.buffer = sfxCache[name];
        src.playbackRate.value = rate;
        g.gain.value = vol;
        src.connect(g); g.connect(c.destination);
        src.start(0);
      } catch (e) { fallbackPlay(name, c, rate, vol); }
      return;
    }
    /* 未缓存：触发加载，同时先用兜底合成音，不报错 */
    loadSfx(name).catch(function () { /* 加载失败静默 */ });
    fallbackPlay(name, c, rate, vol);
  }

  function fallbackPlay(name, c, rate, vol) {
    if (!FALLBACK[name]) return;
    try { FALLBACK[name](c); } catch (e) { /* 忽略合成失败 */ }
  }

  /* ===== BGM：HTML5 Audio 循环播放 ===== */
  function getBgmEl(name) {
    if (bgmEls[name]) return bgmEls[name];
    var el = new Audio(AUDIO_BASE + BGM_NAMES[name]);
    el.loop = true;
    el.volume = BGM_DEFAULT_VOL;
    bgmEls[name] = el;
    return el;
  }

  function playBgm(name) {
    if (muted) return;
    if (!BGM_NAMES[name]) return;
    if (bgmCurrent === name && bgmEls[name] && !bgmEls[name].paused) return;
    /* 先停旧曲，不重叠 */
    if (bgmCurrent && bgmEls[bgmCurrent]) {
      try { bgmEls[bgmCurrent].pause(); bgmEls[bgmCurrent].currentTime = 0; } catch (e) { /* ignore */ }
    }
    bgmCurrent = name;
    var el = getBgmEl(name);
    try { el.volume = BGM_DEFAULT_VOL; el.play().catch(function () { /* ignore */ }); } catch (e) { /* ignore */ }
  }

  function stopBgm() {
    if (bgmCurrent && bgmEls[bgmCurrent]) {
      try { bgmEls[bgmCurrent].pause(); bgmEls[bgmCurrent].currentTime = 0; } catch (e) { /* ignore */ }
    }
    bgmCurrent = null;
    if (duckTimer) { clearTimeout(duckTimer); duckTimer = null; }
  }

  function setMuted(v) {
    muted = !!v;
    if (muted) {
      stopBgm();
    }
  }
  function isMuted() { return muted; }

  window.TowerAudio.speakWord = speakWord;
  window.TowerAudio.play = play;
  window.TowerAudio.unlock = unlock;
  window.TowerAudio.setMuted = setMuted;
  window.TowerAudio.isMuted = isMuted;
  window.TowerAudio.playBgm = playBgm;
  window.TowerAudio.stopBgm = stopBgm;
})();