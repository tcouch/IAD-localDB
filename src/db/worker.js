// Web Worker that owns the SQLite database.
//
// On start it fetches public/db/manifest.json, downloads the (gzipped)
// database it points to, and deserialises it into an in-memory SQLite DB.
// The DB is small and read-only, so it's kept in memory rather than OPFS:
// no copy to version and clean up, no cross-tab locking (opfs-sahpool), and
// no COOP/COEP headers (the opfs VFS needs them; GitHub Pages can't send
// them). Repeat visits are fast because the service worker serves both
// files from its precache.
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { runSearch } from './search.js';

const BASE = import.meta.env.BASE_URL; // e.g. "/" or "/IAD/"

let info = null;
const ready = init().catch((err) => {
  postMessage({ type: 'error', message: String(err?.message ?? err) });
  throw err;
});

async function init() {
  const t0 = performance.now();
  const [sqlite3, { bytes, manifest }] = await Promise.all([
    sqlite3InitModule({ print: () => {}, printErr: console.error }),
    download(),
  ]);

  const db = new sqlite3.oo1.DB(':memory:', 'c');
  const { capi, wasm } = sqlite3;
  const p = wasm.allocFromTypedArray(bytes);
  const rc = capi.sqlite3_deserialize(
    db.pointer, 'main', p, bytes.byteLength, bytes.byteLength,
    capi.SQLITE_DESERIALIZE_FREEONCLOSE | capi.SQLITE_DESERIALIZE_READONLY,
  );
  db.checkRc(rc);

  const meta = Object.fromEntries(db.selectArrays('SELECT key, value FROM meta'));
  info = {
    sqliteVersion: sqlite3.version.libVersion,
    dbBytes: bytes.byteLength,
    downloadBytes: manifest.gzBytes,
    loadMs: Math.round(performance.now() - t0),
    version: manifest.sha256.slice(0, 8),
    counts: { academies: +meta.academies, people: +meta.people, works: +meta.works },
  };
  postMessage({ type: 'ready', info });
  return db;
}

async function download() {
  const manifest = await (await fetch(`${BASE}db/manifest.json`)).json();
  const res = await fetch(`${BASE}db/${manifest.file}`);
  if (!res.ok) throw new Error(`Database download failed: ${res.status}`);

  // Stream the body so the UI can show progress on a first visit. If the
  // server marked the .gz as Content-Encoding: gzip, the browser hands us the
  // decompressed bytes, so measure against the raw size instead.
  const total = res.headers.get('content-encoding') ? manifest.bytes : manifest.gzBytes;
  const reader = res.body.getReader();
  const chunks = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    postMessage({ type: 'progress', loaded, total });
  }
  let bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());

  // If the host sent the .gz as-is (GitHub Pages does), gunzip it here.
  // If something upstream already decoded it, the magic bytes won't match.
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  }
  return { bytes, manifest };
}

onmessage = async ({ data: { id, op, args } }) => {
  try {
    const db = await ready;
    const t0 = performance.now();
    let result;
    switch (op) {
      case 'info':
        result = info;
        break;
      case 'query':
        result = db.selectObjects(args.sql, args.params ?? []);
        break;
      case 'search':
        result = runSearch(db, args.table, args.q, args.filters);
        break;
      default:
        throw new Error(`Unknown op: ${op}`);
    }
    postMessage({ id, result, ms: performance.now() - t0 });
  } catch (err) {
    postMessage({ id, error: String(err?.message ?? err) });
  }
};
