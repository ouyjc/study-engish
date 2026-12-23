# -*- coding: utf-8 -*-
"""
fix_meanings_and_pos.py
1) 用 raw_dicts/ecdict.csv (或 stardict.db) 修复 js/books/*.js 中纯英文/缺词性的 meaning
2) 跨词书按小写拼写去重 (basic > life > tech > hard)
3) 剔除修复后仍无中文的词条
4) 同步刷新 related / antonyms 里的 meaning
5) index.html 的 4 个词书引用加 ?v=3
"""
import csv, json, os, re, sqlite3, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BOOKS = ["basic", "life", "tech", "hard"]
PRIORITY = {b: i for i, b in enumerate(BOOKS)}  # 越小优先级越高
CJK = re.compile(r"[\u4e00-\u9fff]")
POS = re.compile(r"\b(n|v|adj|adv|vt|vi|prep|conj|pron|art|int|num|aux|abbr)\.\s")

# ---------- 1. 数据源 ----------
def load_ecdict():
    csv_path = os.path.join(ROOT, "raw_dicts", "ecdict.csv")
    db_path = os.path.join(ROOT, "raw_dicts", "stardict.db")
    d = {}
    if os.path.exists(csv_path):
        with open(csv_path, encoding="utf-8", newline="") as f:
            for row in csv.DictReader(f):
                w = (row.get("word") or "").strip()
                t = (row.get("translation") or "").strip()
                if w and t:
                    d[w.lower()] = clean_trans(t)
        print(f"[dict] ecdict.csv 载入 {len(d)} 条")
    elif os.path.exists(db_path):
        con = sqlite3.connect(db_path)
        for w, t in con.execute("SELECT word, translation FROM stardict"):
            if w and t:
                d[w.lower()] = clean_trans(t)
        con.close()
        print(f"[dict] stardict.db 载入 {len(d)} 条")
    else:
        sys.exit("找不到 raw_dicts/ecdict.csv 或 stardict.db")
    return d

def clean_trans(t):
    # 换行(真换行或字面 \n) -> "；"，压缩多余空白
    t = t.replace("\\n", "\n")
    parts = [re.sub(r"\s+", " ", p).strip(" ;；,，") for p in t.splitlines()]
    return "；".join(p for p in parts if p)

def variants(w):
    """英美拼写归一化候选: our<->or, ise<->ize, yse<->yze, re<->er"""
    out = set()
    for a, b in [("our", "or"), ("or", "our"), ("ise", "ize"), ("ize", "ise"),
                 ("yse", "yze"), ("yze", "yse"), ("re", "er"), ("er", "re")]:
        if a in w:
            out.add(w.replace(a, b, 1))
    return out

def lookup(d, w):
    k = w.lower()
    if k in d:
        return d[k]
    for v in variants(k):
        if v in d:
            return d[v]
    return None

# ---------- 2. 读词书 ----------
def load_book(name):
    p = os.path.join(ROOT, "js", "books", name + ".js")
    with open(p, encoding="utf-8") as f:
        src = f.read()
    m = re.search(r"App\.words\.registerBook\(\s*(\{.*\})\s*\)\s*;?\s*$", src, re.S)
    if not m:
        sys.exit(f"{name}.js 结构无法解析")
    obj = m.group(1)
    # 键未加引号 (id: "basic") -> 补引号后再解析
    obj = re.sub(r'^(\s*)([A-Za-z_]\w*):', r'\1"\2":', obj, flags=re.M)
    return json.loads(obj)

def save_book(name, book):
    p = os.path.join(ROOT, "js", "books", name + ".js")
    header = ("/* 由 tools/convert_dicts.py 自动生成, tools/enrich_words.py 补充 related/antonyms, "
              "tools/add_sentences.py 补充 sentence, tools/fix_meanings_and_pos.py 修复释义与词性 */\n")
    body = json.dumps(book, ensure_ascii=False, indent=2)
    with open(p, "w", encoding="utf-8", newline="\n") as f:
        f.write(header + "App.words.registerBook(" + body + ");\n")

def completeness(e):
    return sum(1 for k in ("phonetic", "meaning", "sentence", "sentenceCn", "related", "antonyms")
               if e.get(k))

# ---------- 主流程 ----------
def main():
    d = load_ecdict()
    books = {b: load_book(b) for b in BOOKS}

    fixed = replaced_pos = 0
    for b in BOOKS:
        for e in books[b]["words"]:
            m = e.get("meaning", "")
            need = (not CJK.search(m)) or (not POS.search(m)) or ("\\n" in m)
            if need:
                t = lookup(d, e["word"])
                if t:
                    if not CJK.search(m):
                        fixed += 1
                    else:
                        replaced_pos += 1
                    e["meaning"] = t

    # 全局去重: 小写拼写, 优先级 basic>life>tech>hard, 同级取字段最全
    best = {}
    for b in BOOKS:
        for e in books[b]["words"]:
            k = e["word"].strip().lower()
            cur = best.get(k)
            if cur is None or (PRIORITY[b], -completeness(e)) < (PRIORITY[cur[0]], -completeness(cur[1])):
                best[k] = (b, e)
    keep = {k: v for k, v in best.items()}
    for b in BOOKS:
        books[b]["words"] = [e for e in books[b]["words"]
                             if keep[e["word"].strip().lower()][1] is e]

    # 剔除仍无中文的
    removed = 0
    for b in BOOKS:
        wl = []
        for e in books[b]["words"]:
            if CJK.search(e.get("meaning", "")):
                wl.append(e)
            else:
                removed += 1
        books[b]["words"] = wl

    # 同步 related / antonyms 释义
    gdict = {e["word"].strip().lower(): e["meaning"] for b in BOOKS for e in books[b]["words"]}
    for b in BOOKS:
        for e in books[b]["words"]:
            for arr in ("related", "antonyms"):
                for r in e.get(arr) or []:
                    t = gdict.get(r.get("word", "").strip().lower()) or lookup(d, r.get("word", ""))
                    if t:
                        r["meaning"] = t

    for b in BOOKS:
        save_book(b, books[b])

    # index.html ?v=3
    p = os.path.join(ROOT, "index.html")
    with open(p, encoding="utf-8") as f:
        html = f.read()
    html2 = re.sub(r'js/books/(\w+)\.js(\?v=\d+)?', r'js/books/\1.js?v=3', html)
    if html2 != html:
        with open(p, "w", encoding="utf-8", newline="\n") as f:
            f.write(html2)
        print("[html] index.html 已加 ?v=3")

    # 统计输出
    print("\n===== 修复结果 =====")
    print(f"纯英文释义替换: {fixed} 条; 缺词性释义替换: {replaced_pos} 条; 剔除无中文残留: {removed} 条")
    for b in BOOKS:
        print(f"{b}.js 词数: {len(books[b]['words'])}")
    print("\n----- 抽查 -----")
    for w in ("boat", "stroll", "love", "favour", "analyse"):
        e = None
        for b in BOOKS:
            for x in books[b]["words"]:
                if x["word"].lower() == w:
                    e = x; break
            if e: break
        if e:
            print(f"{w}: meaning={e['meaning'][:80]!r} sentence={'有' if e.get('sentence') else '无'}")
        else:
            print(f"{w}: 未收录")

if __name__ == "__main__":
    main()