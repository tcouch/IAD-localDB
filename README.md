# Italian Academies Database (SQLite WASM proof of concept)

A static React application for exploring the history of Italian academies, their members, and works from the Renaissance and early modern periods.

This is a proof-of-concept fork of [tcouch/IAD](https://github.com/tcouch/IAD). The UI is the same, but the data layer is different:

| | Original IAD | This POC |
|---|---|---|
| Data | ~8.6k per-record JSON files + 3 Fuse.js index files | **One SQLite database** (`public/db/iad-<hash>.db.gz`) |
| Search | Fuse.js fuzzy search over a `searchText` string | **SQLite FTS5**: word/prefix matching, accent-insensitive, BM25 relevance ranking, "did you mean" typo fallback |
| Queries | Fetch JSON, filter in JS | SQL in a Web Worker via [SQLite WASM](https://sqlite.org/wasm) |
| Offline | No | **Yes**: a service worker precaches the app and database; images are cached as they're viewed |

## How it works

```
tcouch/IAD data/*.json ──npm run build-db──▶ public/db/iad-<sha8>.db.gz + manifest.json (committed)
                                         │
browser:  src/db/client.js ──postMessage──▶ src/db/worker.js
          (React, TanStack Query)            ├─ fetch manifest + DB (via service worker cache)
                                             ├─ gunzip if needed, sqlite3_deserialize → in-memory DB
                                             └─ run SQL / FTS5 search (src/db/search.js)
```

- **Build** (`scripts/build-db.js`):
  - Fetches only the `data/` folder of [tcouch/IAD](https://github.com/tcouch/IAD) (sparse, shallow git checkout into `.cache/`). The raw data is not kept in this repo; the built `.db.gz` and `manifest.json` are committed instead.
  - Loads and enriches records with the original logic, moved unchanged into `scripts/lib/load-items.js`.
  - Writes one table per type: list columns plus a `data` column holding the full record JSON, so detail pages get exactly what the old `items/*.json` files contained.
  - Adds contentless FTS5 indexes (`unicode61 remove_diacritics 2`) and `fts5vocab` term lists for the typo fallback.
  - The output is gzipped and named by content hash. The build has no timestamps, so unchanged data rebuilds to identical bytes, and a deploy without data changes doesn't make clients re-download.
- **Client**:
  - The DB is opened in memory (`sqlite3_deserialize`), not stored in OPFS. It's small (12 MB) and read-only, and the service worker already caches it for offline use, so a persistent OPFS copy would only save the ~150 ms load per page while adding version/update handling and, with the `opfs-sahpool` VFS, one-tab-at-a-time locking. It also needs no COOP/COEP headers, which GitHub Pages can't send and the `opfs` VFS would require. OPFS becomes worthwhile for databases too large to hold in memory, or for user-writable data.
  - The worker accepts the `.gz` whether the host decompresses it (`Content-Encoding: gzip`) or serves it raw, as GitHub Pages does.
- **Search** (`src/db/search.js`):
  - Each word becomes a prefix term and all words must match. Columns are weighted with `bm25()`.
  - If a search returns nothing, each unknown word is replaced by the closest indexed term. The edit distance counts adjacent swaps as one edit, and whole-word matches beat prefix matches. The search then re-runs, and the UI shows "Showing results for …".
- **Service worker** (`vite-plugin-pwa`, `vite.config.js`):
  - Precaches the app shell, `sqlite3.wasm` and the DB.
  - Serves `index.html` for navigations, so deep links work offline.
  - Uses a `CacheFirst` runtime cache for images (~650 MB in total, so they're never downloaded up front). Images load from the original site in CORS mode (`crossOrigin="anonymous"`), so they're cached as normal responses rather than opaque ones, which Chrome pads to ~7 MB each in its storage quota.
  - When a new version is deployed, the header shows **Update available: reload**; nothing changes under the user mid-session.
- **Installable app**: a web app manifest (name, `display: standalone`, icons) lets Android/desktop Chrome and Edge offer **Install app**, and iOS "Add to Home Screen" uses the Apple touch icon. `start_url` and `scope` follow `VITE_BASE_PATH`. The icon set (192/512 px, maskable, Apple touch, favicon) is generated at build time from `public/icon.svg` by `@vite-pwa/assets-generator` (`pwa-assets.config.js`); edit the SVG and rebuild to change it.

### Original vs SQLite

Measured on this dataset (587 academies, 7,099 people, 911 works). Search times are per query in Node 24, with the same engine code the browser runs. In the browser, add about 1–2 ms for the worker round trip.

| | Original (JSON + Fuse.js) | SQLite WASM |
|---|---|---|
| Download before first list page | 3 indexes: 1.99 MB raw / **312 KB gzip** | DB 11.7 MB raw / **1.71 MB gzip** + `sqlite3.wasm` **398 KB gzip** |
| Detail page | 1 extra request (1–11 KB gzip) | None: already in the DB |
| Setup per list page | Fuse index build 3–6 ms | None (DB opened once, ~150 ms) |
| Search: `ranuzzi` / `nicolo` / `count` (people) | 10.1 / 8.8 / 7.5 ms | 0.4 / 0.6 / 1.6 ms |
| Search: `tasso torquato` (people) | 19.5 ms, 2 hits | 0.1 ms, 1 hit |
| Search: `poetry bologna` (works) | 0 hits | 23 hits |
| Search: `bologna` (academies) | 27 hits (Fuse ranks matches late in the text as too distant) | 62 hits |
| Typos: `Ranuzi`, `Gelaty`, `poetyr` | Found / found / **0 hits** | Corrected to ranuzzi / gelati / poetry |
| Works offline | No | Yes |

**Summary:** SQLite downloads more data on the first visit, about 2.1 MB in total. It's then cached by the service worker, and in exchange search is 5–100× faster on the larger collections, multi-word queries work, and the whole site works offline. Fuse.js is still a good fit for small lists where loose fuzzy matching matters more than precision.

## Setup

Prerequisites: Node.js 18+ (24 recommended) and git.

```bash
npm install
npm run dev          # http://localhost:3000 (uses the committed public/db/)
```

### Rebuilding the database

The raw data isn't kept in this repo. `build-db` fetches only the `data/` folder from [tcouch/IAD](https://github.com/tcouch/IAD), using a sparse, shallow git checkout in `.cache/iad-source`; that's about 6 MB, and the images are skipped. Run it when the upstream data changes, then commit `public/db/`:

```bash
npm run build-db                             # tcouch/IAD @ main (≈7 s)
IAD_REF=<branch|tag|sha> npm run build-db    # a specific upstream version
IAD_DATA_DIR=../IAD/data npm run build-db    # a local data/ folder instead
IAD_REPO=<git url> npm run build-db          # a fork
```

The output prints the upstream commit it was built from; include it in your commit message. Unchanged data rebuilds to the same file and hash, so there's nothing to commit and visitors don't re-download.

The service worker isn't active under `npm run dev`. To try caching, offline use and the update prompt:

```bash
VITE_BASE_PATH=/IAD/ npm run build
VITE_BASE_PATH=/IAD/ npm run preview   # http://localhost:4173/IAD/
```

Then in DevTools:
- **Application → Service workers / Cache storage** shows the precache and `iad-images`.
- **Network → Offline**, then reload any page and search: everything should still work.

## Project structure

```
├── public/
│   ├── db/                   # Built by npm run build-db, committed: iad-<sha8>.db.gz + manifest.json
│   └── icon.svg              # App icon (laurel wreath and book); PNG icons are generated from it
├── scripts/
│   ├── build-db.js           # Builds the SQLite database
│   └── lib/
│       ├── fetch-data.js     # Sparse-fetches data/ from tcouch/IAD
│       └── load-items.js     # Record loading/normalising/enrichment (from the original build-data.js)
├── src/
│   ├── db/
│   │   ├── worker.js         # Web Worker: downloads + opens the DB, runs queries
│   │   ├── search.js         # FTS5 query building, ranking, typo fallback
│   │   ├── client.js         # Main-thread RPC + load-status store
│   │   └── queries.js        # App data API used by the routes
│   ├── components/           # DbStatus (header pill), SearchMeta
│   ├── hooks/useListSearch.js
│   ├── routes/               # Pages (unchanged apart from data fetching)
│   └── main.jsx
├── pwa-assets.config.js      # Icon sizes/padding generated from public/icon.svg
└── vite.config.js            # Service worker and web app manifest (vite-plugin-pwa) config
```

## Routes

- `/`: home page with collection counts
- `/academies`, `/academies/{id}`
- `/people`, `/people/{id}`
- `/works`, `/works/{id}`

## Deployment

`.github/workflows/deploy.yml` uses the committed database (it doesn't fetch or rebuild data), builds with `VITE_BASE_PATH=/<repo-name>/` and deploys `dist/` to GitHub Pages. The existing `404.html` redirect still handles first-visit deep links. Once the service worker is installed, it serves deep links itself.

## Image support

Images aren't kept in this repo. They're loaded from the original IAD site (`https://tcouch.github.io/IAD/images/{RecordId}_{ImageId}_{version}.jpg`), which sends `Access-Control-Allow-Origin: *`. To use another host, set `VITE_IMAGE_BASE_URL` at build time, e.g. `VITE_IMAGE_BASE_URL=https://example.org/IAD npm run build`. The host must allow CORS, or the images won't display.
