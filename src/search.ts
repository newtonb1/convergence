import type { Trait } from "./types";

// Autocomplete matching over player-facing names and synonyms only (never raw UK Biobank titles).
// Tolerates word endings ("smokes" ~ "smoking") and typos ("colesterol" ~ "cholesterol"), so a player
// who has the right idea doesn't need to know exactly how the game words it.

export const norm = (s: string) => s.toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9]+/g, " ").trim();

const SUFFIXES = ["ingly", "ings", "ing", "iness", "ness", "ions", "ion", "ives", "ive", "ers", "er", "ies", "es", "ed", "ly", "s", "e", "y"];

/** Crude stemmer: strips one common ending, keeping at least 3 letters. */
export function stem(w: string): string {
  for (const suf of SUFFIXES) {
    if (w.length - suf.length >= 3 && w.endsWith(suf)) return w.slice(0, -suf.length);
  }
  return w;
}

/** Optimal string alignment distance (Levenshtein plus adjacent swaps), capped for speed. */
export function editDistance(a: string, b: string, cap = 3): number {
  if (Math.abs(a.length - b.length) > cap) return cap + 1;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    let rowMin = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      rowMin = Math.min(rowMin, d[i][j]);
    }
    if (rowMin > cap) return cap + 1;
  }
  return d[a.length][b.length];
}

/** Typos allowed for a word of this length: none under 5 letters, 1 up to 7, 2 beyond. Loose is for "did you mean". */
const allowed = (len: number, loose: boolean) => (loose ? (len < 5 ? 1 : len < 8 ? 2 : 3) : len < 5 ? 0 : len < 8 ? 1 : 2);

/**
 * How well one query word fits one phrase word: 0 exact, 1 same stem, 2 prefix (still typing),
 * 3+ typo distance; null if it doesn't fit.
 */
function wordFit(q: string, w: string, isLast: boolean, loose: boolean): number | null {
  if (q === w) return 0;
  if (stem(q) === stem(w)) return 1;
  if (w.startsWith(q) && (isLast || q.length >= 3)) return 2;
  // Short words are too easy to hit by accident ("gout" ~ "out"), so the shorter word sets the allowance.
  const max = allowed(Math.min(q.length, w.length), loose);
  if (max === 0) return null;
  let best = editDistance(q, w, max);
  // While typing, compare against the start of the word too ("cholestr" ~ "cholesterol").
  if (isLast && q.length >= 5 && w.length > q.length) best = Math.min(best, editDistance(q, w.slice(0, q.length), max));
  const sq = stem(q), sw = stem(w);
  if (Math.min(sq.length, sw.length) >= 5) best = Math.min(best, editDistance(sq, sw, max));
  return best <= max ? 2 + best : null;
}

/** Score a whole phrase: every query word must fit some word of the phrase; the worst fit counts. */
function phraseFit(qWords: string[], phrase: string, loose: boolean): number | null {
  const words = phrase.split(" ");
  let worst = 0;
  for (let i = 0; i < qWords.length; i++) {
    let best: number | null = null;
    for (const w of words) {
      const f = wordFit(qWords[i], w, i === qWords.length - 1, loose);
      if (f !== null && (best === null || f < best)) best = f;
    }
    if (best === null) return null;
    worst = Math.max(worst, best);
  }
  return worst;
}

export interface Match {
  t: Trait;
  score: number; // lower is better
  via: string | null; // the synonym that matched, shown when the name itself didn't
}

export function matchTrait(t: Trait, q: string, loose = false): Match | null {
  const qWords = q.split(" ").filter(Boolean);
  if (!qWords.length) return null;
  const name = norm(t.name);
  if (name === q) return { t, score: 0, via: null };
  let best: Match | null = null;
  const consider = (phrase: string, via: string | null) => {
    const f = phrase === q ? -0.5 : phrase.startsWith(q) ? 0 : phraseFit(qWords, phrase, loose);
    if (f === null) return;
    // Names beat synonyms at the same quality.
    const score = 1 + f * 2 + (via ? 1 : 0);
    if (!best || score < best.score) best = { t, score, via };
  };
  consider(name, null);
  for (const s of t.synonyms) consider(norm(s), s);
  return best;
}

// Scores from matchTrait: 1 + 2 * fit (+1 via a synonym). Fit 3 = one typo, 4 = two typos.
const ONE_TYPO = 7;
const TWO_TYPOS = 9;

export function search(traits: Trait[], query: string, limit: number, loose = false): Match[] {
  const q = norm(query);
  const all = traits
    .map((t) => matchTrait(t, q, loose))
    .filter((m): m is Match => m !== null)
    .sort((a, b) => a.score - b.score || a.t.name.length - b.t.name.length || a.t.name.localeCompare(b.t.name));
  // Once something matches cleanly, drop the looser typo matches that would only add noise.
  const clean = all.length > 0 && all[0].score < ONE_TYPO;
  return (clean ? all.filter((m) => m.score < TWO_TYPOS) : all).slice(0, limit);
}

// ---- miss log (play-testing aid) -----------------------------------------------

const MISS_KEY = "rgdle:misses";

export function logMiss(query: string, answerName: string) {
  try {
    const list = loadMisses();
    list.push({ q: query, answer: answerName, at: new Date().toISOString() });
    localStorage.setItem(MISS_KEY, JSON.stringify(list.slice(-500)));
  } catch {
    /* storage unavailable */
  }
}

export interface Miss {
  q: string;
  answer: string;
  at: string;
}

export function loadMisses(): Miss[] {
  try {
    const v = JSON.parse(localStorage.getItem(MISS_KEY) ?? "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

export function clearMisses() {
  try {
    localStorage.removeItem(MISS_KEY);
  } catch {
    /* storage unavailable */
  }
}
