// Colours come from src/styles/tokens.css only; this module reads them at runtime so no hex lives in code.
// The rg scale is shared by the board, the guess list, the hint card and the debug panel.

const cache = new Map<string, string>();

/** Resolved value of a colour token, e.g. tk("--ink"). */
export function tk(name: string): string {
  let v = cache.get(name);
  if (!v) {
    v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    if (v) cache.set(name, v);
  }
  return v;
}

type RGB = [number, number, number];

function rgbOf(name: string): RGB {
  const h = tk(name).replace("#", "");
  const n = parseInt(h.length === 3 ? h.replace(/./g, "$&$&") : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const mix = (a: RGB, b: RGB, t: number): RGB => a.map((x, i) => Math.round(x + (b[i] - x) * t)) as RGB;
const css = (c: RGB) => `rgb(${c[0]},${c[1]},${c[2]})`;

function rgRgb(rg: number | null): RGB {
  if (rg === null || Number.isNaN(rg)) return rgbOf("--ink-faint");
  const v = Math.max(-1, Math.min(1, rg));
  const t = Math.pow(Math.abs(v), 0.7);
  return mix(rgbOf("--ink-faint"), rgbOf(v < 0 ? "--red" : "--ink"), t);
}

/** The rg scale: --red at -1, --ink-faint at 0, --ink at +1, with t = |rg|^0.7. Closer traits look brighter. */
export function rgColour(rg: number | null): string {
  return css(rgRgb(rg));
}

function luminance([r, g, b]: RGB): number {
  const f = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
function contrast(a: RGB, b: RGB): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/**
 * The rg scale for text: same hue as rgColour, lifted just enough to reach 4.5:1 on --bg.
 * (--ink-faint alone is about 3.1:1, so rg values near 0 would otherwise fail.)
 */
export function rgTextColour(rg: number | null): string {
  const bg = rgbOf("--bg");
  const target = rgbOf(rg !== null && rg < 0 ? "--red" : "--ink-dim");
  let c = rgRgb(rg);
  for (let i = 1; i <= 10 && contrast(c, bg) < 4.5; i++) c = mix(rgRgb(rg), target, i / 10);
  return css(c);
}

export const BAND_TOKENS = ["--band-1", "--band-2", "--band-3", "--band-4", "--band-5"];

/** "+0.42" / "−0.18"; the sign is part of the reading. */
export const fmtRg = (v: number | null) => (v === null ? "N/A" : (v >= 0 ? "+" : "−") + Math.abs(v).toFixed(2));
/** Two-digit guess numbers: "05". */
export const two = (n: number) => String(n).padStart(2, "0");

/**
 * Number colour for a disc filled with rgColour(rg). Dark on bright discs; on the mid greys, where neither
 * dark nor light reaches 4.5:1, light ink with a thin dark outline (halo) so the digits stay sharp.
 */
export function inkOn(rg: number | null): { fill: string; halo: boolean } {
  const disc = rgRgb(rg);
  const dark = contrast(disc, rgbOf("--bg"));
  if (dark >= 4.5) return { fill: tk("--bg"), halo: false };
  return { fill: tk("--ink"), halo: contrast(disc, rgbOf("--ink")) < 4.5 };
}
