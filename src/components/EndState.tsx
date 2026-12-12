import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { DOMAIN_LABELS, MAX_GUESSES } from "../config";
import { LABEL_REVEAL_MS, REDUCED_FADE_MS, prefersReducedMotion } from "../motion";
import { msUntilNextDaily, shareDate, type Stats } from "../progress";
import { rgOf, shareBlock, type Ranking } from "../puzzle";
import { fmtRg, rgColour, rgTextColour, two } from "../theme";
import Rg from "./Rg";
import type { Data } from "../types";

interface Props {
  data: Data;
  answerId: number;
  guesses: number[];
  won: boolean;
  ranking: Ranking;
  daily: string | null; // the daily's date; null in Practice
  stats: Stats | null; // Daily only
  unexpectedId: number | null;
  guessList: ReactNode; // the side table, shown in YOUR GUESSES
  stage: number; // how much has appeared: 1 result and stats, 2 + unexpected connection, 3 + the other sections (0: nothing yet)
  animate: boolean; // parts reveal as they appear (the win sequence); false when returning to a finished game
  onAgain?: () => void; // Practice only: a new round
}

/** The existing left-to-right reveal, for a part of the panel that appears during the win sequence. */
function Appear({ on, children, className }: { on: boolean; children: ReactNode; className?: string }) {
  const reduced = prefersReducedMotion();
  if (!on) return <div className={className}>{children}</div>;
  const style = { "--rv": `${reduced ? REDUCED_FADE_MS : LABEL_REVEAL_MS}ms` } as CSSProperties;
  return <div className={`${className ?? ""} reveal-in${reduced ? " reduced" : ""}`} style={style}>{children}</div>;
}

const CLOSEST = 5; // CLOSEST TRAITS: the answer's highest-rg traits, guessed or not
const COPIED_MS = 2000; // "Copied" turns back into "Copy" after this

/** "04:12:09" until the next daily, counting down live. */
function Countdown({ date }: { date: string }) {
  const [left, setLeft] = useState(() => msUntilNextDaily(date));
  useEffect(() => {
    const t = window.setInterval(() => setLeft(msUntilNextDaily(date)), 1000);
    return () => window.clearInterval(t);
  }, [date]);
  const s = Math.floor(left / 1000);
  const hms = `${two(Math.floor(s / 3600))}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
  return <div className="end-countdown">Next daily in <span className="num">{hms}</span></div>;
}

function StatsBlock({ stats, today }: { stats: Stats; today: number | null }) {
  const max = Math.max(1, ...stats.dist);
  return (
    <div className="stats">
      <div className="stats-row">
        {[
          ["Played", stats.played],
          ["Win %", stats.winPct],
          ["Streak", stats.streak],
          ["Best streak", stats.best],
        ].map(([k, v]) => (
          <div key={k} className="stat">
            <div className="stat-n">{v}</div>
            <div className="stat-k">{k}</div>
          </div>
        ))}
      </div>
      <div className="end-sub">Guess distribution</div>
      {/* one column per guess count, 1 to 15: count above, bar, guess number below */}
      <div className="dist" role="list">
        {stats.dist.map((n, i) => {
          const on = today === i + 1;
          return (
            <div key={i} className={on ? "dist-col on" : "dist-col"} role="listitem"
              aria-label={`Found in ${i + 1}: ${n}`}>
              <span className="dist-n">{n || "\u00a0"}</span>
              <span className="dist-well">
                <span className="dist-bar" style={{ height: `${(n / max) * 100}%`, background: rgColour(on ? 1 : 0) }} />
              </span>
              <span className="dist-k">{i + 1}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

type Section = "ux" | "closest" | "guesses";

/** Replaces the input and hint card once the game is over: the result with stats under it, then an accordion. */
export default function EndState(p: Props) {
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<number>();
  useEffect(() => () => window.clearTimeout(copiedTimer.current), []);
  const answer = p.data.byId.get(p.answerId)!;
  const ux = p.unexpectedId !== null ? p.data.byId.get(p.unexpectedId) : undefined;
  const uxRg = ux ? rgOf(p.data, p.answerId, ux.id) : null;
  // The unexpected connection starts open; opening another closes it; clicking the open one closes it.
  const [open, setOpen] = useState<Section | null>(ux ? "ux" : "closest");
  // How many times the player has opened each section, so its rows reveal afresh every time.
  const [gen, setGen] = useState<Partial<Record<Section, number>>>({});
  const rgs = p.guesses.map((g) => (g === p.answerId ? 1 : rgOf(p.data, p.answerId, g)));
  const closest = [...p.ranking.rank.entries()].sort((a, b) => a[1] - b[1]).slice(0, CLOSEST);
  const result = p.won ? `Found in ${two(p.guesses.length)}` : "Not found";

  const flashCopied = () => {
    setCopied(true);
    window.clearTimeout(copiedTimer.current);
    copiedTimer.current = window.setTimeout(() => setCopied(false), COPIED_MS);
  };
  const share = () => {
    // Plain text that never names the answer or any guess: the score and one block per guess.
    const text = [
      `CONVERGENCE · ${p.daily ? shareDate(p.daily) : "PRACTICE"}`,
      result.toUpperCase(),
      p.guesses.map((g, i) => shareBlock(rgs[i], g === p.answerId)).join(""),
    ].join("\n");
    // Phones get the native share sheet where the browser offers one; everything else copies.
    const phone = window.matchMedia?.("(pointer: coarse)").matches;
    if (phone && typeof navigator.share === "function") {
      navigator.share({ text }).catch(() => {
        /* dismissed */
      });
      return;
    }
    navigator.clipboard?.writeText(text).then(flashCopied, () => setCopied(false));
  };

  // The unexpected connection arrives with step 2; the other sections with step 3.
  const sections: [Section, string, number][] = [
    ...(ux ? [["ux", "Unexpected connection", 2] as [Section, string, number]] : []),
    ["closest", "Closest traits", 3],
    ["guesses", "Your guesses", 3],
  ];
  const toggle = (k: Section) => {
    if (open !== k) setGen((g) => ({ ...g, [k]: (g[k] ?? 0) + 1 }));
    setOpen((o) => (o === k ? null : k));
  };

  const body = (k: Section) => {
    if (k === "guesses") return p.guessList;
    if (k === "ux")
      return ux && (
        <div className="unexpected">
          <div className="ux-line">
            <span className="ux-name">{ux.name}</span>
            <span className="ux-rg" style={{ color: rgTextColour(uxRg) }}>{fmtRg(uxRg)}</span>
          </div>
          <div className="ux-domain">{DOMAIN_LABELS[ux.domain]}</div>
          {ux.description && <div className="ux-desc">{ux.description}</div>}
        </div>
      );
    return (
      <table className="guesses">
        <thead>
          <tr>
            <th className="sw" aria-hidden="true" />
            <th className="name">Trait</th>
            <th className="rg"><Rg /></th>
            <th className="rank">Rank</th>
          </tr>
        </thead>
        <tbody>
          {closest.map(([id, rank]) => {
            const rg = rgOf(p.data, p.answerId, id);
            return (
              <tr key={id}>
                <td className="sw"><span className="swatch" style={{ background: rgColour(rg) }} /></td>
                <td className="name">{p.data.byId.get(id)!.name}</td>
                <td className="rg" style={{ color: rgTextColour(rg) }}>{fmtRg(rg)}</td>
                <td className="rank">#{rank}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    );
  };

  return (
    <section className="end">
      {p.stage >= 1 && (
        <Appear on={p.animate} className="end-result">
          <div className="end-label">{result}</div>
          <div className="end-answer">{answer.name}</div>
          {answer.description && <div className="end-desc">{answer.description}</div>}
          <div className="strip" aria-hidden="true">
            {Array.from({ length: MAX_GUESSES }, (_, i) => (
              <span key={i} className={i < rgs.length ? "sq" : "sq empty"}
                style={i < rgs.length ? { background: rgColour(rgs[i]) } : undefined} />
            ))}
          </div>
          <div className="end-actions">
            <button className="quiet" onClick={share}>{copied ? "Copied" : "Copy"}</button>
            {!p.daily && p.onAgain && <button className="quiet" onClick={p.onAgain}>Again</button>}
            {p.daily && <Countdown date={p.daily} />}
          </div>
        </Appear>
      )}

      {/* Daily stats sit under the result and always show */}
      {p.stage >= 1 && p.stats && (
        <Appear on={p.animate} className="end-stats">
          <div className="end-sub">Stats</div>
          <StatsBlock stats={p.stats} today={p.won ? p.guesses.length : null} />
        </Appear>
      )}

      {p.stage >= 2 && (
        <div className="accordion">
          {sections.filter(([, , at]) => p.stage >= at).map(([k, label]) => {
            const isOpen = open === k;
            const cls = `acc-section${isOpen ? " open" : ""}${p.animate ? (prefersReducedMotion() ? " reveal-in reduced" : " reveal-in") : ""}`;
            const style = p.animate ? ({ "--rv": `${prefersReducedMotion() ? REDUCED_FADE_MS : LABEL_REVEAL_MS}ms` } as CSSProperties) : undefined;
            return (
              <div key={k} className={cls} style={style}>
                <button className={isOpen ? "quiet on acc-head" : "quiet acc-head"} aria-expanded={isOpen} onClick={() => toggle(k)}>
                  {label}
                </button>
                {/* the body slides open and shut; its rows reveal left to right each time it opens */}
                <div className="acc-clip" aria-hidden={!isOpen}>
                  <div className="acc-body">
                    <Appear key={`${k}${gen[k] ?? 0}`} on={isOpen && (gen[k] ?? 0) > 0} className="acc-inner">
                      {body(k)}
                    </Appear>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
