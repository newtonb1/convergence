import { useEffect, type CSSProperties } from "react";
import { hintShimmer, pencilScratch } from "../sound";
import { DOMAIN_LABELS, type Domain } from "../config";
import { LABEL_REVEAL_MS, REDUCED_FADE_MS, prefersReducedMotion } from "../motion";
import { tk } from "../theme";
import type { Data } from "../types";

interface Props {
  data: Data;
  domain: string | null; // set once hint 1 is revealed
  examples: number[]; // other traits in the answer's wedge
  relatives: number[]; // set once hint 2 is revealed
  available: { first: boolean; second: boolean }; // unlocked but not yet revealed
  onShow: (stage: 0 | 1) => void;
}

/** A hint that has unlocked: a notice with SHOW, revealed left to right like a board label. */
function Notice({ text, onShow }: { text: string; onShow: () => void }) {
  const reduced = prefersReducedMotion();
  const style = { "--rv": `${reduced ? REDUCED_FADE_MS : LABEL_REVEAL_MS}ms` } as CSSProperties;
  useEffect(() => hintShimmer(), []); // a tiny shimmer as the notice appears
  return (
    <div className={reduced ? "hint hint-notice reveal-in reduced" : "hint hint-notice reveal-in"} style={style}>
      <span className="hint-label">{text}</span>
      <button className="link hint-show" onClick={() => { pencilScratch(); onShow(); }}>Show</button>
    </div>
  );
}

/** Hidden until a hint unlocks. */
export default function HintCard(p: Props) {
  if (!p.domain && p.relatives.length === 0 && !p.available.first && !p.available.second) return null;
  const name = (id: number) => p.data.byId.get(id)!.name;
  return (
    <section className="hints">
      {p.available.first && <Notice key="n1" text="Hint available" onShow={() => p.onShow(0)} />}
      {p.domain && (
        <div className="hint">
          <div className="hint-label">Hint 1</div>
          <div className="hint-head">{DOMAIN_LABELS[p.domain as Domain]}</div>
          {p.examples.length > 0 && <div className="hint-body">{p.examples.map(name).join(" · ")}</div>}
        </div>
      )}
      {p.available.second && <Notice key="n2" text="Second hint available" onShow={() => p.onShow(1)} />}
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
