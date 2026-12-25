/* ===== tower-audio.js：词塔试炼 音频模块，挂载到 window.TowerAudio =====
   1) speakWord(word)：复用项目现有 App.speech.speak 英文发音接口，
      必须在用户点击手势内同步调用（内部不做任何 await/setTimeout）。
   2) Web Audio API 纯代码合成 5 种短音效（无音频文件）：
      hit 普通命中 / crit 盲听暴击 / hurt 受击掉血 /
      reward 过关·获得遗物 / victory 通关胜利。
   3) 静音开关 setMuted(true/false)，默认开启声音；
      手机端首次点击自动 resume AudioContext。
   约定：不使用 ES6 import/export。 */
(function () {
  window.TowerAudio = window.TowerAudio || {};

  var ctx = null;          /* 延迟创建的 AudioContext */
  var muted = false;       /* 默认开启声音 */
  var resumed = false;     /* 是否已完成首次 resume */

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
    if (window.App && window.App.speech && typeof window.App.speech.speak === 'function') {
      window.App.speech.speak(String(word));
    }
  }

  /* ===== 合成基元：一段带包络的振荡器 ===== */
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

  /* ===== 5 种轻快清脆短音效 ===== */
  var SFX = {
    /* 普通命中：短促清脆双音 */
    hit: function (c) {
      tone(c, { freq: 880,  dur: 0.09, type: 'triangle', vol: 0.2 });
      tone(c, { freq: 1320, dur: 0.10, type: 'triangle', vol: 0.16, delay: 0.05 });
    },
    /* 盲听暴击：上行三连琶音 + 高频闪音 */
    crit: function (c) {
      tone(c, { freq: 660,  dur: 0.08, type: 'square', vol: 0.14 });
      tone(c, { freq: 990,  dur: 0.08, type: 'square', vol: 0.14, delay: 0.06 });
      tone(c, { freq: 1470, dur: 0.14, type: 'square', vol: 0.16, delay: 0.12 });
      tone(c, { freq: 2200, dur: 0.10, type: 'sine',   vol: 0.10, delay: 0.18 });
    },
    /* 受击掉血：低频下滑 */
    hurt: function (c) {
      tone(c, { freq: 300, slide: 110, dur: 0.22, type: 'sawtooth', vol: 0.16 });
    },
    /* 过关/获得遗物：明亮上行两音 + 铃音 */
    reward: function (c) {
      tone(c, { freq: 784,  dur: 0.10, type: 'triangle', vol: 0.18 });
      tone(c, { freq: 1175, dur: 0.14, type: 'triangle', vol: 0.18, delay: 0.09 });
      tone(c, { freq: 1568, dur: 0.20, type: 'sine',     vol: 0.12, delay: 0.18 });
    },
    /* 通关胜利：五音小旋律 */
    victory: function (c) {
      var seq = [523, 659, 784, 1047, 1319];
      for (var i = 0; i < seq.length; i++) {
        tone(c, { freq: seq[i], dur: 0.16, type: 'triangle', vol: 0.16, delay: i * 0.11 });
      }
      tone(c, { freq: 2093, dur: 0.35, type: 'sine', vol: 0.10, delay: seq.length * 0.11 });
    }
  };

  /* 播放音效：play('hit'|'crit'|'hurt'|'reward'|'victory') */
  function play(name) {
    if (muted) return;
    var c = unlock();
    if (!c || !SFX[name]) return;
    if (c.state === 'suspended') c.resume();
    try { SFX[name](c); } catch (e) { /* 忽略合成失败 */ }
  }

  function setMuted(v) { muted = !!v; }
  function isMuted() { return muted; }

  window.TowerAudio.speakWord = speakWord;
  window.TowerAudio.play = play;
  window.TowerAudio.unlock = unlock;
  window.TowerAudio.setMuted = setMuted;
  window.TowerAudio.isMuted = isMuted;
})();