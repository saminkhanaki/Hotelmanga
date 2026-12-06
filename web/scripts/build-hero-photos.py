#!/usr/bin/env python3
"""Re-runnable: builds the rotating home-page photos.
Reads src/data/hero-photos.json (curated list: hotel id + optional position) and writes
public/img/hero/<id>-1600.webp and -800.webp from the site's own existing hotel photos."""
import json, re, pathlib
from PIL import Image
root = pathlib.Path(__file__).resolve().parents[2]
lst = json.loads((root / 'web/src/data/hero-photos.json').read_text())
for e in lst.get('spare_hotel_photos', {}).get('night', []) + lst.get('spare_hotel_photos', {}).get('day', []):
    s = (root / 'stay' / f"{e['id']}.html").read_text(encoding='utf-8', errors='ignore')
    imgs = re.findall(r'assets/stay/[^"\' )]+\.(?:webp|jpg|jpeg|png)', s)
    src = next(i for i in imgs if 'hero' in i)
    im = Image.open(root / src).convert('RGB')
    for w in (1600, 800):
        c = im.copy(); c.thumbnail((w, w * 2)); c.save(root / f"web/public/img/hero/{e['id']}-{w}.webp", quality=78)
    print(e['id'], im.size)
