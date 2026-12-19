"""Regenerate every app icon from design/app-icon-source.png (logo cut out on transparency).

    pip install pillow
    python scripts/make-icons.py

  - 'any' icons:      transparent, logo ~94% of the tile
  - 'maskable' icons: transparent, every visible pixel within 43% of the centre
                      (Android masks to a circle; the launcher paints the backdrop)
  - apple-touch-icon: opaque on the app's asphalt colour (iOS fills transparency with black)
Bump CACHE_NAME in public/sw.js afterwards.
"""
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "design" / "app-icon-source.png"
ICONS = ROOT / "public" / "icons"
ASPHALT = (15, 17, 21)

logo = Image.open(SRC).convert("RGBA")
# Drop faint stray alpha so it can't skew the bounds.
alpha = logo.getchannel("A").point(lambda v: 0 if v < 24 else v)
logo.putalpha(alpha)

solid = alpha.point(lambda v: 255 if v > 64 else 0)
bbox = solid.getbbox()
cx, cy = (bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2
lw = bbox[2] - bbox[0]
small = solid.resize((512, 512), Image.BILINEAR).point(lambda v: 255 if v > 100 else 0)
k = logo.width / 512
reach = max(
    ((x * k - cx) ** 2 + (y * k - cy) ** 2) ** 0.5
    for y in range(512) for x in range(512) if small.getpixel((x, y))
)


def tile(size, *, width_frac=None, reach_frac=None, opaque=False):
    """Square tile with the logo centred; scale set by logo width or by max radius."""
    side = (lw / width_frac) if width_frac else (reach / reach_frac)
    box = tuple(round(v) for v in (cx - side / 2, cy - side / 2, cx + side / 2, cy + side / 2))
    canvas = Image.new("RGBA", (box[2] - box[0], box[3] - box[1]), (0, 0, 0, 0))
    canvas.paste(logo, (-box[0], -box[1]))
    out = canvas.resize((size, size), Image.LANCZOS)
    if opaque:
        base = Image.new("RGBA", out.size, ASPHALT + (255,))
        base.alpha_composite(out)
        out = base
    return out


for s in (72, 96, 128, 144, 152, 192, 384, 512):
    tile(s, width_frac=0.94).save(ICONS / f"icon-{s}x{s}.png", optimize=True)
tile(180, width_frac=0.86, opaque=True).save(ICONS / "icon-180x180.png", optimize=True)
for s in (192, 512):
    tile(s, reach_frac=0.43).save(ICONS / f"icon-maskable-{s}x{s}.png", optimize=True)

fav = [tile(s, width_frac=1.0) for s in (16, 32, 48)]
fav[1].save(ROOT / "public" / "favicon.png", optimize=True)
fav[2].save(ROOT / "public" / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])
print("bbox", bbox, "reach", round(reach), "- icons written to", ICONS)
