import Rg from "./Rg";
import { useMemo, useState } from "react";
import { ANCHOR_MAX_RG, ANCHOR_MAX_SE, type RadiusScale } from "../config";
import { rgTextColour as colour } from "../theme";
import { BANDS, rgOf, seOf, type Ranking } from "../puzzle";
import { clearMisses, loadMisses } from "../search";
import type { Anchor, Data, Trait } from "../types";

interface Props {
  data: Data;
  pool: Trait[];
  puzzleId: string;
  answerId: number;
  anchors: Anchor[];
  ranking: Ranking;
  revealAll: boolean;
  scale: RadiusScale;
  anchorCount: number;
  mode: "daily" | "practice" | "debug";
  onDaily: () => void;
  onFree: () => void;
  onPickAnswer: (id: number) => void;
  onReroll: () => void;
  onRevealAll: (v: boolean) => void;
  onScale: (s: RadiusScale) => void;
  onAnchorCount: (n: number) => void;
}

const fmt = (v: number | null, d = 3) => (v === null ? "NA" : v.toFixed(d));

export default function DebugPanel(p: Props) {
  const [filter, setFilter] = useState("");
  const [misses, setMisses] = useState(loadMisses);
  const answer = p.data.byId.get(p.answerId)!;
  const poolIds = useMemo(() => new Set(p.pool.map((t) => t.id)), [p.pool]);
  const sorted = useMemo(() => [...p.data.traits].sort((a, b) => a.name.localeCompare(b.name)), [p.data]);

  const row = useMemo(
    () =>
      p.data.traits
        .filter((t) => t.id !== p.answerId)
        .map((t) => ({ t, rg: rgOf(p.data, p.answerId, t.id), se: seOf(p.data, p.answerId, t.id) }))
        .sort((a, b) => (b.rg ?? -9) - (a.rg ?? -9)),
    [p.data, p.answerId],
  );
  const q = filter.trim().toLowerCase();
  const shown = q ? row.filter((r) => r.t.name.toLowerCase().includes(q) || r.t.domain.toLowerCase().includes(q)) : row;

  const anchorOk = (a: Anchor) => {
    const rg = rgOf(p.data, p.answerId, a.id)!;
    const se = seOf(p.data, p.answerId, a.id)!;
    const b = BANDS.find((x) => x.name === a.band)!;
    const inBand = rg >= b.lo && rg <= b.hi;
    return { inBand, hard: rg <= ANCHOR_MAX_RG && se <= ANCHOR_MAX_SE && a.id !== p.answerId };
  };
  const anchorWedges = p.anchors.map((a) => p.data.byId.get(a.id)!.domain);
  const distinctWedges = new Set(anchorWedges).size;
  const inAnswerWedge = anchorWedges.filter((d) => d === answer.domain).length;

  return (
    <div className="debug">
      <h3>Debug</h3>
      <div className="dbg-grid">
        <div>
          <div><b>Puzzle id:</b> {p.puzzleId}</div>
          <div><b>Answer:</b> {answer.name} <span className="muted">(id {answer.id}, {answer.domain}, h2 z {answer.h2_z})</span></div>
          <div className="muted small">codes: {answer.codes.join(", ")}</div>
          <div className="muted small">UKB: {answer.field}</div>
          <div className="muted small">pool: {p.pool.length} answers · board: {p.data.traits.length} traits</div>
        </div>
        <div className="dbg-controls">
          <span>
            Mode{" "}
            <button className={p.mode === "daily" ? "on" : ""} onClick={p.onDaily}>Daily</button>{" "}
            <button className={p.mode === "practice" ? "on" : ""} onClick={p.onFree}>
              {p.mode === "practice" ? "New practice round" : "Practice"}
            </button>
            {p.mode === "debug" && <span className="muted"> fixed answer</span>}
          </span>
          <label>
            Pick answer{" "}
            <select value={p.answerId} onChange={(e) => p.onPickAnswer(Number(e.target.value))}>
              {sorted.map((t) => (
                <option key={t.id} value={t.id}>{poolIds.has(t.id) ? "★ " : ""}{t.name}</option>
              ))}
            </select>
          </label>
          <button onClick={p.onReroll}>Reroll anchors</button>
          <label>
            <input type="checkbox" checked={p.revealAll} onChange={(e) => p.onRevealAll(e.target.checked)} /> Reveal all traits
          </label>
          <label>
            Radius{" "}
            <select value={p.scale} onChange={(e) => p.onScale(e.target.value as RadiusScale)}>
              <option value="linear">linear</option>
              <option value="sqrt">sqrt</option>
            </select>
          </label>
          <label>
            Anchors{" "}
            <select value={p.anchorCount} onChange={(e) => p.onAnchorCount(Number(e.target.value))}>
              {[3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
        </div>
      </div>

      <h4>Anchors</h4>
      <table className="dbg-table">
        <thead><tr><th>Band</th><th>Drawn from</th><th>Trait</th><th>Wedge</th><th><Rg /></th><th>SE</th><th>Rules</th></tr></thead>
        <tbody>
          {p.anchors.map((a) => {
            const t = p.data.byId.get(a.id)!;
            const rg = rgOf(p.data, p.answerId, a.id);
            const ok = anchorOk(a);
            return (
              <tr key={a.id}>
                <td>{a.band}</td>
                <td>{a.source}</td>
                <td>{t.name}{t.familiar ? " ★" : ""}</td>
                <td>{t.domain}{t.domain === answer.domain ? " (answer's)" : ""}</td>
                <td style={{ color: colour(rg) }}>{fmt(rg)}</td>
                <td>{fmt(seOf(p.data, p.answerId, a.id))}</td>
                <td>{ok.hard ? (ok.inBand ? "✓ in band" : "✓ fallback") : "✗ breaks hard rule"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="muted small">
        {p.anchors.length} anchors · {distinctWedges} distinct wedges · {inAnswerWedge} in answer's wedge · ★ = familiar
      </div>

      <h4>
        Searches that matched nothing ({misses.length}){" "}
        <button className="link" onClick={() => setMisses(loadMisses())}>refresh</button>
        <button className="link" onClick={() => navigator.clipboard?.writeText(misses.map((m) => `${m.q}\t${m.answer}`).join("\n"))}>copy</button>
        <button className="link" onClick={() => { clearMisses(); setMisses([]); }}>clear</button>
      </h4>
      <div className="muted small">
        Candidates for new synonyms in prep/concepts.csv. Saved in this browser only.
      </div>
      {misses.length > 0 && (
        <div className="dbg-row">
          <table className="dbg-table">
            <thead><tr><th>Typed</th><th>Answer at the time</th></tr></thead>
            <tbody>
              {[...misses].reverse().map((m, i) => (
                <tr key={i}><td>{m.q}</td><td>{m.answer}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h4>Answer's <Rg /> row <input placeholder="filter" value={filter} onChange={(e) => setFilter(e.target.value)} /></h4>
      <div className="dbg-row">
        <table className="dbg-table">
          <thead><tr><th>Rank</th><th>Trait</th><th>Wedge</th><th><Rg /></th><th>SE</th></tr></thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.t.id}>
                <td>{p.ranking.rank.get(r.t.id) ?? "—"}</td>
                <td>{r.t.name}</td>
                <td>{r.t.domain}</td>
                <td style={{ color: colour(r.rg) }}>{fmt(r.rg)}</td>
                <td>{fmt(r.se)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
