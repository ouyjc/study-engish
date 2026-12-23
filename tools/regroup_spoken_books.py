# -*- coding: utf-8 -*-
"""把 basic/life/tech/hard 四本旧词书按 ECDICT 频率元数据重组为 5 本口语词书。"""
import csv, json, os, re, shutil, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BOOKS_DIR = os.path.join(ROOT, "js", "books")
BACKUP_DIR = os.path.join(ROOT, "tools", "backup_books")
ECDICT = os.path.join(ROOT, "raw_dicts", "ecdict.csv")

OLD_BOOKS = ["basic", "life", "tech", "hard"]

NEW_BOOKS = [
    ("core", "核心高频", "基础", "最高频核心口语词 (COLLINS 5 星或词频前 1000)"),
    ("daily", "日常交流", "日常", "日常交流高频词 (COLLINS 4 星 / 牛津 / 词频 1001-2800)"),
    ("scene", "高频生活场景词", "生活", "生活场景高频词"),
    ("advanced_spoken", "进阶口语表达", "进阶", "进阶口语表达 (COLLINS 3 星 / CET4 / 词频 2801-5500)"),
    ("reading", "拓展与书面词", "拓展", "拓展与书面词"),
]

FIELD_ORDER = ["word", "phonetic", "meaning", "sentence", "sentenceCn", "related", "antonyms"]


def load_book(path):
    with open(path, "r", encoding="utf-8") as f:
        text = f.read()
    m = re.search(r"words:\s*(\[.*\])\s*\n\}\)\s*;?\s*$", text, re.S)
    if not m:
        raise SystemExit("无法解析 %s" % path)
    return {"words": json.loads(m.group(1))}


def completeness(entry):
    score = 0
    for k in ("phonetic", "meaning", "sentence", "sentenceCn"):
        if entry.get(k):
            score += 1
    if entry.get("related"):
        score += 1
    if entry.get("antonyms"):
        score += 1
    return score


def norm_variants(word):
    """英美拼写归一化候选: our<->or, ise<->ize, yse<->yze, re<->er"""
    out = []
    if word.endswith("our"):
        out.append(word[:-3] + "or")
    elif word.endswith("or") and len(word) > 3:
        out.append(word[:-2] + "our")
    if word.endswith("ise"):
        out.append(word[:-3] + "ize")
    elif word.endswith("ize"):
        out.append(word[:-3] + "ise")
    if word.endswith("yse"):
        out.append(word[:-3] + "yze")
    elif word.endswith("yze"):
        out.append(word[:-3] + "yse")
    if word.endswith("re") and len(word) > 3:
        out.append(word[:-2] + "er")
    elif word.endswith("er") and len(word) > 3:
        out.append(word[:-2] + "re")
    return out


def to_int(v):
    try:
        n = int(v)
        return n if n > 0 else 0
    except (TypeError, ValueError):
        return 0


def main():
    # 1. 备份（仅当 js/books/ 中还有旧书时；否则沿用已有备份）
    os.makedirs(BACKUP_DIR, exist_ok=True)
    for b in OLD_BOOKS:
        src = os.path.join(BOOKS_DIR, b + ".js")
        if os.path.exists(src):
            shutil.copy2(src, os.path.join(BACKUP_DIR, b + ".js"))
    print("备份完成 -> tools/backup_books/")

    # 2. 读取旧词条, 按小写拼写去重
    entries = {}   # lower word -> entry dict
    life_origin = set()
    total_before = 0
    for b in OLD_BOOKS:
        src = os.path.join(BOOKS_DIR, b + ".js")
        if not os.path.exists(src):
            src = os.path.join(BACKUP_DIR, b + ".js")  # 旧书已移除时从备份读取
        book = load_book(src)
        for w in book.get("words", []):
            total_before += 1
            key = w["word"].strip().lower()
            if not key:
                continue
            if b == "life":
                life_origin.add(key)
            if key not in entries or completeness(w) > completeness(entries[key]):
                entries[key] = w
    print("重排前总词条(含重复): %d, 去重后: %d" % (total_before, len(entries)))

    # 3. 流式读取 ECDICT
    meta = {}
    if not os.path.exists(ECDICT):
        raise SystemExit("缺少 raw_dicts/ecdict.csv")
    with open(ECDICT, "r", encoding="utf-8", newline="") as f:
        reader = csv.DictReader(f)
        for row in reader:
            w = (row.get("word") or "").strip().lower()
            if not w:
                continue
            meta[w] = {
                "frq": to_int(row.get("frq")),
                "bnc": to_int(row.get("bnc")),
                "collins": to_int(row.get("collins")),
                "oxford": to_int(row.get("oxford")),
                "tag": row.get("tag") or "",
            }
    print("ECDICT 词条数: %d" % len(meta))

    def lookup(word):
        lw = word.lower()
        if lw in meta:
            return meta[lw]
        for v in norm_variants(lw):
            if v in meta:
                return meta[v]
        return None

    # 4. 归类
    groups = {bid: [] for bid, _, _, _ in NEW_BOOKS}
    unmatched = []
    for key, entry in entries.items():
        m = lookup(entry["word"])
        if m is None:
            unmatched.append(entry["word"])
            m = {"frq": 0, "bnc": 0, "collins": 0, "oxford": 0, "tag": ""}
        frq, bnc, col, oxf, tag = m["frq"], m["bnc"], m["collins"], m["oxford"], m["tag"]
        if col == 5 or (1 <= frq <= 1000):
            bid = "core"
        elif col == 4 or oxf == 1 or (1001 <= frq <= 2800):
            bid = "daily"
        elif key in life_origin and (col >= 2 or (1 <= frq <= 8000) or (1 <= bnc <= 8000)):
            bid = "scene"
        elif col == 3 or (2801 <= frq <= 5500) or ("cet4" in tag.lower()):
            bid = "advanced_spoken"
        else:
            bid = "reading"
        groups[bid].append((entry, m))

    # 5. 排序 + 写回
    def sort_key(item):
        entry, m = item
        return (m["frq"] or 10**9, m["bnc"] or 10**9, entry["word"].lower())

    total_after = 0
    for bid, name, cat, desc in NEW_BOOKS:
        items = sorted(groups[bid], key=sort_key)
        total_after += len(items)
        words = []
        for entry, _ in items:
            e = {k: entry.get(k, "" if k in ("sentence", "sentenceCn", "phonetic", "meaning") else [])
                 for k in FIELD_ORDER}
            words.append(e)
        body = json.dumps(words, ensure_ascii=False, indent=2)
        body = re.sub(r"^", "  ", body, flags=re.M)
        content = (
            "/* 由 tools/regroup_spoken_books.py 自动生成 (基于 ECDICT 频率重组) */\n"
            "App.words.registerBook({\n"
            '  id: "%s",\n' % bid +
            '  name: "%s",\n' % name +
            '  category: "%s",\n' % cat +
            '  desc: "%s",\n' % desc +
            "  words: " + body + "\n});\n"
        )
        with open(os.path.join(BOOKS_DIR, bid + ".js"), "w", encoding="utf-8") as f:
            f.write(content)
        print("写入 js/books/%s.js: %d 词" % (bid, len(items)))

    if total_after != len(entries):
        raise SystemExit("词数不一致! before=%d after=%d" % (len(entries), total_after))

    # 6. 移除旧书（若仍在 js/books/ 中）
    removed = [b for b in OLD_BOOKS if os.path.exists(os.path.join(BOOKS_DIR, b + ".js"))]
    for b in removed:
        os.remove(os.path.join(BOOKS_DIR, b + ".js"))
    print("已移除旧词书: " + (", ".join(removed) if removed else "(无)"))

    # 7. 验收摘要
    print("\n===== 验收摘要 =====")
    print("重排前总词条(去重后): %d, 重排后总词条: %d" % (len(entries), total_after))
    for bid, name, _, _ in NEW_BOOKS:
        print("  %s(%s): %d 词" % (name, bid, len(groups[bid])))
    for bid, name in [("core", "核心高频"), ("daily", "日常交流")]:
        top15 = [e["word"] for e, _ in sorted(groups[bid], key=sort_key)[:15]]
        print("%s 前15: %s" % (name, ", ".join(top15)))
    print("未匹配 ECDICT 元数据的词条: %d 个, 抽样: %s" % (len(unmatched), ", ".join(unmatched[:5])))
    for w in ["our", "man", "actually", "receipt", "afford"]:
        lw = w.lower()
        if lw in entries:
            where = None
            for bid, name, _, _ in NEW_BOOKS:
                if any(e["word"].lower() == lw for e, _ in groups[bid]):
                    where = "%s(%s)" % (name, bid)
                    break
            print("  %s -> %s" % (w, where or "?"))
        else:
            print("  %s -> 不在词库中" % w)


if __name__ == "__main__":
    main()