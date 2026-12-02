#!/usr/bin/env node
// Import the stay/*.html pages into data/hotels/<slug>.json records.
// No dependencies (Node 18+). Usage: node scripts/import-hotels.mjs [--write]
//
// Reads:  stay.html (our listing: tags, neighbourhood/city, hotel name) and stay/<slug>.html
// Writes: data/hotels/<slug>.json  (status: draft, one record per page)
//
// Rules (briefs/Part-2-m2.md, 02-Phase1-Design/Part-2-design.md):
// - Every value comes from our own stay page. Nothing is invented.
// - lat/lng stay null until 2-m4 verifies them (the schema allows null).
// - The cancelled Booking.com affiliate id is cleared; Part 5 fills new links.
// - Categories come from stay.html tags + the page badge; "ryokan" is added to every ryokan.

import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const stayDir = join(root, 'stay');
const write = process.argv.includes('--write');
const ACCESSED = '2026-12-02';

const strip = (s) =>
  s
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
    .replace(/\s+/g, ' ')
    .trim();

const hasJapanese = (s) => /[\u3000-\u30ff\u4e00-\u9fff]/.test(s);
const JAPANESE_RUN = /[\u3000-\u30ff\u4e00-\u9fff][\u3000-\u30ff\u4e00-\u9fff\s\u3000・、。ー]*/;

const PREFECTURES = [
  'Hokkaido', 'Aomori', 'Iwate', 'Miyagi', 'Akita', 'Yamagata', 'Fukushima', 'Ibaraki', 'Tochigi',
  'Gunma', 'Saitama', 'Chiba', 'Tokyo', 'Kanagawa', 'Niigata', 'Toyama', 'Ishikawa', 'Fukui',
  'Yamanashi', 'Nagano', 'Gifu', 'Shizuoka', 'Aichi', 'Mie', 'Shiga', 'Kyoto', 'Osaka', 'Hyogo',
  'Nara', 'Wakayama', 'Tottori', 'Shimane', 'Okayama', 'Hiroshima', 'Yamaguchi', 'Tokushima',
  'Kagawa', 'Ehime', 'Kochi', 'Fukuoka', 'Saga', 'Nagasaki', 'Kumamoto', 'Oita', 'Miyazaki',
  'Kagoshima', 'Okinawa',
];
const PREF_ALIASES = {
  'Hokkaido': 'Hokkaido', 'Hyogo': 'Hyogo', 'Tokyo': 'Tokyo', 'Okinawa': 'Okinawa',
  'Fukuoka-ken': 'Fukuoka', 'Oita-ken': 'Oita', 'Kochi-ken': 'Kochi', 'Nara-ken': 'Nara',
  'Mie-ken': 'Mie', 'Osaka-fu': 'Osaka', 'Tokyo-to': 'Tokyo', 'Kyoto-fu': 'Kyoto',
  'Saitama-ken': 'Saitama', 'Chiba-ken': 'Chiba', 'Kanagawa-ken': 'Kanagawa',
  'Gunma-ken': 'Gunma', 'Tochigi-ken': 'Tochigi', 'Ibaraki-ken': 'Ibaraki',
  'Nagano-ken': 'Nagano', 'Gifu-ken': 'Gifu', 'Shizuoka-ken': 'Shizuoka', 'Aichi-ken': 'Aichi',
  'Wakayama-ken': 'Wakayama', 'Tottori-ken': 'Tottori', 'Shimane-ken': 'Shimane',
  'Okayama-ken': 'Okayama', 'Hiroshima-ken': 'Hiroshima', 'Yamaguchi-ken': 'Yamaguchi',
  'Kagawa-ken': 'Kagawa', 'Ehime-ken': 'Ehime', 'Yamagata-ken': 'Yamagata',
  'Fukushima-ken': 'Fukushima', 'Miyagi-ken': 'Miyagi', 'Iwate-ken': 'Iwate',
  'Aomori-ken': 'Aomori', 'Akita-ken': 'Akita',
};

function findPrefecture(...texts) {
  for (const text of texts) {
    if (!text) continue;
    const t = text.replace(/[,\s]+/g, ' ');
    for (const p of PREFECTURES) if (new RegExp(`\\b${p}\\b`).test(t)) return p;
    for (const [alias, pref] of Object.entries(PREF_ALIASES)) if (t.includes(alias)) return pref;
  }
  return '';
}

// ---- stay.html listing (43 hotels) -----------------------------------------
function parseStayIndex() {
  const html = readFileSync(join(root, 'stay.html'), 'utf8');
  const index = new Map();
  for (const part of html.split('<div class="hotel-card"').slice(1)) {
    const slug = (part.match(/stay\/([a-z0-9-]+)\.html/) || [])[1];
    if (!slug) continue;
    const tags = [...part.matchAll(/<span class="hotel-tag[^"]*">([^<]*)<\/span>/g)].map((m) => strip(m[1]));
    const loc = strip((part.match(/<p class="hotel-location">([^<]*)<\/p>/) || [])[1] || '').replace(/^\S+\s*/, '');
    const name = strip((part.match(/<h2 class="hotel-card-name">([^<]*)<\/h2>/) || [])[1] || '');
    const anime = strip((part.match(/<p class="hotel-card-anime">([^<]*)<\/p>/) || [])[1] || '').replace(/^\S+\s*/, '');
    index.set(slug, { tags, loc, name, anime });
  }
  return index;
}

// ---- one stay page ----------------------------------------------------------
function parsePage(file) {
  const slug = file.replace(/\.html$/, '');
  const html = readFileSync(join(stayDir, file), 'utf8');

  const hdc = {};
  for (const m of html.matchAll(/<span class="hdc-key">([\s\S]*?)<\/span>\s*<span class="hdc-val">([\s\S]*?)<\/span>/g)) hdc[strip(m[1])] = strip(m[2]);
  const table = {};
  for (const m of html.matchAll(/<tr>\s*<t[dh][^>]*>([\s\S]*?)<\/t[dh]>\s*<t[dh][^>]*>([\s\S]*?)<\/t[dh]>\s*<\/tr>/g)) table[strip(m[1])] = strip(m[2]);
  const li = [...html.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => strip(m[1])).filter(Boolean);
  const badges = [...html.matchAll(/<span style="background: [^"]+;[^>]*>([^<]+)<\/span>/g)].map((m) => strip(m[1]));

  const fields = { ...table, ...hdc };
  const pick = (...keys) => { for (const k of keys) if (fields[k]) return fields[k]; return ''; };

  // names ---------------------------------------------------------------
  const rawName = pick('Full Name (EN)', 'Full Name', 'Hotel Name', 'Name');
  const hdcName = strip((html.match(/<p class="hdc-name">([\s\S]*?)<\/p>/) || [])[1] || '');
  let nameJp = pick('Full Name (JP)');
  let pageNameEn = '';

  {
    let s = rawName || hdcName;
    const paren = s.match(/^(.*?)\s*\(([^()]*)\)\s*$/);
    if (paren) {
      const outer = paren[1].trim();
      const inner = paren[2].trim();
      if (hasJapanese(inner)) { nameJp = nameJp || inner; s = outer; }
      else if (hasJapanese(outer)) { nameJp = nameJp || outer; s = inner; }
    }
    if (hasJapanese(s)) {
      const m2 = s.match(/^([\u3000-\u30ff\u4e00-\u9fff\s\u3000]+?)\s+([A-Za-z].*)$/);
      if (m2 && /[a-z]/.test(m2[2])) { nameJp = nameJp || m2[1].trim(); s = m2[2].trim(); }
      else { nameJp = nameJp || s; s = ''; }
    }
    pageNameEn = s;
  }

  const address = pick('Address', 'Hotel Address', 'Location');

  // price ---------------------------------------------------------------
  const priceParts = [];
  for (const [k, v] of Object.entries(fields)) if (/price|rate/i.test(k) && /\d/.test(v)) priceParts.push(v);
  for (const item of li) if (/^(price range|rate|pricing)\s*:/i.test(item)) priceParts.push(item.replace(/^[^:]+:\s*/, ''));
  const priceText = [...new Set(priceParts.map((s) => s.trim()))].join(' / ');

  // nearby / access -----------------------------------------------------
  let nearby = pick('Nearby', 'Nearby Places', 'Surroundings', 'Attractions');
  let access = pick('Nearest Access', 'Nearest Station', 'Access', 'Nearest Train Station');
  const nearestAnimePark = pick('Nearest Anime Park');
  for (const item of li) {
    if (/^nearby\s*:/i.test(item) && !nearby) nearby = item.replace(/^nearby\s*:\s*/i, '');
    if (/^nearest (station|access|transport)\s*:/i.test(item) && !access) access = item.replace(/^[^:]+:\s*/i, '');
  }

  // amenities -----------------------------------------------------------
  const amenitySource = [
    ...Object.values(fields),
    ...li.filter((t) => !/^(not provided|not included|no )/i.test(t)),
  ].join(' \n ');
  const amenities = [];
  const add = (key, re) => { if (re.test(amenitySource) && !amenities.includes(key)) amenities.push(key); };
  add('onsen', /\bonsen\b|hot[ -]?spring|thermal spring/);
  add('sauna', /\bsauna\b/);
  add('manga-library', /manga library|manga corner|comic corner|manga lending|manga lounge|manga shelves|book matching|manga art room|comic & books|comic corner|manga volumes|manga selection/);
  add('restaurant', /restaurant|dining|kaiseki|cafe|café|\bbar\b|cuisine|buffet/);
  add('breakfast', /breakfast/);
  add('parking', /parking/);
  add('wifi', /wi-?fi/);
  add('pool', /\bpool\b/);
  add('beach', /\bbeach\b/);
  add('shuttle', /shuttle/);
  add('spa', /\bspa\b/);
  add('laundry', /laundry/);
  add('anime-theme', /anime (collaboration|theme|room)|nijigen no mori|character (room|theme|themed)|godzilla|manga (art room|collaboration)|shueisha|shogakukan/);

  // booking links -------------------------------------------------------
  const bl = html.match(/var HOTEL_BOOKING_LINKS\s*=\s*\{([\s\S]*?)\};/);
  const links = {};
  if (bl) {
    for (const key of ['booking', 'trip', 'hotels', 'agoda']) {
      const m = bl[1].match(new RegExp(`${key}\\s*:\\s*("([^"]*)"|null)`));
      if (m) links[key] = m[2] === undefined ? null : m[2];
    }
  }

  // images --------------------------------------------------------------
  const heroMatch = html.match(/<img[^>]+class="hero-img"[^>]*>/);
  const heroSrc = heroMatch ? (heroMatch[0].match(/src="([^"]+)"/) || [])[1] : '';
  const heroAlt = heroMatch ? (heroMatch[0].match(/alt="([^"]*)"/) || [])[1] : '';

  const title = strip((html.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '');
  const bodyText = strip(html.slice(html.indexOf('<article')));

  return { slug, badges, pageNameEn, nameJp, address, priceText, nearby, access, nearestAnimePark, amenities, links, heroSrc, heroAlt, title, bodyText, fields };
}

// ---- category mapping ------------------------------------------------------
const CATEGORY_BY_TAG = {
  'anime pilgrimage': 'anime-pilgrimage',
  'manga sleepover': 'manga-sleepover',
  'otaku districts': 'otaku-districts',
  'capsule/cyberpunk': 'capsule-cyberpunk',
  'character themed': 'character-themed',
  'manga kissa': 'manga-kissa',
  'traditional ryokan': 'ryokan',
};
const RYOKAN_RE = /\b(ryokan|besso|minshuku|gassho)\b|旅館|別荘|民宿|旅籠/i;
// Inns on our site whose page does not use the word "ryokan" (checked page by page).
const RYOKAN_SLUGS = new Set([
  'hotel-fusui-shikaribetsu',   // page: "a 46-room Japanese onsen ryokan"
  'kosekiya-annex-ginzan',     // page: "a 500-year-old Taisho-era ryokan"
  'shiroyamakan-shirakawa-go', // page: "a family-run ryokan built in 1884"
  'sankosou-nukabira',         // page: "an 8-room irori ryokan"
  'rekishi-no-yado-kanaguya',  // Ginzan/Shibu Onsen wooden inn
  'ookawa-so',                 // minshuku (大川荘)
  'dogo-onsen-funaya',         // the original Dogo Onsen funaya inn
]);

// ---- manual decisions (listed in 03-Phase2-Build/2-m2-import-report.md) -----
// stay.html names the area first; these give the city the planner filters on.
const CITY_OVERRIDES = {
  'dogo-onsen-funaya': { city: 'Matsuyama', neighbourhood: 'Dogo Onsen' },
  'sekizenkan-ryokan': { city: 'Shima', neighbourhood: 'Shima Onsen' },
  'sankosou-nukabira': { city: 'Kamishihoro', neighbourhood: 'Nukabira Onsen' },
  'rekishi-no-yado-kanaguya': { city: 'Yamanouchi', neighbourhood: 'Shibu Onsen' },
  'notoya-ryokan-ginzan': { city: 'Obanazawa', neighbourhood: 'Ginzan Onsen' },
  'kosekiya-annex-ginzan': { city: 'Obanazawa', neighbourhood: 'Ginzan Onsen' },
  'hotel-fusui-shikaribetsu': { city: 'Shikaoi', neighbourhood: 'Lake Shikaribetsu' },
  'hotel-amanogawa-shirabiso': { city: 'Iida', neighbourhood: 'Shirabiso Highlands' },
  'magokoro-guesthouse-iida': { city: 'Iida', neighbourhood: 'Kamimura' },
  'yado-popeye-futami': { city: 'Iyo', neighbourhood: 'Futami-cho' },
  'grand-chariot-135': { city: 'Awaji', neighbourhood: 'Awaji Island' },
  'pension-yamaichiya-awaji': { city: 'Awaji', neighbourhood: 'Iwaya' },
  'yokohama-minatomirai-manyo-club': { city: 'Yokohama', neighbourhood: 'Minatomirai' },
  'dormy-inn-express-meguro-aobadai': { city: 'Meguro', neighbourhood: 'Aobadai' },
  'imperial-hotel-tokyo': { city: 'Chiyoda', neighbourhood: 'Hibiya' },
  'grand-nikko-tokyo-daiba': { city: 'Minato', neighbourhood: 'Daiba' },
  'tavinos-hamamatsucho': { city: 'Minato', neighbourhood: 'Hamamatsucho' },
  'capsule-net-gran-ueno': { city: 'Taito', neighbourhood: 'Ueno' },
  'daimaru-besso': { city: 'Chikushino', neighbourhood: 'Futsukaichi Onsen' },
  'teriha-spa-resort': { city: 'Fukuoka', neighbourhood: 'Island City' },
  'quintessa-fukuoka-tenjin': { city: 'Fukuoka', neighbourhood: 'Tenjin' },
  'oshioso-ryokan': { city: 'Minamiawaji', neighbourhood: '' },
  'wakashio-ryokan': { city: 'Minamiawaji', neighbourhood: '' },
  'business-hotel-pocket': { city: 'Matsushige', neighbourhood: '' },
  'aoawo-naruto-resort': { city: 'Naruto', neighbourhood: '' },
  'naniwa-ryokan-okuizumo': { city: 'Okuizumo', neighbourhood: '' },
  'henn-na-hotel': { city: 'Tokyo', neighbourhood: 'Akasaka' },
  'nohga-hotel-akihabara': { city: 'Tokyo', neighbourhood: 'Akihabara' },
  'hotel-gajoen-tokyo': { city: 'Tokyo', neighbourhood: 'Meguro' },
  'musashi-koganei-ryokan': { city: 'Tokyo', neighbourhood: 'Musashi-Koganei' },
  'tokyo-station-hotel': { city: 'Tokyo', neighbourhood: 'Marunouchi' },
  'the-millennials-shibuya': { city: 'Tokyo', neighbourhood: 'Shibuya' },
  'shibuya-hotel-en': { city: 'Tokyo', neighbourhood: 'Shibuya' },
  'book-and-bed-tokyo': { city: 'Shinjuku', neighbourhood: 'Kabukicho' },
  'book-hotel-jimbocho': { city: 'Tokyo', neighbourhood: 'Jimbocho' },
  'manga-art-hotel-tokyo': { city: 'Tokyo', neighbourhood: 'Kanda' },
  '9h-nine-hours-woman-shinjuku': { city: 'Tokyo', neighbourhood: 'Shinjuku' },
  'anshin-oyado-akihabara': { city: 'Tokyo', neighbourhood: 'Akihabara' },
  'quintessa-osaka-shinsaibashi': { city: 'Osaka', neighbourhood: 'Shinsaibashi' },
  'niigata-daiichi-hotel': { city: 'Niigata', neighbourhood: '' },
  'nara-hotel': { city: 'Nara', neighbourhood: '' },
  'webase-takamatsu': { city: 'Takamatsu', neighbourhood: '' },
  'yasuda-ryokan': { city: 'Numazu', neighbourhood: '' },
  'shiroyamakan-shirakawa-go': { city: 'Shirakawa', neighbourhood: 'Shirakawa-go' },
  'hotel-tavinos-kyoto': { city: 'Kyoto', neighbourhood: 'Shimogyo' },
  'hotel-cultia-dazaifu': { city: 'Dazaifu', neighbourhood: '' },
  'ookawa-so': { city: 'Aizuwakamatsu', neighbourhood: '' },
  'chaharu-dogo-onsen': { city: 'Matsuyama', neighbourhood: 'Dogo Onsen' },
  'highland-resort-hotel': { city: 'Fujiyoshida', neighbourhood: '' },
  'anshin-oyado-nagoya': { city: 'Nagoya', neighbourhood: 'Sakae' },
};
// Price band for pages without a price line (estimated from the hotel type on the page).
const PRICE_BAND_OVERRIDES = {
  'anshin-oyado-nagoya': 'budget',
  'chaharu-dogo-onsen': 'budget',
  'grand-chariot-135': 'premium',
  'hotel-amanogawa-shirabiso': 'premium',
  'hotel-cultia-dazaifu': 'mid',
  'hotel-fusui-shikaribetsu': 'mid',
  'hotel-tavinos-kyoto': 'mid',
  'kosekiya-annex-ginzan': 'mid',
  'nara-hotel': 'premium',
  'niigata-daiichi-hotel': 'mid',
  'nohga-hotel-akihabara': 'premium',
  'notoya-ryokan-ginzan': 'premium',
  'quintessa-osaka-shinsaibashi': 'mid',
  'shiroyamakan-shirakawa-go': 'premium',
  'teriha-spa-resort': 'mid',
  'webase-takamatsu': 'mid',
  'yado-popeye-futami': 'budget',
  'magokoro-guesthouse-iida': 'premium',
  'oshioso-ryokan': 'premium',
  'book-and-bed-tokyo': 'mid',
  'tavinos-hamamatsucho': 'mid',
};

const USD_TO_JPY = 150;

// Entry price rule: the first price the page quotes decides the band,
// because that is what a traveller actually pays to stay there.
function priceBand(text) {
  const jpy = String(text).match(/[¥￥]\s*([\d,]{3,9})\s*(?:[–—\-~〜]\s*[¥￥]?\s*([\d,]{3,9}))?/);
  if (jpy) {
    const nums = [jpy[1], jpy[2]].filter(Boolean).map((v) => Number(v.replace(/,/g, '')));
    return bandFromLow(Math.min(...nums));
  }
  const usd = String(text).match(/\$\s*([\d,]{2,9})/);
  if (usd) return bandFromLow(Number(usd[1].replace(/,/g, '')) * USD_TO_JPY);
  return null;
}

function bandFromLow(low) {
  if (low < 8000) return 'budget';
  if (low <= 15000) return 'mid';
  if (low <= 30000) return 'premium';
  return 'luxury';
}

function cleanListedName(name) {
  let en = name.split(' · ')[0].trim();
  let jp = '';
  const m = en.match(/^(.*?)\s*\(([^()]*)\)\s*$/);
  if (m) {
    if (hasJapanese(m[2])) { jp = m[2].trim(); en = m[1].trim(); } else en = m[1].trim();
  }
  return { en, jp };
}

function main() {
  const index = parseStayIndex();
  const files = readdirSync(stayDir).filter((f) => f.endsWith('.html')).sort();
  const records = [];
  const warnings = [];

  for (const file of files) {
    const p = parsePage(file);
    const listed = index.get(p.slug) || null;
    const notes = [];

    // ---- names ----
    // Order: our listing name (stay.html) > the page's own name > the page title.
    let nameEn = '';
    let nameJp = p.nameJp || '';
    if (listed && listed.name) {
      const c = cleanListedName(listed.name);
      nameEn = c.en;
      nameJp = nameJp || c.jp;
    }
    if (!nameEn) nameEn = p.pageNameEn;
    if (!nameEn) {
      const t = p.title.split(/[:|]/)[0].replace(JAPANESE_RUN, ' ').replace(/\s+/g, ' ').trim();
      nameEn = t;
    }
    if (!nameEn) { warnings.push(`${p.slug}: no hotel name found`); nameEn = p.slug; }
    if (!nameJp) {
      const m = p.bodyText.match(new RegExp(JAPANESE_RUN.source));
      if (m && /旅館|民宿|別荘|旅籠/.test(m[0])) nameJp = m[0].trim();
    }

    // ---- categories ----
    const categories = new Set();
    for (const tag of listed ? listed.tags : []) {
      const c = CATEGORY_BY_TAG[tag.toLowerCase().trim()];
      if (c) categories.add(c);
    }
    for (const badge of p.badges) {
      const c = CATEGORY_BY_TAG[badge.toLowerCase().trim()];
      if (c) categories.add(c);
    }
    const isRyokan = RYOKAN_RE.test(nameEn) || RYOKAN_RE.test(p.title) ||
      RYOKAN_RE.test(nameJp) || RYOKAN_SLUGS.has(p.slug) ||
      p.badges.some((b) => /ryokan/i.test(b));
    if (isRyokan) categories.add('ryokan');

    // ---- location ----
    const loc = listed ? listed.loc : '';
    const locParts = loc.split(', ').map((s) => s.trim()).filter(Boolean);
    let prefecture = findPrefecture(p.address, loc);
    let city = '';
    let neighbourhood = '';
    const cityFromAddress = (p.address.match(/([A-Za-z]+(?:-[A-Za-z]+)?)-shi\b/) || [])[1];
    if (cityFromAddress) {
      city = cityFromAddress;
      neighbourhood = locParts.length ? locParts.slice(0, -1).join(', ') : '';
    } else if (locParts.length) {
      const last = locParts[locParts.length - 1];
      if (PREFECTURES.includes(last)) {
        prefecture = prefecture || last;
        if (locParts.length === 1) city = locParts[0];
        else { neighbourhood = locParts.slice(0, -2).join(', '); city = locParts[locParts.length - 2]; }
      } else {
        neighbourhood = locParts.slice(0, -1).join(', ');
        city = last;
      }
    }
    const ov = CITY_OVERRIDES[p.slug];
    if (ov) { city = ov.city; if ('neighbourhood' in ov) neighbourhood = ov.neighbourhood; }
    if (!prefecture) warnings.push(`${p.slug}: prefecture not found`);
    if (!city) warnings.push(`${p.slug}: city not found`);

    // ---- price ----
    const computed = priceBand(p.priceText);
    let band = computed;
    let priceNote = p.priceText.slice(0, 240);
    if (!band) {
      band = PRICE_BAND_OVERRIDES[p.slug] || 'mid';
      priceNote = 'Price not stated on the page; band estimated from the hotel type.';
      notes.push('No price line on the page: price band estimated from the hotel type on the page - check in 2-m4.');
    } else if (PRICE_BAND_OVERRIDES[p.slug] && PRICE_BAND_OVERRIDES[p.slug] !== band) {
      notes.push(`Price band set to ${PRICE_BAND_OVERRIDES[p.slug]} by hand (page price would give ${band}) - check in 2-m4.`);
      band = PRICE_BAND_OVERRIDES[p.slug];
    }

    // ---- links ----
    const booking = {
      booking_url: null, // cancelled Booking.com affiliate id - Part 5 fills new links
      agoda_url: p.links.agoda ?? null,
      trip_url: p.links.trip ?? null,
      hotels_url: p.links.hotels ?? null,
    };
    if (p.links.booking) notes.push(`Old Booking.com affiliate link (cancelled aid): ${p.links.booking}`);

    // ---- photos ----
    const ownPhotos = [];
    const heroFile = p.heroSrc ? p.heroSrc.replace(/^\.\.\//, '') : '';
    if (heroFile) {
      ownPhotos.push({
        file: heroFile,
        alt: p.heroAlt || `${nameEn} - hero photo`,
        source_and_licence: 'Existing image of our own site; licence to be confirmed in Part 5.',
      });
    }

    // ---- notes ----
    if (p.nearby) notes.push(`Nearby (from page): ${p.nearby}`);
    if (p.nearestAnimePark) notes.push(`Nearest anime park (from page): ${p.nearestAnimePark}`);
    if (p.access) notes.push(`Access (from page): ${p.access}`);
    if (listed && listed.anime) notes.push(`Listing tagline from stay.html: ${listed.anime}`);
    const gender = p.fields['Gender Policy'] || (p.bodyText.match(/[^.]*\b(women only|men only|male[- ]only|female[- ]only)\b[^.]*\./i) || [])[0];
    if (gender) notes.push(`Gender policy (from page): ${gender.trim().slice(0, 120)}`);
    const badgeAnime = p.badges.filter((b) => !CATEGORY_BY_TAG[b.toLowerCase().trim()]);
    if (badgeAnime.length) notes.push(`Page tags: ${badgeAnime.join(', ')}`);
    const officialSite = Object.entries(p.fields).find(([k]) => /website/i.test(k));
    if (officialSite) notes.push(`Official site on page: ${officialSite[1]}`);
    notes.push('lat/lng not on the page - 2-m4 fills them.');
    notes.push('anime_ids and location_ids are filled in 2-m3 and 2-m6.');

    const record = {
      id: p.slug,
      type: 'hotel',
      country: 'JP',
      status: 'draft',
      sources: [
        {
          url: `https://hotelmanga.com/stay/${p.slug}.html`,
          supports: 'Our own stay page: name, address, price, categories, amenities, nearby places.',
          accessed: ACCESSED,
        },
      ],
      verified_by: null,
      verified_on: null,
      updated: ACCESSED,
      name_en: nameEn,
      name_jp: nameJp,
      categories: [...categories],
      interests: isRyokan ? ['traditional-culture'] : [],
      prefecture: prefecture || '',
      city: city || '',
      neighbourhood,
      lat: null,
      lng: null,
      address: p.address || '',
      price_band: band,
      price_note: priceNote,
      amenities: p.amenities,
      anime_ids: [],
      location_ids: [],
      page: `stay/${p.slug}.html`,
      listed_on_stay: Boolean(listed),
      booking,
      own_photos: ownPhotos,
      notes: notes.join(' '),
    };
    if (!record.categories.length) warnings.push(`${p.slug}: no category found`);
    records.push(record);
  }

  if (write) {
    for (const rec of records) {
      writeFileSync(join(root, 'data', 'hotels', `${rec.id}.json`), `${JSON.stringify(rec, null, 2)}\n`, 'utf8');
    }
    const summary = records.map((r) => ({
      id: r.id, name_en: r.name_en, name_jp: r.name_jp, prefecture: r.prefecture, city: r.city,
      neighbourhood: r.neighbourhood, categories: r.categories, price_band: r.price_band,
      price_note: r.price_note.slice(0, 80), listed: r.listed_on_stay, address: r.address.slice(0, 70),
      amenities: r.amenities, anime_ids: r.anime_ids,
    }));
    writeFileSync(process.env.IMPORT_SUMMARY_OUT || join(root, 'data', 'hotels-summary.json'), `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
  }

  console.log(`${records.length} pages parsed, ${records.filter((r) => r.listed_on_stay).length} listed on stay.html, ${records.filter((r) => r.categories.includes('ryokan')).length} tagged ryokan`);
  console.log(`warnings: ${warnings.length}`);
  warnings.forEach((w) => console.log(' - ' + w));
}

main();
