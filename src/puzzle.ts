import { ANCHOR_MAX_RG, ANCHOR_MAX_SE } from "./config";
import type { Anchor, Data, Trait } from "./types";

// ---- seeded randomness -------------------------------------------------------

export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function rngFrom(seed: string): () => number {
  let a = hashString(seed);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- rg lookups --------------------------------------------------------------

export function rgOf(data: Data, a: number, b: number): number | null {
  const i = data.index.get(a);
  const j = data.index.get(b);
  if (i === undefined || j === undefined) return null;
  return data.rg[i][j];
}

export function seOf(data: Data, a: number, b: number): number | null {
  const i = data.index.get(a);
  const j = data.index.get(b);
  if (i === undefined || j === undefined) return null;
  return data.se[i][j];
}

export interface Ranking {
  rank: Map<number, number>; // 1 = closest; families with no rg estimate have no rank
  total: number;
}

export function rankAll(data: Data, answerId: number): Ranking {
  const rows = data.traits
    .filter((t) => t.id !== answerId)
    .map((t) => ({ id: t.id, rg: rgOf(data, answerId, t.id) }))
    .filter((r): r is { id: number; rg: number } => r.rg !== null)
    .sort((a, b) => b.rg - a.rg);
  const rank = new Map<number, number>();
  rows.forEach((r, i) => rank.set(r.id, i + 1));
  return { rank, total: rows.length };
}

// ---- answers -----------------------------------------------------------------

/** Answer pool: familiar and answerable; falls back to answerable only if nothing is marked familiar. */
export function answerPool(traits: Trait[]): Trait[] {
  let pool = traits.filter((t) => t.answerable && t.familiar);
  if (pool.length === 0) pool = traits.filter((t) => t.answerable);
  if (pool.length === 0) pool = traits;
  return [...pool].sort((a, b) => a.id - b.id);
}

export function todayString(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function dailyAnswer(pool: Trait[], date: string): number {
  return pool[hashString(`rgdle-daily-${date}`) % pool.length].id;
}

export function randomAnswer(pool: Trait[], seed: string): number {
  return pool[Math.floor(rngFrom(seed)() * pool.length)].id;
}

export const isWin = (guessId: number, answerId: number) => guessId === answerId;

// ---- anchors -----------------------------------------------------------------

export interface Band {
  name: string;
  lo: number;
  hi: number;
}

export const BANDS: Band[] = [
  { name: "Warm", lo: 0.35, hi: 0.6 },
  { name: "Mild", lo: 0.15, hi: 0.35 },
  { name: "Neutral", lo: -0.1, hi: 0.1 },
  { name: "Negative", lo: -1, hi: -0.15 },
];

export function bandOf(rg: number): string {
  for (const b of BANDS) if (rg >= b.lo && rg <= b.hi) return b.name;
  return "between bands";
}

const distToBand = (rg: number, b: Band) => (rg < b.lo ? b.lo - rg : rg > b.hi ? rg - b.hi : 0);

/**
 * One anchor per band, in band order (a 5th anchor wraps round to Warm).
 * Hard rules: rg <= ANCHOR_MAX_RG, SE <= ANCHOR_MAX_SE, never the answer's family.
 * Soft rules, in priority order: a new wedge each time, at most one in the answer's wedge, familiar first.
 * An empty band takes the closest remaining candidate by rg (from the neighbouring band).
 */
export function chooseAnchors(data: Data, answerId: number, seed: string, count: number): Anchor[] {
  const answer = data.byId.get(answerId)!;
  const rand = rngFrom(`anchors:${seed}`);
  const eligible = data.traits
    .filter((t) => t.id !== answerId)
    .map((t) => ({ t, rg: rgOf(data, answerId, t.id), se: seOf(data, answerId, t.id) }))
    .filter(
      (c): c is { t: Trait; rg: number; se: number } =>
        c.rg !== null && c.se !== null && c.rg <= ANCHOR_MAX_RG && c.se <= ANCHOR_MAX_SE,
    );

  const chosen: Anchor[] = [];
  const used = new Set<number>();
  const wedges = new Set<string>();
  let inAnswerWedge = false;

  for (let k = 0; k < count; k++) {
    const band = BANDS[k % BANDS.length];
    const remaining = eligible.filter((c) => !used.has(c.t.id));
    if (remaining.length === 0) break;
    const okWedge = (c: (typeof remaining)[number]) => !(inAnswerWedge && c.t.domain === answer.domain);
    const fresh = (c: (typeof remaining)[number]) => !wedges.has(c.t.domain);
    const tiers = [
      (c: (typeof remaining)[number]) => okWedge(c) && fresh(c) && c.t.familiar,
      (c: (typeof remaining)[number]) => okWedge(c) && fresh(c),
      (c: (typeof remaining)[number]) => okWedge(c) && c.t.familiar,
      okWedge,
      () => true,
    ];

    const inBand = remaining.filter((c) => distToBand(c.rg, band) === 0);
    let pick: (typeof remaining)[number] | undefined;
    if (inBand.length) {
      for (const tier of tiers) {
        const pool = inBand.filter(tier);
        if (pool.length) {
          pick = pool[Math.floor(rand() * pool.length)];
          break;
        }
      }
    } else {
      // No candidate in this band: closest by rg, still honouring the wedge preferences.
      for (const tier of tiers) {
        const pool = remaining.filter(tier).sort((a, b) => distToBand(a.rg, band) - distToBand(b.rg, band));
        if (pool.length) {
          pick = pool[0];
          break;
        }
      }
    }
    if (!pick) break;
    used.add(pick.t.id);
    wedges.add(pick.t.domain);
    if (pick.t.domain === answer.domain) inAnswerWedge = true;
    const source = bandOf(pick.rg);
    chosen.push({ id: pick.t.id, band: band.name, source: inBand.length ? source : `fallback (${source})` });
  }
  return chosen;
}

// ---- hints -------------------------------------------------------------------

/** Hint 1: a seeded sample of other traits in the answer's wedge, to show what the wedge covers. */
export function wedgeExamples(data: Data, answerId: number, seed: string, n: number): number[] {
  const domain = data.byId.get(answerId)!.domain;
  const rand = rngFrom(`${seed}:hint1`);
  return data.traits
    .filter((t) => t.domain === domain && t.id !== answerId)
    .map((t) => ({ id: t.id, k: rand() }))
    .sort((a, b) => a.k - b.k)
    .slice(0, n)
    .map((x) => x.id);
}

/** Hint 2: the answer's closest relatives by rg that are not already on the board. */
export function closestRelatives(ranking: Ranking, onBoard: Set<number>, n: number): number[] {
  return [...ranking.rank.entries()]
    .filter(([id]) => !onBoard.has(id))
    .sort((a, b) => a[1] - b[1])
    .slice(0, n)
    .map(([id]) => id);
}

// ---- end of game -------------------------------------------------------------

const UX_MIN_RG = 0.2; // smallest |rg| worth calling a connection
const UX_MAX_RG = 0.85; // above this, two traits are near enough the same measure to be no surprise
const UX_MAX_SE = 0.1; // and only well-measured ones

/** For each pair of domains, the mean and spread of |rg| across all their trait pairs. */
const baselines = new WeakMap<Data, Map<string, { mean: number; sd: number }>>();
function domainBaselines(data: Data) {
  let out = baselines.get(data);
  if (out) return out;
  const acc = new Map<string, number[]>();
  for (const a of data.traits)
    for (const b of data.traits) {
      if (a.id === b.id) continue;
      const r = rgOf(data, a.id, b.id);
      if (r === null) continue;
      const k = `${a.domain}|${b.domain}`;
      (acc.get(k) ?? acc.set(k, []).get(k)!).push(Math.abs(r));
    }
  out = new Map();
  for (const [k, xs] of acc) {
    const mean = xs.reduce((s, x) => s + x, 0) / xs.length;
    const sd = Math.sqrt(xs.reduce((s, x) => s + (x - mean) ** 2, 0) / xs.length) || 1;
    out.set(k, { mean, sd });
  }
  baselines.set(data, out);
  return out;
}

/**
 * The answer's most surprising link outside its own domain: the trait whose |rg| with the answer stands out most
 * against how strongly the two domains usually correlate (a z-score), so a link between domains that rarely
 * share genes beats an obvious one like a medication and the condition it treats. Near-duplicate measures
 * (|rg| above UX_MAX_RG) are skipped. Either sign counts.
 * Falls back to the largest |rg| outside the domain if nothing passes the thresholds.
 */
export function unexpectedConnection(data: Data, answerId: number): number | null {
  const domain = data.byId.get(answerId)!.domain;
  const base = domainBaselines(data);
  let best: number | null = null;
  let bestScore = -Infinity;
  let strongest: number | null = null;
  let strongestAbs = -1;
  for (const t of data.traits) {
    if (t.id === answerId || t.domain === domain) continue;
    const rg = rgOf(data, answerId, t.id);
    if (rg === null) continue;
    if (Math.abs(rg) > strongestAbs) [strongest, strongestAbs] = [t.id, Math.abs(rg)];
    const se = seOf(data, answerId, t.id);
    if (Math.abs(rg) < UX_MIN_RG || Math.abs(rg) > UX_MAX_RG || se === null || se > UX_MAX_SE) continue;
    const b = base.get(`${domain}|${t.domain}`);
    const score = b ? (Math.abs(rg) - b.mean) / b.sd : Math.abs(rg);
    if (score > bestScore) [best, bestScore] = [t.id, score];
  }
  return best ?? strongest;
}

/** One share-text character per guess: the answer is ●, the rest by rg. */
export function shareBlock(rg: number | null, isAnswer: boolean): string {
  if (isAnswer) return "●";
  if (rg === null) return "░";
  if (rg >= 0.6) return "█";
  if (rg >= 0.3) return "▓";
  if (rg >= 0.1) return "▒";
  if (rg >= -0.1) return "░";
  return "×";
}
