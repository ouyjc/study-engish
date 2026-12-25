"""Batch remove black backgrounds from 18 tower monsters and save as transparent WebP."""

import os
import sys
from PIL import Image
from rembg import remove

# ── paths ──────────────────────────────────────────────────────────────
DL = r"C:\Users\ouyjc\Downloads"
OUT = os.path.join(os.path.dirname(__file__), "..", "assets", "tower")
os.makedirs(OUT, exist_ok=True)

# ── monster sprites (longest edge 480 px, keep alpha, quality 82) ─────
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

def trim_transparent(img, pad=10):
    """Crop transparent borders, leaving *pad* pixels of padding."""
    bbox = img.getbbox()
    if not bbox:
        return img
    l, t, r, b = bbox
    l = max(0, l - pad)
    t = max(0, t - pad)
    r = min(img.width, r + pad)
    b = min(img.height, b + pad)
    return img.crop((l, t, r, b))

def main():
    total_after = 0
    count = 0

    for rel, out_name in MONSTERS:
        src = os.path.join(DL, rel)
        dst = os.path.join(OUT, out_name)
        
        print(f"  [cutout] {rel} ...", end=" ", flush=True)
        
        # 1. Open and remove background
        img = Image.open(src)
        img = remove(img)
        
        # 2. Trim transparent borders
        img = trim_transparent(img, pad=10)
        
        # 3. Scale to max edge 480 px
        w, h = img.size
        scale = min(1, 480 / max(w, h))
        if scale < 1:
            img = img.resize((int(w * scale), int(h * scale)), Image.LANCZOS)
            
        # 4. Save as WebP
        img.save(dst, "WEBP", quality=82, method=6)
        
        size = os.path.getsize(dst)
        total_after += size
        count += 1
        print(f"OK ({size//1024}KB)")

    print(f"\nDone: {count} files processed.")
    print(f"Total size: {total_after/1024/1024:.2f} MB")

if __name__ == "__main__":
    main()