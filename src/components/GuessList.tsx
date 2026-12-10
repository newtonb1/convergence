import { rgOf, type Ranking } from "../puzzle";
import { fmtRg, rgTextColour, two } from "../theme";
import type { Anchor, Data } from "../types";

interface Props {
  data: Data;
  answerId: number;
  guesses: number[];
  anchors: Anchor[];
  ranking: Ranking;
}

/** Anchors first, then guesses closest first. Columns: number, name, rg, rank. No header row. */
export default function GuessList({ data, answerId, guesses, anchors, ranking }: Props) {
  const rows = guesses
    .map((id, i) => ({ id, n: i + 1, rg: rgOf(data, answerId, id) }))
    .sort((a, b) => (b.id === answerId ? 1 : 0) - (a.id === answerId ? 1 : 0) || (b.rg ?? -9) - (a.rg ?? -9));
  const latest = guesses[guesses.length - 1];

  const row = (id: number, num: string, cls: string) => {
    const t = data.byId.get(id)!;
    const win = id === answerId;
    const rg = win ? 1 : rgOf(data, answerId, id);
    const rank = ranking.rank.get(id);
    return (
      <tr key={`${cls}${id}`} className={cls}>
        <td className="num">{num}</td>
        <td className="name">{t.name}</td>
        <td className="rg" style={{ color: rgTextColour(rg) }}>{fmtRg(rg)}</td>
        <td className="rank">{win ? "" : rank ? `#${rank}` : ""}</td>
      </tr>
    );
  };

  if (anchors.length === 0 && rows.length === 0) return null;
  return (
    <table className="guesses">
      <tbody>
        {anchors.map((a) => row(a.id, "○", "anchor"))}
        {rows.map((r) => row(r.id, two(r.n), `guess${r.id === latest ? " latest" : ""}`))}
      </tbody>
    </table>
  );
}
