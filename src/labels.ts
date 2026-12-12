// Board label placement. Labels must never overlap any other text (domain names, other labels, the
// centre answer) or sit on top of a mark; they may cross the radial axis. Each label tries the outward side of
// its mark, then the inward side, then rows stepping up and down (either side), then a shortened name; if
// nothing fits it is left off (the tooltip still names the mark).
import { CX, CY } from "./geometry";

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** A curved domain name: everything between radii r0 and r1 within `half` degrees of `mid`. */
export interface ArcRegion {
  mid: number;
  half: number;
  r0: number;
  r1: number;
}

export interface LabelReq {
  key: string;
  x: number;
  y: number;
  name: string; // already upper-cased
  rg: string;
}

export interface Placed {
  key: string;
  x: number;
  y: number;
  lx: number;
  baseline: number;
  anchor: "start" | "end";
  name: string;
  moved: boolean;
  box: Box;
}

let ctx: CanvasRenderingContext2D | null = null;
/** Width of `text` set in DM Serif Text at `size` units with `tracking` em letter-spacing. */
export function measure(text: string, size: number, tracking: number): number {
  if (!ctx) ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) return text.length * size * 0.7;
  ctx.font = `400 ${size}px "DM Serif Text", serif`;
  return ctx.measureText(text).width + text.length * tracking * size;
}

const overlaps = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

function hitsArc(b: Box, a: ArcRegion): boolean {
  // Quick reject on distance from the centre.
  const nx = Math.max(b.x0, Math.min(CX, b.x1));
  const ny = Math.max(b.y0, Math.min(CY, b.y1));
  const near = Math.hypot(nx - CX, ny - CY);
  const far = Math.max(...[[b.x0, b.y0], [b.x1, b.y0], [b.x0, b.y1], [b.x1, b.y1]].map(([x, y]) => Math.hypot(x - CX, y - CY)));
  if (far < a.r0 || near > a.r1) return false;
  const step = 3;
  for (let x = b.x0; x <= b.x1 + 0.01; x += Math.max(step, (b.x1 - b.x0) / Math.ceil((b.x1 - b.x0) / step))) {
    for (let y = b.y0; y <= b.y1 + 0.01; y += Math.max(step, (b.y1 - b.y0) / 3)) {
      const r = Math.hypot(x - CX, y - CY);
      if (r < a.r0 || r > a.r1) continue;
      const ang = (Math.atan2(x - CX, CY - y) * 180) / Math.PI;
      const diff = ((ang - a.mid + 540) % 360) - 180;
      if (Math.abs(diff) <= a.half) return true;
    }
  }
  return false;
}

export function placeLabels(
  reqs: LabelReq[],
  o: {
    size: number; // font size in board units
    rgGap: number; // space between name and rg
    offset: number; // distance from mark centre to label
    step: number; // vertical step between candidate rows
    bounds: Box; // labels must stay inside
    boxes: Box[]; // other text and marks to keep clear of
    marks: { key: string; box: Box }[]; // marks; a label may touch its own
    arcs: ArcRegion[];
  },
): Placed[] {
  const placed: Placed[] = [];
  const pad = o.size * 0.2;
  for (const r of reqs) {
    const outward: "start" | "end" = r.x >= CX ? "start" : "end";
    const inward: "start" | "end" = outward === "start" ? "end" : "start";
    const short = r.name.length > 18 ? r.name.slice(0, 17).trimEnd() + "…" : null;
    const rgW = measure(r.rg, o.size, 0.04);
    const cands: { anchor: "start" | "end"; k: number; name: string; cost: number }[] = [];
    for (let k = -10; k <= 10; k++) {
      const vert = Math.abs(k) + (k < 0 ? 0.1 : 0); // a slight preference for moving down
      cands.push({ anchor: outward, k, name: r.name, cost: vert });
      // Flipping to the other side of the bubble beats moving even one row away from it, so a label stays next
      // to its own point rather than drifting off to dodge a domain name or another label.
      cands.push({ anchor: inward, k, name: r.name, cost: vert + 0.5 });
      if (short) {
        cands.push({ anchor: outward, k, name: short, cost: vert + 6 });
        cands.push({ anchor: inward, k, name: short, cost: vert + 8 });
      }
    }
    cands.sort((a, b) => a.cost - b.cost);
    for (const c of cands) {
      const w = measure(c.name, o.size, 0.04) + o.rgGap + rgW;
      const baseline = r.y + o.size * 0.35 + c.k * o.step;
      const lx = c.anchor === "start" ? r.x + o.offset : r.x - o.offset;
      const box: Box = {
        x0: (c.anchor === "start" ? lx : lx - w) - pad,
        x1: (c.anchor === "start" ? lx + w : lx) + pad,
        y0: baseline - o.size * 0.78 - pad,
        y1: baseline + o.size * 0.12 + pad,
      };
      const b = o.bounds;
      if (box.x0 < b.x0 || box.x1 > b.x1 || box.y0 < b.y0 || box.y1 > b.y1) continue;
      if (placed.some((p) => overlaps(p.box, box))) continue;
      if (o.boxes.some((x) => overlaps(x, box))) continue;
      if (o.marks.some((m) => m.key !== r.key && overlaps(m.box, box))) continue;
      if (o.arcs.some((a) => hitsArc(box, a))) continue;
      placed.push({ key: r.key, x: r.x, y: r.y, lx, baseline, anchor: c.anchor, name: c.name, moved: c.k !== 0, box });
      break;
    }
  }
  return placed;
}
