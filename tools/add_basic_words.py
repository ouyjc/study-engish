# -*- coding: utf-8 -*-
"""
把 ECDICT 中遗漏的初高中高频基础词补进 js/books/basic.js，并生成 js/lemma-map.js。

用法: python tools/add_basic_words.py

逻辑:
1. 流式读取 raw_dicts/ecdict.csv（或 .db 的 stardict 表），取 word/phonetic/translation/tag/bnc/frq/exchange。
2. 解析 js/books/ 下 4 本词书，建立已有单词小写集合，严格去重（不动已有词条任何字段）。
3. 筛选: 纯字母、长度>=2（保留 a/i）、translation 含中文、
   tag 含 zk/gk 或 frq/bnc 在 1~3000；跳过 exchange 含 "0:<不同原型>" 的纯变形词条。
4. 格式化: phonetic 加斜杠；meaning 换行清洗为单行用；连接；sentence 优先
   4000_Essential_English_Words-sentence.json（兼容英美拼写），否则 WordNet 首条例句，否则空。
5. 排序 zk -> gk -> 其余高频，同级 frq 升序（0/空最后），插入 basic.js 原有词条最前面。
6. 生成 js/lemma-map.js: 变形词小写 -> 原型词小写（原型在词书里且变形词不在词书里）。
"""
import csv
import json
import os
import re
import sqlite3
import sys

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(BASE, "raw_dicts")
BOOKS = ["basic.js", "life.js", "tech.js", "hard.js"]
BOOKS_DIR = os.path.join(BASE, "js", "books")

CN_RE = re.compile(r"[\u4e00-\u9fff]")
WORD_RE = re.compile(r"^[a-zA-Z]+$")

# ---------- wordnet (可选, 用于例句兜底) ----------
HAVE_WN = False
try:
    from nltk.corpus import wordnet as wn
    HAVE_WN = True
except Exception:
    try:
        import nltk
        nltk.download("wordnet", quiet=True)
        from nltk.corpus import wordnet as wn
        HAVE_WN = True
    except Exception:
        HAVE_WN = False


def find_source():
    csv_path = os.path.join(RAW, "ecdict.csv")
    if os.path.exists(csv_path):
        return ("csv", csv_path)
    for name in os.listdir(RAW):
        if name.endswith(".db"):
            return ("db", os.path.join(RAW, name))
    raise SystemExit("找不到 raw_dicts/ecdict.csv 或 .db 数据源")


def iter_rows():
    """流式产出 dict: word/phonetic/translation/tag/bnc/frq/exchange"""
    kind, path = find_source()
    if kind == "csv":
        with open(path, "r", encoding="utf-8", newline="") as f:
            for row in csv.DictReader(f):
                yield row
    else:
        conn = sqlite3.connect(path)
        cur = conn.execute(
            "SELECT word, phonetic, translation, tag, bnc, frq, exchange FROM stardict")
        for w, ph, tr, tag, bnc, frq, ex in cur:
            yield {"word": w or "", "phonetic": ph or "", "translation": tr or "",
                   "tag": tag or "", "bnc": str(bnc or ""), "frq": str(frq or ""),
                   "exchange": ex or ""}
        conn.close()


def to_int(s):
    try:
        return int(s)
    except (TypeError, ValueError):
        return 0


# ---------- 读取现有词书 ----------
def load_books():
    books = {}  # filename -> (text, words list)
    all_words = set()
    for name in BOOKS:
        path = os.path.join(BOOKS_DIR, name)
        with open(path, "r", encoding="utf-8") as f:
            text = f.read()
        m = re.search(r'"words"\s*:\s*\[', text)
        if not m:
            raise SystemExit("无法在 %s 中定位 words 数组" % name)
        start = m.end() - 1  # 指向 '['
        depth = 0
        end = None
        for i in range(start, len(text)):
            c = text[i]
            if c == "[":
                depth += 1
            elif c == "]":
                depth -= 1
                if depth == 0:
                    end = i + 1
                    break
        if end is None:
            raise SystemExit("%s words 数组括号不匹配" % name)
        words = json.loads(text[start:end])
        books[name] = (text, start, end, words)
        for w in words:
            all_words.add(str(w.get("word", "")).lower())
    return books, all_words


# ---------- 例句 ----------
def load_sentence_json():
    p = os.path.join(RAW, "4000_Essential_English_Words-sentence.json")
    if not os.path.exists(p):
        return None
    try:
        with open(p, "r", encoding="utf-8") as f:
            data = json.load(f)
        if isinstance(data, dict):
            return {str(k).lower(): v for k, v in data.items()}
        if isinstance(data, list):
            out = {}
            for item in data:
                if isinstance(item, dict) and item.get("word"):
                    out[str(item["word"]).lower()] = item.get("sentence", "")
            return out
    except Exception:
        pass
    return None


def norm_spelling(s):
    # 英美拼写归一化: 用 -ize 形式做 key 以便 our/our 类互查
    return s.lower().replace("isation", "ization").replace("ise", "ize")


def wordnet_sentence(word):
    if not HAVE_WN:
        return ""
    try:
        for syn in wn.synsets(word):
            if syn.examples():
                return syn.examples()[0].strip()
    except Exception:
        pass
    return ""


# ---------- exchange 解析 ----------
EXCH_TAGS = ("0", "p", "d", "i", "3", "s", "r", "t")


def parse_exchange(ex):
    """返回 {tag: 变形词} 列表"""
    out = []
    if not ex:
        return out
    for part in re.split(r"[|/]", str(ex)):
        part = part.strip()
        if ":" in part:
            tag, val = part.split(":", 1)
            if tag in EXCH_TAGS and val:
                out.append((tag, val.strip()))
    return out


def clean_meaning(tr):
    tr = tr.replace("\\n", "\n").replace("\r\n", "\n").replace("\r", "\n")
    parts = [p.strip() for p in tr.split("\n")]
    parts = [p for p in parts if p]
    s = "；".join(parts)
    s = re.sub(r"；+", "；", s).strip("；")
    return s


def fmt_phonetic(ph):
    ph = (ph or "").strip()
    if not ph:
        return ""
    if ph.startswith("/") or ph.startswith("["):
        return ph
    return "/" + ph + "/"


def main():
    books, existing = load_books()
    sent_map = load_sentence_json()

    new_words = []
    seen_new = set()
    lemma_map = {}  # 变形词小写 -> 原型小写

    for row in iter_rows():
        word = (row.get("word") or "").strip()
        if not WORD_RE.match(word):
            continue
        low = word.lower()
        if len(word) < 2 and low not in ("a", "i"):
            continue
        tr = row.get("translation") or ""
        if not CN_RE.search(tr):
            continue
        tag = (row.get("tag") or "").lower()
        frq = to_int(row.get("frq"))
        bnc = to_int(row.get("bnc"))
        ex = row.get("exchange") or ""
        exch = parse_exchange(ex)

        # 收集变形映射（无论该词是否入选）
        for t, val in exch:
            vlow = val.lower()
            if t == "0":
                if vlow != low:
                    lemma_map.setdefault(low, vlow)  # 变形词 -> 原型
            else:
                # 原型词条上的 p:/d:/... 变形
                lemma_map.setdefault(vlow, low)

        is_zk = "zk" in tag
        is_gk = "gk" in tag
        freq_hit = (1 <= frq <= 3000) or (1 <= bnc <= 3000)
        if not (is_zk or is_gk or freq_hit):
            continue
        # 过滤纯变形词条: exchange 含 "0:<不同原型>"
        inflected_of = None
        for t, val in exch:
            if t == "0" and val.lower() != low:
                inflected_of = val.lower()
                break
        if inflected_of:
            continue
        if low in existing or low in seen_new:
            continue
        seen_new.add(low)

        # 例句
        sent = ""
        if sent_map:
            sent = sent_map.get(low) or sent_map.get(norm_spelling(low)) or ""
        if not sent:
            sent = wordnet_sentence(low)

        new_words.append({
            "word": word,
            "phonetic": fmt_phonetic(row.get("phonetic")),
            "meaning": clean_meaning(tr),
            "sentence": sent,
            "sentenceCn": "",
            "related": [],
            "antonyms": [],
            "_grp": 0 if is_zk else (1 if is_gk else 2),
            "_frq": frq if frq > 0 else (bnc if bnc > 0 else 10 ** 9),
        })

    # 排序: zk -> gk -> 其余, 同级 frq 升序（0/空最后已用 10^9 处理）
    new_words.sort(key=lambda w: (w["_grp"], w["_frq"], w["word"]))
    for w in new_words:
        w.pop("_grp")
        w.pop("_frq")

    # 写入 basic.js: 插入到原有词条最前面
    text, start, end, old_words = books["basic.js"]
    inner = text[start + 1:end - 1]
    # 原数组内容（含原有词条），保持原样
    body = inner.strip("\n")
    if new_words:
        chunks = []
        for w in new_words:
            chunks.append("    " + json.dumps(w, ensure_ascii=False, indent=6).replace(
                "\n}", "\n    }"))
        new_block = ",\n".join(chunks)
        if body.strip():
            merged = "\n" + new_block + ",\n" + body + "\n  "
        else:
            merged = "\n" + new_block + "\n  "
    else:
        merged = inner
    new_text = text[:start + 1] + merged + text[end - 1:]
    with open(os.path.join(BOOKS_DIR, "basic.js"), "w", encoding="utf-8") as f:
        f.write(new_text)

    # lemma-map: 仅保留原型在词书里（含本次新增）、变形词不在词书里的条目
    all_words = existing | seen_new
    final_map = {k: v for k, v in lemma_map.items()
                 if v in all_words and k not in all_words and k != v}
    map_text = "/* 自动生成: tools/add_basic_words.py。不规则变形词 -> 原型词映射, 供 findWord 回查。 */\n"
    map_text += "window.LEMMA_MAP = " + json.dumps(final_map, ensure_ascii=False, indent=2) + ";\n"
    with open(os.path.join(BASE, "js", "lemma-map.js"), "w", encoding="utf-8") as f:
        f.write(map_text)

    # 统计与抽样核验
    total = len(existing) + len(new_words)
    print("basic.js 新加词数: %d" % len(new_words))
    print("4 本词书最新总词数: %d (原有 %d)" % (total, len(existing)))
    print("js/lemma-map.js 收录映射: %d 条" % len(final_map))
    for w in ("our", "man", "go"):
        hit = any(x["word"].lower() == w for x in new_words)
        print("  核验 %s: %s" % (w, "本次新增" if hit else ("已在词书中" if w in existing else "未收录")))
    for w in ("men", "went"):
        print("  核验 %s -> 映射: %s" % (w, final_map.get(w, "(无)")))


if __name__ == "__main__":
    main()