import { rgOf, type Ranking } from "../puzzle";
import { fmtRg, rgColour, rgTextColour, tk } from "../theme";
import type { Anchor, Data } from "../types";
import Rg from "./Rg";

interface Props {
  data: Data;
  answerId: number;
  guesses: number[];
  anchors: Anchor[];
  hintRelatives: number[];
  ranking: Ranking;
  onFocusId: (id: number | null) => void; // opens the hover card on the row's bubble
}

/** One list, highest rg first: starting traits, guesses and hint relatives together. */
export default function GuessList({ data, answerId, guesses, anchors, hintRelatives, ranking, onFocusId }: Props) {
  const latest = guesses[guesses.length - 1];
  const rows = [...anchors.map((a) => a.id), ...guesses, ...hintRelatives]
    .map((id) => ({ id, rg: id === answerId ? 1 : rgOf(data, answerId, id) }))
    .sort((a, b) => (b.id === answerId ? 1 : 0) - (a.id === answerId ? 1 : 0) || (b.rg ?? -9) - (a.rg ?? -9));
  if (rows.length === 0) return null;

  return (
    <table className="guesses">
      <thead>
        <tr>
          <th className="sw" aria-hidden="true" />
          <th className="name">Trait</th>
          <th className="rg"><Rg /></th>
          <th className="rank">Rank<span className="rank-of"> of {ranking.total}</span></th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ id, rg }) => {
          const win = id === answerId;
          const rank = ranking.rank.get(id);
          const swatch = hintRelatives.includes(id) ? tk("--ochre") : rgColour(rg);
          return (
            <tr key={id} className={id === latest ? "latest" : undefined} data-trait-row="" tabIndex={0}
              onPointerEnter={(e) => e.pointerType === "mouse" && onFocusId(id)}
              onPointerLeave={(e) => e.pointerType === "mouse" && onFocusId(null)}
              onClick={() => onFocusId(id)} onFocus={() => onFocusId(id)} onBlur={() => onFocusId(null)}>
              <td className="sw"><span className="swatch" style={{ background: swatch }} /></td>
              <td className="name">{data.byId.get(id)!.name}</td>
              <td className="rg" style={{ color: rgTextColour(rg) }}>{fmtRg(rg)}</td>
              <td className="rank">{win ? "" : rank ? `#${rank}` : ""}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
