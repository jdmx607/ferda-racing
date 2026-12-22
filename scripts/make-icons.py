"""Regenerate every app icon from design/app-icon-source.jpg (neon art on a black backdrop).

    pip install pillow
    python scripts/make-icons.py

The backdrop is black, so we key it out by brightness (soft ramp, colours un-premultiplied so
glow edges have no dark halo). Then:
  - EVERY icon is opaque black. Transparent icons show up on a WHITE tile on many Android
    launchers (adaptive icons fill transparency with white), and the look we want is black.
  - 'any' icons:      logo ~88% of the tile
  - 'maskable' icons: every visible pixel within 46% of the centre (Android masks to a circle)
  - apple-touch-icon: logo ~86% of the tile
  - favicons:         logo fills the tile
Bump CACHE_NAME in public/sw.js afterwards.
"""
from pathlib import Path
from PIL import Image, ImageChops

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "design" / "app-icon-source.jpg"
ICONS = ROOT / "public" / "icons"
LO, HI = 18, 70          # max-channel range that fades from transparent to opaque

src = Image.open(SRC).convert("RGB")
r, g, b = src.split()
bright = ImageChops.lighter(ImageChops.lighter(r, g), b)
alpha = bright.point(lambda v: 0 if v <= LO else 255 if v >= HI else round((v - LO) * 255 / (HI - LO)))

# Logo bounds, ignoring stray JPEG noise: look at a coarse grid where >=40% of a cell is lit.
coarse = alpha.point(lambda v: 255 if v > 128 else 0).resize((256, 256), Image.BOX).point(lambda v: 255 if v > 100 else 0)
cb = coarse.getbbox()
k = src.width / 256
bbox = (round(cb[0] * k), round(cb[1] * k), round(cb[2] * k), round(cb[3] * k))
pad = round(src.width * 0.02)
# clear noise outside the logo, then trim bounds to the real pixels inside the window
clear = Image.new("L", src.size, 0)
clear.paste(255, (bbox[0] - pad, bbox[1] - pad, bbox[2] + pad, bbox[3] + pad))
alpha = ImageChops.multiply(alpha, clear)
bbox = alpha.point(lambda v: 255 if v > 64 else 0).getbbox()

logo = Image.new("RGBA", src.size)
sp, ap, lp = src.load(), alpha.load(), logo.load()
for y in range(bbox[1], bbox[3]):
    for x in range(bbox[0], bbox[2]):
        a = ap[x, y]
        if a == 0:
            continue
        p = sp[x, y]
        f = a / 255
        lp[x, y] = tuple(min(255, round(c / f)) for c in p) + (a,)

cx, cy = (bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2
lw = bbox[2] - bbox[0]
solid = alpha.point(lambda v: 255 if v > 64 else 0).resize((512, 512), Image.BILINEAR).point(lambda v: 255 if v > 100 else 0)
kk = src.width / 512
reach = max(
    ((x * kk - cx) ** 2 + (y * kk - cy) ** 2) ** 0.5
    for y in range(512) for x in range(512) if solid.getpixel((x, y))
)


def tile(size, *, width_frac=None, reach_frac=None, opaque=False):
    """Square tile with the logo centred; scale set by logo width or by max radius."""
    side = (lw / width_frac) if width_frac else (reach / reach_frac)
    box = tuple(round(v) for v in (cx - side / 2, cy - side / 2, cx + side / 2, cy + side / 2))
    canvas = Image.new("RGBA", (box[2] - box[0], box[3] - box[1]), (0, 0, 0, 0))
    canvas.paste(logo, (-box[0], -box[1]))
    out = canvas.resize((size, size), Image.LANCZOS)
    if opaque:
        base = Image.new("RGBA", out.size, (0, 0, 0, 255))
        base.alpha_composite(out)
        out = base
    return out


for s in (72, 96, 128, 144, 152, 192, 384, 512):
    tile(s, width_frac=0.88, opaque=True).save(ICONS / f"icon-{s}x{s}.png", optimize=True)
tile(180, width_frac=0.86, opaque=True).save(ICONS / "icon-180x180.png", optimize=True)
for s in (192, 512):
    tile(s, reach_frac=0.46, opaque=True).save(ICONS / f"icon-maskable-{s}x{s}.png", optimize=True)

fav = [tile(s, width_frac=1.0, opaque=True) for s in (16, 32, 48)]
fav[1].save(ROOT / "public" / "favicon.png", optimize=True)
fav[2].save(ROOT / "public" / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])
print("bbox", bbox, "reach", round(reach), "- icons written to", ICONS)
