import { useEffect, useState } from "react";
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
}

const RELATIVES = 5;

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
      <div className="dist">
        {stats.dist.map((n, i) => {
          const on = today === i + 1;
          return (
            <div key={i} className={on ? "dist-row on" : "dist-row"}>
              <span className="dist-k">{two(i + 1)}</span>
              <span className="dist-track">
                <span className="dist-bar" style={{ width: `${(n / max) * 100}%`, background: rgColour(on ? 1 : 0) }} />
                <span className="dist-n">{n}</span>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Replaces the input and hint card once the game is over. */
export default function EndState(p: Props) {
  const [copied, setCopied] = useState(false);
  const answer = p.data.byId.get(p.answerId)!;
  const rgs = p.guesses.map((g) => (g === p.answerId ? 1 : rgOf(p.data, p.answerId, g)));
  const relatives = [...p.ranking.rank.entries()].sort((a, b) => a[1] - b[1]).slice(0, RELATIVES);
  const result = p.won ? `Found in ${two(p.guesses.length)}` : "Not found";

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
    navigator.clipboard?.writeText(text).then(() => setCopied(true), () => setCopied(false));
  };

  const ux = p.unexpectedId !== null ? p.data.byId.get(p.unexpectedId) : undefined;
  const uxRg = ux ? rgOf(p.data, p.answerId, ux.id) : null;

  return (
    <section className="end">
      <div className="end-label">{result}</div>
      <div className="end-answer">{answer.name}</div>
      <div className="strip" aria-hidden="true">
        {Array.from({ length: MAX_GUESSES }, (_, i) => (
          <span key={i} className={i < rgs.length ? "sq" : "sq empty"}
            style={i < rgs.length ? { background: rgColour(rgs[i]) } : undefined} />
        ))}
      </div>
      <div className="end-actions">
        <button className="link" onClick={share}>{copied ? "Copied" : "Copy"}</button>
        {p.onAgain && <button className="link" onClick={p.onAgain}>Again</button>}
      </div>
      {p.daily && <Countdown date={p.daily} />}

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

      {p.stats && <StatsBlock stats={p.stats} today={p.won ? p.guesses.length : null} />}

      <div className="end-sub">Closest relatives</div>
      <table className="guesses">
        <tbody>
          {relatives.map(([id, rank]) => {
            const rg = rgOf(p.data, p.answerId, id);
            return (
              <tr key={id}>
                <td className="num" />
                <td className="name">{p.data.byId.get(id)!.name}</td>
                <td className="rg" style={{ color: rgTextColour(rg) }}>{fmtRg(rg)}</td>
                <td className="rank">#{rank}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
