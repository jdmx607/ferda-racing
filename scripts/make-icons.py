"""Regenerate every app icon from design/app-icon-source.jpg.

    pip install pillow
    python scripts/make-icons.py

The source is a dark, near-square logo on a near-black backdrop. We key the backdrop out
to transparency (only the dark area connected to the image border, so dark parts *inside*
the shield stay solid; neon glow fades softly), then scale the logo so it fills the tile:
  - 'any' icons:      transparent, logo ~94% of the tile
  - 'maskable' icons: transparent, every visible pixel within 43% of the centre
                      (Android masks to a circle; its launcher paints the backdrop)
  - apple-touch-icon: opaque on the app's asphalt colour (iOS fills transparency with black)
Bump CACHE_NAME in public/sw.js afterwards.
"""
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "design" / "app-icon-source.jpg"
ICONS = ROOT / "public" / "icons"
ASPHALT = (15, 17, 21)
BG = (16, 19, 24)                 # sampled backdrop colour of the source
LO, HI, FLOOD = 34, 110, 110      # brightness ramp for soft key / flood threshold

src = Image.open(SRC).convert("RGB")
r, g, b = src.split()
bright = ImageChops.lighter(ImageChops.lighter(r, g), b)

# Backdrop = dark pixels connected to the border (flood fill), grown a few px.
dark = bright.point(lambda v: 255 if v < FLOOD else 0)
for seed in ((0, 0), (src.width - 1, 0), (0, src.height - 1), (src.width - 1, src.height - 1)):
    if dark.getpixel(seed) == 255:
        ImageDraw.floodfill(dark, seed, 128)
outside = dark.point(lambda v: 255 if v == 128 else 0).filter(ImageFilter.MaxFilter(5))

# alpha: ramp on brightness inside the backdrop region, fully opaque elsewhere
ramp = bright.point(lambda v: 0 if v <= LO else 255 if v >= HI else round((v - LO) * 255 / (HI - LO)))
alpha = ImageChops.lighter(ramp, ImageChops.invert(outside))

# un-premultiply colour against the backdrop so glow has no dark halo
logo = Image.new("RGBA", src.size)
sp, ap, lp = src.load(), alpha.load(), logo.load()
for y in range(src.height):
    for x in range(src.width):
        a = ap[x, y]
        if a == 0:
            continue
        if a == 255:
            lp[x, y] = sp[x, y] + (255,)
            continue
        f = a / 255
        p = sp[x, y]
        lp[x, y] = tuple(min(255, max(0, round((p[i] - BG[i] * (1 - f)) / f))) for i in range(3)) + (a,)

# Centre on the visible logo and measure how far it reaches from the centre.
bbox = alpha.point(lambda v: 255 if v > 64 else 0).getbbox()
cx, cy = (bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2
small = alpha.point(lambda v: 255 if v > 64 else 0).resize((512, 512), Image.BILINEAR).point(lambda v: 255 if v > 100 else 0)
k = src.width / 512
reach = max(
    ((x * k - cx) ** 2 + (y * k - cy) ** 2) ** 0.5
    for y in range(512) for x in range(512) if small.getpixel((x, y))
)
lw = bbox[2] - bbox[0]


def tile(size, *, width_frac=None, reach_frac=None, opaque=False):
    """Square tile with the logo centred; scale set by width or by max radius."""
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
