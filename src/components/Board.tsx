import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { DOMAINS, DOMAIN_LABELS, DOMAIN_SHORT, type Domain, type RadiusScale } from "../config";
import { cardFade } from "../fade";
import {
  CX, CY, H, R_IDEOGRAM, R_LABEL, R_NEG_MARK, R_ZERO, W,
  arcPath, polar, radius, wedgeStart,
} from "../geometry";
import { measure, placeLabels, type ArcRegion, type Box, type LabelReq } from "../labels";
import {
  CAPTION_AFTER_MS, CAPTION_DELAY_MS, CAPTION_HOLD_MS, DRAW_EASE, GUESS_DRAW_MS, HOVER_FADE_MS, HOVER_OUT_MS, HOVER_REVEAL_MS, LABEL_FADE_MS, LABEL_HOLD_MS, LABEL_REVEAL_MS, OPENING_DRAW_MS, OPENING_JITTER_MS,
  OPENING_STAGGER_MS, POP_EASE, POP_MS, REDUCED_FADE_MS, RESTORE_FADE_MS, prefersReducedMotion,
  BAND_CASCADE_MS, BAND_FLASH_MS, CONNECTION_DRAW_MS, GRAIN_SURGE_MS, NETWORK_LINE_DRAW_MS, WIN_CENTRE_MS, WIN_NAME_REVEAL_MS,
  WIN_PULSE_STAGGER_MS, WIN_PULSE_TRAVEL_MS, networkStarts, type WinTimeline,
} from "../motion";
import { rgOf, rngFrom, type Ranking } from "../puzzle";
import { BAND_TOKENS, fmtRg, rgColour, rgTextColour, tk } from "../theme";
import type { Anchor, Data } from "../types";
import Rg from "./Rg";
import * as sound from "../sound";

interface Props {
  data: Data;
  angles: Map<number, number>;
  answerId: number;
  anchors: Anchor[];
  guesses: number[];
  ranking: Ranking;
  gameOver: boolean;
  revealAll: boolean;
  hintDomain: string | null;
  hintRelatives: number[];
  scale: RadiusScale;
  focusId: number | null; // trait whose hover card is open (opened from its bubble)
  onFocusId: (id: number | null) => void;
  /** End of game. mode: "play" runs the win sequence, "fade" its reduced-motion form, "done" the finished state,
   * "none" while the game is on. uxId: the unexpected connection. */
  end: { mode: "none" | "play" | "fade" | "done"; uxId: number | null; timeline: WinTimeline };
}

const RING_RGS = [0.75, 0.5, 0.25];
const AXIS_TICKS = [0.75, 0.5, 0.25, 0];
const COMPACT_BELOW = 600; // px of board width: below this the board crops to the ring
const SHORT_NAMES_BELOW = 500; // px of board width: below this, domain names use their short forms
const MIN_TEXT_PX = 11; // smallest board text
const DOMAIN_MAX_PX = 13;
const DOMAIN_PX_PER_BOARD_PX = 13 / 800; // domain names scale with the board's rendered width
const IDEO_THICK = 12;
const LINK_BEND = 30; // max sideways offset of a link's control point
const LINK_STEP = 3; // board units between the points a link is drawn through
/** A link's wobble: [amplitude, wavelength] in board units, from a slow sway down to a fine tremor. */
const LINK_WOBBLE: [number, number][] = [[1.6, 38], [0.8, 13], [0.45, 5.5]];
/** End of game: a network link's opacity follows its strength, from a faint thread up to a clear line. */
const netOpacity = (rg: number) => 0.06 + 0.54 * Math.min(1, Math.abs(rg) / 0.7);
const NAME_LINE_PX = 28.8; // line spacing of the answer's name under the centre (24 px type at line-height 1.2)
const NAME_TOP_PX = 48; // from the centre to the name's first baseline
const BOARD_R = 425; // board units around the centre covered by the ring and domain names
const BUBBLE_PX = 7; // radius of every bubble
const HIT_PX = 12; // radius of a bubble's pointer target
const END_DOT_PX = 3.2; // end of game: every other concept
const END_HIT_PX = 6; // its pointer target, which stays put while the dot itself is lifted above the card's fade
const LABEL_PX = 13;
const CARD_GAP_PX = 16;
const CAPTION = ["The closer to the centre,", "the more genes in common."];
const CAPTION_GAP_PX = 34; // from the centre disc's middle down to the caption's first baseline
const DISC_PX = 15; // the centre disc's radius
const BOIL_FRAMES = 3; // a hovered link "boils": it cycles through this many slightly different wobbles...
const BOIL_MS = 120; // ...one every this many ms, the way hand-drawn animation keeps a still line alive
const BOIL_JITTER_PX = 0.6; // and its bubble shifts by up to this much each frame
/** The win pulse's three layers, outermost first: dash length (fraction of the link), width px, opacity, and
 * whether it is the link's own colour (else ink). They share a leading edge, so together they taper. */
const SOUND_RIPPLE = sound.SOUND.RIPPLE_GLINTS;
const PULSE_LAYERS: [number, number, number, boolean][] = [[0.3, 6, 0.16, true], [0.16, 3, 0.32, true], [0.06, 1.4, 0.6, false]];

function wrap(text: string, width: number, maxLines: number): string[] {
  const lines: string[] = [];
  let cur = "";
  for (const w of text.split(/\s+/)) {
    if ((cur + " " + w).trim().length > width && cur) {
      lines.push(cur);
      cur = w;
    } else cur = (cur + " " + w).trim();
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    lines.length = maxLines;
    lines[maxLines - 1] = lines[maxLines - 1].slice(0, width - 1) + "…";
  }
  return lines;
}

/** A chromosome ideogram: 5 to 8 bands, seeded per domain so it never changes. */
function ideogramBands(domain: string, a0: number, a1: number) {
  const rand = rngFrom(`ideogram:${domain}`);
  const n = 5 + Math.floor(rand() * 4);
  const weights = Array.from({ length: n }, () => 0.4 + rand());
  const sum = weights.reduce((a, b) => a + b, 0);
  const bands: { from: number; to: number; tone: string }[] = [];
  let at = a0;
  let prev = -1;
  for (const w of weights) {
    let tone = Math.floor(rand() * BAND_TOKENS.length);
    if (tone === prev) tone = (tone + 1 + Math.floor(rand() * (BAND_TOKENS.length - 1))) % BAND_TOKENS.length;
    prev = tone;
    const to = at + ((a1 - a0) * w) / sum;
    bands.push({ from: at, to, tone: BAND_TOKENS[tone] });
    at = to;
  }
  return bands;
}

/**
 * A loose quadratic from the centre to (x, y), bent sideways by a seeded amount, then roughened by a seeded
 * wobble along its length (three frequencies, damped at both ends so it still meets the centre and the
 * bubble). The wobble is drawn into the path itself rather than added by a displacement filter, which tore
 * thin strokes into broken, blocky pieces.
 */
const pathCache = new Map<string, string>();
/** `boil` > 0 gives a variant of the same link: the same bend, its wobble nudged, for a hovered link's boil frames. */
function linkPath(id: number, x: number, y: number, boil = 0): string {
  const ck = `${id}|${x.toFixed(1)}|${y.toFixed(1)}|${boil}`;
  const hit = pathCache.get(ck);
  if (hit) return hit;
  const rand = rngFrom(`link:${id}`);
  const off = (rand() * 2 - 1) * LINK_BEND;
  const dx = x - CX;
  const dy = y - CY;
  const len = Math.hypot(dx, dy) || 1;
  const mx = CX + dx / 2 - (dy / len) * off;
  const my = CY + dy / 2 + (dx / len) * off;
  const ph = [rand(), rand(), rand()].map((v) => v * Math.PI * 2);
  const amp = [1, 1, 1];
  if (boil > 0) {
    const jr = rngFrom(`boil:${id}:${boil}`);
    for (let k = 0; k < 3; k++) {
      ph[k] += (jr() * 2 - 1) * 0.9;
      amp[k] = 0.8 + jr() * 0.5;
    }
  }
  const n = Math.max(6, Math.round(len / LINK_STEP));
  const pts: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    const px0 = u * u * CX + 2 * u * t * mx + t * t * x;
    const py0 = u * u * CY + 2 * u * t * my + t * t * y;
    let tx = 2 * u * (mx - CX) + 2 * t * (x - mx);
    let ty = 2 * u * (my - CY) + 2 * t * (y - my);
    const tl = Math.hypot(tx, ty) || 1;
    tx /= tl;
    ty /= tl;
    const sAt = t * len;
    const env = Math.min(1, t * 6, (1 - t) * 10);
    const w = env * LINK_WOBBLE.reduce((acc, [a, wl], k) => acc + a * amp[k] * Math.sin((2 * Math.PI * sAt) / wl + ph[k]), 0);
    pts.push([px0 - ty * w, py0 + tx * w]);
  }
  // Catmull-Rom through the points, as cubic Béziers: smooth, with no corners.
  let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  pathCache.set(ck, d);
  return d;
}

/**
 * The hovered link and bubble, redrawn above the card's fade: a little brighter, and alive while the card is
 * open. The link boils through its frames and the bubble twitches with it. The mask cuts the link wherever the
 * centre disc or another bubble sits, so it still passes behind them as it does on the board.
 */
function Lift(p: {
  vb: { x: number; y: number; w: number; h: number };
  frames: string[];
  jitter: [number, number][];
  stroke: string;
  opacity: number;
  width: number;
  mask: React.ReactNode;
  dot: React.ReactNode;
}) {
  const [f, setF] = useState(0);
  useEffect(() => {
    if (p.frames.length < 2) return;
    const t = window.setInterval(() => setF((i) => (i + 1) % p.frames.length), BOIL_MS);
    return () => window.clearInterval(t);
  }, [p.frames]);
  const fi = f % p.frames.length;
  const [jx, jy] = p.jitter[fi] ?? [0, 0];
  const { x, y, w, h } = p.vb;
  return (
    <svg className="card-lift" viewBox={`${x} ${y} ${w} ${h}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      <defs>
        <mask id="lift-mask" maskUnits="userSpaceOnUse" x={x - w} y={y - h} width={3 * w} height={3 * h}>
          <rect x={x - w} y={y - h} width={3 * w} height={3 * h} fill="#fff" />
          {p.mask}
        </mask>
      </defs>
      <path d={p.frames[fi]} fill="none" strokeLinecap="round" strokeLinejoin="round" stroke={p.stroke}
        strokeOpacity={p.opacity} strokeWidth={p.width} mask="url(#lift-mask)" />
      <g transform={`translate(${jx} ${jy})`}>{p.dot}</g>
    </svg>
  );
}

// ---- motion ------------------------------------------------------------------

/** How one link and its bubble arrive. Delays are from the moment the element mounts. */
type Anim = { kind: "draw"; delay: number; dur: number } | { kind: "fade"; delay: number } | { kind: "none" };

/** One game's opening: when each starting trait lands, and how everything already on the board arrives. */
interface Opening {
  key: string;
  t0: number; // performance.now() when the opening began
  anim: Map<string, Anim>; // by element key: a<id>, g<id>, h<id>
  fresh: Set<string>; // keys added after the opening (new guesses and hints)
  land: Map<number, number>; // starting trait id -> ms after t0 when its bubble has popped in
  labelled: Set<number>; // guesses that already had their label
  caption: boolean; // this opening starts with the caption
  finished: boolean; // the game was already over: nothing animates and no labels show
}

/** How long the caption takes from the start of the opening until the first branch may grow. */
function captionLead(reduced: boolean): number {
  const inMs = reduced ? REDUCED_FADE_MS : LABEL_REVEAL_MS;
  const outMs = reduced ? REDUCED_FADE_MS : LABEL_FADE_MS;
  return CAPTION_DELAY_MS + inMs + CAPTION_HOLD_MS + outMs + CAPTION_AFTER_MS;
}

/** `withCaption`: the caption plays first and everything else waits for it to leave. */
function makeOpening(
  key: string, anchors: Anchor[], existing: string[], reduced: boolean, withCaption: boolean, finished: boolean,
): Opening {
  if (finished) {
    const anim = new Map<string, Anim>([...anchors.map((a) => `a${a.id}`), ...existing].map((k) => [k, { kind: "none" }]));
    return { key, t0: performance.now(), anim, fresh: new Set(), land: new Map(), labelled: new Set(), caption: false, finished };
  }
  const rand = rngFrom(`opening:${key}`);
  const anim = new Map<string, Anim>();
  const land = new Map<number, number>();
  const lead = withCaption ? captionLead(reduced) : 0;
  let start = lead;
  let end = lead;
  anchors.forEach((a, i) => {
    if (i > 0) start += OPENING_STAGGER_MS + rand() * OPENING_JITTER_MS;
    if (reduced) {
      // Reduced motion: no growing, but the board still waits for the caption, then fades in.
      anim.set(`a${a.id}`, lead ? { kind: "fade", delay: lead } : { kind: "none" });
      land.set(a.id, lead);
      return;
    }
    anim.set(`a${a.id}`, { kind: "draw", delay: start, dur: OPENING_DRAW_MS });
    land.set(a.id, start + OPENING_DRAW_MS + POP_MS);
    end = Math.max(end, start + OPENING_DRAW_MS + POP_MS);
  });
  for (const k of existing) anim.set(k, reduced && !lead ? { kind: "none" } : { kind: "fade", delay: end });
  return { key, t0: performance.now(), anim, fresh: new Set(), land, labelled: new Set(), caption: withCaption, finished };
}

const ms = (n: number) => `${Math.round(n)}ms`;
/** A label's last animation: the reverse sweep, or the plain fade under reduced motion. */
const isExit = (name: string) => name === "m-unsweep" || name === "m-out";

function linkAnim(a: Anim): { className?: string; style?: CSSProperties; pathLength?: number; strokeDasharray?: number } {
  if (a.kind === "draw")
    return {
      className: "m-draw",
      pathLength: 1,
      strokeDasharray: 1,
      style: { "--d": ms(a.delay), "--dur": ms(a.dur), "--ease": DRAW_EASE } as CSSProperties,
    };
  if (a.kind === "fade") return { className: "m-fade", style: { "--d": ms(a.delay), "--dur": ms(RESTORE_FADE_MS) } as CSSProperties };
  return {};
}

function bubbleAnim(a: Anim): { className?: string; style?: CSSProperties } {
  if (a.kind === "draw")
    return { className: "m-pop", style: { "--d": ms(a.delay + a.dur), "--dur": ms(POP_MS), "--ease": POP_EASE } as CSSProperties };
  if (a.kind === "fade") return { className: "m-fade", style: { "--d": ms(a.delay), "--dur": ms(RESTORE_FADE_MS) } as CSSProperties };
  return {};
}

/** A revealed label (or the caption): reveal after `delay`, hold, then fade. */
interface Reveal {
  key: string;
  id: number | null; // null for the caption
  delay: number;
  hold: number;
}

function revealStyle(r: Reveal, reduced: boolean): CSSProperties {
  const inMs = reduced ? REDUCED_FADE_MS : LABEL_REVEAL_MS;
  const outMs = reduced ? REDUCED_FADE_MS : LABEL_FADE_MS;
  return {
    "--d": ms(r.delay),
    "--rv": ms(inMs),
    "--fo": ms(r.delay + inMs + r.hold),
    "--fd": ms(outMs),
  } as CSSProperties;
}

// ---- board -------------------------------------------------------------------

export default function Board(p: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 800, h: 700 });
  const [fontsReady, setFontsReady] = useState(false);
  const reduced = useMemo(prefersReducedMotion, []);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width || 800, h: e.contentRect.height || 0 }));
    ro.observe(el);
    document.fonts?.ready.then(() => setFontsReady(true));
    return () => ro.disconnect();
  }, []);

  const compact = size.w < COMPACT_BELOW;
  // Compact boards crop to the ring so it fills a phone's width; wide boards keep the full canvas.
  const vb = compact ? { x: CX - 418, y: CY - 418, w: 836, h: 836 } : { x: 0, y: 0, w: W, h: H };
  // The svg is fitted inside its box ("meet"), so whichever side binds sets the scale.
  const scalePx = Math.min(size.w / vb.w, size.h > 40 ? size.h / vb.h : Infinity);
  const unitsPerPx = 1 / scalePx;
  const px = (n: number) => n * unitsPerPx; // screen pixels -> board units, so text and marks keep their size
  const offX = (size.w - vb.w * scalePx) / 2;
  const offY = size.h > 40 ? (size.h - vb.h * scalePx) / 2 : 0;
  const toPx = (x: number, y: number): [number, number] => [offX + (x - vb.x) * scalePx, offY + (y - vb.y) * scalePx];
  const boardPx = vb.w * scalePx; // rendered width of the board

  // Tell the page backdrop where the board is, so the cables and grain keep clear of it.
  useEffect(() => {
    const publish = () => {
      const svg = svgRef.current;
      if (!svg) return;
      const r = svg.getBoundingClientRect();
      const s = Math.min(r.width / vb.w, r.height / vb.h);
      const ox = r.left + (r.width - vb.w * s) / 2;
      const oy = r.top + (r.height - vb.h * s) / 2;
      const root = document.documentElement.style;
      root.setProperty("--board-x", `${ox + (CX - vb.x) * s}px`);
      root.setProperty("--board-y", `${oy + (CY - vb.y) * s}px`);
      root.setProperty("--board-r", `${BOARD_R * s}px`);
    };
    publish();
    window.addEventListener("scroll", publish, { passive: true });
    window.addEventListener("resize", publish);
    return () => {
      window.removeEventListener("scroll", publish);
      window.removeEventListener("resize", publish);
    };
  }, [size, vb.x, vb.y, vb.w, vb.h]);

  const rgFor = (id: number) => rgOf(p.data, p.answerId, id);
  const pos = (id: number): [number, number] => polar(radius(rgFor(id), p.scale), p.angles.get(id) ?? 0);

  const answer = p.data.byId.get(p.answerId)!;
  const showAll = p.gameOver || p.revealAll;
  const shownGuesses = p.guesses.filter((g) => g !== p.answerId);
  const onBoard = (id: number) => p.anchors.some((a) => a.id === id) || shownGuesses.includes(id) || p.hintRelatives.includes(id);
  const endMode = p.end.mode;
  const tl = p.end.timeline;
  // End of game: the unexpected connection gets a full bubble and link (unless it is already on the board), and
  // every other trait joins the network, strongest |rg| first.
  const uxId = p.gameOver && p.end.uxId !== null && !onBoard(p.end.uxId) ? p.end.uxId : null;
  const network = useMemo(() => {
    if (!showAll) return [];
    return p.data.traits
      .filter((t) => t.id !== p.answerId && t.id !== uxId && !onBoard(t.id))
      .map((t) => ({ id: t.id, rg: rgOf(p.data, p.answerId, t.id) }))
      .sort((a, b) => (b.rg === null ? -1 : Math.abs(b.rg)) - (a.rg === null ? -1 : Math.abs(a.rg)))
      .map((t) => t.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showAll, p.data, p.answerId, uxId, p.anchors, p.guesses, p.hintRelatives]);
  const netStart = useMemo(() => {
    const st = networkStarts(network.length);
    return new Map(network.map((id, i) => [id, st[i]]));
  }, [network]);
  /** How an end-of-game element arrives: drawn in the win sequence, faded under reduced motion, else static. */
  const endAnim = (delay: number, dur: number): Anim =>
    endMode === "play" ? { kind: "draw", delay, dur } : endMode === "fade" ? { kind: "fade", delay: 0 } : { kind: "none" };
  const domainPx = Math.max(MIN_TEXT_PX, Math.min(DOMAIN_MAX_PX, boardPx * DOMAIN_PX_PER_BOARD_PX));
  const domainSize = px(domainPx);
  const domainName = (d: Domain) => (boardPx < SHORT_NAMES_BELOW ? DOMAIN_SHORT : DOMAIN_LABELS)[d].toUpperCase();
  const axisSize = px(MIN_TEXT_PX);
  const centreLines = showAll ? wrap(answer.name.toUpperCase(), compact ? 14 : 18, 3) : [];
  const centreSize = px(24);
  const ochre = tk("--ochre");
  const ink = tk("--ink");

  // ---- motion: the opening plays once per game (page load, AGAIN, a new puzzle) ----
  const openingKey = `${p.answerId}|${p.anchors.map((a) => a.id).join(",")}`;
  const opening = useRef<Opening | null>(null);
  if (!opening.current || opening.current.key !== openingKey)
    opening.current = makeOpening(
      openingKey,
      p.anchors,
      [...p.guesses.map((g) => `g${g}`), ...p.hintRelatives.map((h) => `h${h}`)],
      reduced,
      // A finished game shows the answer under the centre instead, so it skips the caption.
      !showAll && p.anchors.length > 0,
      // Returning to a finished game: the final state straight away, with no opening and no win sequence.
      p.gameOver,
    );
  const op = opening.current;
  const animOf = (key: string): Anim => {
    let a = op.anim.get(key);
    if (!a) {
      a = reduced ? { kind: "none" } : { kind: "draw", delay: 0, dur: GUESS_DRAW_MS };
      op.anim.set(key, a);
      op.fresh.add(key);
    }
    return a;
  };

  const [labels, setLabels] = useState<Reveal[]>([]);
  const [caption, setCaption] = useState<Reveal | null>(null);
  const captionPx = Math.max(16, Math.min(24, boardPx * 0.028));

  // ---- sound: follows the animations, timed from the same constants ----
  /** Stereo position of a trait: the board's left edge -1, right edge +1. */
  const panOf = (id: number) => Math.max(-1, Math.min(1, (pos(id)[0] - CX) / BOARD_R));
  const linkAndPop = (g: sound.Group | null, startMs: number, drawMs: number, id: number) =>
    sound.linkAndPop(g, startMs, drawMs, rgFor(id), panOf(id));
  const openingSound = useRef<sound.Group | null>(null);

  // Opening: the caption reveals under the centre first, holds and unwrites; then the starting traits grow out,
  // and each one's label reveals once its bubble lands.
  useEffect(() => {
    if (op.finished) {
      setLabels([]);
      setCaption(null);
      return;
    }
    const now = performance.now() - op.t0;
    const ls = p.anchors.map((a) => ({
      key: `a${a.id}`,
      id: a.id,
      delay: Math.max(0, (op.land.get(a.id) ?? 0) - now),
      hold: LABEL_HOLD_MS,
    }));
    setLabels(ls);
    // Sound: each starting trait's crackle and pop, staggered exactly as its line, over a quiet low swell.
    openingSound.current?.fadeOut();
    const starts = p.anchors.map((a) => op.anim.get(`a${a.id}`)).filter((a): a is Exclude<Anim, { kind: "none" }> => !!a && a.kind !== "none");
    if (starts.length) {
      const from = Math.min(...starts.map((a) => a.delay)) - now;
      const to = Math.max(...p.anchors.map((a) => op.land.get(a.id) ?? 0)) - now;
      const g = from >= 0 ? sound.opening(from, Math.max(500, to - from)) : null;
      openingSound.current = g;
      if (g)
        p.anchors.forEach((a) => {
          const an = op.anim.get(`a${a.id}`);
          if (!an || an.kind === "none") return;
          linkAndPop(g, an.delay - now, an.kind === "draw" ? an.dur : 0, a.id);
        });
    }
    if (op.caption)
      setCaption({ key: `cap${openingKey}`, id: null, delay: Math.max(0, CAPTION_DELAY_MS - now), hold: CAPTION_HOLD_MS });
    else setCaption(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openingKey]);

  // A new guess: its label reveals after the line and bubble, replacing the previous guess's label.
  const lastGuess = p.guesses[p.guesses.length - 1];
  useEffect(() => {
    if (lastGuess === undefined || lastGuess === p.answerId) return;
    if (!op.fresh.has(`g${lastGuess}`) || op.labelled.has(lastGuess)) return;
    op.labelled.add(lastGuess);
    const l: Reveal = { key: `g${lastGuess}`, id: lastGuess, delay: reduced ? 0 : GUESS_DRAW_MS + POP_MS, hold: LABEL_HOLD_MS };
    setLabels((prev) => [...prev.filter((x) => !x.key.startsWith("g")), l]);
    // Sound: the link's crackle for exactly its draw, then the pop as the bubble lands.
    linkAndPop(null, 0, reduced ? 0 : GUESS_DRAW_MS, lastGuess);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastGuess, openingKey]);

  const dropLabel = (key: string) => setLabels((prev) => prev.filter((l) => l.key !== key));

  // Step 2: the unexpected connection's name and rg show like any guess's label, once its bubble lands (or at once,
  // beside its bubble, if it was already on the board). Skipping the sequence takes it away.
  const uxEnd = p.end.uxId;
  const uxLabelKey =
    uxEnd === null ? null
      : uxId !== null ? `u${uxEnd}`
      : p.anchors.some((a) => a.id === uxEnd) ? `a${uxEnd}`
      : p.hintRelatives.includes(uxEnd) ? `h${uxEnd}`
      : `g${uxEnd}`;
  useEffect(() => {
    if (uxLabelKey === null || uxEnd === null) return;
    if (endMode === "play") {
      const l: Reveal = { key: uxLabelKey, id: uxEnd, delay: tl.label, hold: LABEL_HOLD_MS };
      setLabels((prev) => [...prev.filter((x) => x.key !== uxLabelKey), l]);
    } else if (endMode === "done") setLabels((prev) => prev.filter((x) => x.key !== uxLabelKey));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endMode]);

  // ---- revealed label layout: never over other text or another bubble ----
  const placed = useMemo(() => {
    const reqs: LabelReq[] = labels
      .filter((l) => l.id !== null && p.data.byId.has(l.id))
      .map((l) => {
        const [x, y] = pos(l.id!);
        return { key: l.key, x, y, name: p.data.byId.get(l.id!)!.name.toUpperCase(), rg: fmtRg(rgFor(l.id!)) };
      });
    if (!reqs.length) return new Map();
    const markBox = (key: string, id: number) => {
      const [x, y] = pos(id);
      const r = px(BUBBLE_PX + 2);
      return { key, box: { x0: x - r, y0: y - r, x1: x + r, y1: y + r } };
    };
    const marks = [
      ...shownGuesses.map((g) => markBox(`g${g}`, g)),
      ...p.hintRelatives.map((h) => markBox(`h${h}`, h)),
      ...p.anchors.map((a) => markBox(`a${a.id}`, a.id)),
      ...(uxId !== null ? [markBox(`u${uxId}`, uxId)] : []),
    ];
    const boxes: Box[] = [{ x0: CX - px(30), y0: CY - px(30), x1: CX + px(30), y1: CY + px(30) }];
    centreLines.forEach((ln, i) => {
      const w = measure(ln, centreSize, 0.04) * 1.08; // Display is a little wider than Text
      const base = CY + px(NAME_TOP_PX) + i * px(NAME_LINE_PX);
      boxes.push({ x0: CX - w / 2, x1: CX + w / 2, y0: base - centreSize * 0.8, y1: base + centreSize * 0.15 });
    });
    if (caption) {
      CAPTION.forEach((ln, i) => {
        const cs = px(captionPx);
        const w = measure(ln.toUpperCase(), cs, 0.04) * 1.08;
        const base = CY + px(CAPTION_GAP_PX) + i * cs * 1.2;
        boxes.push({ x0: CX - w / 2 - px(6), x1: CX + w / 2 + px(6), y0: base - cs * 0.85, y1: base + cs * 0.25 });
      });
    }
    // (labels may cross the radial axis along the top spoke: it has a background halo, and dodging it pushed
    // top-left labels far from their bubbles)
    const arcs: ArcRegion[] = DOMAINS.map((d) => {
      const w = measure(domainName(d as Domain), domainSize, 0.12);
      const rMid = R_LABEL + domainSize * 0.4;
      return {
        mid: wedgeStart(d) + 15,
        half: ((w / 2 + px(6)) / rMid) * (180 / Math.PI),
        r0: R_LABEL - px(4),
        r1: R_LABEL + domainSize * 0.85 + px(4),
      };
    });
    const list = placeLabels(reqs, {
      size: px(LABEL_PX),
      rgGap: px(8),
      offset: px(BUBBLE_PX + 8),
      step: px(LABEL_PX) * 1.3,
      bounds: { x0: vb.x + px(4), y0: vb.y + px(4), x1: vb.x + vb.w - px(4), y1: vb.y + vb.h - px(4) },
      boxes,
      marks,
      arcs,
    });
    return new Map(list.map((l) => [l.key, l]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [labels, caption, p.anchors, p.guesses, p.hintRelatives, p.answerId, p.scale, p.data, size, showAll, fontsReady]);

  // ---- the win sequence's centre, pulses and bands ----
  const winVars = (delay: number, dur: number) => (endMode === "play" ? ({ "--d": ms(delay), "--dur": ms(dur) } as CSSProperties) : undefined);
  /** Step 1: one pulse per link already on the board, each leaving at a seeded moment and travelling at the same
   * speed, so longer links take longer. `arrive` is when it reaches the bubble. */
  const pulses = useMemo(() => {
    if (endMode !== "play") return [];
    const ids = [...p.anchors.map((a) => a.id), ...p.hintRelatives, ...shownGuesses];
    const dist = (id: number) => { const [x, y] = pos(id); return Math.hypot(x - CX, y - CY); };
    const far = Math.max(1, ...ids.map(dist));
    return ids.map((id) => {
      const start = tl.pulse + rngFrom(`pulse:${id}`)() * WIN_PULSE_STAGGER_MS;
      const dur = WIN_PULSE_TRAVEL_MS * Math.max(0.35, dist(id) / far);
      return { id, start, dur, arrive: start + dur };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endMode, tl, p.anchors, p.hintRelatives, p.guesses, p.scale, p.angles]);
  /** Then the chromosome bands stain in a quick, uneven cascade round the rim, from a seeded angle. */
  const stains = useMemo(() => {
    if (endMode !== "play") return [];
    const rand = rngFrom(`stain:${p.answerId}`);
    const from = rand() * 360;
    const at0 = tl.name - 150;
    return DOMAINS.flatMap((d) =>
      ideogramBands(d, wedgeStart(d) + 2.5, wedgeStart(d) + 27.5).map((b, i) => {
        const along = (((b.from + b.to) / 2 - from + 360) % 360) / 360;
        return { key: `${d}${i}`, from: b.from, to: b.to, delay: at0 + BAND_CASCADE_MS * (0.65 * along + 0.35 * rand()) };
      }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endMode, tl, p.answerId]);
  /** As the bands stain, the page's film grain thickens and settles (the board gets its own share below). */
  const surgeAt = tl.name - 150;
  useEffect(() => {
    if (endMode !== "play") return;
    const body = document.body;
    body.style.setProperty("--gs", ms(GRAIN_SURGE_MS));
    const on = window.setTimeout(() => body.classList.add("grain-surge"), surgeAt);
    const off = window.setTimeout(() => body.classList.remove("grain-surge"), surgeAt + GRAIN_SURGE_MS);
    return () => {
      window.clearTimeout(on);
      window.clearTimeout(off);
      body.classList.remove("grain-surge");
    };
  }, [endMode, surgeAt]);

  // Sound for the win (or loss) sequence, from the same timeline. Skipping fades it out; finishing lets it ring.
  useEffect(() => {
    if (endMode !== "play") return;
    const began = performance.now();
    const won = p.guesses.includes(p.answerId);
    const step = Math.max(1, Math.floor(stains.length / SOUND_RIPPLE));
    const ripple = [...stains].sort((a, b) => a.delay - b.delay).filter((_, i) => i % step === 0)
      .map((b) => ({ at: b.delay, pan: Math.sin((((b.from + b.to) / 2) * Math.PI) / 180) }));
    const g = sound.winSequence({
      won,
      pulses: pulses.map((u) => ({ start: u.start, dur: u.dur, rg: rgFor(u.id), pan: panOf(u.id) })),
      ripple,
      connection: uxId !== null
        ? { draw: { start: tl.connection, dur: CONNECTION_DRAW_MS, rg: rgFor(uxId), pan: panOf(uxId) }, land: tl.connection + CONNECTION_DRAW_MS }
        : { draw: null, land: tl.label },
      stars: network.map((id) => ({ at: tl.network + netStart.get(id)! + NETWORK_LINE_DRAW_MS, deg: p.angles.get(id) ?? 0 })),
      network: tl.network,
      done: tl.done,
    });
    return () => {
      if (performance.now() - began < tl.done) g?.fadeOut();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endMode]);

  // ---- links and bubbles ----
  const bubbleHandlers = (id: number, focusable: boolean) => ({
    "data-bubble": "",
    onPointerEnter: (e: React.PointerEvent) => e.pointerType === "mouse" && p.onFocusId(id),
    onPointerLeave: (e: React.PointerEvent) => e.pointerType === "mouse" && p.onFocusId(null),
    onClick: () => p.onFocusId(id),
    ...(focusable
      ? {
          tabIndex: 0,
          role: "button",
          "aria-label": p.data.byId.get(id)!.name,
          onFocus: () => p.onFocusId(id),
          onBlur: () => p.onFocusId(null),
        }
      : {}),
  });

  /** The link for a trait on the board, as it looks now; null if it has none. */
  const linkSpec = (id: number): { stroke: string; opacity: number; width: number } | null => {
    if (p.anchors.some((a) => a.id === id)) return { stroke: rgColour(rgFor(id)), opacity: 0.5, width: 1.1 };
    if (p.hintRelatives.includes(id)) return { stroke: ochre, opacity: 0.7, width: 1.1 };
    if (shownGuesses.includes(id) || id === uxId) return { stroke: rgColour(rgFor(id)), opacity: 0.85, width: 1.6 };
    const rg = rgFor(id);
    if (showAll && id !== p.answerId && rg !== null) return { stroke: rgColour(rg), opacity: netOpacity(rg), width: 1 };
    return null;
  };
  const link = (key: string, id: number, anim: Anim) => {
    const s = linkSpec(id);
    if (!s) return null;
    const [x, y] = pos(id);
    return (
      <path key={key} d={linkPath(id, x, y)} stroke={s.stroke} strokeOpacity={s.opacity} strokeWidth={px(s.width)}
        visibility={id === focus ? "hidden" : undefined} {...linkAnim(anim)} />
    );
  };
  const fillOf = (id: number) => (p.hintRelatives.includes(id) ? ochre : rgColour(rgFor(id)));
  const bubble = (key: string, id: number, anim: Anim) => {
    const [x, y] = pos(id);
    return (
      <g key={key} className="bubble" {...bubbleHandlers(id, true)}>
        <circle cx={x} cy={y} r={px(HIT_PX)} fill="transparent" />
        <circle cx={x} cy={y} r={px(BUBBLE_PX)} fill={fillOf(id)} visibility={id === focus ? "hidden" : undefined}
          {...bubbleAnim(anim)} />
      </g>
    );
  };

  // ---- hover card ----
  const focusOnBoard =
    p.focusId !== null &&
    p.focusId !== p.answerId &&
    p.data.byId.has(p.focusId) &&
    (showAll || p.anchors.some((a) => a.id === p.focusId) || shownGuesses.includes(p.focusId) || p.hintRelatives.includes(p.focusId));
  const wanted = focusOnBoard ? p.focusId! : null;
  // The card stays up briefly after the pointer leaves, so it can fade out instead of vanishing.
  const [focus, setFocus] = useState<number | null>(null);
  const [closing, setClosing] = useState(false);
  useEffect(() => {
    if (wanted !== null) {
      setFocus(wanted);
      setClosing(false);
      return;
    }
    setClosing(true);
    const t = window.setTimeout(() => {
      setFocus(null);
      setClosing(false);
    }, reduced ? REDUCED_FADE_MS : HOVER_OUT_MS);
    return () => window.clearTimeout(t);
  }, [wanted, reduced]);
  const hoverVars = {
    "--hf": ms(reduced ? REDUCED_FADE_MS : HOVER_FADE_MS),
    "--rv": ms(reduced ? REDUCED_FADE_MS : HOVER_REVEAL_MS),
    "--ho": ms(reduced ? REDUCED_FADE_MS : HOVER_OUT_MS),
  } as CSSProperties;
  const [card, setCard] = useState<{ left: number; top: number; w: number; h: number } | null>(null);
  /** A card's spot beside a point (or a box reaching reachR/reachL either side of it), outward from the centre when
   * there's room, so it never sits on the bubble's own link. In wrapper px. */
  const placeBeside = (bx: number, by: number, reachR: number, reachL: number, w: number, h: number, cx: number, gap: number) => {
    const fitsRight = bx + reachR + gap + w <= size.w - 4;
    const fitsLeft = bx - reachL - gap - w >= 4;
    const right = bx >= cx ? fitsRight || !fitsLeft : !fitsLeft && fitsRight;
    const left = Math.max(4, Math.min(size.w - w - 4, right ? bx + reachR + gap : bx - reachL - gap - w));
    const top = Math.max(4, Math.min(Math.max(4, size.h - h - 4), by - h / 2));
    return { left, top, w, h };
  };

  useLayoutEffect(() => {
    const el = cardRef.current;
    if (focus === null || !el) {
      setCard(null);
      return;
    }
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const [cx] = toPx(CX, CY);
    const [bx, by] = toPx(...pos(focus));
    setCard(placeBeside(bx, by, 0, 0, w, h, cx, CARD_GAP_PX));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, size, p.answerId, p.scale, showAll]);

  const cardBody = (id: number) => {
    const t = p.data.byId.get(id)!;
    const rg = rgFor(id);
    const rank = p.ranking.rank.get(id);
    return (
      <>
        <div className="card-name">{t.name}</div>
        <div className="card-rg" style={{ color: rgTextColour(rg) }}>
          <Rg /> {rg === null ? "not estimated" : fmtRg(rg)}
        </div>
        {rank !== undefined && <div className="card-meta">#{rank} of {p.ranking.total}</div>}
        <div className="card-meta">{DOMAIN_LABELS[t.domain]}</div>
        {t.description && <div className="card-desc">{t.description}</div>}
      </>
    );
  };

  return (
    <>
      <div ref={wrapRef} className="board">
        <svg ref={svgRef} viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`} preserveAspectRatio="xMidYMid meet"
          role="group" aria-label="Convergence board">
          <defs>
            <filter id="rough" filterUnits="userSpaceOnUse" x={0} y={0} width={W} height={H}>
              <feTurbulence type="fractalNoise" baseFrequency={0.035} numOctaves={2} seed={7} />
              <feDisplacementMap in="SourceGraphic" scale={4} xChannelSelector="R" yChannelSelector="G" />
            </filter>
            <filter id="halo" x="-100%" y="-100%" width="300%" height="300%">
              <feGaussianBlur stdDeviation={px(10)} />
            </filter>
          </defs>

          {/* rings: dotted hairlines, solid rg 0, dotted red negative zone */}
          <g fill="none" pointerEvents="none">
            {RING_RGS.map((rg) => (
              <circle key={rg} cx={CX} cy={CY} r={radius(rg, p.scale)} stroke={tk("--ring")} strokeWidth={1}
                strokeDasharray="1 4" vectorEffect="non-scaling-stroke" />
            ))}
            <circle cx={CX} cy={CY} r={R_ZERO} stroke={tk("--ring-zero")} strokeWidth={1} vectorEffect="non-scaling-stroke" />
            <circle cx={CX} cy={CY} r={R_NEG_MARK} stroke={tk("--red")} strokeOpacity={0.3} strokeWidth={1}
              strokeDasharray="1 4" vectorEffect="non-scaling-stroke" />
          </g>

          {/* domain ring: one chromosome ideogram per domain, rough ink */}
          <g filter="url(#rough)" pointerEvents="none">
            {DOMAINS.map((d) => {
              const a0 = wedgeStart(d) + 2.5;
              const a1 = wedgeStart(d) + 27.5;
              const bands = ideogramBands(d, a0, a1);
              const [sx, sy] = polar(R_IDEOGRAM, a0);
              const [ex, ey] = polar(R_IDEOGRAM, a1);
              return (
                <g key={d}>
                  {p.hintDomain === d && (
                    <path d={arcPath(R_IDEOGRAM, a0, a1)} fill="none" stroke={ochre} strokeWidth={IDEO_THICK + 5}
                      strokeLinecap="round" />
                  )}
                  <circle cx={sx} cy={sy} r={IDEO_THICK / 2} fill={tk(bands[0].tone)} />
                  <circle cx={ex} cy={ey} r={IDEO_THICK / 2} fill={tk(bands[bands.length - 1].tone)} />
                  {bands.map((b, i) => (
                    <path key={i} d={arcPath(R_IDEOGRAM, b.from, b.to + 0.05)} fill="none" stroke={tk(b.tone)}
                      strokeWidth={IDEO_THICK} />
                  ))}
                </g>
              );
            })}
          </g>

          {/* step 1's last beat: each band lights up, a lighter stroke inside its rough edge */}
          {stains.length > 0 && (
            <g fill="none" pointerEvents="none">
              {stains.map((b) => (
                <path key={b.key} d={arcPath(R_IDEOGRAM, b.from, b.to)} stroke={ink} strokeWidth={IDEO_THICK - 3}
                  className="m-win-stain" style={winVars(b.delay, BAND_FLASH_MS)} />
              ))}
            </g>
          )}

          {/* domain names along the ring, upright everywhere */}
          <g pointerEvents="none">
            {DOMAINS.map((d) => {
              const mid = wedgeStart(d) + 15;
              const lower = mid > 90 && mid < 270;
              const r = lower ? R_LABEL + domainSize * 0.72 : R_LABEL;
              const id = `dn-${DOMAINS.indexOf(d)}`;
              return (
                <g key={d}>
                  <path id={id} d={arcPath(r, wedgeStart(d) - 10, wedgeStart(d) + 40, lower)} fill="none" />
                  <text fontSize={domainSize} className="b-domain" fill={tk(p.hintDomain === d ? "--ochre" : "--ink-dim")}>
                    <textPath href={`#${id}`} startOffset="50%" textAnchor="middle">
                      {domainName(d as Domain)}
                    </textPath>
                  </text>
                </g>
              );
            })}
          </g>

          {/* radial axis along the top spoke, between Cognition and Mood */}
          <g pointerEvents="none" className="b-axis" fontSize={axisSize} fill={tk("--ink-dim")} textAnchor="middle"
            stroke={tk("--board-bg")} strokeWidth={px(3)} paintOrder="stroke">
            {AXIS_TICKS.map((v) => (
              <text key={v} x={CX} y={CY - radius(v, p.scale) + axisSize * 0.35}>{v === 0 ? "0" : String(v)}</text>
            ))}
            <text x={CX} y={CY - R_ZERO - axisSize * 1.2}>
              r<tspan fontSize={axisSize * 0.72} dy={axisSize * 0.28}>g</tspan>
            </text>
          </g>

          {/* links from the centre: solid rough lines */}
          <g fill="none" strokeLinecap="round" strokeLinejoin="round" pointerEvents="none">
            {network.map((id) => link(`e${id}`, id, endAnim(tl.network + netStart.get(id)!, NETWORK_LINE_DRAW_MS)))}
            {uxId !== null && link(`lu${uxId}`, uxId, endAnim(tl.connection, CONNECTION_DRAW_MS))}
            {p.anchors.map((a) => link(`la${a.id}`, a.id, animOf(`a${a.id}`)))}
            {p.hintRelatives.map((h) => link(`lh${h}`, h, animOf(`h${h}`)))}
            {shownGuesses.map((g) => link(`lg${g}`, g, animOf(`g${g}`)))}
          </g>

          {/* step 1: a tapering pulse of light runs out along each link */}
          {pulses.length > 0 && (
            <g fill="none" strokeLinecap="round" strokeLinejoin="round" pointerEvents="none">
              {pulses.map((u) => {
                const [x, y] = pos(u.id);
                const d = linkPath(u.id, x, y);
                return (
                  <g key={`pu${u.id}`}>
                    {PULSE_LAYERS.map(([seg, w, po, own], i) => (
                      <path key={i} d={d} pathLength={1} stroke={own ? fillOf(u.id) : ink} strokeWidth={px(w)} className="m-win-pulse"
                        style={{ ...winVars(u.start, u.dur), "--seg": seg, "--po": po } as CSSProperties} />
                    ))}
                  </g>
                );
              })}
            </g>
          )}

          {/* end of game: every other concept as a small dot */}
          {/* while the network draws, its dots don't take the pointer; once it's done they work like any bubble */}
          {network.map((id) => {
              const [x, y] = pos(id);
              return (
                <g key={`all${id}`} {...bubbleHandlers(id, false)} pointerEvents={endMode === "play" ? "none" : undefined}>
                  <circle cx={x} cy={y} r={px(END_HIT_PX)} fill="transparent" />
                  <circle cx={x} cy={y} r={px(END_DOT_PX)} fill={rgColour(rgFor(id))} stroke={tk("--board-bg")}
                    strokeWidth={1.2} vectorEffect="non-scaling-stroke" visibility={id === focus ? "hidden" : undefined}
                    {...bubbleAnim(endAnim(tl.network + netStart.get(id)!, NETWORK_LINE_DRAW_MS))} />
                </g>
              );
            })}

          {/* every bubble the same: starting traits, hint relatives (ochre) and guesses */}
          {p.anchors.map((a) => bubble(`b-a${a.id}`, a.id, animOf(`a${a.id}`)))}
          {p.hintRelatives.map((h) => bubble(`b-h${h}`, h, animOf(`h${h}`)))}
          {shownGuesses.map((g) => bubble(`b-g${g}`, g, animOf(`g${g}`)))}
          {uxId !== null && bubble(`b-u${uxId}`, uxId, endAnim(tl.connection, CONNECTION_DRAW_MS))}
          {/* ...and each bubble flickers brighter as its pulse arrives */}
          {pulses.map((u) => {
            const [x, y] = pos(u.id);
            return <circle key={`fl${u.id}`} cx={x} cy={y} r={px(BUBBLE_PX + 0.5)} fill={ink} pointerEvents="none"
              className="m-win-flicker" style={winVars(u.arrive - 60, 0)} />;
          })}

          {/* centre: the soma, an ink disc with a soft halo; the answer appears beneath it at the end */}
          {/* step 1 of the win sequence: the disc swells and brightens and the "?" fades, then the pulses leave */}
          <g pointerEvents="none">
            <circle cx={CX} cy={CY} r={px(26)} fill={ink} fillOpacity={0.16} filter="url(#halo)"
              className={endMode === "play" ? "m-win-halo" : undefined} style={winVars(tl.pulse - WIN_CENTRE_MS, WIN_CENTRE_MS)} />
            <circle cx={CX} cy={CY} r={px(DISC_PX)} fill={ink}
              className={endMode === "play" ? "m-win-swell" : undefined} style={winVars(tl.pulse - WIN_CENTRE_MS, WIN_CENTRE_MS)} />
            {(!showAll || endMode === "play") && (
              <text x={CX} y={CY + px(8)} textAnchor="middle" fontSize={centreSize} className={endMode === "play" ? "b-display m-win-q" : "b-display"}
                fill={tk("--board-bg")} style={winVars(tl.pulse - WIN_CENTRE_MS * 0.6, WIN_CENTRE_MS * 0.6)}>?</text>
            )}
          </g>
        </svg>

        {/* step 1's grain surge, on the board: masked to the ring so it meets the page's grain softly */}
        {endMode === "play" && (() => {
          const [gx, gy] = toPx(CX, CY);
          const gr = BOARD_R * scalePx;
          const m = `radial-gradient(circle at ${gx}px ${gy}px, #000 0, #000 ${gr}px, transparent ${gr + 40}px)`;
          return <div className="board-grain" style={{ ...winVars(surgeAt, GRAIN_SURGE_MS), WebkitMaskImage: m, maskImage: m }} />;
        })()}

        {/* end of game: the answer's name under the centre, revealed left to right in step 1, then kept */}
        {showAll && centreLines.length > 0 && (() => {
          const [nx, ny] = toPx(CX, CY + px(NAME_TOP_PX));
          const cls = endMode === "play" ? " reveal-in" : endMode === "fade" ? " reveal-in reduced" : "";
          const style = {
            left: nx, top: ny, fontSize: 24,
            ...(endMode === "play" ? { "--rv": ms(WIN_NAME_REVEAL_MS), animationDelay: ms(tl.name) } : {}),
            ...(endMode === "fade" ? { "--rv": ms(REDUCED_FADE_MS) } : {}),
          } as CSSProperties;
          return (
            <div className={`b-caption b-answer${cls}`} style={style} aria-hidden="true">
              {centreLines.map((ln) => <div key={ln}>{ln}</div>)}
            </div>
          );
        })()}

        {/* revealed labels: name and rg beside a bubble that just landed */}
        {labels.map((l) => {
          const pl = placed.get(l.key);
          if (!pl || l.id === null) return null;
          const [lx, base] = toPx(pl.lx, pl.baseline);
          const style: CSSProperties = {
            ...revealStyle(l, reduced),
            top: base,
            ...(pl.anchor === "start" ? { left: lx } : { right: size.w - lx }),
          };
          return (
            <div key={`${op.key}|${l.key}|${l.delay}`} className={reduced ? "reveal b-reveal reduced" : "reveal b-reveal"} style={style}
              aria-hidden="true" onAnimationEnd={(e) => isExit(e.animationName) && dropLabel(l.key)}>
              {pl.name}
              <span className="b-reveal-rg" style={{ color: rgTextColour(rgFor(l.id)) }}>{fmtRg(rgFor(l.id))}</span>
            </div>
          );
        })}

        {/* the opening line, large and under the centre, where the eye already is */}
        {caption && (() => {
          const [cx, cy] = toPx(CX, CY + px(CAPTION_GAP_PX));
          return (
            <div key={caption.key} className={reduced ? "reveal b-caption reduced" : "reveal b-caption"}
              style={{ ...revealStyle(caption, reduced), left: cx, top: cy, fontSize: captionPx }}
              onAnimationEnd={(e) => isExit(e.animationName) && setCaption(null)}>
              {CAPTION.map((ln) => <div key={ln}>{ln}</div>)}
            </div>
          );
        })()}

        {/* hover card: a --bg fade, then the hovered bubble and link above it, then the text */}
        {focus !== null && card && (() => {
          const f = cardFade(card.w, card.h);
          return <div key={`f${focus}`} className={closing ? "card-fade closing" : "card-fade"}
            style={{ ...f, ...hoverVars, left: card.left + (f.left as number), top: card.top + (f.top as number) }} />;
        })()}
        {focus !== null && card && (() => {
          const s = linkSpec(focus);
          const [x, y] = pos(focus);
          const big = onBoard(focus) || focus === uxId;
          const r = px(big ? BUBBLE_PX : END_DOT_PX);
          const boil = !reduced && !closing;
          const jr = rngFrom(`jit:${focus}`);
          // Everything a link passes behind on the board: the centre disc and every other bubble and dot.
          const others = [...p.anchors.map((a) => a.id), ...p.hintRelatives, ...shownGuesses, ...(uxId !== null ? [uxId] : [])];
          const mask = (
            <>
              <circle cx={CX} cy={CY} r={px(DISC_PX)} fill="#000" />
              {others.filter((id) => id !== focus).map((id) => {
                const [ox, oy] = pos(id);
                return <circle key={`m${id}`} cx={ox} cy={oy} r={px(BUBBLE_PX)} fill="#000" />;
              })}
              {network.filter((id) => id !== focus).map((id) => {
                const [ox, oy] = pos(id);
                return <circle key={`n${id}`} cx={ox} cy={oy} r={px(END_DOT_PX + 0.6)} fill="#000" />;
              })}
            </>
          );
          return (
            <Lift vb={vb}
              frames={boil ? Array.from({ length: BOIL_FRAMES }, (_, i) => linkPath(focus, x, y, i)) : [linkPath(focus, x, y)]}
              jitter={boil ? Array.from({ length: BOIL_FRAMES }, (_, i) =>
                (i === 0 ? [0, 0] : [(jr() * 2 - 1) * px(BOIL_JITTER_PX), (jr() * 2 - 1) * px(BOIL_JITTER_PX)]) as [number, number]) : []}
              stroke={s?.stroke ?? "none"} opacity={s ? Math.min(1, s.opacity * 1.3 + 0.15) : 0} width={px((s?.width ?? 1) * 1.25)}
              mask={mask}
              dot={
                <>
                  <circle cx={x} cy={y} r={r} fill={big ? fillOf(focus) : rgColour(rgFor(focus))}
                    {...(big ? {} : { stroke: tk("--board-bg"), strokeWidth: 1.2, vectorEffect: "non-scaling-stroke" as const })} />
                  <circle cx={x} cy={y} r={r} fill={ink} fillOpacity={0.2} />
                </>
              } />
          );
        })()}
        {focus !== null && (
          <div key={`c${focus}`} ref={cardRef} role="tooltip"
            className={`card${card ? (reduced ? " card-in reduced" : " card-in") : ""}${closing ? " closing" : ""}`}
            style={{ ...hoverVars, ...(card ? { left: card.left, top: card.top } : { left: 0, top: 0, visibility: "hidden" }) }}>
            {cardBody(focus)}
          </div>
        )}
      </div>
    </>
  );
}
