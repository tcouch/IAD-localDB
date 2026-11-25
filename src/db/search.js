// FTS5 search with a "did you mean" fallback. Runs inside the DB worker.

// Per-table search config. `weights` are bm25() column weights, in the
// order the columns were declared in scripts/build-db.js.
export const TABLES = {
  academies: {
    fts: 'academies_fts',
    vocab: 'academies_vocab',
    weights: [10, 5, 2, 3], // name, alt_name, motto, city
    select: `t.record_id AS id, t.name, t.city, t.start_date AS startDate,
             t.end_date AS endDate, t.motto, t.member_count AS memberCount`,
    filters: {},
  },
  people: {
    fts: 'people_fts',
    vocab: 'people_vocab',
    weights: [10, 3, 2, 1], // name, title, nationality, role
    select: `t.record_id AS id, t.name, t.title, t.lifespan, t.nationality`,
    filters: { nationality: 't.nationality = ?' },
  },
  works: {
    fts: 'works_fts',
    vocab: 'works_vocab',
    weights: [10, 4, 2, 1, 2], // short_title, long_title, subjects, language, place
    select: `t.record_id AS id, t.name, t.language, t.publication_place AS publicationPlace,
             t.publication_date AS publicationDate, t.subjects`,
    filters: {},
  },
};

// Mirrors the index's `unicode61 remove_diacritics 2` tokenizer closely
// enough for matching user input against indexed terms.
export const normalise = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
export const tokenise = (q) => normalise(q).match(/[\p{L}\p{N}]+/gu) ?? [];

// Every word is a prefix match and all words must match (FTS5's implicit AND).
const toMatch = (tokens) => tokens.map((t) => `"${t}"*`).join(' ');

export function runSearch(db, table, q = '', filters = {}) {
  const cfg = TABLES[table];
  if (!cfg) throw new Error(`Unknown table: ${table}`);
  const tokens = tokenise(q);

  const where = [];
  const params = [];
  for (const [key, value] of Object.entries(filters)) {
    if (value && cfg.filters[key]) {
      where.push(cfg.filters[key]);
      params.push(value);
    }
  }

  const exec = (toks) => {
    if (toks.length === 0) {
      const sql = `SELECT ${cfg.select} FROM ${table} t
                   ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
                   ORDER BY t.name COLLATE NOCASE`;
      return db.selectObjects(sql, params);
    }
    const sql = `SELECT ${cfg.select}
                 FROM ${cfg.fts} f JOIN ${table} t ON t.rowid = f.rowid
                 WHERE ${cfg.fts} MATCH ? ${where.length ? 'AND ' + where.join(' AND ') : ''}
                 ORDER BY bm25(${cfg.fts}, ${cfg.weights.join(', ')})`;
    return boostExactNames(db.selectObjects(sql, [toMatch(toks), ...params]), toks);
  };

  let rows = exec(tokens);
  let correctedQuery = null;

  if (rows.length === 0 && tokens.length > 0) {
    const fixed = correctTokens(db, cfg, tokens);
    if (fixed) {
      const retry = exec(fixed);
      if (retry.length > 0) {
        rows = retry;
        correctedQuery = fixed.join(' ');
      }
    }
  }
  return { rows, correctedQuery };
}

// Move rows whose name/title is exactly the query (same words, ignoring case,
// accents and punctuation) to the top, e.g. "rime" → the work titled "Rime",
// "tasso torquato" → "Tasso, Torquato". The rest keep their bm25 order.
function boostExactNames(rows, toks) {
  const q = toks.join(' ');
  const exact = [];
  const rest = [];
  for (const row of rows) (tokenise(row.name ?? '').join(' ') === q ? exact : rest).push(row);
  return exact.length ? exact.concat(rest) : rows;
}

// ---- Typo fallback -------------------------------------------------------

const vocabCache = new Map();

function loadVocab(db, cfg) {
  if (!vocabCache.has(cfg.vocab)) {
    // Most common terms first, so ties in edit distance favour them.
    const terms = db.selectValues(`SELECT term FROM ${cfg.vocab} ORDER BY doc DESC`);
    vocabCache.set(cfg.vocab, terms);
  }
  return vocabCache.get(cfg.vocab);
}

// Replace each token that matches no indexed term (as a prefix) with the
// closest term by edit distance. Returns null if nothing could be fixed.
function correctTokens(db, cfg, tokens) {
  const vocab = loadVocab(db, cfg);
  let changed = false;
  const out = tokens.map((tok) => {
    if (vocab.some((term) => term.startsWith(tok))) return tok;
    const best = closestTerm(tok, vocab);
    if (best) changed = true;
    return best ?? tok;
  });
  return changed ? out : null;
}

// Score = edit distance to the whole term, or to a same-length prefix of it
// plus 0.5 (so "accadem" → "accademia" works, but a whole-word match at the
// same distance wins). Vocab is ordered by document frequency, so on a tie
// the more common term is kept.
function closestTerm(tok, vocab) {
  const maxDist = tok.length <= 3 ? 0 : tok.length <= 5 ? 1 : 2;
  if (maxDist === 0) return null;
  let best = null;
  let bestScore = maxDist + 1;
  for (const term of vocab) {
    if (tok.length - term.length > maxDist) continue;
    let score = Math.abs(term.length - tok.length) <= maxDist ? editDistance(tok, term) : Infinity;
    if (term.length > tok.length) {
      score = Math.min(score, editDistance(tok, term.slice(0, tok.length)) + 0.5);
    }
    if (score <= maxDist + 0.5 && score < bestScore) {
      bestScore = score;
      best = term;
      if (score === 1) break; // 0 is impossible: an exact term would have prefix-matched
    }
  }
  return best;
}

// Optimal string alignment distance: Levenshtein plus adjacent
// transpositions counted as one edit ("poetyr" → "poetry" = 1).
function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[a.length][b.length];
}
