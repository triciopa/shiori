#!/usr/bin/env python3
"""Generate the app icons (public/favicon.svg and public/icons/*.png).

Not part of the build: the PNGs are committed. Re-run only to change the design.
Needs fontTools, the Noto Serif CJK JP font and rsvg-convert.
    python3 scripts/make-icons.py
"""
import subprocess
from pathlib import Path

from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.ttLib import TTCollection

FONT = '/usr/share/fonts/opentype/noto/NotoSerifCJK-SemiBold.ttc'
CHAR = '栞'
PAPER = '#F5F0E6'
INK = '#1F1B16'
VERM = '#C2412D'

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'public'

font = TTCollection(FONT).fonts[0]  # index 0 = JP
glyph_set = font.getGlyphSet()
glyph_name = font.getBestCmap()[ord(CHAR)]
bp = BoundsPen(glyph_set)
glyph_set[glyph_name].draw(bp)
x0, y0, x1, y1 = bp.bounds
pen = SVGPathPen(glyph_set)
glyph_set[glyph_name].draw(pen)
PATH = pen.getCommands()


def glyph(cx: float, cy: float, height: float) -> str:
    """The glyph as an SVG path, centred on (cx, cy) with the given ink height."""
    s = height / (y1 - y0)
    tx = cx - (x0 + x1) / 2 * s
    ty = cy + (y0 + y1) / 2 * s  # y is flipped
    return f'<path fill="{INK}" transform="translate({tx:.2f} {ty:.2f}) scale({s:.5f} {-s:.5f})" d="{PATH}"/>'


def ribbon(x: float, w: float, top: float, bottom: float, notch: float) -> str:
    pts = [(x, top), (x + w, top), (x + w, bottom), (x + w / 2, bottom - notch), (x, bottom)]
    d = 'M' + ' L'.join(f'{px:.1f} {py:.1f}' for px, py in pts) + ' Z'
    return f'<path fill="{VERM}" d="{d}"/>'


def svg(size: int, body: str, radius: float = 0) -> str:
    bg = (
        f'<rect width="{size}" height="{size}" rx="{radius}" fill="{PAPER}"/>'
        if radius
        else f'<rect width="{size}" height="{size}" fill="{PAPER}"/>'
    )
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size} {size}" width="{size}" height="{size}">{bg}{body}</svg>'


# 512 design, full bleed (Apple adds its own rounded mask).
full = svg(512, ribbon(388, 46, -1, 200, 24) + glyph(236, 270, 286))
# Rounded square with transparent corners for "any" icons and the favicon.
rounded = svg(512, ribbon(388, 46, -1, 200, 24) + glyph(236, 270, 286), radius=112)
# Maskable: the glyph stays inside the central safe circle (radius 40%).
maskable = svg(512, ribbon(370, 40, -1, 236, 22) + glyph(240, 264, 226))

(OUT / 'icons').mkdir(parents=True, exist_ok=True)
(OUT / 'favicon.svg').write_text(rounded, encoding='utf-8')
tmp = ROOT / 'scripts' / '.icons-tmp'
tmp.mkdir(exist_ok=True)
for name, src in {'full': full, 'rounded': rounded, 'maskable': maskable}.items():
    (tmp / f'{name}.svg').write_text(src, encoding='utf-8')


def render(src: str, size: int, dest: str) -> None:
    subprocess.run(
        ['rsvg-convert', '-w', str(size), '-h', str(size), '-o', str(OUT / 'icons' / dest), str(tmp / f'{src}.svg')],
        check=True,
    )


render('rounded', 192, 'icon-192.png')
render('rounded', 512, 'icon-512.png')
render('maskable', 512, 'icon-maskable-512.png')
render('full', 180, 'apple-touch-icon.png')
for f in tmp.iterdir():
    f.unlink()
tmp.rmdir()
print('icons written to', OUT / 'icons')
