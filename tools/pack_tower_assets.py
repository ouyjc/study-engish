"""Pack tower assets: resize & convert PNGs to WebP for the game."""

import os
from PIL import Image

# ── paths ──────────────────────────────────────────────────────────────
DL = r"C:\Users\ouyjc\Downloads"
OUT = os.path.join(os.path.dirname(__file__), "..", "assets", "tower")
os.makedirs(OUT, exist_ok=True)

# ── monster sprites (longest edge 480 px, keep alpha, quality 80) ─────
MONSTERS = [
    # 第一层
    (r"第一层\幽冥符文渡鸦.png",           "ch1_n1.webp"),
    (r"第一层\幽冥荆棘树灵.png",           "ch1_n2.webp"),
    (r"第一层\紫焰魔音邪典卷轴.png",       "ch1_n3.webp"),
    (r"第一层\紫雾锁链幽魂法师.png",       "ch1_fog.webp"),
    (r"第一层\血影深渊铠骑士.png",         "ch1_nemesis.webp"),
    (r"第一层\Boss-紫焰藏书堡垒魔像.png",  "ch1_boss.webp"),
    # 第二层
    (r"第二层\浮空魔典.png",               "ch2_n1.webp"),
    (r"第二层\幽魂骷髅.png",               "ch2_n2.webp"),
    (r"第二层\书库守墓人.png",             "ch2_n3.webp"),
    (r"第二层\回音无面伶人.png",           "ch2_fog.webp"),
    (r"第二层\死亡骑士.png",               "ch2_nemesis.webp"),
    (r"第二层\Boss-残破石像鬼.png",        "ch2_boss.webp"),
    # 第三层
    (r"第三层\虚空魔眼.png",               "ch3_n1.webp"),
    (r"第三层\暗影圣堂卫士.png",           "ch3_n2.webp"),
    (r"第三层\腐蚀骨兵.png",               "ch3_n3.webp"),
    (r"第三层\虚空耳语者.png",             "ch3_fog.webp"),
    (r"第三层\堕落侍女.png",               "ch3_nemesis.webp"),
    (r"第三层\Boss-词塔巨龙.png",          "ch3_boss.webp"),
]

# ── chapter backgrounds (longest edge 1200 px, RGB, quality 76) ───────
BACKGROUNDS = [
    ("背景\\第一层背景.png", "ch1_bg.webp"),
    ("背景\\第二层背景.png", "ch2_bg.webp"),
    ("背景\\第三层背景.png", "ch3_bg.webp"),
]


def resize_and_save(src, dst, max_edge, quality, rgb=False):
    """Open *src*, scale so longest edge ≤ *max_edge*, save as WebP."""
    img = Image.open(src)
    w, h = img.size
    scale = min(1, max_edge / max(w, h))
    if scale < 1:
        img = img.resize((int(w * scale), int(h * scale)), Image.LANCZOS)
    if rgb:
        img = img.convert("RGB")
    img.save(dst, "WEBP", quality=quality)
    return os.path.getsize(src), os.path.getsize(dst)


def main():
    total_before = 0
    total_after = 0
    count = 0

    # monsters
    for rel, out_name in MONSTERS:
        src = os.path.join(DL, rel)
        dst = os.path.join(OUT, out_name)
        before, after = resize_and_save(src, dst, 480, 80)
        total_before += before
        total_after += after
        count += 1
        print(f"  [monster] {rel} -> {out_name}  {before//1024}KB -> {after//1024}KB")

    # backgrounds
    for rel, out_name in BACKGROUNDS:
        src = os.path.join(DL, rel)
        dst = os.path.join(OUT, out_name)
        before, after = resize_and_save(src, dst, 1200, 76, rgb=True)
        total_before += before
        total_after += after
        count += 1
        print(f"  [bg]      {rel} -> {out_name}  {before//1024}KB -> {after//1024}KB")

    print(f"\nDone: {count} files processed.")
    print(f"Total size: {total_before/1024/1024:.2f} MB -> {total_after/1024/1024:.2f} MB")


if __name__ == "__main__":
    main()