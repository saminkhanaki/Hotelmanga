// Runs before dev/build. 1) publishes the planner index at /data/index.json.
// 2) writes robots.txt and _headers: the test site is noindex unless HM_INDEXABLE=1
//    (set that only at go-live, Part 1-m7).
import { mkdirSync, copyFileSync, writeFileSync, rmSync } from 'node:fs';
const pub = new URL('../public/', import.meta.url);
mkdirSync(new URL('data/', pub), { recursive: true });
copyFileSync(new URL('../../data/index.json', import.meta.url), new URL('data/index.json', pub));
copyFileSync(new URL('../../data/travel-matrix.json', import.meta.url), new URL('data/travel-matrix.json', pub)); // read by the plan engine routes (/api/plan/*)
if (process.env.HM_INDEXABLE === '1') {
  writeFileSync(new URL('robots.txt', pub), 'User-agent: *\nAllow: /\n\nSitemap: https://hotelmanga.com/sitemap-index.xml\n');
  rmSync(new URL('_headers', pub), { force: true });
  console.log('prepare-public: INDEXABLE (live)');
} else {
  writeFileSync(new URL('robots.txt', pub), 'User-agent: *\nDisallow: /\n');
  writeFileSync(new URL('_headers', pub), '/*\n  X-Robots-Tag: noindex, nofollow\n');
  console.log('prepare-public: noindex (test site)');
}
