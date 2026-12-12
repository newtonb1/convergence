// Everything the game keeps in the browser: the daily round, the current practice round, and daily stats.
// Every read and write is guarded, so a blocked or full storage just means nothing survives a reload.

import { MAX_GUESSES } from "./config";
import { todayString } from "./puzzle";

/** Guesses plus, for each hint, the guess count when the player clicked SHOW (null: not revealed). */
export interface Round {
  guesses: number[];
  hints: [number | null, number | null];
}
export const emptyRound = (): Round => ({ guesses: [], hints: [null, null] });

function read(key: string): unknown {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable */
  }
}

function parseRound(v: unknown, known: (id: number) => boolean): Round {
  const o = (v ?? {}) as { guesses?: unknown; hints?: unknown };
  const guesses = Array.isArray(o.guesses) ? o.guesses.filter((x): x is number => typeof x === "number" && known(x)) : [];
  const h = Array.isArray(o.hints) ? o.hints : [];
  const at = (x: unknown) => (typeof x === "number" && x >= 0 ? x : null);
  return { guesses, hints: [at(h[0]), at(h[1])] };
}

// ---- daily ---------------------------------------------------------------------

// Bump the version whenever trait ids change meaning or the answer pool changes (v2: concepts replaced families;
// v3: the wedges were rebalanced and traits added, which moves the daily answers), so old saves are ignored.
// Stats keep their own key: a finished day stays counted.
const dailyKey = (date: string) => `rgdle:v3:daily:${date}`;
export const loadDaily = (date: string, known: (id: number) => boolean) => parseRound(read(dailyKey(date)), known);
export const saveDaily = (date: string, r: Round) => write(dailyKey(date), r);

// ---- practice ------------------------------------------------------------------

const PRACTICE_KEY = "rgdle:v3:practice"; // v3: the answer pool changed, so a round in progress may not match
export interface PracticeRound extends Round {
  seed: string;
}
export function loadPractice(known: (id: number) => boolean): PracticeRound | null {
  const v = read(PRACTICE_KEY) as { seed?: unknown } | null;
  if (!v || typeof v.seed !== "string") return null;
  return { seed: v.seed, ...parseRound(v, known) };
}
export const savePractice = (r: PracticeRound) => write(PRACTICE_KEY, r);
export const newSeed = () => Math.random().toString(36).slice(2, 10);

// ---- daily stats -----------------------------------------------------------------

/** One finished daily per date, so a day can never count twice. */
export interface DayResult {
  found: boolean;
  guesses: number;
}
export type Results = Record<string, DayResult>;
const STATS_KEY = "rgdle:v2:stats";

export function loadResults(): Results {
  const v = read(STATS_KEY) as { results?: unknown } | null;
  const out: Results = {};
  if (v && typeof v.results === "object" && v.results) {
    for (const [date, r] of Object.entries(v.results as Record<string, unknown>)) {
      const o = r as { found?: unknown; guesses?: unknown };
      if (/^\d{4}-\d{2}-\d{2}$/.test(date) && typeof o?.found === "boolean" && typeof o?.guesses === "number")
        out[date] = { found: o.found, guesses: o.guesses };
    }
  }
  return out;
}

/** Stores the day's result unless that date already has one. Returns the (possibly unchanged) results. */
export function recordResult(date: string, r: DayResult): Results {
  const results = loadResults();
  if (results[date]) return results;
  results[date] = r;
  write(STATS_KEY, { results });
  return results;
}

// Dates are the same local YYYY-MM-DD strings the daily puzzle uses.
const parseDate = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const shift = (s: string, days: number) => {
  const d = parseDate(s);
  d.setDate(d.getDate() + days);
  return todayString(d);
};

export interface Stats {
  played: number;
  winPct: number;
  streak: number;
  best: number;
  dist: number[]; // index 0 = found in 1 guess ... index MAX_GUESSES-1 = found in 15
}

export function computeStats(results: Results, today: string): Stats {
  const dates = Object.keys(results).sort();
  const played = dates.length;
  const found = dates.filter((d) => results[d].found).length;
  const dist = Array.from({ length: MAX_GUESSES }, () => 0);
  for (const d of dates) {
    const r = results[d];
    if (r.found && r.guesses >= 1 && r.guesses <= MAX_GUESSES) dist[r.guesses - 1]++;
  }
  // Current streak: consecutive found days ending today. A miss or a skipped day breaks it.
  let streak = 0;
  for (let d = today; results[d]?.found; d = shift(d, -1)) streak++;
  // Best: the longest run of consecutive found dates.
  let best = 0;
  let run = 0;
  let prev: string | null = null;
  for (const d of dates) {
    if (!results[d].found) {
      run = 0;
    } else {
      run = prev !== null && shift(prev, 1) === d && results[prev].found ? run + 1 : 1;
      best = Math.max(best, run);
    }
    prev = d;
  }
  return { played, winPct: played ? Math.round((found / played) * 100) : 0, streak, best: Math.max(best, streak), dist };
}

/** Milliseconds until the next daily: local midnight after `date`, the same boundary todayString uses. */
export function msUntilNextDaily(date: string, now = Date.now()): number {
  return Math.max(0, parseDate(shift(date, 1)).getTime() - now);
}

/** "11 DEC 2026" */
export function shareDate(date: string): string {
  const d = parseDate(date);
  const mon = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"][d.getMonth()];
  return `${String(d.getDate()).padStart(2, "0")} ${mon} ${d.getFullYear()}`;
}
