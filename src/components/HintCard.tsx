import { DOMAIN_LABELS, type Domain } from "../config";
import { tk } from "../theme";
import type { Data } from "../types";

interface Props {
  data: Data;
  domain: string | null; // set once hint 1 unlocks
  examples: number[]; // other traits in the answer's wedge
  relatives: number[]; // set once hint 2 unlocks
}

/** Hidden until hint 1. */
export default function HintCard(p: Props) {
  if (!p.domain && p.relatives.length === 0) return null;
  const name = (id: number) => p.data.byId.get(id)!.name;
  return (
    <section className="hints">
      {p.domain && (
        <div className="hint">
          <div className="hint-label">Hint 1</div>
          <div className="hint-head">{DOMAIN_LABELS[p.domain as Domain]}</div>
          {p.examples.length > 0 && <div className="hint-body">{p.examples.map(name).join(" · ")}</div>}
        </div>
      )}
      {p.relatives.length > 0 && (
        <div className="hint">
          <div className="hint-label">Hint 2</div>
          <div className="hint-head">Closest relatives</div>
          {p.relatives.map((id) => (
            <div key={id} className="hint-rel">
              <span className="swatch" style={{ background: tk("--ochre") }} />
              {name(id)}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
