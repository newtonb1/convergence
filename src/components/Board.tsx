import { useEffect, useMemo, useRef, useState } from "react";
import { DOMAINS, DOMAIN_LABELS, type Domain, type RadiusScale } from "../config";
import {
  CX, CY, H, R_IDEOGRAM, R_LABEL, R_NEG_MARK, R_ZERO, W,
  arcPath, polar, radius, wedgeStart,
} from "../geometry";
import { measure, placeLabels, type ArcRegion, type Box, type LabelReq } from "../labels";
import { rgOf, rngFrom, seOf, type Ranking } from "../puzzle";
import { BAND_TOKENS, fmtRg, inkOn, rgColour, rgTextColour, tk, two } from "../theme";
import type { Anchor, Data } from "../types";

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
}

interface Tip {
  x: number;
  y: number;
  lines: string[];
}

const RING_RGS = [0.8, 0.6, 0.4, 0.2];
const COMPACT_BELOW = 600; // px of board width: below this, trait labels shrink to guess numbers
const IDEO_THICK = 12;
const LINK_BEND = 30; // max sideways offset of a link's control point
const END_LINK_MIN = 0.25; // end of game: concepts at |rg| >= this get a faint link
const BOARD_R = 425; // board units around the centre covered by the ring and domain names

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

/** A loose quadratic from the centre to (x, y), bent sideways by a seeded amount. The rough filter does the rest. */
function linkPath(id: number, x: number, y: number): string {
  const off = (rngFrom(`link:${id}`)() * 2 - 1) * LINK_BEND;
  const dx = x - CX;
  const dy = y - CY;
  const len = Math.hypot(dx, dy) || 1;
  const mx = CX + dx / 2 - (dy / len) * off;
  const my = CY + dy / 2 + (dx / len) * off;
  return `M${CX},${CY} Q${mx.toFixed(1)},${my.toFixed(1)} ${x.toFixed(1)},${y.toFixed(1)}`;
}

function star(x: number, y: number, r: number): string {
  const i = r * 0.28;
  return `M${x},${y - r} L${x + i},${y - i} L${x + r},${y} L${x + i},${y + i} L${x},${y + r} L${x - i},${y + i} L${x - r},${y} L${x - i},${y - i} Z`;
}

export default function Board(p: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [tip, setTip] = useState<Tip | null>(null);
  const [size, setSize] = useState({ w: 800, h: 700 });
  const [fontsReady, setFontsReady] = useState(false);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width || 800, h: e.contentRect.height || 0 }));
    ro.observe(el);
    document.fonts?.ready.then(() => setFontsReady(true));
    return () => ro.disconnect();
  }, []);

  const compact = size.w < COMPACT_BELOW;
  // Compact boards crop to the ring so it fills a phone's width; wide boards keep room for labels.
  const vb = compact ? { x: CX - 418, y: CY - 418, w: 836, h: 836 } : { x: 0, y: 0, w: W, h: H };
  // The svg is fitted inside its box ("meet"), so whichever side binds sets the scale.
  const scalePx = Math.min(size.w / vb.w, size.h > 40 ? size.h / vb.h : Infinity);
  const unitsPerPx = 1 / scalePx;
  const px = (n: number) => n * unitsPerPx; // screen pixels -> board units, so text and marks keep their size

  // Tell the page backdrop where the board is, so the cables keep clear of it.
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

  const showTip = (e: React.MouseEvent, lines: string[]) => {
    const r = wrapRef.current!.getBoundingClientRect();
    setTip({ x: e.clientX - r.left, y: e.clientY - r.top, lines });
  };
  const hide = () => setTip(null);
  const traitTip = (id: number, extra?: string) => {
    const t = p.data.byId.get(id)!;
    const rg = rgOf(p.data, p.answerId, id);
    const se = seOf(p.data, p.answerId, id);
    const rank = p.ranking.rank.get(id);
    return [
      t.name,
      rg === null ? "rg not estimated" : `rg ${fmtRg(rg)} ± ${se === null ? "?" : se.toFixed(2)}`,
      (rank ? `#${rank} of ${p.ranking.total}` : "no rank") + (extra ? ` · ${extra}` : ""),
      DOMAIN_LABELS[t.domain],
    ];
  };
  const hover = (lines: string[]) => ({
    onMouseMove: (e: React.MouseEvent) => showTip(e, lines),
    onClick: (e: React.MouseEvent) => showTip(e, lines),
    onMouseLeave: hide,
  });

  const pos = (id: number): [number, number] => {
    const rg = rgOf(p.data, p.answerId, id);
    return polar(radius(rg, p.scale), p.angles.get(id) ?? 0);
  };

  const answer = p.data.byId.get(p.answerId)!;
  const showAll = p.gameOver || p.revealAll;
  const shownGuesses = p.guesses.filter((g) => g !== p.answerId);
  const latest = p.guesses[p.guesses.length - 1];
  const labelSize = px(13);
  const domainSize = px(13);
  const centreLines = showAll ? wrap(answer.name.toUpperCase(), compact ? 14 : 18, 3) : [];
  const centreSize = px(24);

  // Label layout: guesses first (latest first), then hint stars, then anchors.
  const placed = useMemo(() => {
    if (compact) return new Map();
    const rgOfId = (id: number) => fmtRg(rgOf(p.data, p.answerId, id));
    const req = (key: string, id: number): LabelReq => {
      const [x, y] = pos(id);
      return { key, x, y, name: p.data.byId.get(id)!.name.toUpperCase(), rg: rgOfId(id) };
    };
    const reqs = [
      ...[...shownGuesses].reverse().map((g) => req(`g${g}`, g)),
      ...p.hintRelatives.map((h) => req(`h${h}`, h)),
      ...p.anchors.map((a) => req(`a${a.id}`, a.id)),
    ];
    const markBox = (key: string, id: number, r: number) => {
      const [x, y] = pos(id);
      return { key, box: { x0: x - r, y0: y - r, x1: x + r, y1: y + r } };
    };
    const marks = [
      ...shownGuesses.map((g) => markBox(`g${g}`, g, px(g === latest ? 15 : 11))),
      ...p.hintRelatives.map((h) => markBox(`h${h}`, h, px(9))),
      ...p.anchors.map((a) => markBox(`a${a.id}`, a.id, px(7))),
    ];
    const boxes: Box[] = [{ x0: CX - px(30), y0: CY - px(30), x1: CX + px(30), y1: CY + px(30) }];
    centreLines.forEach((ln, i) => {
      const w = measure(ln, centreSize, 0.04) * 1.08; // Display is a little wider than Text
      const base = CY + px(48) + i * px(26);
      boxes.push({ x0: CX - w / 2, x1: CX + w / 2, y0: base - centreSize * 0.8, y1: base + centreSize * 0.15 });
    });
    const arcs: ArcRegion[] = DOMAINS.map((d) => {
      const w = measure(DOMAIN_LABELS[d as Domain].toUpperCase(), domainSize, 0.12);
      const rMid = R_LABEL + domainSize * 0.4;
      return {
        mid: wedgeStart(d) + 15,
        half: ((w / 2 + px(6)) / rMid) * (180 / Math.PI),
        r0: R_LABEL - px(4),
        r1: R_LABEL + domainSize * 0.85 + px(4),
      };
    });
    const list = placeLabels(reqs, {
      size: labelSize,
      rgGap: px(8),
      offset: px(16),
      step: labelSize * 1.3,
      bounds: { x0: vb.x + px(4), y0: vb.y + px(4), x1: vb.x + vb.w - px(4), y1: vb.y + vb.h - px(4) },
      boxes,
      marks,
      arcs,
    });
    return new Map(list.map((l) => [l.key, l]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.anchors, p.guesses, p.hintRelatives, p.answerId, p.scale, p.data, labelSize, compact, showAll, fontsReady]);

  const label = (key: string, id: number, nameColour: string) => {
    const l = placed.get(key);
    if (!l) return null;
    const rg = rgOf(p.data, p.answerId, id);
    const edge = l.anchor === "start" ? l.box.x0 + px(2) : l.box.x1 - px(2);
    const midY = (l.box.y0 + l.box.y1) / 2;
    return (
      <g key={`l${key}`} pointerEvents="none">
        {l.moved && (
          <line x1={l.x} y1={l.y} x2={edge} y2={midY} stroke={tk("--line-strong")} strokeWidth={1}
            vectorEffect="non-scaling-stroke" />
        )}
        <text x={l.lx} y={l.baseline} textAnchor={l.anchor} fontSize={labelSize} className="b-label"
          fill={nameColour} stroke={tk("--bg")} strokeWidth={px(3)} paintOrder="stroke">
          {l.name}
          <tspan dx={px(8)} fill={rgTextColour(rg)}>{fmtRg(rg)}</tspan>
        </text>
      </g>
    );
  };

  const ink = tk("--ink");
  const ochre = tk("--ochre");

  return (
    <div ref={wrapRef} className="board" onMouseLeave={hide}>
      <svg ref={svgRef} viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`} preserveAspectRatio="xMidYMid meet"
        role="img" aria-label="Convergence board">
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
          <circle cx={CX} cy={CY} r={R_ZERO} stroke={tk("--line")} strokeWidth={1} vectorEffect="non-scaling-stroke" />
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
                    {DOMAIN_LABELS[d as Domain].toUpperCase()}
                  </textPath>
                </text>
              </g>
            );
          })}
        </g>

        {/* links from the centre: solid rough lines */}
        <g filter="url(#rough)" fill="none" strokeLinecap="round" pointerEvents="none">
          {showAll &&
            p.data.traits.map((t) => {
              const rg = rgOf(p.data, p.answerId, t.id);
              if (t.id === p.answerId || rg === null || Math.abs(rg) < END_LINK_MIN) return null;
              const [x, y] = pos(t.id);
              return <path key={`e${t.id}`} d={linkPath(t.id, x, y)} stroke={rgColour(rg)} strokeOpacity={0.25}
                strokeWidth={1} vectorEffect="non-scaling-stroke" />;
            })}
          {p.anchors.map((a) => {
            const [x, y] = pos(a.id);
            return <path key={`la${a.id}`} d={linkPath(a.id, x, y)} stroke={rgColour(rgOf(p.data, p.answerId, a.id))}
              strokeOpacity={0.5} strokeWidth={1.1} vectorEffect="non-scaling-stroke" />;
          })}
          {p.hintRelatives.map((h) => {
            const [x, y] = pos(h);
            return <path key={`lh${h}`} d={linkPath(h, x, y)} stroke={ochre} strokeOpacity={0.7} strokeWidth={1.1}
              vectorEffect="non-scaling-stroke" />;
          })}
          {shownGuesses.map((g) => {
            const [x, y] = pos(g);
            return <path key={`lg${g}`} d={linkPath(g, x, y)} stroke={rgColour(rgOf(p.data, p.answerId, g))}
              strokeOpacity={0.85} strokeWidth={1.6} vectorEffect="non-scaling-stroke" />;
          })}
        </g>

        {/* end of game: every concept as a small dot */}
        {showAll &&
          p.data.traits.map((t) => {
            if (t.id === p.answerId) return null;
            const [x, y] = pos(t.id);
            return <circle key={`all${t.id}`} cx={x} cy={y} r={px(3.2)} fill={rgColour(rgOf(p.data, p.answerId, t.id))}
              stroke={tk("--bg")} strokeWidth={1.2} vectorEffect="non-scaling-stroke"
              {...hover(traitTip(t.id))} />;
          })}

        {/* anchors: hollow circles */}
        {p.anchors.map((a) => {
          const [x, y] = pos(a.id);
          return (
            <g key={`anc${a.id}`} {...hover(traitTip(a.id, "anchor"))}>
              <circle cx={x} cy={y} r={px(10)} fill="transparent" />
              <circle cx={x} cy={y} r={px(5.25)} fill={tk("--bg")} stroke={rgColour(rgOf(p.data, p.answerId, a.id))}
                strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
            </g>
          );
        })}

        {/* hint 2: the answer's closest relatives as four-point stars */}
        {p.hintRelatives.map((h) => {
          const [x, y] = pos(h);
          return <path key={`hint${h}`} d={star(x, y, px(9))} fill={ochre} {...hover(traitTip(h, "hint"))} />;
        })}

        {/* guesses on top: filled discs with two-digit numbers */}
        {p.guesses.map((g, i) => {
          if (g === p.answerId) return null;
          const [x, y] = pos(g);
          const num = inkOn(rgOf(p.data, p.answerId, g));
          return (
            <g key={`g${g}`} {...hover(traitTip(g, `guess ${two(i + 1)}`))}>
              {g === latest && (
                <circle cx={x} cy={y} r={px(14)} fill="none" stroke={tk("--ink-dim")} strokeWidth={1}
                  vectorEffect="non-scaling-stroke" />
              )}
              <circle cx={x} cy={y} r={px(10)} fill={rgColour(rgOf(p.data, p.answerId, g))} />
              <text x={x} y={y + px(3.8)} textAnchor="middle" fontSize={px(11)} className="b-num"
                fill={num.fill} stroke={num.halo ? tk("--bg") : "none"} strokeWidth={px(2)} paintOrder="stroke"
                pointerEvents="none">{two(i + 1)}</text>
            </g>
          );
        })}

        {/* labels last, so no mark or link covers them */}
        {p.anchors.map((a) => label(`a${a.id}`, a.id, tk("--ink-dim")))}
        {p.hintRelatives.map((h) => label(`h${h}`, h, ochre))}
        {p.guesses.map((g) => (g === p.answerId ? null : label(`g${g}`, g, ink)))}

        {/* centre: the soma, an ink disc with a soft halo; the answer appears beneath it at the end */}
        <g pointerEvents="none">
          <circle cx={CX} cy={CY} r={px(26)} fill={ink} fillOpacity={0.16} filter="url(#halo)" />
          <circle cx={CX} cy={CY} r={px(15)} fill={ink} />
          {!showAll && (
            <text x={CX} y={CY + px(8)} textAnchor="middle" fontSize={centreSize} className="b-display" fill={tk("--bg")}>?</text>
          )}
          {centreLines.map((ln, i) => (
            <text key={i} x={CX} y={CY + px(48) + i * px(26)} textAnchor="middle" fontSize={centreSize} className="b-display"
              fill={ink} stroke={tk("--bg")} strokeWidth={px(4)} paintOrder="stroke">{ln}</text>
          ))}
        </g>
      </svg>
      {tip && (
        <div className="tip" style={{ left: Math.min(tip.x + 14, size.w - 200), top: tip.y + 14 }}>
          {tip.lines.map((l, i) => (
            <div key={i} className={i === 0 ? "tip-title" : ""}>{l}</div>
          ))}
        </div>
      )}
    </div>
  );
}
