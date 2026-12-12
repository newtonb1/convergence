import { useCallback, useEffect, useMemo, useState } from "react";
import Board from "./components/Board";
import Backdrop from "./components/Backdrop";
import DebugPanel from "./components/DebugPanel";
import EndState from "./components/EndState";
import GuessList from "./components/GuessList";
import HintCard from "./components/HintCard";
import Intro, { introSeen } from "./components/Intro";
import SearchBox from "./components/SearchBox";
import {
  ANCHOR_COUNT, DOMAINS, HINT1_AFTER, HINT2_AFTER, HINT_EXAMPLES, HINT_NEIGHBOURS, MAX_GUESSES, RADIUS_SCALE,
  type RadiusScale,
} from "./config";
import { computeAngles } from "./geometry";
import { two } from "./theme";
import {
  answerPool, chooseAnchors, closestRelatives, dailyAnswer, isWin, randomAnswer, rankAll, rgOf, todayString, wedgeExamples,
} from "./puzzle";
import type { Data, RgFile, Trait } from "./types";

type Mode = "daily" | "free" | "debug";

// ---- data loading ------------------------------------------------------------

async function fetchJson<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}${path}`, { cache: "no-cache" });
    if (!res.ok) return null;
    // Vite's dev server answers a missing file with index.html, so a parse failure also means "missing".
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function loadData(): Promise<Data | null> {
  const [traitsRaw, rg] = await Promise.all([fetchJson<Trait[]>("data/traits.json"), fetchJson<RgFile>("data/rg.json")]);
  if (!traitsRaw || !rg) return null;
  const index = new Map(rg.ids.map((id, i) => [id, i]));
  const traits = traitsRaw.filter((t) => {
    const ok = (DOMAINS as readonly string[]).includes(t.domain) && index.has(t.id);
    if (!ok) console.warn("Convergence: skipping trait with unknown wedge or no rg row", t);
    return ok;
  });
  return { traits, byId: new Map(traits.map((t) => [t.id, t])), index, rg: rg.rg, se: rg.se };
}

// ---- persistence (Daily only) --------------------------------------------------

// Bump the version whenever trait ids change meaning (v2: concepts replaced families), so old saves are ignored.
const dailyKey = (date: string) => `rgdle:v2:daily:${date}`;
function loadDaily(date: string, data: Data): number[] {
  try {
    const raw = localStorage.getItem(dailyKey(date));
    const v = raw ? JSON.parse(raw) : null;
    return Array.isArray(v?.guesses) ? v.guesses.filter((x: unknown) => typeof x === "number" && data.byId.has(x)) : [];
  } catch {
    return [];
  }
}
function saveDaily(date: string, guesses: number[]) {
  try {
    localStorage.setItem(dailyKey(date), JSON.stringify({ guesses }));
  } catch {
    /* storage unavailable: progress just won't survive a reload */
  }
}

// ---- URL ---------------------------------------------------------------------

// Debug and play-testing settings (?debug, ?answer, ?scale, ?anchors, ?hint) are read in development only.
// Production builds ignore the query string, so players can't reveal the answer or change the difficulty.
const params = import.meta.env.DEV ? new URLSearchParams(window.location.search) : new URLSearchParams();
const urlAnswer = params.has("answer") ? Number(params.get("answer")) : null;
const urlDebug = import.meta.env.DEV && params.get("debug") === "1";
const urlScale = params.get("scale") === "sqrt" ? "sqrt" : params.get("scale") === "linear" ? "linear" : null;
const urlAnchors = Number(params.get("anchors"));
// ?hint=5,10 sets both stages; ?hint=0 turns hints off.
const urlHint = params.has("hint") ? params.get("hint")!.split(",").map(Number) : null;

function setUrl(update: Record<string, string | null>) {
  const p = new URLSearchParams(window.location.search);
  for (const [k, v] of Object.entries(update)) (v === null ? p.delete(k) : p.set(k, v));
  const qs = p.toString();
  window.history.replaceState(null, "", qs ? `?${qs}` : window.location.pathname);
}

// ---- app ---------------------------------------------------------------------

export default function App() {
  const [data, setData] = useState<Data | null | undefined>(undefined);
  useEffect(() => {
    loadData().then(setData);
  }, []);

  if (data === undefined) return <div className="msg">Loading</div>;
  if (data === null)
    return (
      <div className="msg">
        <h1>Convergence</h1>
        <p>Data not built yet. From the project root, run:</p>
        <pre>Rscript prep/build_data.R{"\n"}Rscript prep/build_concepts.R</pre>
        <p>That writes <code>public/data/traits.json</code> and <code>public/data/rg.json</code>. Then reload this page.</p>
      </div>
    );
  return <Game data={data} />;
}

export function Game({ data }: { data: Data }) {
  const pool = useMemo(() => answerPool(data.traits), [data]);
  const angles = useMemo(() => computeAngles(data.traits), [data]);
  const date = useMemo(() => todayString(), []);
  const startDebug = urlAnswer !== null && data.byId.has(urlAnswer);

  const [mode, setMode] = useState<Mode>(startDebug ? "debug" : "daily");
  const [debugAnswer, setDebugAnswer] = useState<number>(startDebug ? urlAnswer! : pool[0].id);
  const [freeSeed, setFreeSeed] = useState(() => Math.random().toString(36).slice(2, 10));
  const [reroll, setReroll] = useState(0);
  const showDebug = urlDebug; // ?debug=1 opens the debug panel
  const [showIntro, setShowIntro] = useState(() => !introSeen());
  const [revealAll, setRevealAll] = useState(false);
  const [scale, setScale] = useState<RadiusScale>(urlScale ?? RADIUS_SCALE);
  const [anchorCount, setAnchorCount] = useState(urlAnchors >= 3 && urlAnchors <= 5 ? urlAnchors : ANCHOR_COUNT);
  const okHint = (v: number | undefined) => v !== undefined && Number.isFinite(v) && v >= 0;
  const hint1After = urlHint && okHint(urlHint[0]) ? urlHint[0] : HINT1_AFTER;
  const hint2After = urlHint ? (okHint(urlHint[1]) ? urlHint[1] : urlHint[0] === 0 ? 0 : HINT2_AFTER) : HINT2_AFTER;

  const { puzzleId, answerId } = useMemo(() => {
    if (mode === "daily") return { puzzleId: `daily-${date}`, answerId: dailyAnswer(pool, date) };
    if (mode === "free") return { puzzleId: `free-${freeSeed}`, answerId: randomAnswer(pool, freeSeed) };
    return { puzzleId: `debug-${debugAnswer}`, answerId: debugAnswer };
  }, [mode, date, pool, freeSeed, debugAnswer]);

  const anchorSeed = reroll ? `${puzzleId}#${reroll}` : puzzleId;
  const anchors = useMemo(
    () => chooseAnchors(data, answerId, anchorSeed, anchorCount),
    [data, answerId, anchorSeed, anchorCount],
  );
  const ranking = useMemo(() => rankAll(data, answerId), [data, answerId]);

  const [guesses, setGuesses] = useState<number[]>(() => (startDebug ? [] : loadDaily(date, data)));
  // Reset or restore guesses when the puzzle changes.
  const [loadedFor, setLoadedFor] = useState(puzzleId);
  if (loadedFor !== puzzleId) {
    setLoadedFor(puzzleId);
    setGuesses(mode === "daily" ? loadDaily(date, data) : []);
    setReroll(0);
    setRevealAll(false);
  }
  useEffect(() => {
    if (mode === "daily") saveDaily(date, guesses);
  }, [mode, date, guesses]);

  const won = guesses.some((g) => isWin(g, answerId));
  const lost = !won && guesses.length >= MAX_GUESSES;
  const gameOver = won || lost;
  // Hints stay visible after the game ends once earned; a win before a stage means it never shows.
  const wonAt = guesses.indexOf(answerId); // index of the winning guess, or -1
  const reached = (after: number) => after > 0 && guesses.length >= after && (wonAt < 0 || wonAt >= after);
  const hint1 = reached(hint1After);
  const hint2 = reached(hint2After);
  const hintDomain = hint1 ? data.byId.get(answerId)!.domain : null;
  const hintExamples = useMemo(
    () => (hint1 ? wedgeExamples(data, answerId, puzzleId, HINT_EXAMPLES) : []),
    [hint1, data, answerId, puzzleId],
  );
  // Relatives are fixed by what was on the board when the hint appeared, so they don't shift on later guesses.
  const hintGuesses = guesses.slice(0, hint2After).join(",");
  const hintRelatives = useMemo(() => {
    if (!hint2) return [];
    const onBoard = new Set([...anchors.map((a) => a.id), ...guesses.slice(0, hint2After)]);
    return closestRelatives(ranking, onBoard, HINT_NEIGHBOURS);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hint2, ranking, anchors, hintGuesses, hint2After]);

  const anchorIds = useMemo(() => new Set(anchors.map((a) => a.id)), [anchors]);
  const usedLabel = useCallback(
    (id: number | undefined) => {
      if (id === undefined) return null;
      if (anchorIds.has(id)) return "anchor";
      const i = guesses.indexOf(id);
      if (i >= 0) return `guess ${i + 1}`;
      return hintRelatives.includes(id) ? "hint" : null;
    },
    [anchorIds, guesses, hintRelatives],
  );

  const guess = (id: number) => {
    if (gameOver || usedLabel(id)) return;
    setGuesses((g) => [...g, id]);
  };

  const newFree = () => {
    setMode("free");
    setFreeSeed(Math.random().toString(36).slice(2, 10));
    setUrl({ answer: null });
  };
  const pickAnswer = (id: number) => {
    setMode("debug");
    setDebugAnswer(id);
    setUrl({ answer: String(id) });
  };

  // The hover card: one trait at a time, opened from its bubble or its row in the side table.
  const [focusId, setFocusId] = useState<number | null>(null);
  useEffect(() => {
    // A tap anywhere but a bubble or a row closes it.
    const onDown = (e: PointerEvent) => {
      const el = e.target as Element | null;
      if (!el?.closest?.("[data-bubble], [data-trait-row]")) setFocusId(null);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, []);

  const answer = data.byId.get(answerId)!;
  const lastId = guesses[guesses.length - 1];
  const lastGuess =
    lastId === undefined
      ? null
      : { name: data.byId.get(lastId)!.name, rg: lastId === answerId ? 1 : rgOf(data, answerId, lastId),
          rank: ranking.rank.get(lastId) ?? null, total: ranking.total, win: lastId === answerId };
  const goDaily = () => {
    setMode("daily");
    setUrl({ answer: null });
  };

  return (
    <div className={showDebug ? "app with-debug" : "app"}>
      <Backdrop />
      <header>
        <h1 className="wordmark" aria-label="Convergence">
          <span aria-hidden="true">conver<span className="sub-g">g</span>ence</span>
        </h1>
        <div className="header-right">
          <div className="count" aria-label={`${guesses.length} of ${MAX_GUESSES} guesses used`}>
            {two(guesses.length)} / {MAX_GUESSES} guesses
          </div>
          <button className="link help" aria-label="How to play" onClick={() => setShowIntro(true)}>?</button>
        </div>
      </header>

      <main>
        <section className="board-col">
          <Board
            data={data}
            angles={angles}
            answerId={answerId}
            anchors={anchors}
            guesses={guesses}
            ranking={ranking}
            gameOver={gameOver}
            revealAll={revealAll}
            hintDomain={hintDomain}
            hintRelatives={hintRelatives}
            scale={scale}
            focusId={focusId}
            onFocusId={setFocusId}
          />
        </section>
        <aside>
          {gameOver ? (
            <EndState data={data} answerId={answerId} guesses={guesses} won={won} ranking={ranking}
              shareTag={mode === "daily" ? date : "free play"} onAgain={newFree} />
          ) : (
            <>
              <SearchBox traits={data.traits} usedLabel={usedLabel} disabled={gameOver} onGuess={guess}
                lastGuess={lastGuess} answerName={answer.name} />
              <HintCard data={data} domain={hintDomain} examples={hintExamples} relatives={hintRelatives} />
            </>
          )}
          <GuessList data={data} answerId={answerId} guesses={guesses} anchors={anchors} hintRelatives={hintRelatives}
            ranking={ranking} onFocusId={setFocusId} />
        </aside>
      </main>

      {showIntro && <Intro onClose={() => setShowIntro(false)} />}

      {import.meta.env.DEV && showDebug && (
        <DebugPanel
          data={data}
          pool={pool}
          puzzleId={puzzleId}
          answerId={answerId}
          anchors={anchors}
          ranking={ranking}
          revealAll={revealAll}
          scale={scale}
          anchorCount={anchorCount}
          mode={mode}
          onDaily={goDaily}
          onFree={newFree}
          onPickAnswer={pickAnswer}
          onReroll={() => setReroll((r) => r + 1)}
          onRevealAll={setRevealAll}
          onScale={setScale}
          onAnchorCount={setAnchorCount}
        />
      )}
    </div>
  );
}
