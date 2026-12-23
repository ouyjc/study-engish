# -*- coding: utf-8 -*-
"""
为 js/books/ 下的 4 本词书自动补充「同根拓展词 related」和「反义词 antonyms」。

用法: python tools/enrich_words.py

逻辑:
1. 解析 4 个 js 文件中的 words 数组, 建立 总查询字典 (小写词 -> {word, phonetic, meaning})。
2. related 采用双重机制:
   - 机制 A (词干/前后缀形态匹配, 优先): 在词库内部按常见前后缀提取词干,
     或满足「较短词(长度>=4)是较长词的前缀且剩余部分是常见词缀」, 直接互相关联。
   - 机制 B (WordNet 补充 + 英美拼写归一化): 查 WordNet 时兼容 our<->or、ise<->ize、
     re<->er、ll<->l 互转, 且只保留与原词共享至少前 3 个字母(或去前缀后共享词根)的词。
   每词 related 最多 5 个, 按拼写相似度排序。
3. antonyms: wordnet 反义词, 同样做英美拼写归一化, 每词最多 3 个。
4. 写回时保持 App.words.registerBook(...) 原格式, 无匹配的词留空数组。
"""
import difflib
import json
import os
import re
import sys

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BOOKS = ["basic.js", "life.js", "tech.js", "hard.js"]

MAX_RELATED = 5
MAX_ANTONYMS = 3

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

# ---------- 前后缀规则 ----------
PREFIXES = ["un", "in", "im", "ir", "il", "dis", "non", "mis", "re", "over", "under"]
SUFFIXES = ["less", "ful", "ness", "tion", "sion", "ment", "able", "ible", "ite",
            "ing", "ed", "er", "or", "ly", "ance", "ence", "ity", "ive", "al",
            "ous", "ish", "ate", "ize", "ise", "ify"]
# 前缀规则中允许的「剩余部分」常见词缀
AFFIXES = set(SUFFIXES) | {"s", "es", "est", "ing", "hood", "dom", "ship"}


def stems_of(w):
    """提取词的所有词干: 去前缀、去后缀、先去前缀再去后缀。"""
    out = set()
    lw = w.lower()
    for p in PREFIXES:
        if lw.startswith(p) and len(lw) > len(p) + 2:
            out.add(lw[len(p):])
    for s in SUFFIXES:
        if lw.endswith(s) and len(lw) > len(s) + 2:
            out.add(lw[:-len(s)])
    for p in PREFIXES:
        if lw.startswith(p) and len(lw) > len(p) + 2:
            rest = lw[len(p):]
            for s in SUFFIXES:
                if rest.endswith(s) and len(rest) > len(s) + 2:
                    out.add(rest[:-len(s)])
    return out


def rule_candidates(w, master):
    """机制 A: 词库内部词干/前后缀形态匹配。返回 (候选词集合)。"""
    out = set()
    lw = w.lower()
    # 1) 共享词干
    for st in stems_of(lw):
        for v in stem_index.get(st, ()):
            if v != lw:
                out.add(v)
    # 2) 较短词(长度>=4)是较长词的前缀, 且剩余部分是常见词缀
    for v in master:
        if v == lw:
            continue
        if len(v) >= 4 and lw.startswith(v):
            if lw[len(v):] in AFFIXES:
                out.add(v)
        elif len(lw) >= 4 and v.startswith(lw):
            if v[len(lw):] in AFFIXES:
                out.add(v)
    return out


def spell_variants(w):
    """英美拼写归一化: our<->or, ise<->ize, re<->er, ll<->l。"""
    out = {w}
    if w.endswith("our"):
        out.add(w[:-3] + "or")
    elif w.endswith("or") and len(w) > 4:
        out.add(w[:-2] + "our")
    if w.endswith("ise"):
        out.add(w[:-3] + "ize")
    elif w.endswith("ize"):
        out.add(w[:-3] + "ise")
    if w.endswith("re") and len(w) > 4:
        out.add(w[:-2] + "er")
    elif w.endswith("er") and len(w) > 4:
        out.add(w[:-2] + "re")
    if "ll" in w:
        out.add(w.replace("ll", "l"))
    if "l" in w:
        out.add(w.replace("l", "ll"))
    return out


def shares_root(a, b):
    """共享至少前 3 个字母, 或去掉常见前缀后共享词根(前 3 字母)。"""
    if a[:3] == b[:3]:
        return True
    ra, rb = a, b
    for p in PREFIXES:
        if ra.startswith(p) and len(ra) > len(p) + 2:
            ra = ra[len(p):]
        if rb.startswith(p) and len(rb) > len(p) + 2:
            rb = rb[len(p):]
    return ra[:3] == rb[:3] and len(ra) >= 3


def wn_related(w):
    """wordnet 同根派生词, 兼容英美拼写。"""
    out = set()
    for v in spell_variants(w.lower()):
        for syn in wn.synsets(v):
            for l in syn.lemmas():
                for d in l.derivationally_related_forms():
                    out.add(d.name().replace("_", " ").lower())
    return out


def wn_antonyms(w):
    """wordnet 反义词, 兼容英美拼写。"""
    out = set()
    for v in spell_variants(w.lower()):
        for syn in wn.synsets(v):
            for l in syn.lemmas():
                for a in l.antonyms():
                    out.add(a.name().replace("_", " ").lower())
    return out


def similarity(a, b):
    """拼写相似度: difflib ratio, 平手时比较公共前缀长度。"""
    r = difflib.SequenceMatcher(None, a, b).ratio()
    cp = 0
    for x, y in zip(a, b):
        if x != y:
            break
        cp += 1
    return (r, cp)


def parse_book(path):
    """从 js 文件中提取 meta 和 words 数组。"""
    text = open(path, encoding="utf-8").read()
    m = re.search(r"App\.words\.registerBook\(\{\s*\"?id\"?:\s*(\"[^\"]*\"),\s*\"?name\"?:\s*(\"[^\"]*\"),\s*\"?category\"?:\s*(\"[^\"]*\"),\s*\"?desc\"?:\s*(\"[^\"]*\"),\s*\"?words\"?:\s*(\[.*\])\s*\}\);",
                  text, re.S)
    if not m:
        raise ValueError("无法解析 %s" % path)
    meta = {k: json.loads(v) for k, v in zip(["id", "name", "category", "desc"], m.groups())}
    words = json.loads(m.group(5))
    return meta, words


def write_book(path, meta, words):
    lines = []
    lines.append("/* 由 tools/convert_dicts.py 自动生成, tools/enrich_words.py 补充 related/antonyms */")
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


stem_index = {}  # 词干 -> 词集合, 在 main 中构建


def main():
    # 1. 读取全部词书, 建总查询字典
    books = {}
    master = {}
    for fn in BOOKS:
        path = os.path.join(BASE, "js", "books", fn)
        meta, words = parse_book(path)
        books[fn] = (meta, words)
        for w in words:
            k = w["word"].strip().lower()
            if k and k not in master:
                master[k] = {"word": w["word"], "phonetic": w.get("phonetic", ""), "meaning": w.get("meaning", "")}
    print("总词典单词数: %d (来自 %d 本词书)" % (len(master), len(BOOKS)))
    print("wordnet 可用: %s" % HAVE_WN)

    # 2. 构建词干索引 (机制 A)
    global stem_index
    stem_index = {}
    for k in master:
        for st in stems_of(k):
            stem_index.setdefault(st, set()).add(k)
    print("词干索引条目数: %d" % len(stem_index))

    def pick(cands, self_key, rule_set=None):
        """过滤 + 排序: 机制 A 优先, 其后按拼写相似度降序。"""
        seen, out = set(), []
        for c in cands:
            if c == self_key or c in seen or c not in master:
                continue
            seen.add(c)
            out.append(c)
        if rule_set is not None:
            out.sort(key=lambda c: (0 if c in rule_set else 1,
                                    tuple(-x for x in similarity(self_key, c)), c))
        else:
            out.sort(key=lambda c: tuple(-x for x in similarity(self_key, c)), )
        return [master[c] for c in out]

    n_rel = n_anti = 0
    for fn in BOOKS:
        meta, words = books[fn]
        for w in words:
            k = w["word"].strip().lower()
            # 机制 A: 词库内部形态匹配 (优先)
            rule_cands = rule_candidates(k, master)
            # 机制 B: WordNet + 英美拼写归一化, 过滤拼写无关词
            wn_cands = set()
            if HAVE_WN:
                for c in wn_related(k):
                    if shares_root(k, c):
                        wn_cands.add(c)
            related = pick(rule_cands | wn_cands, k, rule_set=rule_cands)[:MAX_RELATED]
            # 反义词: 同样做英美拼写归一化
            ant = []
            if HAVE_WN:
                ant_cands = list(wn_antonyms(k))
                ant = pick(ant_cands, k)[:MAX_ANTONYMS]
            w["related"] = related
            w["antonyms"] = ant
            if related:
                n_rel += 1
            if ant:
                n_anti += 1
        write_book(os.path.join(BASE, "js", "books", fn), meta, words)

    print("\n===== 统计 =====")
    print("匹配到同根拓展词 related 的单词数: %d" % n_rel)
    print("匹配到反义词 antonyms 的单词数: %d" % n_anti)

    # 3. 验收: 打印 favour / likely / happy 的最新结果
    print("\n===== 验收: favour / likely / happy =====")
    for target in ["favour", "likely", "happy"]:
        info = master.get(target)
        if not info:
            print("* %s: 不在总词典中!" % target)
            continue
        # 重新计算该词的 related/antonyms 以便展示
        k = target
        rule_cands = rule_candidates(k, master)
        wn_cands = set()
        if HAVE_WN:
            for c in wn_related(k):
                if shares_root(k, c):
                    wn_cands.add(c)
        rel = pick(rule_cands | wn_cands, k, rule_set=rule_cands)[:MAX_RELATED]
        ant = []
        if HAVE_WN:
            ant = pick(list(wn_antonyms(k)), k)[:MAX_ANTONYMS]
        print("* %s" % info["word"])
        print("  related : %s" % (", ".join(r["word"] for r in rel) or "-"))
        print("  antonyms: %s" % (", ".join(a["word"] for a in ant) or "-"))


if __name__ == "__main__":
    main()