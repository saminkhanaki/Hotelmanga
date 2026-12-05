#!/usr/bin/env python3
"""Redraws the HotelManga brand set as clean vectors (no raster, no AI image).
Run from web/:  python3 scripts/brand/build-brand.py   (needs fonttools+brotli, playwright for PNGs)
Writes web/public/brand/*.svg, favicon.svg/.ico, touch icons, og image, site.webmanifest."""
import io, json, pathlib, subprocess, sys
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from mark import mark_body, OUTLINE

WEB = pathlib.Path(__file__).resolve().parents[2]
PUB = WEB / 'public'; (PUB / 'brand').mkdir(parents=True, exist_ok=True)
FONT = WEB / 'node_modules/@fontsource/montserrat/files/montserrat-latin-700-normal.woff2'
PINK, NAVY, DEEP, ROSE = '#ff3d9a', '#1D3557', '#0d0b1e', '#e0245e'

font = TTFont(str(FONT)); gs = font.getGlyphSet(); cmap = font.getBestCmap(); upm = font['head'].unitsPerEm
def text_path(txt, size, x, y):
    """Outlined text: returns (path d, advance width)."""
    k = size / upm; pen = SVGPathPen(gs); cx = 0
    for ch in txt:
        g = cmap[ord(ch)]
        gs[g].draw(TransformPen(pen, (k, 0, 0, -k, x + cx * k, y))); cx += font['hmtx'][g][0]
    return pen.getCommands(), cx * k

def wordmark(size, x, y, c1, c2):
    d1, w1 = text_path('Hotel', size, x, y); d2, w2 = text_path('Manga', size, x + w1, y)
    return f'<path d="{d1}" fill="{c1}"/><path d="{d2}" fill="{c2}"/>', w1 + w2

def lockup_h(c_line, c_pane, c_text1, c_text2, pad=8):
    """Mark on the left, wordmark on the right. Mark box 120x90 scaled to 56 high."""
    mh = 56; k = mh / 90; mw = 120 * k
    wm, ww = wordmark(40, 0, 0, c_text1, c_text2)
    gap = 18; W = mw + gap + ww; H = mh
    ty = (H / 2) + 40 * 0.36  # centre the cap height on the mark
    body = (f'<g transform="scale({k:.4f})">{mark_body(c_line, c_pane)}</g>'
            f'<g transform="translate({mw+gap:.2f} {ty:.2f})">{wm}</g>')
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{-pad} {-pad} {W+2*pad:.1f} {H+2*pad:.1f}" role="img" aria-label="HotelManga">{body}</svg>'

def lockup_v(c_line, c_pane, c_text1, c_text2, bg=None, W=480, H=380):
    k = 2.0; mw, mh = 120 * k, 90 * k
    wm, ww = wordmark(62, 0, 0, c_text1, c_text2)
    s = 62 * 0.72
    body = (f'<g transform="translate({(W-mw)/2:.1f} 40) scale({k})">{mark_body(c_line, c_pane)}</g>'
            f'<g transform="translate({(W-ww)/2:.1f} {40+mh+36+s*0.95:.1f})">{wm}</g>')
    bgr = f'<rect width="{W}" height="{H}" fill="{bg}"/>' if bg else ''
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" role="img" aria-label="HotelManga">{bgr}{body}</svg>'

def mark_svg(line, pane, pad=6):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{-pad} {-pad} {120+2*pad} {90+2*pad}" role="img" aria-label="HotelManga">{mark_body(line, pane)}</svg>'

def small_body(fill='#fff', pane=PINK):
    return (f'<polygon points="{OUTLINE}" fill="{fill}"/><rect x="6" y="8" width="12" height="22" fill="{pane}"/>'
            f'<rect x="28" y="38" width="18" height="14" fill="{pane}"/><rect x="56" y="48" width="12" height="34" fill="{pane}"/>'
            f'<rect x="100" y="48" width="10" height="34" fill="{pane}"/>')
def icon(size=64, scale=0.8, rx=14, bg=DEEP):
    k = scale * size / 120; tx = (size - 120 * k) / 2; ty = (size - 90 * k) / 2
    r = f'<rect width="{size}" height="{size}" rx="{rx}" fill="{bg}"/>'
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size} {size}">{r}<g transform="translate({tx:.2f} {ty:.2f}) scale({k:.4f})">{small_body()}</g></svg>'

def write(p, s): pathlib.Path(p).write_text(s, encoding='utf-8')
write(PUB / 'brand/mark-dark.svg', mark_svg('#ffffff', PINK)); write(PUB / 'brand/mark-light.svg', mark_svg(NAVY, ROSE))
write(PUB / 'brand/logo-dark.svg', lockup_h('#ffffff', PINK, '#ffffff', PINK)); write(PUB / 'brand/logo-light.svg', lockup_h(NAVY, ROSE, NAVY, ROSE))
write(PUB / 'brand/logo-stacked-dark.svg', lockup_v('#ffffff', PINK, '#ffffff', PINK, DEEP)); write(PUB / 'brand/logo-stacked-light.svg', lockup_v(NAVY, ROSE, NAVY, ROSE, '#ffffff'))
write(PUB / 'favicon.svg', icon())
write(PUB / 'site.webmanifest', json.dumps({"name": "HotelManga", "short_name": "HotelManga", "start_url": "/", "display": "standalone", "background_color": DEEP, "theme_color": DEEP,
    "icons": [{"src": "/icon-192.png", "sizes": "192x192", "type": "image/png"}, {"src": "/icon-512.png", "sizes": "512x512", "type": "image/png"},
              {"src": "/icon-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable"}]}, indent=2))

# --- PNGs via headless Chromium (node playwright) ---
import base64
FONT_B64 = base64.b64encode(FONT.read_bytes()).decode()
def og_html():
    lv = lockup_v('#ffffff', PINK, '#ffffff', PINK, None, 480, 330)
    return f'''<style>@font-face{{font-family:Montserrat;font-weight:700 800;src:url(data:font/woff2;base64,{FONT_B64})}}</style><body style="margin:0;width:1200px;height:630px;background:radial-gradient(ellipse at 70% 20%,#2a1c5c,{DEEP} 60%);display:flex;align-items:center;justify-content:center;gap:56px;font-family:Montserrat,Arial,sans-serif;color:#fff">
<div style="width:480px">{lv.replace("<svg ","<svg width=480 ")}</div>
<div style="width:520px"><div style="font-size:54px;font-weight:800;line-height:1.1">Sleep where the story happens.</div>
<div style="font-size:26px;margin-top:20px;color:#b9b6dd;font-weight:600">Plan your anime trip to Japan.</div></div></body>'''
jobs = []
def raster(svg_markup, size, name, bg=None):
    jobs.append({'html': f'<body style="margin:0;background:{bg or "transparent"}">{svg_markup.replace("<svg ", f"<svg width={size} height={size} ")}</body>', 'w': size, 'h': size, 'out': str(PUB / name), 'transparent': bg is None})
raster(icon(64, 0.8, 0), 180, 'apple-touch-icon.png', DEEP)       # iOS rounds the corners itself
raster(icon(64, 0.8, 14), 192, 'icon-192.png'); raster(icon(64, 0.8, 14), 512, 'icon-512.png')
raster(icon(64, 0.56, 0), 512, 'icon-maskable-512.png', DEEP)        # keeps the mark inside the maskable safe zone
for s in (16, 32, 48): raster(icon(64, 0.84, 12), s, f'_fav{s}.png')
jobs.append({'html': og_html(), 'w': 1200, 'h': 630, 'out': str(PUB / 'og-default.png'), 'transparent': False})
(WEB / 'scripts/brand/jobs.json').write_text(json.dumps(jobs))
subprocess.run(['node', str(WEB / 'scripts/brand/render.cjs'), str(WEB / 'scripts/brand/jobs.json')], check=True)
(WEB / 'scripts/brand/jobs.json').unlink()
from PIL import Image
imgs = [Image.open(PUB / f'_fav{s}.png') for s in (16, 32, 48)]
imgs[2].save(PUB / 'favicon.ico', sizes=[(16, 16), (32, 32), (48, 48)], append_images=imgs[:2])
for s in (16, 32, 48): (PUB / f'_fav{s}.png').unlink()
print('brand set written to', PUB)
