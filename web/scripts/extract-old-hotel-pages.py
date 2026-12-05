#!/usr/bin/env python3
"""Re-runnable: reads the old hand-written stay/<id>.html pages in the repo root and writes
web/src/data/hotel-text.json (headline + description) and resized hero photos in
web/public/img/hotels/<id>.webp. Own photos only (they are the site's existing images)."""
import json, re, pathlib, html
from PIL import Image
root = pathlib.Path(__file__).resolve().parents[2]
out_json = root / 'web/src/data/hotel-text.json'
out_img = root / 'web/public/img/hotels'
out_img.mkdir(parents=True, exist_ok=True)
res = {}
for page in sorted((root / 'stay').glob('*.html')):
    s = page.read_text(encoding='utf-8', errors='ignore')
    hid = page.stem
    d = re.search(r'<meta name="description" content="([^"]*)"', s)
    h = re.search(r'<h1[^>]*>(.*?)</h1>', s, re.S)
    imgs = re.findall(r'assets/stay/[^"\' )]+\.(?:webp|jpg|jpeg|png)', s)
    hero = next((i for i in imgs if 'hero' in i), imgs[0] if imgs else None)
    rec = {}
    if h: rec['headline'] = html.unescape(re.sub(r'<[^>]+>', '', h.group(1))).strip()
    if d: rec['description'] = html.unescape(d.group(1)).strip()
    if hero and (root / hero).exists():
        im = Image.open(root / hero).convert('RGB'); im.thumbnail((1200, 1200))
        im.save(out_img / f'{hid}.webp', quality=78)
        rec['image'] = f'/img/hotels/{hid}.webp'
    res[hid] = rec
out_json.write_text(json.dumps(res, ensure_ascii=False, indent=1), encoding='utf-8')
print(len(res), 'pages;', sum(1 for r in res.values() if 'image' in r), 'with image')
