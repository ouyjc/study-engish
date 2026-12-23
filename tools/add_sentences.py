# -*- coding: utf-8 -*-
"""
为 js/books/ 下的 4 本词书自动补充「英文例句 sentence」字段。

用法: python tools/add_sentences.py

逻辑:
1. 读取 raw_dicts/4000_Essential_English_Words-sentence.json,
   建立「单词小写 -> 英文例句」字典 (文件缺失时字典为空, 仅走 WordNet 兜底)。
2. 遍历 4 本词书中的每个单词, 按拼写匹配例句:
   - 优先精确匹配;
   - 匹配不到时做英美拼写归一化 (our<->or, ise<->ize, yse<->yze, re<->er) 再查一次;
   - 仍无则用 nltk WordNet 取该词第一条英文例句兜底; 都没有则留空字符串 ""。
3. 写回时保留 phonetic / meaning / related / antonyms 等全部字段,
   并保持 App.words.registerBook(...) 原封装格式。
4. 打印补上例句的总数, 并抽样打印 5 条结果。
"""
import json
import os
import re
import sys

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BOOKS = ["basic.js", "life.js", "tech.js", "hard.js"]
SENTENCE_JSON = os.path.join(BASE, "raw_dicts", "4000_Essential_English_Words-sentence.json")

# ---------- wordnet (可选) ----------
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


# ---------- 例句字典 ----------
def load_sentence_dict():
    """读取 sentence json, 返回 {单词小写: 例句}。文件缺失或解析失败时返回空字典。"""
    if not os.path.exists(SENTENCE_JSON):
        print("[警告] 未找到例句文件: %s" % SENTENCE_JSON)
        print("       将只用 WordNet 兜底补例句。")
        return {}
    data = json.load(open(SENTENCE_JSON, encoding="utf-8"))
    out = {}
    if isinstance(data, dict):
        # {word: "sentence"} 或 {word: {"sentence": ...}}
        for k, v in data.items():
            s = v if isinstance(v, str) else (v.get("sentence") or v.get("examples") or "")
            if isinstance(s, list):
                s = s[0] if s else ""
            if k and s:
                out[k.strip().lower()] = s.strip()
    elif isinstance(data, list):
        for item in data:
            if not isinstance(item, dict):
                continue
            word = item.get("name") or item.get("word") or ""
            s = item.get("sentence") or item.get("examples") or item.get("example") or ""
            if isinstance(s, list):
                s = s[0] if s else ""
            if word and s:
                out[word.strip().lower()] = str(s).strip()
    return out


# ---------- 英美拼写归一化 ----------
def spell_variants(w):
    """our<->or, ise<->ize, yse<->yze, re<->er。"""
    out = {w}
    if w.endswith("our"):
        out.add(w[:-3] + "or")
    elif w.endswith("or") and len(w) > 4:
        out.add(w[:-2] + "our")
    if w.endswith("ise"):
        out.add(w[:-3] + "ize")
    elif w.endswith("ize"):
        out.add(w[:-3] + "ise")
    if w.endswith("yse"):
        out.add(w[:-3] + "yze")
    elif w.endswith("yze"):
        out.add(w[:-3] + "yse")
    if w.endswith("re") and len(w) > 4:
        out.add(w[:-2] + "er")
    elif w.endswith("er") and len(w) > 4:
        out.add(w[:-2] + "re")
    return out


def lookup_sentence(w_lower, sent_dict):
    """精确匹配 -> 英美归一化匹配。返回例句或 None。"""
    if w_lower in sent_dict:
        return sent_dict[w_lower]
    for v in spell_variants(w_lower):
        if v != w_lower and v in sent_dict:
            return sent_dict[v]
    return None


def wordnet_sentence(w_lower):
    """WordNet 兜底: 取该词第一条英文例句。"""
    if not HAVE_WN:
        return None
    for v in spell_variants(w_lower):
        for syn in wn.synsets(v):
            for ex in syn.examples():
                if ex and ex.strip():
                    return ex.strip()
    return None


# ---------- js 读写 (与 enrich_words.py 相同格式) ----------
def parse_book(path):
    text = open(path, encoding="utf-8").read()
    m = re.search(r"App\.words\.registerBook\(\{\s*id:\s*(\"[^\"]*\"),\s*name:\s*(\"[^\"]*\"),\s*category:\s*(\"[^\"]*\"),\s*desc:\s*(\"[^\"]*\"),\s*words:\s*(\[.*\])\s*\}\);",
                  text, re.S)
    if not m:
        raise ValueError("无法解析 %s" % path)
    meta = {k: json.loads(v) for k, v in zip(["id", "name", "category", "desc"], m.groups())}
    words = json.loads(m.group(5))
    return meta, words


def write_book(path, meta, words):
    lines = []
    lines.append("/* 由 tools/convert_dicts.py 自动生成, tools/enrich_words.py 补充 related/antonyms, tools/add_sentences.py 补充 sentence */")
    lines.append("App.words.registerBook({")
    lines.append("  id: %s," % json.dumps(meta["id"], ensure_ascii=False))
    lines.append("  name: %s," % json.dumps(meta["name"], ensure_ascii=False))
    lines.append("  category: %s," % json.dumps(meta["category"], ensure_ascii=False))
    lines.append("  desc: %s," % json.dumps(meta["desc"], ensure_ascii=False))
    lines.append("  words: [")
    body = []
    for w in words:
        s = json.dumps(w, ensure_ascii=False, indent=2)
        body.append("\n".join("  " + ln for ln in s.splitlines()))
    lines.append(",\n".join(body))
    lines.append("]")
    lines.append("});")
    open(path, "w", encoding="utf-8", newline="\n").write("\n".join(lines) + "\n")


def main():
    sent_dict = load_sentence_dict()
    print("例句字典条目数: %d" % len(sent_dict))
    print("wordnet 可用: %s" % HAVE_WN)

    total = filled = from_json = from_wn = 0
    samples = []
    for fn in BOOKS:
        path = os.path.join(BASE, "js", "books", fn)
        meta, words = parse_book(path)
        for w in words:
            total += 1
            k = w["word"].strip().lower()
            s = lookup_sentence(k, sent_dict)
            if s:
                from_json += 1
            else:
                s = wordnet_sentence(k)
                if s:
                    from_wn += 1
            w["sentence"] = s or ""
            if s:
                filled += 1
                if len(samples) < 5:
                    samples.append((fn, w["word"], s))
        write_book(path, meta, words)

    print("\n===== 统计 =====")
    print("总单词数: %d" % total)
    print("成功补上例句的单词数: %d (json 精确/归一化匹配 %d, WordNet 兜底 %d)" % (filled, from_json, from_wn))
    print("留空: %d" % (total - filled))

    print("\n===== 抽样 5 条 =====")
    for fn, word, s in samples:
        print("* [%s] %s: %s" % (fn, word, s))


if __name__ == "__main__":
    main()