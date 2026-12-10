import { useState } from "react";
import { MAX_GUESSES } from "../config";
import { rgOf, type Ranking } from "../puzzle";
import { fmtRg, rgColour, rgTextColour, two } from "../theme";
import type { Data } from "../types";

interface Props {
  data: Data;
  answerId: number;
  guesses: number[];
  won: boolean;
  ranking: Ranking;
  shareTag: string; // e.g. the date for Daily, "free play" otherwise
  onAgain: () => void;
}

const RELATIVES = 5;

/** Replaces the input and hint card once the game is over. */
export default function EndState(p: Props) {
  const [copied, setCopied] = useState(false);
  const answer = p.data.byId.get(p.answerId)!;
  const rgs = p.guesses.map((g) => (g === p.answerId ? 1 : rgOf(p.data, p.answerId, g)));
  const relatives = [...p.ranking.rank.entries()].sort((a, b) => a[1] - b[1]).slice(0, RELATIVES);

  const copy = () => {
    // Plain text, so the subscript g of the wordmark is written out as "Convergence".
    const text = [
      `Convergence · ${p.shareTag}`,
      p.won ? `Found in ${two(p.guesses.length)} / ${MAX_GUESSES}` : `Not found · ${MAX_GUESSES} / ${MAX_GUESSES}`,
      rgs.map((v) => (v === 1 ? "FOUND" : fmtRg(v))).join(" "),
    ].join("\n");
    navigator.clipboard?.writeText(text).then(() => setCopied(true), () => setCopied(false));
  };

  return (
    <section className="end">
      <div className="end-label">{p.won ? `Found in ${two(p.guesses.length)}` : "Not found"}</div>
      <div className="end-answer">{answer.name}</div>
      <div className="strip" aria-hidden="true">
        {Array.from({ length: MAX_GUESSES }, (_, i) => (
          <span key={i} className={i < rgs.length ? "sq" : "sq empty"}
            style={i < rgs.length ? { background: rgColour(rgs[i]) } : undefined} />
        ))}
      </div>
      <div className="end-actions">
        <button className="link" onClick={copy}>{copied ? "Copied" : "Copy"}</button>
        <button className="link" onClick={p.onAgain}>Again</button>
      </div>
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
