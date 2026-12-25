/* ===== words.js：词书注册中心，挂载到 window.App.words =====
   用法：App.words.registerBook(bookObj) 注册一本词书。
   bookObj 结构：{ id, name, category, desc, words: [...] }
   单词字段：
   { word, phonetic, meaning, sentence, sentenceCn,
     related: [{ word, phonetic, meaning }] }  // related 可为空数组
   查询：App.words.getBooks() / App.words.getBook(id)；App.words.books 为兼容旧代码的同数组引用。
   新增词书：新建 js/books/xxx.js 调用 registerBook，再在 index.html 加一行 <script> 即可，
   study.js 无需改动。同 id 重复注册会覆盖旧书。
   词书文件由 tools/convert_dicts.py 生成，位于 js/books/。 */
(function () {
  window.App = window.App || {};

  var books = [];
  var index = {}; // id -> bookObj

  function registerBook(bookObj) {
    if (!bookObj || !bookObj.id || !bookObj.words) return null;
    if (index[bookObj.id]) {
      books[books.indexOf(index[bookObj.id])] = bookObj; // 同 id 覆盖
    } else {
      books.push(bookObj);
    }
    index[bookObj.id] = bookObj;
    return bookObj;
  }

  function getBooks() { return books; }
  function getBook(id) { return index[id] || null; }

  /* 常见英文后缀，findWord 精确查不到时依次去掉再查 */
  var SUFFIXES = ['s', 'es', 'ed', 'ing', 'ly'];

  function scanExact(key) {
    for (var i = 0; i < books.length; i++) {
      var ws = books[i].words || [];
      for (var j = 0; j < ws.length; j++) {
        var w = ws[j];
        if (w && typeof w.word === 'string' && w.word.toLowerCase() === key) return w;
      }
    }
    return null;
  }

  /* 全局按拼写（忽略大小写）精确查词；查不到时去掉常见后缀再查一次 */
  function findWord(wordStr) {
    if (!wordStr) return null;
    var key = String(wordStr).trim().toLowerCase();
    if (!key) return null;
    var hit = scanExact(key);
    if (hit) return hit;
    // 不规则变形词回查原型（如 men -> man、went -> go），映射由 tools/add_basic_words.py 生成
    if (window.LEMMA_MAP && window.LEMMA_MAP[key]) {
      hit = scanExact(String(window.LEMMA_MAP[key]).toLowerCase());
      if (hit) return hit;
    }
    for (var s = 0; s < SUFFIXES.length; s++) {
      var suf = SUFFIXES[s];
      if (key.length > suf.length && key.slice(-suf.length) === suf) {
        hit = scanExact(key.slice(0, key.length - suf.length));
        if (hit) return hit;
      }
    }
    return null;
  }

  /* 中文释义模糊打分：多级加权，分数 > 0 才入选。
     - 完整包含原始关键词 +100；完整包含清洗词（去虚词）+80；
     - 清洗词的 2 字滑动切片每命中一个 +40；
     - 单字命中率：命中字数 >= 2（或清洗词仅 1~2 字且全命中）时按比例加分，最多 +30。 */
  function cnFuzzyScore(kw, cleaned, cn) {
    if (!cn) return 0;
    var score = 0;
    if (kw && cn.indexOf(kw) !== -1) score += 100;
    if (cleaned && cleaned !== kw && cn.indexOf(cleaned) !== -1) score += 80;
    var base = cleaned || kw;
    if (base && base.length >= 2) {
      for (var s = 0; s + 2 <= base.length; s++) {
        if (cn.indexOf(base.slice(s, s + 2)) !== -1) score += 40;
      }
    }
    if (base) {
      var seen = {}, hits = 0, total = 0;
      for (var c = 0; c < base.length; c++) {
        var ch = base.charAt(c);
        if (seen[ch]) continue;
        seen[ch] = true;
        total++;
        if (cn.indexOf(ch) !== -1) hits++;
      }
      if (hits >= 2 || (total <= 2 && hits === total)) {
        score += Math.min(30, Math.round(30 * hits / total));
      }
    }
    return score;
  }

  /* 模糊搜索（不区分大小写）：
     1) 英文拼写 startsWith 前缀匹配优先；
     2) 其次英文 includes 包含匹配；
     3) 中文释义 meaning 走多级模糊打分（见 cnFuzzyScore），按分数从高到低排在最后。
     默认最多返回 12 条；返回单词浅拷贝数组，额外带 bookName / bookId 字段。 */
  function searchWords(keyword, limit) {
    if (typeof limit !== 'number' || limit <= 0) limit = 12;
    var kw = String(keyword || '').trim().toLowerCase();
    if (!kw) return [];
    // 预处理：去掉常见中文虚词得到清洗词（如“最喜爱的”→“最喜爱”）
    var cleaned = kw.replace(/[的地得了着过之]/g, '');
    var prefix = []; // { w, book } 英文前缀命中
    var rest = [];   // { w, book } 英文包含命中
    var cnHits = []; // { w, book, score } 中文释义模糊命中
    for (var i = 0; i < books.length; i++) {
      var book = books[i];
      var ws = book.words || [];
      for (var j = 0; j < ws.length; j++) {
        var w = ws[j];
        if (!w || !w.word) continue;
        var en = String(w.word).toLowerCase();
        var cn = String(w.meaning || '');
        if (en.indexOf(kw) === 0) prefix.push({ w: w, book: book });
        else if (en.indexOf(kw) !== -1) rest.push({ w: w, book: book });
        else {
          var sc = cnFuzzyScore(kw, cleaned, cn);
          if (sc > 0) cnHits.push({ w: w, book: book, score: sc });
        }
      }
    }
    cnHits.sort(function (a, b) { return b.score - a.score; });
    var out = [];
    var lists = [prefix, rest, cnHits];
    for (var p = 0; p < lists.length && out.length < limit; p++) {
      var list = lists[p];
      for (var k = 0; k < list.length && out.length < limit; k++) {
        var src = list[k].w;
        var item = {};
        for (var key in src) {
          if (Object.prototype.hasOwnProperty.call(src, key)) item[key] = src[key];
        }
        item.bookName = list[k].book.name || '';
        item.bookId = list[k].book.id || '';
        out.push(item);
      }
    }
    return out;
  }

  /* ===== 词库/lemma-map 非阻塞异步加载（单本按需 + 全量并行） =====
     index.html 不再同步引入这些大文件（合计约 3MB）。
     - ensureBook(bookId)：只单独加载指定 1 本词书的 JS（去重防重复插入），
       选书页/开背时调用，通常只需几百 KB 即可秒进；
     - ensureBooks()：全量加载（含 lemma-map），改为 Promise.all 并行，
       大幅压缩总耗时；两者共用 loadScript 去重，不会重复下载。 */
  var LEMMA_FILE = 'js/lemma-map.js';

  /* 静态词书注册表：选书页无需等词库下载即可即时渲染书列表 */
  var BOOK_META = [
    { id: 'core', name: '核心高频', file: 'js/books/core.js' },
    { id: 'daily', name: '日常交流', file: 'js/books/daily.js' },
    { id: 'scene', name: '高频生活场景词', file: 'js/books/scene.js' },
    { id: 'advanced_spoken', name: '进阶口语表达', file: 'js/books/advanced_spoken.js' },
    { id: 'reading', name: '拓展与书面词', file: 'js/books/reading.js' },
    { id: 'slang', name: '俚语与粗口', file: 'js/books/slang.js' }
  ];
  var BOOK_FILES = [LEMMA_FILE];
  for (var bi = 0; bi < BOOK_META.length; bi++) BOOK_FILES.push(BOOK_META[bi].file);

  /* 按 src 去重的 script 注入：同一文件只插一次，重复调用共享同一 Promise */
  var scriptLoading = {};
  function loadScript(src) {
    if (scriptLoading[src]) return scriptLoading[src];
    scriptLoading[src] = new Promise(function (resolve) {
      var s = document.createElement('script');
      s.src = src;
      s.onload = function () { resolve(true); };
      s.onerror = function () { resolve(false); }; // 失败不抛错，调用方自行兜底
      document.head.appendChild(s);
    });
    return scriptLoading[src];
  }

  /* 只加载指定 1 本词书；已注册过则立即 resolve */
  function ensureBook(bookId) {
    if (index[bookId]) return Promise.resolve(true);
    for (var i = 0; i < BOOK_META.length; i++) {
      if (BOOK_META[i].id === bookId) return loadScript(BOOK_META[i].file + '?v=2');
    }
    return Promise.resolve(false);
  }

  /* 全量加载：并行 Promise.all（原来是逐个顺序加载） */
  var booksLoading = null;
  function ensureBooks() {
    if (booksLoading) return booksLoading;
    booksLoading = Promise.all(BOOK_FILES.map(function (f) {
      return loadScript(f + '?v=2');
    })).then(function () { return true; });
    return booksLoading;
  }

  App.words = {
    books: books, // 与 getBooks() 同一数组引用，兼容旧写法
    BOOK_META: BOOK_META, // 静态书列表（id/name/file），选书页即时渲染用
    registerBook: registerBook,
    getBooks: getBooks,
    getBook: getBook,
    findWord: findWord,
    searchWords: searchWords,
    ensureBook: ensureBook,
    ensureBooks: ensureBooks
  };
})();