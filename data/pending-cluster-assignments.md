# Hotels waiting for a cluster (extra points not yet stored)

Extra points live in `cluster_scores` of the hotel record, one entry per cluster. These hotels have an anime
extra point (2026-12-25 rules) but no suitable cluster in their area yet. When a cluster is created near them,
add the entry below to the hotel's `cluster_scores`, then run `node scripts/cluster-links.mjs --write`,
`node scripts/build-index.mjs --write` and `node scripts/validate-data.mjs`.

| hotel id | area | anime | category | extra_points | extra_direct |
|---|---|---|---|---|---|
| nesta-resort-kobe | Hyogo / Kobe (Nesta Resort, 34.8158, 135.0591) | attack-on-titan | seasonal collaboration rooms | 3 | false |
| hotel-new-grand | Kanagawa / Yokohama (Yamashita, 35.4448, 139.6496) | detective-conan | seasonal collaboration | 3 | false |

Source: owner's list of 2026-12-25 (Samin). Nearest existing clusters are too far (Nesta: c059 Awaji 27 km; New Grand: c035 Tokorozawa 42 km).
