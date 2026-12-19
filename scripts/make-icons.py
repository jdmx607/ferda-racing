"""Regenerate every app icon from design/app-icon-source.jpg.

    pip install pillow
    python scripts/make-icons.py

The source is a dark, near-square logo. We find the logo's bounding box, centre it,
and render: 'any' icons (logo ~86% of the tile), 'maskable' icons (logo inside the
Android safe zone), and the favicon. Bump CACHE_NAME in public/sw.js afterwards.
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "design" / "app-icon-source.jpg"
ICONS = ROOT / "public" / "icons"

src = Image.open(SRC).convert("RGB")
# Logo bounds = everything brighter than the near-black backdrop.
bbox = src.convert("L").point(lambda v: 255 if v > 60 else 0).getbbox()
lx0, ly0, lx1, ly1 = bbox
lw, lh = lx1 - lx0, ly1 - ly0
cx, cy = (lx0 + lx1) / 2, (ly0 + ly1) / 2


def edge_colour(im):
    """Average colour of the outer ring of an image (the backdrop)."""
    w, h = im.size
    strip = [im.crop((0, 0, w, 8)), im.crop((0, h - 8, w, h)), im.crop((0, 0, 8, h)), im.crop((w - 8, 0, w, h))]
    px = [p for s in strip for p in s.resize((16, 16)).getdata()]
    return tuple(sum(c[i] for c in px) // len(px) for i in range(3))


def tile(size, logo_frac):
    """Square tile of `size` px with the logo `logo_frac` of the width, centred."""
    side = lw / logo_frac                      # source pixels covered by the tile
    box = (cx - side / 2, cy - side / 2, cx + side / 2, cy + side / 2)
    if box[0] >= 0 and box[1] >= 0 and box[2] <= src.width and box[3] <= src.height:
        crop = src.crop(tuple(round(v) for v in box))
    else:
        # Tile is bigger than the source: feather the source onto a flat backdrop.
        crop = Image.new("RGB", (round(side), round(side)), edge_colour(src))
        mask = Image.new("L", src.size, 0)
        ImageDraw.Draw(mask).rectangle((60, 60, src.width - 60, src.height - 60), fill=255)
        mask = mask.filter(ImageFilter.GaussianBlur(40))
        crop.paste(src, (round(side / 2 - cx), round(side / 2 - cy)), mask)
    return crop.resize((size, size), Image.LANCZOS)


# Android's mask is a circle of radius 40% of the tile; keep the logo's corners inside it.
ANY_FRAC = 0.86
MASK_FRAC = 0.58

for s in (72, 96, 128, 144, 152, 180, 192, 384, 512):
    tile(s, ANY_FRAC).save(ICONS / f"icon-{s}x{s}.png", optimize=True)
for s in (192, 512):
    tile(s, MASK_FRAC).save(ICONS / f"icon-maskable-{s}x{s}.png", optimize=True)

fav = [tile(s, 0.96) for s in (16, 32, 48)]
fav[1].save(ROOT / "public" / "favicon.png", optimize=True)
fav[2].save(ROOT / "public" / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])
print("logo bbox", bbox, "- icons written to", ICONS)
