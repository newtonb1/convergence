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
  stage: number; // how much has appeared: 1 result, 2 + unexpected connection, 3 + accordion (0: nothing yet)
  animate: boolean; // parts reveal as they appear (the win sequence); false when returning to a finished game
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

type Section = "guesses" | "closest" | "stats";

/** Replaces the input and hint card once the game is over: result, unexpected connection, then an accordion. */
export default function EndState(p: Props) {
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<number>();
  useEffect(() => () => window.clearTimeout(copiedTimer.current), []);
  // YOUR GUESSES starts open; opening another closes it; clicking the open one closes it.
  const [open, setOpen] = useState<Section | null>("guesses");
  const [opened, setOpened] = useState(false); // a section was opened by the player, so its rows reveal
  const answer = p.data.byId.get(p.answerId)!;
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

  const ux = p.unexpectedId !== null ? p.data.byId.get(p.unexpectedId) : undefined;
  const uxRg = ux ? rgOf(p.data, p.answerId, ux.id) : null;
  const sections: [Section, string][] = [
    ["guesses", "Your guesses"],
    ["closest", "Closest traits"],
    ...(p.stats ? [["stats", "Stats"] as [Section, string]] : []),
  ];
  const toggle = (k: Section) => {
    setOpened(true);
    setOpen((o) => (o === k ? null : k));
  };

  const body = (k: Section) => {
    if (k === "guesses") return p.guessList;
    if (k === "stats") return p.stats && <StatsBlock stats={p.stats} today={p.won ? p.guesses.length : null} />;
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
          <div className="strip" aria-hidden="true">
            {Array.from({ length: MAX_GUESSES }, (_, i) => (
              <span key={i} className={i < rgs.length ? "sq" : "sq empty"}
                style={i < rgs.length ? { background: rgColour(rgs[i]) } : undefined} />
            ))}
          </div>
          <div className="end-actions">
            <button className="quiet" onClick={share}>{copied ? "Copied" : "Copy"}</button>
            {p.daily && <Countdown date={p.daily} />}
          </div>
        </Appear>
      )}

      {p.stage >= 2 && ux && (
        <Appear on={p.animate} className="unexpected">
          <div className="end-sub">Unexpected connection</div>
          <div className="ux-line">
            <span className="ux-name">{ux.name}</span>
            <span className="ux-rg" style={{ color: rgTextColour(uxRg) }}>{fmtRg(uxRg)}</span>
          </div>
          <div className="ux-domain">{DOMAIN_LABELS[ux.domain]}</div>
          {ux.description && <div className="ux-desc">{ux.description}</div>}
        </Appear>
      )}

      {p.stage >= 3 && (
        <Appear on={p.animate} className="accordion">
          {sections.map(([k, label]) => (
            <div key={k} className={open === k ? "acc-section open" : "acc-section"}>
              <button className={open === k ? "quiet on acc-head" : "quiet acc-head"} aria-expanded={open === k}
                onClick={() => toggle(k)}>
                <span>{label}</span>
                <span className="acc-sign" aria-hidden="true">{open === k ? "−" : "+"}</span>
              </button>
              {open === k && (
                <Appear key={k} on={opened} className="acc-body">
                  {body(k)}
                </Appear>
              )}
            </div>
          ))}
        </Appear>
      )}
    </section>
  );
}
