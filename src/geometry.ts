import { DOMAINS, type RadiusScale } from "./config";
import type { Trait } from "./types";

export const W = 1100;
export const H = 920;
export const CX = 550;
export const CY = 460;
export const R_ZERO = 300; // rg = 0
export const R_NEG_OUTER = 360;
export const R_NA = 374; // "rg not estimated" sits on the rim
export const R_LABEL = 392; // domain names
export const R_IDEOGRAM = 368;
export const R_NEG_MARK = 350; // dotted red ring marking the negative zone

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

export function radius(rg: number | null, scale: RadiusScale): number {
  if (rg === null || Number.isNaN(rg)) return R_NA;
  const v = clamp(rg, -1, 1);
  if (v < 0) return 310 + 44 * Math.abs(v);
  const t = scale === "sqrt" ? 1 - Math.sqrt(v) : 1 - v;
  return Math.max(40, R_ZERO * t);
}

/** Degrees clockwise from the top. */
export function wedgeStart(domain: string): number {
  return DOMAINS.indexOf(domain as (typeof DOMAINS)[number]) * 30;
}

/** Fixed angle for every family: sorted by name inside its wedge. */
export function computeAngles(traits: Trait[]): Map<number, number> {
  const out = new Map<number, number>();
  for (const d of DOMAINS) {
    const fam = traits.filter((t) => t.domain === d).sort((a, b) => a.name.localeCompare(b.name));
    const n = fam.length;
    fam.forEach((t, j) => out.set(t.id, wedgeStart(d) + 3 + ((j + 0.5) / n) * 24));
  }
  return out;
}

export function polar(r: number, deg: number): [number, number] {
  const a = (deg * Math.PI) / 180;
  return [CX + r * Math.sin(a), CY - r * Math.cos(a)];
}

export function sectorPath(r0: number, r1: number, a0: number, a1: number): string {
  const [x0, y0] = polar(r1, a0);
  const [x1, y1] = polar(r1, a1);
  const [x2, y2] = polar(r0, a1);
  const [x3, y3] = polar(r0, a0);
  const large = a1 - a0 > 180 ? 1 : 0;
  return `M${x0},${y0} A${r1},${r1} 0 ${large} 1 ${x1},${y1} L${x2},${y2} A${r0},${r0} 0 ${large} 0 ${x3},${y3} Z`;
}

/** Arc along radius r from angle a0 to a1 (degrees clockwise from the top); reverse runs it anticlockwise. */
export function arcPath(r: number, a0: number, a1: number, reverse = false): string {
  const [s0, s1] = reverse ? [a1, a0] : [a0, a1];
  const [x0, y0] = polar(r, s0);
  const [x1, y1] = polar(r, s1);
  const large = Math.abs(a1 - a0) > 180 ? 1 : 0;
  return `M${x0.toFixed(2)},${y0.toFixed(2)} A${r},${r} 0 ${large} ${reverse ? 0 : 1} ${x1.toFixed(2)},${y1.toFixed(2)}`;
}

export interface LabelIn {
  key: string;
  x: number;
  y: number;
}
export interface LabelOut extends LabelIn {
  lx: number;
  ly: number;
  anchor: "start" | "end";
}

/** Put labels beside their points and push them apart vertically so they never overlap. */
export function layoutLabels(items: LabelIn[], gap = 15, offset = 14): LabelOut[] {
  const out: LabelOut[] = [];
  for (const side of ["right", "left"] as const) {
    const group = items
      .filter((p) => (side === "right" ? p.x >= CX : p.x < CX))
      .map((p) => ({ ...p, ly: p.y + 4 }))
      .sort((a, b) => a.ly - b.ly);
    // Sweep down, then back up, so a cluster spreads around its centre and stays inside the canvas.
    for (let i = 1; i < group.length; i++) group[i].ly = Math.max(group[i].ly, group[i - 1].ly + gap);
    const maxY = H - 8;
    if (group.length && group[group.length - 1].ly > maxY) group[group.length - 1].ly = maxY;
    for (let i = group.length - 2; i >= 0; i--) group[i].ly = Math.min(group[i].ly, group[i + 1].ly - gap);
    for (let i = 1; i < group.length; i++) group[i].ly = Math.max(group[i].ly, group[i - 1].ly + gap);
    for (const g of group)
      out.push({
        ...g,
        lx: side === "right" ? g.x + offset : g.x - offset,
        anchor: side === "right" ? "start" : "end",
      });
  }
  return out;
}
