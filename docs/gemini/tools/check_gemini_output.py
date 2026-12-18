#!/usr/bin/env python3
"""Checks a CSV that Gemini produced BEFORE it goes to the importer. Changes nothing you gave it. Needs only Python 3 (no pip install).

  python tools/check_gemini_output.py <kind> <file.csv> [--resolve-short] [--out FOLDER]

  kind = venue | ticket | transport | event

Writes next to the file (or into --out):
  <name>.problems.csv   every ERROR / WARN with the row number (paste the ERROR lines back to Gemini)
  <name>.clean.csv      only the rows without ERROR (coordinates come from OpenStreetMap, see scripts/venue-osm.mjs)
Exit code 0 = no ERROR, 1 = at least one ERROR.

The reference lists (clusters, our hotels, anime, events, places) come from inputs/reference.json,
which `node scripts/gemini-inputs.mjs` builds from the repo's data/index.json. The allowed values (kinds, price bands...)
are read from data/schema/*.schema.json when the file sits inside the repo, so the checker and the importer cannot drift apart.
Hotels are NOT part of this chain (the hotel bank is already verified); the old hotel kinds were removed on purpose.
"""
import csv, json, math, os, re, sys, urllib.parse, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
REPO = os.path.dirname(os.path.dirname(ROOT))
REF_PATH = os.path.join(ROOT, 'inputs', 'reference.json')

COLS = {
  'venue': 'id,name_en,name_jp,kind,cluster_id,also_cluster_ids,google_place_id,osm_ref,lat,lng,coord_source,nearest_hotel_ids,walk_min_from_hotel,price_band,hours_note,closed_days,reservation_needed,reservation_url,solo_friendly,vegetarian_option,halal_note,anime_ids,why_pick,map_url,address_jp,source_urls,source_note,status',
  'ticket': 'id,target_type,target_id,target_name,title,official_url,affiliate_url,sale_opens_rule,sells_out_risk,needs_passport_name,price_note,language_note,book_how_far_ahead,source_urls,source_note,last_checked,status',
  'transport': 'id,from_airport,to_area,mode,typical_minutes,cost_jpy_min,cost_jpy_max,howto_note,booking_url,late_night_note,luggage_note,source_urls,source_note,last_checked,status',
  'event': 'id,name,kind,anime_ids,parent_event_id,city,prefecture,venue,map_url,recurrence,start,end,typical_month,hours_note,closed_days,price_note,official_url,ticket_url,confirmed_for_year,notes,source_urls,source_note,status',
}
COLS = {k: v.split(',') for k, v in COLS.items()}
REQUIRED = {
  'venue': 'id,name_en,kind,cluster_id,price_band,hours_note,reservation_needed,why_pick,map_url,source_urls,source_note',
  'ticket': 'id,target_type,title,official_url,sale_opens_rule,sells_out_risk,last_checked,source_urls,source_note',
  'transport': 'id,from_airport,to_area,mode,typical_minutes,cost_jpy_min,cost_jpy_max,howto_note,last_checked,source_urls,source_note',
  'event': 'id,name,kind,city,prefecture,recurrence,source_urls,source_note',
}
REQUIRED = {k: v.split(',') for k, v in REQUIRED.items()}
# fallback values, replaced by the schema files when they are found
ENUMS = {
  'venue': {'kind': 'ramen,conveyor-sushi,izakaya,street-food,restaurant,cafe,maid-cafe,themed-cafe,collab-cafe,bar,arcade,shop-otaku,konbini-pick', 'price_band': 'budget,mid,premium',
            'reservation_needed': 'yes,no,recommended', 'solo_friendly': 'yes,no', 'vegetarian_option': 'yes,no'},
  'ticket': {'target_type': 'location,event,transport,venue', 'sells_out_risk': 'high,medium,low', 'needs_passport_name': 'yes,no'},
  'transport': {'mode': 'train,limousine-bus,shuttle,taxi'},
  'event': {'kind': 'convention,festival,exhibition,collab-cafe,pilgrimage-stamp-rally', 'recurrence': 'annual,one-off'},
}
ENUMS = {k: {c: v.split(',') for c, v in d.items()} for k, d in ENUMS.items()}
SCHEMA_FILE = {'venue': 'venue', 'ticket': 'ticket_link', 'transport': 'transport_route', 'event': 'event'}
NUMERIC = {'venue': ['walk_min_from_hotel'], 'ticket': [], 'transport': ['typical_minutes', 'cost_jpy_min', 'cost_jpy_max'], 'event': ['typical_month', 'confirmed_for_year']}
DATES = {'venue': [], 'ticket': ['last_checked'], 'transport': ['last_checked'], 'event': ['start', 'end']}
URLS = {'venue': ['reservation_url', 'map_url'], 'ticket': ['official_url', 'affiliate_url'], 'transport': ['booking_url'], 'event': ['official_url', 'ticket_url', 'map_url']}
BAD_WORDS = {'n/a', 'na', 'unknown', 'tbd', '?', '-', 'none', 'null', 'not available', 'not specified'}
VENUE_TO_HOTEL_KM = 1.0
VENUE_TO_CLUSTER_KM = {'urban': 8.0, 'non-urban': 20.0}
JAPAN = (24, 46, 122.5, 146.5)

problems = []
def add(level, row, col, msg): problems.append((level, row, col, msg))
def hav(a, b, c, d):
    p = math.pi / 180; x = math.sin((c - a) * p / 2) ** 2 + math.cos(a * p) * math.cos(c * p) * math.sin((d - b) * p / 2) ** 2
    return 12742 * math.asin(math.sqrt(x))

def load_reference():
    if not os.path.exists(REF_PATH):
        print(f'inputs/reference.json is missing. In the repo run:  node scripts/gemini-inputs.mjs'); sys.exit(2)
    with open(REF_PATH, encoding='utf-8') as f: return json.load(f)

def load_enums(kind):
    enums = dict(ENUMS[kind]); p = os.path.join(REPO, 'data', 'schema', SCHEMA_FILE[kind] + '.schema.json')
    if os.path.exists(p):
        with open(p, encoding='utf-8') as f: props = json.load(f).get('properties', {})
        for c in list(enums):
            if c in props and 'enum' in props[c]: enums[c] = [x for x in props[c]['enum'] if x is not None]
    return enums

def coords_from_link(url, resolve=False):
    """Returns (lat, lng, how) or (None, None, reason). Only reads numbers that are written in the link itself."""
    u = urllib.parse.unquote(url.strip())
    if re.search(r'(maps\.app\.goo\.gl|goo\.gl/maps)', u) and resolve:
        try:
            req = urllib.request.Request(url.strip(), headers={'User-Agent': 'Mozilla/5.0 link-check'})
            u = urllib.parse.unquote(urllib.request.urlopen(req, timeout=20).geturl())
        except Exception as e:
            return None, None, f'short link could not be opened ({e})'
    host = urllib.parse.urlparse(u).netloc.lower()
    if re.search(r'(maps\.app\.goo\.gl|goo\.gl/maps)', u):
        return None, None, 'short link: open it in a browser, copy the long address (it contains @lat,lng) or run with --resolve-short'
    if 'google.' not in host and 'maps.' not in host:
        return None, None, 'not a Google Maps link'
    m = re.search(r'!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)', u)
    if m: return float(m.group(1)), float(m.group(2)), 'pin'
    m = re.search(r'@(-?\d+\.\d+),(-?\d+\.\d+)', u)
    if m: return float(m.group(1)), float(m.group(2)), 'view'
    m = re.search(r'[?&](?:query|q|ll|destination)=(-?\d+\.\d+),\s*(-?\d+\.\d+)', u)
    if m: return float(m.group(1)), float(m.group(2)), 'query'
    return None, None, 'the link has no coordinates in it (a search-by-name link does not count): open the place page and copy that address'

def read_csv(path):
    with open(path, newline='', encoding='utf-8-sig') as f: text = f.read()
    lines = [l for l in text.splitlines() if not l.strip().startswith('```')]   # Gemini sometimes leaves the ``` fence
    return list(csv.reader(lines))

def common(kind, r, i):
    for k, v in r.items():
        if (v or '').strip().lower() in BAD_WORDS: add('ERROR', i, k, f'"{v.strip()}" written for an unknown value: leave the cell empty')
    for k in NUMERIC[kind]:
        s = (r.get(k) or '').strip()
        if s and not re.fullmatch(r'\d+(\.\d+)?', s): add('ERROR', i, k, f'"{s}" is not a plain number')
    for k in DATES[kind]:
        s = (r.get(k) or '').strip()
        if s and not re.fullmatch(r'\d{4}-\d{2}-\d{2}', s): add('ERROR', i, k, f'"{s}" is not YYYY-MM-DD')
    for k in URLS[kind]:
        s = (r.get(k) or '').strip()
        if s and not re.match(r'https?://\S+$', s): add('ERROR', i, k, 'must be one full link starting with http')
    s = (r.get('source_urls') or '').strip()
    if not s: add('ERROR', i, 'source_urls', 'no source, no row')
    for u in filter(None, (x.strip() for x in s.split('|'))):
        if not re.match(r'https?://\S+$', u): add('ERROR', i, 'source_urls', f'"{u[:60]}" is not a full link (links are separated by |)')
    if (r.get('status') or '').strip() not in ('', 'draft'): add('ERROR', i, 'status', 'status must be exactly draft')
    if not re.fullmatch(r'[a-z0-9]+(-[a-z0-9]+)*', (r.get('id') or '').strip()): add('ERROR', i, 'id', 'must be a lowercase-hyphen slug')

def run(kind, path, resolve, outdir):
    ref = load_reference(); clusters = ref['clusters']; expected = COLS[kind]; req = set(REQUIRED[kind]); enums = load_enums(kind)
    raw = read_csv(path)
    if not raw: print('Empty file'); return 1
    hi = next((i for i, r in enumerate(raw) if r and r[0].strip() == expected[0]), None)
    header = []
    if hi is None: add('ERROR', 1, '', f'no header row found (first column must be "{expected[0]}")')
    else:
        header = [h.strip() for h in raw[hi]]
        missing = [c for c in expected if c not in header]; extra = [c for c in header if c not in expected]
        if missing: add('ERROR', hi + 1, '', 'missing columns: ' + ', '.join(missing))
        if extra: add('ERROR', hi + 1, '', 'unknown columns (do not add or rename columns): ' + ', '.join(extra))
    data = []
    for i, r in enumerate(raw[hi + 1:] if hi is not None else [], start=(hi + 2) if hi is not None else 1):
        if not any(c.strip() for c in r): continue
        if len(r) != len(header):
            add('ERROR', i, '', f'{len(r)} cells but the header has {len(header)} (every cell must be inside "double quotes"; no line breaks inside a cell)'); continue
        data.append((i, dict(zip(header, r))))
    seen = set(); cleaned = []
    for i, r in data:
        n0 = len(problems)
        for c in expected:
            if c in header and c in req and not (r.get(c) or '').strip(): add('ERROR', i, c, 'required value missing')
        for c, allowed in enums.items():
            v = (r.get(c) or '').strip()
            if v and c in header and v not in allowed: add('ERROR', i, c, f'"{v}" must be one of: {", ".join(allowed)}')
        common(kind, r, i)
        sid = (r.get('id') or '').strip()
        if sid in seen: add('ERROR', i, 'id', f'duplicate id {sid}')
        seen.add(sid)
        if kind == 'venue':
            cid = (r.get('cluster_id') or '').strip(); cl = clusters.get(cid)
            if cid and not cl: add('ERROR', i, 'cluster_id', f'unknown cluster {cid}')
            for oc in filter(None, (r.get('also_cluster_ids') or '').split('|')):
                if oc.strip() not in clusters: add('ERROR', i, 'also_cluster_ids', f'unknown cluster {oc}')
            for a in filter(None, (r.get('anime_ids') or '').split('|')):
                if a.strip() not in ref['anime']: add('ERROR', i, 'anime_ids', f'anime id {a} is not in inputs/anime-ids.csv')
            near = [h.strip() for h in (r.get('nearest_hotel_ids') or '').split('|') if h.strip()]
            for h in near:
                if h not in ref['hotels']: add('ERROR', i, 'nearest_hotel_ids', f'hotel id {h} is not in our bank (use only ids from the cluster file)')
            # Coordinates: from OpenStreetMap (scripts/venue-osm.mjs fills lat, lng, osm_ref). A Google link only gives coordinates if it carries them.
            lat = lng = None
            if (r.get('lat') or '').strip() and (r.get('lng') or '').strip():
                try: lat, lng = float(r['lat']), float(r['lng'])
                except ValueError: add('ERROR', i, 'lat', 'lat and lng must be numbers')
            else:
                la, ln, how = coords_from_link(r.get('map_url') or '', resolve)
                if la is not None: lat, lng = la, ln; r['lat'], r['lng'], r['coord_source'] = f'{la:.6f}', f'{ln:.6f}', 'maps-link'
            if lat is None: add('WARN', i, 'lat', 'no coordinates yet (not found in OpenStreetMap): a person adds them; the planner cannot place this venue on a map until then')
            else:
                if not (JAPAN[0] <= lat <= JAPAN[1] and JAPAN[2] <= lng <= JAPAN[3]): add('ERROR', i, 'lat', f'({lat}, {lng}) is outside Japan')
                if cl and hav(cl['lat'], cl['lng'], lat, lng) > VENUE_TO_CLUSTER_KM[cl['area']]:
                    add('ERROR', i, 'lat', f"{hav(cl['lat'], cl['lng'], lat, lng):.1f} km from the cluster centre: too far, probably the wrong place")
                for h in near[:1]:
                    if h in ref['hotels']:
                        dh = hav(ref['hotels'][h]['lat'], ref['hotels'][h]['lng'], lat, lng)
                        if dh > VENUE_TO_HOTEL_KM: add('WARN', i, 'nearest_hotel_ids', f'{dh:.2f} km straight from {h} (rule: about 800 m)')
        elif kind == 'ticket':
            tid = (r.get('target_id') or '').strip(); tt = (r.get('target_type') or '').strip()
            if not tid and not (r.get('target_name') or '').strip(): add('ERROR', i, 'target_id', 'fill target_id or target_name')
            if tid and tt == 'event' and tid not in ref['events']:
                add('ERROR', i, 'target_id', f'"{tid}" is not an event of our bank yet: leave target_id empty and fill target_name (the importer needs verified events)')
            if tid and tt == 'location' and tid not in ref['locations']: add('ERROR', i, 'target_id', f'"{tid}" is not a place of our bank: leave target_id empty and fill target_name')
            if not (r.get('last_checked') or '').strip(): pass
        elif kind == 'transport':
            a, b = (r.get('cost_jpy_min') or ''), (r.get('cost_jpy_max') or '')
            if re.fullmatch(r'\d+', a) and re.fullmatch(r'\d+', b) and int(a) > int(b): add('ERROR', i, 'cost_jpy_min', 'min is bigger than max')
            ta = (r.get('typical_minutes') or '')
            if re.fullmatch(r'\d+', ta) and not (5 <= int(ta) <= 300): add('WARN', i, 'typical_minutes', f'{ta} minutes looks odd')
            if not re.fullmatch(r'[A-Z]{3}', (r.get('from_airport') or '').strip()): add('ERROR', i, 'from_airport', 'use the 3-letter IATA code, e.g. NRT')
            to = (r.get('to_area') or '').strip()
            if re.fullmatch(r'c\d{3}', to) and to not in clusters: add('ERROR', i, 'to_area', f'unknown cluster {to}')
        elif kind == 'event':
            for a in filter(None, (r.get('anime_ids') or '').split('|')):
                if a.strip() not in ref['anime']: add('ERROR', i, 'anime_ids', f'anime id {a} is not in inputs/anime-ids.csv')
            s, e = (r.get('start') or '').strip(), (r.get('end') or '').strip()
            if s and e and re.fullmatch(r'\d{4}-\d{2}-\d{2}', s) and re.fullmatch(r'\d{4}-\d{2}-\d{2}', e) and e < s: add('ERROR', i, 'end', 'end is before start')
            if (r.get('recurrence') or '').strip() == 'one-off' and not s: add('ERROR', i, 'start', 'a one-off event needs a start date')
            if not s and not (r.get('typical_month') or '').strip(): add('ERROR', i, 'typical_month', 'no start date: fill typical_month (1 to 12)')
            tm = (r.get('typical_month') or '').strip()
            if tm and re.fullmatch(r'\d+', tm) and not 1 <= int(tm) <= 12: add('ERROR', i, 'typical_month', 'must be 1 to 12')
            pe = (r.get('parent_event_id') or '').strip()
            if pe and pe not in ref['events'] and pe not in {x.get('id') for _, x in data}: add('WARN', i, 'parent_event_id', f'"{pe}" is neither an event of our bank nor a row of this file')
            if not (r.get('official_url') or '').strip(): add('WARN', i, 'official_url', 'no official page given')
            if (r.get('map_url') or '').strip():
                lat, lng, how = coords_from_link(r['map_url'], resolve)
                if lat is None: add('ERROR', i, 'map_url', how)
                elif not (JAPAN[0] <= lat <= JAPAN[1] and JAPAN[2] <= lng <= JAPAN[3]): add('ERROR', i, 'map_url', f'({lat}, {lng}) is outside Japan')
            else: add('WARN', i, 'map_url', 'empty: the event gets no point on the map')
        if not any(p[0] == 'ERROR' and p[1] == i for p in problems[n0:]): cleaned.append(r)
    name = os.path.splitext(os.path.basename(path))[0]; outdir = outdir or os.path.dirname(os.path.abspath(path)); os.makedirs(outdir, exist_ok=True)
    with open(os.path.join(outdir, name + '.problems.csv'), 'w', newline='', encoding='utf-8-sig') as f:
        w = csv.writer(f); w.writerow(['level', 'row_in_file', 'column', 'problem']); w.writerows(problems)
    with open(os.path.join(outdir, name + '.clean.csv'), 'w', newline='', encoding='utf-8-sig') as f:
        w = csv.writer(f, quoting=csv.QUOTE_ALL); w.writerow(header)
        for r in cleaned: w.writerow([r.get(h, '') for h in header])
    errs = sum(1 for p in problems if p[0] == 'ERROR'); warns = sum(1 for p in problems if p[0] == 'WARN')
    print(f'rows read: {len(data)}   good rows: {len(cleaned)}   ERROR: {errs}   WARN: {warns}')
    print(f'نتیجه: {len(cleaned)} ردیف سالم از {len(data)}. خطاها در {name}.problems.csv است؛ خطوط ERROR را به همان گفتگوی Gemini بدهید.')
    for p in problems[:15]: print(' ', p)
    if len(problems) > 15: print(f'  ... {len(problems) - 15} more in the problems file')
    return 1 if errs else 0

if __name__ == '__main__':
    try: sys.stdout.reconfigure(encoding='utf-8')   # Windows consoles default to cp1252 and cannot print Persian
    except Exception: pass
    a = [x for x in sys.argv[1:] if not x.startswith('--')]
    out = None
    if '--out' in sys.argv: out = sys.argv[sys.argv.index('--out') + 1]; a = [x for x in a if x != out]
    if len(a) != 2 or a[0] not in COLS: print(__doc__); sys.exit(2)
    sys.exit(run(a[0], a[1], '--resolve-short' in sys.argv, out))
