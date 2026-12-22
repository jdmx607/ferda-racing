"""Build src/assets/ferda-login-bg.jpg (login background + loading screen) from design/login-logo-source.jpg.

    pip install pillow
    python scripts/make-login-logo.py

The art is neon on pure black. The app blends it with `mix-blend-mode: screen` /
`background-blend-mode: screen`, which makes the black vanish into the page background,
so we only need a right-sized JPEG (no transparency).
"""
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
src = Image.open(ROOT / "design" / "login-logo-source.jpg").convert("RGB")
# Crop the empty margins around the art (it sits at x 166-1935, y 412-1641 of 2048), and flatten
# near-black noise to true black so the screen blend leaves no grey haze.
src = src.crop((80, 330, 1968, 1720))
src = src.point(lambda v: 0 if v < 14 else v)
out = src.resize((1100, round(1100 * src.height / src.width)), Image.LANCZOS)
dest = ROOT / "src" / "assets" / "ferda-login-bg.jpg"
out.save(dest, quality=86, optimize=True, progressive=True)
print("wrote", dest, out.size, dest.stat().st_size // 1024, "KB")
