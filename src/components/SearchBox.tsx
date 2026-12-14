import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { missScratch } from "../sound";
import { fadeLayer, useSize } from "../fade";
import { logMiss, norm, search } from "../search";
import { fmtRg, rgTextColour } from "../theme";
import type { Trait } from "../types";

interface LastGuess {
  name: string;
  rg: number | null;
  rank: number | null;
  total: number;
  win: boolean;
}

interface Props {
  traits: Trait[];
  usedLabel: (id: number) => string | null; // "anchor", "guess 3", or null if guessable
  disabled: boolean;
  onGuess: (id: number) => void;
  lastGuess: LastGuess | null;
  answerName: string; // recorded with misses, for play-testing
}

const MIN_CHARS = 2; // no suggestions before this, so the box can't be used to browse

/** Show the letters of `text` that the query accounts for in --ink, the rest dim. */
function Highlight({ text, query }: { text: string; query: string }) {
  const qWords = norm(query).split(" ").filter(Boolean);
  const parts = text.split(/(\s+)/);
  return (
    <>
      {parts.map((part, i) => {
        const w = norm(part);
        let n = 0;
        for (const q of qWords) {
          let k = 0;
          while (k < q.length && k < w.length && q[k] === w[k]) k++;
          if (k >= Math.min(2, q.length)) n = Math.max(n, k);
        }
        // Map the normalised length back onto the original word (skipping apostrophes and the like).
        let cut = 0;
        for (let seen = 0; cut < part.length && seen < n; cut++) if (/[a-z0-9]/i.test(part[cut])) seen++;
        return n > 0 ? (
          <span key={i}><span className="hl">{part.slice(0, cut)}</span>{part.slice(cut)}</span>
        ) : (
          <span key={i}>{part}</span>
        );
      })}
    </>
  );
}

export default function SearchBox({ traits, usedLabel, disabled, onGuess, lastGuess, answerName }: Props) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(true);
  const [miss, setMiss] = useState<string | null>(null);
  const [didYouMean, setDidYouMean] = useState<Trait[]>([]);

  const matches = useMemo(
    () => (norm(query).length < MIN_CHARS ? [] : search(traits, query, Infinity)),
    [traits, query],
  );

  const submit = (t: Trait | undefined) => {
    if (!t || usedLabel(t.id)) return;
    onGuess(t.id);
    setQuery("");
    setActive(0);
    setMiss(null);
    setDidYouMean([]);
  };

  // Arrow keys scroll the highlighted row into view; hovering doesn't (the row is already under the pointer).
  const keyNav = useRef(false);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      setOpen(true);
      keyNav.current = true;
      setActive((a) => Math.min(a + 1, matches.length - 1));
      e.preventDefault();
    } else if (e.key === "ArrowUp") {
      keyNav.current = true;
      setActive((a) => Math.max(a - 1, 0));
      e.preventDefault();
    } else if (e.key === "Enter") {
      if (norm(query).length < MIN_CHARS) return;
      if (matches.length === 0) {
        // Not a trait in the game: say so, offer near misses, log it, and don't spend a guess.
        setMiss(query.trim());
        setDidYouMean(norm(query).length >= 5 ? search(traits, query, 3, true).map((m) => m.t) : []);
        logMiss(query.trim(), answerName);
        missScratch();
        return;
      }
      const pick = usedLabel(matches[active]?.t.id) ? matches.find((m) => !usedLabel(m.t.id))?.t : matches[active]?.t;
      if (!pick) {
        setMiss("on the board");
        missScratch();
      }
      submit(pick);
    } else if (e.key === "Escape") setOpen(false);
  };

  const wrapRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const listOpen = open && matches.length > 0;
  const listSize = useSize(wrapRef, [listOpen]);

  // A new query starts the list from the top.
  useLayoutEffect(() => {
    if (listRef.current) listRef.current.scrollTop = 0;
  }, [query]);

  useLayoutEffect(() => {
    if (!keyNav.current) return;
    keyNav.current = false;
    const ul = listRef.current;
    const li = ul?.querySelector<HTMLLIElement>("li.active");
    if (!ul || !li) return;
    if (li.offsetTop < ul.scrollTop) ul.scrollTop = li.offsetTop;
    else if (li.offsetTop + li.offsetHeight > ul.scrollTop + ul.clientHeight)
      ul.scrollTop = li.offsetTop + li.offsetHeight - ul.clientHeight;
  }, [active]);

  const typing = query.trim().length > 0;
  const showFeedback = !typing && !miss && lastGuess && !lastGuess.win;

  return (
    <div className="search">
      <label className="search-label" htmlFor="guess">Guess a trait</label>
      <input
        id="guess"
        value={query}
        disabled={disabled}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          setOpen(true);
          setMiss(null);
          setDidYouMean([]);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKey}
        autoFocus
        autoComplete="off"
        spellCheck={false}
      />
      {listOpen && (
        <div ref={wrapRef} className="matches-wrap">
          {/* the background fade: hides the side table under the list, nothing else; it stays put while the list scrolls */}
          {listSize && <div className="matches-fade" aria-hidden="true" style={fadeLayer(listSize.w, listSize.h, true)} />}
          <ul ref={listRef} className="matches">
          {matches.map((m, i) => {
            const used = usedLabel(m.t.id);
            return (
              <li key={m.t.id} className={`${i === active ? "active" : ""} ${used ? "used" : ""}`}
                onMouseEnter={() => setActive(i)} onMouseDown={(e) => { e.preventDefault(); submit(m.t); }}>
                <Highlight text={m.t.name} query={query} />
              </li>
            );
          })}
          </ul>
        </div>
      )}
      {miss === "on the board" ? (
        <div className="search-note">Already on the board</div>
      ) : miss ? (
        <div className="search-note">
          Not in the game
          {didYouMean.length > 0 && (
            <>
              {" · did you mean "}
              {didYouMean.map((t, i) => (
                <span key={t.id}>
                  {i > 0 && " · "}
                  <button className="link" disabled={!!usedLabel(t.id)} onClick={() => submit(t)}>{t.name}</button>
                </span>
              ))}
            </>
          )}
        </div>
      ) : showFeedback ? (
        <div className="search-note feedback">
          <span>{lastGuess.name}</span>
          <span className="fb-rg" style={{ color: rgTextColour(lastGuess.rg) }}>{fmtRg(lastGuess.rg)}</span>
          {lastGuess.rank !== null && <span className="fb-rank">#{lastGuess.rank}</span>}
        </div>
      ) : null}
    </div>
  );
}
