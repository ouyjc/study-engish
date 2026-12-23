/* ===== translate.js：整句翻译（MyMemory 免费接口，零配置开箱即用） =====
   公共接口：
     App.translate.translate(text) -> Promise<{ ok, text?, dir?, message? }>
       自动判断方向：含中文字符 -> zh-CN|en，否则 en|zh-CN；
       内存级 Map 缓存，相同句子不重复请求；8 秒超时；失败返回中文提示不抛错。
     App.translate.shouldOfferTranslate(query, localResults) -> boolean
       含空格（英文短语/句子）、或中文字符 >= 4 个、或本地词库结果为 0 时为 true。
   约定：不使用 ES6 import/export，不使用 element.style 内联样式。 */
(function () {
  window.App = window.App || {};

  var TIMEOUT_MS = 8000;
  var cache = new Map(); // 句子原文 -> Promise 结果（内存级缓存）

  function hasChinese(text) {
    return /[\u4e00-\u9fff]/.test(text);
  }

  function translate(text) {
    var q = String(text == null ? '' : text).trim();
    if (!q) {
      return Promise.resolve({ ok: false, message: '请先输入要翻译的内容。' });
    }
    if (cache.has(q)) return cache.get(q); // 命中缓存，不发网络请求

    var dir = hasChinese(q) ? 'zh-CN|en' : 'en|zh-CN';
    var url = 'https://api.mymemory.translated.net/get?q=' +
      encodeURIComponent(q) + '&langpair=' + dir;

    var promise = new Promise(function (resolve) {
      var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
      var timer = setTimeout(function () {
        if (ctrl) ctrl.abort();
      }, TIMEOUT_MS);

      fetch(url, ctrl ? { signal: ctrl.signal } : undefined)
        .then(function (r) { return r.json(); })
        .then(function (data) {
          clearTimeout(timer);
          var out = data && data.responseData && data.responseData.translatedText;
          if (out && String(out).trim()) {
            resolve({ ok: true, text: String(out).trim(), dir: dir });
          } else {
            // 额度用尽 / 接口返回异常时的友好提示
            resolve({ ok: false, message: '翻译服务暂时不可用（可能额度已用尽），请稍后再试。' });
          }
        })
        ['catch'](function (err) {
          clearTimeout(timer);
          if (err && err.name === 'AbortError') {
            resolve({ ok: false, message: '翻译超时了，请检查网络后重试。' });
          } else {
            resolve({ ok: false, message: '网络连接失败，请检查网络后重试。' });
          }
        });
    });

    cache.set(q, promise);
    return promise;
  }

  function shouldOfferTranslate(query, localResults) {
    var q = String(query == null ? '' : query).trim();
    if (!q) return false;
    if (/\s/.test(q)) return true; // 英文短语 / 句子
    var cn = q.match(/[\u4e00-\u9fff]/g);
    if (cn && cn.length >= 4) return true; // 中文句子
    if (!localResults || !localResults.length) return true; // 本地词库无结果
    return false;
  }

  App.translate = { translate: translate, shouldOfferTranslate: shouldOfferTranslate };
})();