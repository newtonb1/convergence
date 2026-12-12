import { useEffect } from "react";
import Rg from "./Rg";

interface Props {
  onClose: () => void;
}

const SEEN_KEY = "rgdle:intro-seen";

/** First visit only, unless reopened from the "?" in the header. */
export function introSeen(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === "1";
  } catch {
    return false;
  }
}
function markSeen() {
  try {
    localStorage.setItem(SEEN_KEY, "1");
  } catch {
    /* storage unavailable: the intro just shows again next time */
  }
}

export default function Intro({ onClose }: Props) {
  const close = () => {
    markSeen();
    onClose();
    document.getElementById("guess")?.focus();
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="intro" role="dialog" aria-modal="true" aria-labelledby="intro-head" onClick={close}>
      <div className="intro-body" onClick={(e) => e.stopPropagation()}>
        <button className="intro-x" aria-label="Close" onClick={close} autoFocus>
          <svg viewBox="0 0 14 14" aria-hidden="true"><path d="M2 2 L12 12 M12 2 L2 12" /></svg>
        </button>
        <div id="intro-head" className="intro-label">How to play</div>
        <p>Guess the hidden trait based on its genetic correlation (<Rg />) with other UK Biobank traits.</p>
        <p>The closer a guess is to the centre, the more genetically correlated it is.</p>
      </div>
    </div>
  );
}
