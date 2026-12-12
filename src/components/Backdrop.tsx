import { useMemo } from "react";
import { rngFrom } from "../puzzle";

// Behind everything: rough, messy cables (a twisted DNA-like pair with rungs, sagging power-line bundles),
// a branching neurite in the top-right corner whose axon is the one thin red line, and a faint
// angiogram-style vessel tree rising behind the side column. CSS masks all of it out around the board (see .backdrop in styles.css), so it
// never runs under the game. Bands and grain come from CSS.

type Pt = [number, number];

/** Point and unit normal along a cubic bezier. */
function cubic(p0: Pt, p1: Pt, p2: Pt, p3: Pt) {
  return (t: number) => {
    const m = 1 - t;
    const x = m * m * m * p0[0] + 3 * m * m * t * p1[0] + 3 * m * t * t * p2[0] + t * t * t * p3[0];
    const y = m * m * m * p0[1] + 3 * m * m * t * p1[1] + 3 * m * t * t * p2[1] + t * t * t * p3[1];
    const dx = 3 * m * m * (p1[0] - p0[0]) + 6 * m * t * (p2[0] - p1[0]) + 3 * t * t * (p3[0] - p2[0]);
    const dy = 3 * m * m * (p1[1] - p0[1]) + 6 * m * t * (p2[1] - p1[1]) + 3 * t * t * (p3[1] - p2[1]);
    const l = Math.hypot(dx, dy) || 1;
    return { x, y, nx: -dy / l, ny: dx / l };
  };
}

const f = (v: number) => v.toFixed(1);
const N = 140;

/** Wobble: a few seeded low-frequency sines, so strands drift apart and back like loose wire. */
function wobble(seed: string, amp: number) {
  const r = rngFrom(seed);
  const waves = [0, 1, 2].map(() => ({ k: 1 + r() * 5, ph: r() * 6.28, a: amp * (0.3 + r() * 0.7) }));
  return (t: number) => waves.reduce((s, w) => s + w.a * Math.sin(w.k * 6.28 * t + w.ph), 0);
}

function strand(path: ReturnType<typeof cubic>, off: (t: number) => number): string {
  let d = "";
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const s = path(t);
    const o = off(t);
    d += `${i ? " L" : "M"}${f(s.x + s.nx * o)},${f(s.y + s.ny * o)}`;
  }
  return d;
}

/** Two strands twisting around each other with rungs between them. */
function helix(seed: string, path: ReturnType<typeof cubic>, amp: number, turns: number) {
  const drift = wobble(`${seed}:drift`, 10);
  const a = (t: number) => drift(t) + amp * Math.sin(turns * 6.28 * t);
  const b = (t: number) => drift(t) - amp * Math.sin(turns * 6.28 * t);
  let rungs = "";
  const r = rngFrom(`${seed}:rungs`);
  for (let t = 0.01; t < 1; t += 1 / (turns * 7)) {
    if (r() < 0.25) continue; // missing rungs, for wear
    const s = path(t);
    const ya = a(t);
    const yb = b(t);
    rungs += `M${f(s.x + s.nx * ya)},${f(s.y + s.ny * ya)} L${f(s.x + s.nx * yb)},${f(s.y + s.ny * yb)}`;
  }
  return { a: strand(path, a), b: strand(path, b), rungs };
}

/** A sagging bundle of wires that drift apart and together, with a few loose frayed ends. */
function bundle(seed: string, path: ReturnType<typeof cubic>, wires: number) {
  const r = rngFrom(seed);
  return Array.from({ length: wires }, (_, i) => {
    const base = (i - (wires - 1) / 2) * (4 + r() * 4);
    const w = wobble(`${seed}:${i}`, 6 + r() * 10);
    const from = r() < 0.3 ? r() * 0.25 : 0; // some wires start or stop partway, like loose ends
    const to = r() < 0.3 ? 1 - r() * 0.25 : 1;
    const off = (t: number) => base + w(t);
    let d = "";
    for (let k = 0; k <= N; k++) {
      const t = from + ((to - from) * k) / N;
      const s = path(t);
      const o = off(t);
      d += `${k ? " L" : "M"}${f(s.x + s.nx * o)},${f(s.y + s.ny * o)}`;
    }
    return { d, width: 1.5 + r() * (i === 0 ? 9 : 4) };
  });
}

interface Seg {
  d: string;
  w: number;
}

/** A wobbly polyline from (x, y) heading `ang` (radians) for `len`, curling a little at each step. */
function walk(r: () => number, x: number, y: number, ang: number, len: number, curl: number) {
  let d = `M${f(x)},${f(y)}`;
  const steps = Math.max(3, Math.round(len / 9));
  for (let i = 0; i < steps; i++) {
    ang += (r() * 2 - 1) * curl;
    x += Math.cos(ang) * (len / steps);
    y += Math.sin(ang) * (len / steps);
    d += ` L${f(x)},${f(y)}`;
  }
  return { d, x, y, ang };
}

/** Neurite dendrites: each branch forks in two, thinning and shortening, with a gentle curl. */
function neurite(seed: string, x: number, y: number, angles: number[]): Seg[] {
  const r = rngFrom(seed);
  const out: Seg[] = [];
  const grow = (x: number, y: number, ang: number, len: number, w: number, depth: number) => {
    const s = walk(r, x, y, ang, len, 0.22);
    out.push({ d: s.d, w });
    if (depth === 0) return;
    const spread = 0.35 + r() * 0.45;
    grow(s.x, s.y, s.ang - spread * (0.6 + r() * 0.6), len * (0.62 + r() * 0.2), w * 0.68, depth - 1);
    if (r() < 0.85) grow(s.x, s.y, s.ang + spread * (0.6 + r() * 0.6), len * (0.62 + r() * 0.2), w * 0.68, depth - 1);
  };
  for (const a of angles) grow(x, y, a, 70 + r() * 40, 4.5, 4);
  return out;
}

interface Vessel {
  wall: string; // filled outline of the whole vessel
  lumen: string; // filled outline of the contrast-filled channel inside it
}

/** A smooth closed path through points: quadratic curves via midpoints, so there are no corners. */
function smoothClosed(pts: Pt[]): string {
  const n = pts.length;
  const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  let m = mid(pts[n - 1], pts[0]);
  let d = `M${f(m[0])},${f(m[1])}`;
  for (let i = 0; i < n; i++) {
    m = mid(pts[i], pts[(i + 1) % n]);
    d += ` Q${f(pts[i][0])},${f(pts[i][1])} ${f(m[0])},${f(m[1])}`;
  }
  return d + " Z";
}

/**
 * Angiogram / brain vasculature: each vessel is a filled outline around a tortuous centreline.
 * Curvature is a few overlapping sines with short wavelengths (about 50 to 160 units), strong enough
 * to make the vessel snake, plus a weak pull back toward its overall heading so it wanders rather than
 * spirals. Width tapers continuously from root to tip with slight swellings; branches peel off and
 * snake away on their own, each narrower than its parent. Several roots from different edges cross
 * and tangle, so the whole reads as a network rather than one tree.
 */
function vessels(seed: string, roots: { x: number; y: number; ang: number; w: number; len: number }[]): Vessel[] {
  const r = rngFrom(seed);
  const out: Vessel[] = [];
  const STEP = 4;
  const grow = (x: number, y: number, ang: number, w0: number, len: number, depth: number) => {
    const heading = ang;
    // Three meanders, each given as (wavelength in units, how far the direction swings either way in radians):
    // big lazy S-bends, a medium bend, and a small tight ripple. Turn per step = swing * 2π * STEP / wavelength.
    const bends = [
      [150 + r() * 110, 0.8 + r() * 0.3],
      [70 + r() * 40, 0.35 + r() * 0.2],
      [26 + r() * 14, 0.12 + r() * 0.08],
    ].map(([wl, swing]) => ({ k: 1 / wl, ph: r() * 6.28, a: (swing * 6.28 * STEP) / wl }));
    const swell = { k: 0.03 + r() * 0.04, ph: r() * 6.28 };
    const centre: { x: number; y: number; ang: number; w: number }[] = [];
    const steps = Math.max(4, Math.round(len / STEP));
    for (let i = 0; i <= steps; i++) {
      const sDist = i * STEP;
      const t = i / steps;
      const w = Math.max(0.35, w0 * Math.pow(1 - t, 0.75) * (1 + 0.14 * Math.sin(sDist * swell.k + swell.ph)));
      centre.push({ x, y, ang, w });
      ang += bends.reduce((acc, b) => acc + b.a * Math.sin(sDist * b.k * 6.28 + b.ph), 0) + 0.008 * (heading - ang);
      x += Math.cos(ang) * STEP;
      y += Math.sin(ang) * STEP;
    }
    const outline = (scale: number) => {
      const left: Pt[] = [];
      const right: Pt[] = [];
      for (const c of centre) {
        const nx = -Math.sin(c.ang);
        const ny = Math.cos(c.ang);
        const h = (c.w * scale) / 2;
        left.push([c.x + nx * h, c.y + ny * h]);
        right.push([c.x - nx * h, c.y - ny * h]);
      }
      return smoothClosed([...left, ...right.reverse()]);
    };
    out.push({ wall: outline(1), lumen: outline(0.45) });

    if (depth === 0) return;
    // Branches: spaced irregularly along the vessel, alternating sides more often than not.
    let side = r() < 0.5 ? -1 : 1;
    for (let i = Math.round(steps * (0.15 + r() * 0.1)); i < steps * 0.75; i += Math.round(steps * (0.2 + r() * 0.2))) {
      const c = centre[i];
      if (r() < 0.65) side = -side;
      const childW = c.w * (0.45 + r() * 0.3);
      if (childW < 1.3) continue; // no fine twigs: they make it read as a tree
      grow(c.x, c.y, c.ang + side * (0.5 + r() * 0.6), childW, len * (0.35 + r() * 0.35) * (1 - i / steps * 0.4), depth - 1);
    }
  };
  for (const root of roots) grow(root.x, root.y, root.ang, root.w, root.len, 2);
  return out;
}

export default function Backdrop() {
  const art = useMemo(() => {
    const dna = helix("dna", cubic([-80, 140], [300, 40], [520, 360], [880, 230]), 11, 9);
    const dna2 = helix("dna2", cubic([980, 1080], [1080, 820], [1300, 900], [1520, 700]), 9, 6);
    const power1 = bundle("power1", cubic([-60, 880], [360, 1010], [780, 760], [1520, 900]), 4);
    const power3 = bundle("power3", cubic([-60, 520], [120, 640], [260, 420], [430, 1080]), 3);
    // The neurite's cell body sits in the top-right corner; its axon is the thin red line running down.
    // Low enough that a wide window (which crops the top of this viewBox) still shows it below the header.
    const soma: Pt = [1352, 175];
    const red = strand(cubic(soma, [1300, 340], [1450, 560], [1330, 1080]), wobble("red", 6));
    const dendrites = neurite("neurite", soma[0], soma[1], [-2.6, -1.9, -0.9, 0.2, 2.75]);
    const vessel = vessels("angio", [
      { x: 1160, y: 1050, ang: -1.75, w: 10, len: 1000 }, // up from the bottom (stops short of the neurite)
      { x: 1470, y: 640, ang: -2.9, w: 8, len: 850 }, // in from the right edge
      { x: 1400, y: 1050, ang: -2.2, w: 6.5, len: 760 }, // in from the bottom-right corner
    ]);
    return { dna, dna2, power: [...power1, ...power3], red, soma, dendrites, vessel };
  }, []);

  return (
    <svg className="backdrop" viewBox="0 0 1440 1000" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <filter id="cable-rough" x="-5%" y="-5%" width="110%" height="110%">
          <feTurbulence type="fractalNoise" baseFrequency={0.02} numOctaves={2} seed={3} />
          <feDisplacementMap in="SourceGraphic" scale={7} xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </defs>
      <g fill="none" strokeLinecap="round" strokeLinejoin="round" filter="url(#cable-rough)">
        {art.power.map((w, i) => (
          <path key={i} className="cable-dark" d={w.d} strokeWidth={w.width} />
        ))}
        {[art.dna, art.dna2].map((h, i) => (
          <g key={i}>
            <path className="cable-rung" d={h.rungs} strokeWidth={1.2} />
            <path className="cable-dark" d={h.a} strokeWidth={4} />
            <path className="cable-dark" d={h.b} strokeWidth={4} />
          </g>
        ))}
        {/* wall first for every vessel, then every lumen, so junctions read as one continuous channel */}
        {art.vessel.map((v, i) => <path key={`vw${i}`} className="vessel" d={v.wall} />)}
        {art.vessel.map((v, i) => <path key={`vl${i}`} className="vessel-core" d={v.lumen} />)}
        {art.dendrites.map((s, i) => (
          <path key={`n${i}`} className="cable-dark" d={s.d} strokeWidth={s.w} />
        ))}
        <path className="cable" d={art.red} strokeWidth={0.9} />
        <ellipse className="soma" cx={art.soma[0]} cy={art.soma[1]} rx={13} ry={10} transform={`rotate(-20 ${art.soma[0]} ${art.soma[1]})`} />
      </g>
    </svg>
  );
}
