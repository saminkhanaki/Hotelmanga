# HotelManga web (new site, Part 1)

Astro static site, built from `../data/index.json`. The old hand-written site in the repo root is untouched and still what production serves.

```
cd web
npm install
npm run dev      # http://localhost:4321
npm run build    # output in web/dist
```

Deploy: Cloudflare Pages project "hotelmanga-preview", root directory `web`, build command `npm run build`, output `dist`. The preview sends `noindex` (see `public/_headers`, `public/robots.txt`); remove both at go-live (Part 1-m7).
