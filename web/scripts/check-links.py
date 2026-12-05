#!/usr/bin/env python3
"""Run after `npm run build`: every internal link in dist/ must point to a built page.
Pages that other modules still have to build are allowed for now."""
import re, os, glob, sys
PENDING = set()  # every page linked from the new site exists (stubs for guides/about/contact/privacy until 1-m6 / Part 8)
bad = set()
for f in glob.glob('dist/**/*.html', recursive=True):
    for h in re.findall(r'href="(/[^"#?]*)"', open(f, encoding='utf-8').read()):
        p = 'dist' + h
        if not (os.path.isfile(p) or os.path.isfile(p.rstrip('/') + '/index.html')) and h not in PENDING: bad.add(h)
print('missing links:', sorted(bad)[:30]); sys.exit(1 if bad else 0)
