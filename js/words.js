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

  /* ===== 词库/lemma-map 非阻塞异步加载 =====
     index.html 不再同步引入这些大文件（合计约 3MB），改为首屏渲染后
     由 App.words.ensureBooks() 逐个注入 script 加载（顺序加载避免抢带宽）。
     返回 Promise，加载完成（或全部尝试完毕）后 resolve，可重复调用。 */
  var BOOK_FILES = [
    'js/lemma-map.js',
    'js/books/core.js',
    'js/books/daily.js',
    'js/books/scene.js',
    'js/books/advanced_spoken.js',
    'js/books/reading.js',
    'js/books/slang.js'
  ];
  var booksLoading = null;

  function ensureBooks() {
    if (booksLoading) return booksLoading;
    booksLoading = new Promise(function (resolve) {
      var i = 0;
      function next() {
        if (i >= BOOK_FILES.length) { resolve(); return; }
        var s = document.createElement('script');
        s.src = BOOK_FILES[i++] + '?v=2';
        s.onload = next;
        s.onerror = next; // 单个失败不阻塞后续
        document.head.appendChild(s);
      }
      next();
    });
    return booksLoading;
  }

  App.words = {
    books: books, // 与 getBooks() 同一数组引用，兼容旧写法
    registerBook: registerBook,
    getBooks: getBooks,
    getBook: getBook,
    findWord: findWord,
    searchWords: searchWords,
    ensureBooks: ensureBooks
  };
})();