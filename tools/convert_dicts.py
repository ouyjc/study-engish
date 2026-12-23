# -*- coding: utf-8 -*-
"""
convert_dicts.py：把 raw_dicts/ 下的 qwerty-learner 词库 JSON 合并去重，
转换成 js/words.js 的词书格式，并拆分成 4 本词书输出到 js/books/。

用法：python tools/convert_dicts.py
"""
import json
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW_DIR = os.path.join(ROOT, "raw_dicts")
OUT_DIR = os.path.join(ROOT, "js", "books")

# 各词书数量上限（总量控制在 5000~6000）
CAP_BASIC = 2700
CAP_LIFE = 900
CAP_TECH = 700
CAP_HARD = 1800

LIFE_KEYWORDS = [
    "生活", "日常", "饮食", "食物", "餐", "早餐", "午餐", "晚餐", "饭", "菜",
    "喝", "吃", "厨", "交通", "车", "船", "飞机", "地铁", "火车", "公交",
    "情感", "爱", "喜欢", "讨厌", "高兴", "快乐", "悲伤", "难过", "生气", "害怕",
    "家", "房间", "厨房", "衣服", "鞋", "帽", "颜色", "红", "蓝", "绿",
    "身体", "脸", "手", "眼", "耳", "口", "鼻", "头", "头发", "医", "药", "病", "医院",
    "旅游", "旅行", "假期", "钱", "价格", "便宜", "买", "卖", "商店", "市场",
    "街", "路", "电话", "电影", "音乐", "歌", "玩", "生日", "婚礼", "孩子", "婴儿",
    "睡", "起床", "洗澡", "刷牙", "散步", "跑步", "游泳", "游泳", "运动",
]

TECH_KEYWORDS = [
    "科技", "技术", "工程", "计算机", "电脑", "软件", "硬件", "网络", "互联网",
    "数据", "科学", "实验", "机械", "化学", "物理", "电子", "通信", "程序",
    "代码", "编程", "算法", "数字", "数学", "仪器", "设备", "能源", "电力",
    "激光", "原子", "基因", "生物", "细胞", "分子", "制造", "机器人",
    "卫星", "航天", "航空", "实验室", "理论",
]

# 4000_Essential 词库释义为英文，用英文关键词（按单词边界匹配）
LIFE_KEYWORDS_EN = [
    "food", "drink", "eat", "meal", "breakfast", "lunch", "dinner", "cook",
    "kitchen", "house", "home", "room", "family", "mother", "father", "child",
    "baby", "clothes", "shoe", "color", "body", "face", "hand", "eye",
    "nose", "mouth", "head", "hair", "doctor", "medicine", "illness", "disease",
    "hospital", "travel", "holiday", "money", "price", "buy", "sell", "shop",
    "market", "street", "road", "phone", "film", "movie", "music", "song",
    "birthday", "wedding", "sleep", "bath", "walk", "run", "swim", "sport",
    "love", "like", "hate", "happy", "sad", "angry", "afraid", "fear",
    "bus", "train", "plane", "ship", "boat", "bike", "ticket",
    "restaurant", "coffee", "bread", "milk", "water", "meat", "rice",
    "fruit", "apple", "egg", "cheese", "sugar", "salt",
]

TECH_KEYWORDS_EN = [
    "technolog", "engineer", "computer", "software", "hardware", "network",
    "internet", "data", "scient", "experiment", "mechan", "chemis", "physics",
    "electronic", "communicat", "program", "algorithm", "digit", "mathematic",
    "instrument", "equipment", "energ", "electric", "laser", "atom",
    "biolog", "cell", "molecule", "manufactur", "robot", "satellite", "space", "genet",
    "aviation", "laborator", "theory", "science", "chemical", "physical",
    "comput", "micro", "tele", "engine", "statist",
]
# 注：英文关键词避免过短词（如 car/tea/ear/gene），防止误匹配 carry/team/earn/general


def load_dict(path):
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def to_word(entry):
    """转换成 js/words.js 的单词格式。"""
    phonetic = entry.get("usphone") or entry.get("ukphone") or ""
    if phonetic:
        phonetic = "/" + phonetic + "/"
    trans = entry.get("trans") or []
    meaning = "；".join(t.strip() for t in trans if t and t.strip())
    return {
        "word": entry["name"].strip(),
        "phonetic": phonetic,
        "meaning": meaning,
        "sentence": "",
        "sentenceCn": "",
        "related": [],
    }


def match_keywords(meaning, keywords):
    """中文关键词按子串匹配，英文关键词按单词边界匹配。"""
    for k in keywords:
        if k.isascii():
            if re.search(r"\b" + re.escape(k) + r"\w*", meaning, re.IGNORECASE):
                return True
        elif k in meaning:
            return True
    return False


def write_book(path, book):
    words_json = json.dumps(book["words"], ensure_ascii=False, indent=2)
    header = (
        "/* 由 tools/convert_dicts.py 自动生成，请勿手改 */\n"
        "App.words.registerBook({\n"
        "  id: %s,\n"
        "  name: %s,\n"
        "  category: %s,\n"
        "  desc: %s,\n"
        "  words: %s\n"
        "});\n"
    ) % (
        json.dumps(book["id"], ensure_ascii=False),
        json.dumps(book["name"], ensure_ascii=False),
        json.dumps(book["category"], ensure_ascii=False),
        json.dumps(book["desc"], ensure_ascii=False),
        words_json,
    )
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(header)


def main():
    os.makedirs(OUT_DIR, exist_ok=True)

    # 1. 读取全部词库，按小写拼写去重合并（保留首次出现）
    merged = {}          # lower word -> word obj
    cet4_words = []      # CET4_T.json 的词（按原顺序）
    ielts_words = []     # IELTS_3_T.json 的词（按原顺序）

    for fname in sorted(os.listdir(RAW_DIR)):
        if not fname.endswith(".json"):
            continue
        entries = load_dict(os.path.join(RAW_DIR, fname))
        for e in entries:
            if not e.get("name"):
                continue
            w = to_word(e)
            key = w["word"].lower()
            if key not in merged:
                merged[key] = w
            if fname == "CET4_T.json":
                cet4_words.append(w)
            elif fname == "IELTS_3_T.json":
                ielts_words.append(w)

    print("合并去重后总词数：", len(merged))

    used = set()

    def take(words, cap, predicate=None):
        picked = []
        for w in words:
            if len(picked) >= cap:
                break
            key = w["word"].lower()
            if key in used:
                continue
            if predicate and not predicate(w):
                continue
            picked.append(w)
            used.add(key)
        return picked

    # 2. basic：优先取 CET4_T.json
    basic = take(cet4_words, CAP_BASIC)

    # 3. life：剩余词中按生活/日常关键词筛选
    rest = [w for w in merged.values() if w["word"].lower() not in used]
    life = take(rest, CAP_LIFE, lambda w: match_keywords(w["meaning"], LIFE_KEYWORDS + LIFE_KEYWORDS_EN))

    # 4. tech：剩余词中按科技/学术关键词筛选
    rest = [w for w in merged.values() if w["word"].lower() not in used]
    tech = take(rest, CAP_TECH, lambda w: match_keywords(w["meaning"], TECH_KEYWORDS + TECH_KEYWORDS_EN))

    # 5. hard：剩余来自 IELTS_3_T.json 的高阶词
    rest_ielts = [w for w in ielts_words if w["word"].lower() not in used]
    hard = take(rest_ielts, CAP_HARD)

    books = [
        ("basic.js", {"id": "basic", "name": "基础词", "category": "基础",
                      "desc": "CET4 基础核心词", "words": basic}),
        ("life.js", {"id": "life", "name": "生活词", "category": "生活",
                     "desc": "日常生活/饮食/交通/情感等常用词", "words": life}),
        ("tech.js", {"id": "tech", "name": "技术学术词", "category": "学术",
                     "desc": "科技/工程/计算机/科学等词", "words": tech}),
        ("hard.js", {"id": "hard", "name": "进阶难词", "category": "进阶",
                     "desc": "IELTS 高阶难词", "words": hard}),
    ]

    total = 0
    for fname, book in books:
        write_book(os.path.join(OUT_DIR, fname), book)
        print("%-10s %5d 词" % (fname, len(book["words"])))
        total += len(book["words"])
    print("总计：", total)
    if not (4900 <= total <= 6200):
        print("警告：总量不在 5000~6000 左右，请调整 CAP_* 或关键词后重跑")


if __name__ == "__main__":
    main()