// Builds the single SQLite database the site queries in the browser.
//
//   tcouch/IAD data/*.json ──loadItems()──▶ .cache/iad.db ──gzip──▶ public/db/iad-<sha8>.db.gz
//   (sparse-fetched into .cache/iad-source)                        public/db/manifest.json
//
// The source data is not kept in this repo; the built .db.gz and manifest
// are committed instead. Options (environment variables):
//   IAD_REPO      source repo URL      (default https://github.com/tcouch/IAD.git)
//   IAD_REF       branch, tag or SHA   (default main)
//   IAD_DATA_DIR  use a local data/ folder instead of fetching
//
// The hashed filename means a data change produces a new URL, so the
// service worker precache and any HTTP caches pick it up cleanly.
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import Database from 'better-sqlite3';
import { loadItems } from './lib/load-items.js';
import { fetchData } from './lib/fetch-data.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const CACHE_DIR = path.join(ROOT, '.cache');
const OUT_DIR = path.join(ROOT, 'public/db');
const DB_PATH = path.join(CACHE_DIR, 'iad.db');

// Coerce the XML-derived values (strings, numbers, arrays, nulls, the odd
// nested object) into plain text for list columns and the search index.
const txt = (v) => {
    if (v == null) return '';
    if (Array.isArray(v)) return v.map(txt).filter(Boolean).join(', ');
    if (typeof v === 'object') return txt(v.Value ?? '');
    return String(v);
};
const orDash = (v) => txt(v) || '-';

// Same display name rule as the old createSearchIndex().
const displayName = (item) =>
    txt(item.Name) || txt(item.ShortTitle) || `${txt(item.Surname)}, ${txt(item.Forename)}`.trim();

const SCHEMA = `
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);

CREATE TABLE academies (
    record_id    TEXT PRIMARY KEY,
    academy_id   TEXT,
    name         TEXT,
    city         TEXT,
    start_date   TEXT,
    end_date     TEXT,
    motto        TEXT,
    member_count INTEGER,
    data         TEXT NOT NULL
);
CREATE TABLE people (
    record_id   TEXT PRIMARY KEY,
    person_id   TEXT,
    name        TEXT,
    title       TEXT,
    lifespan    TEXT,
    nationality TEXT,
    data        TEXT NOT NULL
);
CREATE INDEX people_nationality ON people(nationality);
CREATE TABLE works (
    record_id         TEXT PRIMARY KEY,
    work_id           TEXT,
    name              TEXT,
    language          TEXT,
    publication_place TEXT,
    publication_date  TEXT,
    subjects          TEXT,
    data              TEXT NOT NULL
);

-- Contentless FTS5 indexes: rowid matches the main table's rowid, so the
-- text isn't stored twice. Columns are the fields the old Fuse searchText
-- was built from, kept separate so bm25() can weight them.
CREATE VIRTUAL TABLE academies_fts USING fts5(
    name, alt_name, motto, city,
    content='', tokenize='unicode61 remove_diacritics 2'
);
CREATE VIRTUAL TABLE people_fts USING fts5(
    name, title, nationality, role,
    content='', tokenize='unicode61 remove_diacritics 2'
);
CREATE VIRTUAL TABLE works_fts USING fts5(
    short_title, long_title, subjects, language, place,
    content='', tokenize='unicode61 remove_diacritics 2'
);

-- Indexed-term lists, used by the client's "did you mean" typo fallback.
CREATE VIRTUAL TABLE academies_vocab USING fts5vocab(academies_fts, 'row');
CREATE VIRTUAL TABLE people_vocab    USING fts5vocab(people_fts, 'row');
CREATE VIRTUAL TABLE works_vocab     USING fts5vocab(works_fts, 'row');
`;

let dataDir = process.env.IAD_DATA_DIR;
let source = dataDir ? `local folder ${dataDir}` : null;
if (!dataDir) {
    const repo = process.env.IAD_REPO || 'https://github.com/tcouch/IAD.git';
    const ref = process.env.IAD_REF || 'main';
    const fetched = fetchData({ repo, ref, dir: path.join(CACHE_DIR, 'iad-source') });
    dataDir = fetched.dataDir;
    source = `${repo} @ ${fetched.commit}`;
}

console.log('Loading and enriching records...');
const { academies, people, works } = loadItems(dataDir);

fs.mkdirSync(CACHE_DIR, { recursive: true });
fs.rmSync(DB_PATH, { force: true });
const db = new Database(DB_PATH);
db.pragma('journal_mode = OFF');
db.pragma('synchronous = OFF');
db.pragma('page_size = 4096');
db.exec(SCHEMA);

const ins = {
    academy: db.prepare(`INSERT INTO academies VALUES (?,?,?,?,?,?,?,?,?)`),
    academyFts: db.prepare(`INSERT INTO academies_fts(rowid, name, alt_name, motto, city) VALUES (?,?,?,?,?)`),
    person: db.prepare(`INSERT INTO people VALUES (?,?,?,?,?,?,?)`),
    personFts: db.prepare(`INSERT INTO people_fts(rowid, name, title, nationality, role) VALUES (?,?,?,?,?)`),
    work: db.prepare(`INSERT INTO works VALUES (?,?,?,?,?,?,?,?)`),
    workFts: db.prepare(`INSERT INTO works_fts(rowid, short_title, long_title, subjects, language, place) VALUES (?,?,?,?,?,?)`),
    meta: db.prepare(`INSERT INTO meta VALUES (?,?)`),
};

// searchText was only needed by Fuse; drop it from the stored detail JSON.
const detailJson = ({ searchText, ...rest }) => JSON.stringify(rest);

db.transaction(() => {
    for (const a of academies) {
        const { lastInsertRowid: rowid } = ins.academy.run(
            a.RecordId, txt(a.AcademyId), displayName(a),
            orDash(a.City?.CityItalianName), orDash(a.StartDate), orDash(a.EndDate),
            orDash(a.Motto), a.memberCount || 0, detailJson(a),
        );
        ins.academyFts.run(
            rowid, txt(a.Name), txt(a.AlternativeName), txt(a.Motto),
            `${txt(a.City?.CityItalianName)} ${txt(a.City?.CityEnglishName)}`.trim(),
        );
    }
    for (const p of people) {
        const { lastInsertRowid: rowid } = ins.person.run(
            p.RecordId, txt(p.PersonId), displayName(p),
            orDash(p.PersonalTitle), orDash(p.DateText), orDash(p.Nationality?.Value),
            detailJson(p),
        );
        ins.personFts.run(
            rowid, `${txt(p.Surname)} ${txt(p.Forename)}`.trim(),
            txt(p.PersonalTitle), txt(p.Nationality?.Value), txt(p.Role),
        );
    }
    for (const w of works) {
        const { lastInsertRowid: rowid } = ins.work.run(
            w.RecordId, txt(w.WorkId), displayName(w),
            orDash(w.Language), orDash(w.City?.PublicationPlaceItalianName), orDash(w.DateText),
            orDash(w.Subjects), detailJson(w),
        );
        ins.workFts.run(
            rowid, txt(w.ShortTitle), txt(w.LongTitle), txt(w.Subjects),
            txt(w.Language), txt(w.City?.PublicationPlaceItalianName),
        );
    }
    ins.meta.run('academies', String(academies.length));
    ins.meta.run('people', String(people.length));
    ins.meta.run('works', String(works.length));
})();

for (const t of ['academies_fts', 'people_fts', 'works_fts']) {
    db.exec(`INSERT INTO ${t}(${t}) VALUES('optimize')`);
}
db.exec('VACUUM');
db.close();

// Compress and publish under a content-hashed name.
const raw = fs.readFileSync(DB_PATH);
const sha256 = crypto.createHash('sha256').update(raw).digest('hex');
const gz = zlib.gzipSync(raw, { level: 9 });
const file = `iad-${sha256.slice(0, 8)}.db.gz`;

fs.mkdirSync(OUT_DIR, { recursive: true });
for (const f of fs.readdirSync(OUT_DIR)) {
    if (/^iad-[0-9a-f]{8}\.db\.gz$/.test(f) && f !== file) fs.rmSync(path.join(OUT_DIR, f));
}
fs.writeFileSync(path.join(OUT_DIR, file), gz);
// No timestamps here or in the DB: an unchanged dataset rebuilds to identical
// files, so a deploy without data changes doesn't make clients re-download.
const manifest = { file, sha256, bytes: raw.length, gzBytes: gz.length };
fs.writeFileSync(path.join(OUT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

const mb = (n) => `${(n / 1024 / 1024).toFixed(2)} MB`;
console.log('Build complete!');
console.log(`- Academies: ${academies.length}`);
console.log(`- People:    ${people.length}`);
console.log(`- Works:     ${works.length}`);
console.log(`- Database:  ${mb(raw.length)} (${mb(gz.length)} gzipped) -> public/db/${file}`);
console.log(`- Source:    ${source}`);
