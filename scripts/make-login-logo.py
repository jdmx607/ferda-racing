"""Build src/assets/ferda-logo.png (login / loading screen) from design/login-logo-source.jpg.

    pip install pillow
    python scripts/make-login-logo.py

Crops to the logo and keys the near-black backdrop out to transparency (colours are
un-premultiplied so there is no dark halo), so it sits cleanly on the app background.
"""
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
src = Image.open(ROOT / "design" / "login-logo-source.jpg").convert("RGB")

x0, y0, x1, y1 = src.convert("L").point(lambda v: 255 if v > 80 else 0).getbbox()
pad = 36
src = src.crop((x0 - pad, y0 - pad, x1 + pad, y1 + pad))
w, h = src.size
BG = (24, 27, 34)            # sampled backdrop
LO, HI = 52, 96              # max-channel range that fades from transparent to opaque

out = Image.new("RGBA", (w, h))
px, po = src.load(), out.load()
for y in range(h):
    for x in range(w):
        r, g, b = px[x, y]
        m = max(r, g, b)
        a = 0.0 if m <= LO else 1.0 if m >= HI else (m - LO) / (HI - LO)
        if a <= 0:
            po[x, y] = (0, 0, 0, 0)
            continue
        c = [min(255, max(0, round((v - bg * (1 - a)) / a))) for v, bg in zip((r, g, b), BG)]
        po[x, y] = (c[0], c[1], c[2], round(a * 255))

out = out.resize((760, round(760 * h / w)), Image.LANCZOS)
dest = ROOT / "src" / "assets" / "ferda-logo.png"
out.save(dest, optimize=True)
print("wrote", dest, out.size)
