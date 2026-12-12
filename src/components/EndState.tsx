import { useEffect, useRef, useState, type ReactNode } from "react";
import { DOMAIN_LABELS, MAX_GUESSES } from "../config";
import { msUntilNextDaily, shareDate, type Stats } from "../progress";
import { rgOf, shareBlock, type Ranking } from "../puzzle";
import { fmtRg, rgColour, rgTextColour, two } from "../theme";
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
  onAgain: (() => void) | null; // Practice only: a finished daily stays locked
  guessList: ReactNode; // the side table, shown under its own tab
}

const RELATIVES = 5;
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

type Tab = "stats" | "guesses" | "relatives";

/** Replaces the input and hint card once the game is over: the result up top, the details under tabs. */
export default function EndState(p: Props) {
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<number>();
  useEffect(() => () => window.clearTimeout(copiedTimer.current), []);
  const [tab, setTab] = useState<Tab>(p.stats ? "stats" : "guesses");
  const answer = p.data.byId.get(p.answerId)!;
  const rgs = p.guesses.map((g) => (g === p.answerId ? 1 : rgOf(p.data, p.answerId, g)));
  const relatives = [...p.ranking.rank.entries()].sort((a, b) => a[1] - b[1]).slice(0, RELATIVES);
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
  const tabs: [Tab, string][] = [
    ...(p.stats ? [["stats", "Stats"] as [Tab, string]] : []),
    ["guesses", "Guesses"],
    ["relatives", "Closest relatives"],
  ];

  return (
    <section className="end">
      <div className="end-result">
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
          {p.onAgain && <button className="quiet" onClick={p.onAgain}>Again</button>}
          {p.daily && <Countdown date={p.daily} />}
        </div>
      </div>

      {ux && (
        <div className="unexpected">
          <div className="end-sub">Unexpected connection</div>
          <div className="ux-line">
            <span className="ux-name">{ux.name}</span>
            <span className="ux-rg" style={{ color: rgTextColour(uxRg) }}>{fmtRg(uxRg)}</span>
          </div>
          <div className="ux-domain">{DOMAIN_LABELS[ux.domain]}</div>
        </div>
      )}

      <div className="end-tabs" role="tablist">
        {tabs.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "quiet on" : "quiet"}
            onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>
      <div className="end-tab" role="tabpanel">
        {tab === "stats" && p.stats && <StatsBlock stats={p.stats} today={p.won ? p.guesses.length : null} />}
        {tab === "guesses" && p.guessList}
        {tab === "relatives" && (
          <table className="guesses">
            <tbody>
              {relatives.map(([id, rank]) => {
                const rg = rgOf(p.data, p.answerId, id);
                return (
                  <tr key={id}>
                    <td className="name">{p.data.byId.get(id)!.name}</td>
                    <td className="rg" style={{ color: rgTextColour(rg) }}>{fmtRg(rg)}</td>
                    <td className="rank">#{rank}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
