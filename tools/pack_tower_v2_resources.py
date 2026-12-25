"""Pack Tower v2 resources from Downloads/resource into assets/tower/.

Run:
    uv run --python 3.12 --with "rembg[cpu]" --with onnxruntime --with pillow \
        tools/pack_tower_v2_resources.py
"""

from __future__ import annotations

import shutil
from pathlib import Path

from PIL import Image
from rembg import remove

SRC = Path(r"C:\Users\ouyjc\Downloads\resource")
DST = Path(__file__).resolve().parent.parent / "assets" / "tower"

ICON_NAMES = [
    "relic_ring", "relic_bracer", "relic_hourglass", "relic_lens",
    "relic_quill", "relic_ink", "relic_scroll", "relic_eye",
    "relic_badge", "icon_coin", "icon_potion", "icon_shield",
    "relic_sword", "relic_watch", "relic_dice", "relic_crown",
]

# (src, dst, max_edge, quality, method, keep_alpha)
BG_SPECS = [
    ("camp_bg.png", "camp_bg.webp", 1200, 76, 6, False),
    ("lobby_bg.png", "lobby_bg.webp", 1200, 76, 6, False),
]
PORTRAIT_SPECS = [
    ("merchant.png", "merchant.webp", 480, 82, 6, True),
    ("chest.png", "chest.webp", 480, 82, 6, True),
]
VFX_SPECS = [
    ("vfx_slash.png", "vfx_slash.webp", 512, 82, 6, False),
    ("vfx_parry.png", "vfx_parry.webp", 512, 82, 6, False),
    ("vfx_thunder.png", "vfx_thunder.webp", 512, 82, 6, False),
    ("vfx_claw.png", "vfx_claw.webp", 512, 82, 6, False),
]


def fit_max_edge(img: Image.Image, max_edge: int) -> Image.Image:
    w, h = img.size
    scale = max_edge / max(w, h)
    if scale >= 1.0:
        return img
    return img.resize((max(1, round(w * scale)), max(1, round(h * scale))), Image.LANCZOS)


def crop_transparent(img: Image.Image, pad: int) -> Image.Image:
    """Crop to the alpha bounding box, then add `pad` px of transparent margin."""
    bbox = img.getbbox()  # uses alpha channel for RGBA
    if bbox is None:
        return img
    left, top, right, bottom = bbox
    w, h = img.size
    left = max(0, left - pad)
    top = max(0, top - pad)
    right = min(w, right + pad)
    bottom = min(h, bottom + pad)
    return img.crop((left, top, right, bottom))


def pack_icons() -> int:
    sheet = Image.open(SRC / "rpg-aword.png").convert("RGBA")
    w, h = sheet.size
    cw, ch = w // 4, h // 4
    out_dir = DST / "icons"
    out_dir.mkdir(parents=True, exist_ok=True)
    count = 0
    for row in range(4):
        for col in range(4):
            name = ICON_NAMES[row * 4 + col]
            tile = sheet.crop((col * cw, row * ch, (col + 1) * cw, (row + 1) * ch))
            tile = remove(tile)
            tile = crop_transparent(tile, pad=4)
            tile = fit_max_edge(tile, 128)
            canvas = Image.new("RGBA", (128, 128), (0, 0, 0, 0))
            canvas.paste(tile, ((128 - tile.width) // 2, (128 - tile.height) // 2), tile)
            canvas.save(out_dir / f"{name}.webp", "WEBP", quality=85)
            count += 1
    return count


def pack_simple(specs, subdir: str = "") -> int:
    out_dir = DST / subdir if subdir else DST
    out_dir.mkdir(parents=True, exist_ok=True)
    for src_name, dst_name, max_edge, quality, method, keep_alpha in specs:
        img = Image.open(SRC / src_name)
        if keep_alpha:
            img = remove(img.convert("RGBA"))
            img = crop_transparent(img, pad=8)
        else:
            img = img.convert("RGB")
        img = fit_max_edge(img, max_edge)
        img.save(out_dir / dst_name, "WEBP", quality=quality, method=method)
    return len(specs)


def copy_audio() -> int:
    out_dir = DST / "audio"
    out_dir.mkdir(parents=True, exist_ok=True)
    files = sorted(SRC.glob("*.mp3"))
    for f in files:
        shutil.copy2(f, out_dir / f.name)
    return len(files)


def main() -> None:
    icons = pack_icons()
    bgs = pack_simple(BG_SPECS)
    portraits = pack_simple(PORTRAIT_SPECS)
    vfx = pack_simple(VFX_SPECS, subdir="vfx")
    audio = copy_audio()

    src_total = sum(f.stat().st_size for f in SRC.iterdir() if f.is_file())
    dst_total = sum(f.stat().st_size for f in DST.rglob("*") if f.is_file())

    print(f"icons={icons} backgrounds={bgs} portraits={portraits} vfx={vfx} audio={audio}")
    print(f"source bytes={src_total} ({src_total / 1024 / 1024:.2f} MiB)")
    print(f"output bytes={dst_total} ({dst_total / 1024 / 1024:.2f} MiB)")
    print(f"saved {src_total - dst_total} bytes ({(1 - dst_total / src_total) * 100:.1f}%)")


if __name__ == "__main__":
    main()