import { useCallback, useEffect, useMemo, useState } from "react";
import Board from "./components/Board";
import Backdrop from "./components/Backdrop";
import DebugPanel from "./components/DebugPanel";
import { installAudioUnlock, setSoundEnabled, soundEnabled } from "./sound";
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
import { GUESS_DRAW_MS, POP_MS, prefersReducedMotion, winTimeline } from "./motion";
import { two } from "./theme";
import {
  computeStats, emptyRound, loadDaily, loadPractice, loadResults, newSeed, recordResult, saveDaily, savePractice, type Round,
} from "./progress";
import {
  answerPool, chooseAnchors, closestRelatives, dailyAnswer, isWin, randomAnswer, rankAll, rgOf, todayString,
  unexpectedConnection, wedgeExamples,
} from "./puzzle";
import type { Data, RgFile, Trait } from "./types";

type Mode = "daily" | "practice" | "debug";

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
  const known = useCallback((id: number) => data.byId.has(id), [data]);
  const startDebug = urlAnswer !== null && data.byId.has(urlAnswer);

  const [mode, setMode] = useState<Mode>(startDebug ? "debug" : "daily");
  const [debugAnswer, setDebugAnswer] = useState<number>(startDebug ? urlAnswer! : pool[0].id);
  const [practiceSeed, setPracticeSeed] = useState(() => loadPractice(known)?.seed ?? newSeed());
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
    if (mode === "practice") return { puzzleId: `practice-${practiceSeed}`, answerId: randomAnswer(pool, practiceSeed) };
    return { puzzleId: `debug-${debugAnswer}`, answerId: debugAnswer };
  }, [mode, date, pool, practiceSeed, debugAnswer]);

  const anchorSeed = reroll ? `${puzzleId}#${reroll}` : puzzleId;
  const anchors = useMemo(
    () => chooseAnchors(data, answerId, anchorSeed, anchorCount),
    [data, answerId, anchorSeed, anchorCount],
  );
  const ranking = useMemo(() => rankAll(data, answerId), [data, answerId]);

  // The round in play: guesses and which hints were revealed. Daily and Practice each restore their own save.
  const loadRound = (): Round => {
    if (mode === "daily") return loadDaily(date, known);
    if (mode === "practice") {
      const saved = loadPractice(known);
      return saved && saved.seed === practiceSeed ? { guesses: saved.guesses, hints: saved.hints } : emptyRound();
    }
    return emptyRound();
  };
  const [round, setRound] = useState<Round>(() => (startDebug ? emptyRound() : loadDaily(date, known)));
  const [loadedFor, setLoadedFor] = useState(puzzleId);
  // How the end of this game shows: "play" runs the win sequence, "fade" is its reduced-motion form, "done" is
  // the finished state. null means the game was already over when it loaded, which shows the finished state.
  const [endPlay, setEndPlay] = useState<"play" | "fade" | "done" | null>(null);
  if (loadedFor !== puzzleId) {
    setLoadedFor(puzzleId);
    setRound(loadRound());
    setReroll(0);
    setRevealAll(false);
    setEndPlay(null);
  }
  useEffect(() => {
    if (loadedFor !== puzzleId) return;
    if (mode === "daily") saveDaily(date, round);
    else if (mode === "practice") savePractice({ seed: practiceSeed, ...round });
  }, [loadedFor, puzzleId, mode, date, practiceSeed, round]);
  const guesses = round.guesses;

  const won = guesses.some((g) => isWin(g, answerId));
  const lost = !won && guesses.length >= MAX_GUESSES;
  const gameOver = won || lost;

  // Hints unlock at the same points as before, but show only once the player clicks SHOW.
  // A win before a stage means it never unlocks; a revealed hint stays on the board after the game ends.
  const wonAt = guesses.indexOf(answerId); // index of the winning guess, or -1
  const reached = (after: number) => after > 0 && guesses.length >= after && (wonAt < 0 || wonAt >= after);
  const unlocked1 = reached(hint1After);
  const unlocked2 = reached(hint2After);
  const hint1 = unlocked1 && round.hints[0] !== null;
  const hint2 = unlocked2 && round.hints[1] !== null;
  const hintDomain = hint1 ? data.byId.get(answerId)!.domain : null;
  const hintExamples = useMemo(
    () => (hint1 ? wedgeExamples(data, answerId, puzzleId, HINT_EXAMPLES) : []),
    [hint1, data, answerId, puzzleId],
  );
  // Relatives are fixed by what was on the board when SHOW was clicked, so they don't shift on later guesses.
  const hint2At = round.hints[1] ?? 0;
  const hintGuesses = guesses.slice(0, hint2At).join(",");
  const hintRelatives = useMemo(() => {
    if (!hint2) return [];
    const onBoard = new Set([...anchors.map((a) => a.id), ...guesses.slice(0, hint2At)]);
    return closestRelatives(ranking, onBoard, HINT_NEIGHBOURS);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hint2, ranking, anchors, hintGuesses, hint2At]);
  const available = { first: unlocked1 && !hint1 && !gameOver, second: unlocked2 && !hint2 && !gameOver };
  const revealHint = (stage: 0 | 1) =>
    setRound((r) => {
      if (r.hints[stage] !== null) return r;
      const hints: Round["hints"] = [...r.hints];
      hints[stage] = r.guesses.length;
      return { ...r, hints };
    });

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
    setRound((r) => ({ ...r, guesses: [...r.guesses, id] }));
    if (id === answerId || guesses.length + 1 >= MAX_GUESSES) setEndPlay(prefersReducedMotion() ? "fade" : "play");
  };

  // ---- modes ----
  const goDaily = () => {
    setMode("daily");
    setUrl({ answer: null });
  };
  /** Back to the practice round in progress, or a fresh one if the last one finished (also from Practice itself). */
  const goPractice = () => {
    if (mode === "practice") {
      if (gameOver) newPractice();
      return;
    }
    const saved = loadPractice(known);
    const inProgress =
      saved !== null && !saved.guesses.includes(randomAnswer(pool, saved.seed)) && saved.guesses.length < MAX_GUESSES;
    setPracticeSeed(inProgress ? saved.seed : newSeed());
    setMode("practice");
    setUrl({ answer: null });
  };
  const newPractice = () => {
    setPracticeSeed(newSeed());
    setMode("practice");
    setUrl({ answer: null });
  };
  const pickAnswer = (id: number) => {
    setMode("debug");
    setDebugAnswer(id);
    setUrl({ answer: String(id) });
  };

  // ---- daily stats: one result per date, written the first time that date's daily is seen locked ----
  const [results, setResults] = useState(() => loadResults());
  useEffect(() => {
    if (mode === "daily" && gameOver && loadedFor === puzzleId) setResults(recordResult(date, { found: won, guesses: guesses.length }));
  }, [mode, gameOver, won, guesses.length, date, loadedFor, puzzleId]);
  const stats = useMemo(() => computeStats(results, date), [results, date]);

  const unexpectedId = useMemo(() => (gameOver ? unexpectedConnection(data, answerId) : null), [gameOver, data, answerId]);

  // ---- the win sequence (a loss plays it too) ----
  const endMode = gameOver ? (endPlay ?? "done") : "none";
  const uxOnBoard =
    unexpectedId !== null && (anchorIds.has(unexpectedId) || guesses.includes(unexpectedId) || hintRelatives.includes(unexpectedId));
  // A loss waits for the 15th guess's own line and bubble before step 1.
  const timeline = useMemo(() => winTimeline(won ? 0 : GUESS_DRAW_MS + POP_MS, !uxOnBoard), [won, uxOnBoard]);
  // The side panel fills in step with the board: 0 nothing, 1 result and stats, 2 + unexpected connection, 3 + the rest.
  const [panelStage, setPanelStage] = useState(3);
  useEffect(() => {
    if (endMode !== "play") {
      setPanelStage(3);
      return;
    }
    setPanelStage(0);
    const timers = [
      window.setTimeout(() => setPanelStage(1), timeline.result),
      window.setTimeout(() => setPanelStage(2), timeline.label),
      window.setTimeout(() => setPanelStage(3), timeline.network),
      window.setTimeout(() => setEndPlay("done"), timeline.done + 100),
    ];
    // A click or any key skips to the finished state. Events from before the sequence began (the keypress or
    // click that made the final guess) are ignored.
    const began = performance.now();
    const skip = (e: Event) => e.timeStamp > began && setEndPlay("done");
    document.addEventListener("pointerdown", skip);
    document.addEventListener("keydown", skip);
    return () => {
      timers.forEach((t) => window.clearTimeout(t));
      document.removeEventListener("pointerdown", skip);
      document.removeEventListener("keydown", skip);
    };
  }, [endMode, timeline]);

  // The hover card: one trait at a time, opened from its bubble on the board.
  const [focusId, setFocusId] = useState<number | null>(null);
  // Sound: on by default, remembered in the browser; audio itself starts on the first click, tap or key.
  const [soundOn, setSoundOn] = useState(soundEnabled);
  useEffect(() => installAudioUnlock(), []);
  useEffect(() => {
    // A tap anywhere but a bubble closes it.
    const onDown = (e: PointerEvent) => {
      const el = e.target as Element | null;
      if (!el?.closest?.("[data-bubble]")) setFocusId(null);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, []);

  const answer = data.byId.get(answerId)!;
  const guessList = (
    <GuessList data={data} answerId={answerId} guesses={guesses} anchors={anchors} hintRelatives={hintRelatives}
      ranking={ranking} />
  );
  const lastId = guesses[guesses.length - 1];
  const lastGuess =
    lastId === undefined
      ? null
      : { name: data.byId.get(lastId)!.name, rg: lastId === answerId ? 1 : rgOf(data, answerId, lastId),
          rank: ranking.rank.get(lastId) ?? null, total: ranking.total, win: lastId === answerId };

  return (
    <div className={showDebug ? "app with-debug" : "app"}>
      <Backdrop />
      <header>
        <div className="title">
          <h1 className="wordmark" aria-label="Convergence">
            <span aria-hidden="true">conver<span className="sub-g">g</span>ence</span>
          </h1>
          <nav className="modes" aria-label="Mode">
            <button className={mode === "daily" ? "quiet on" : "quiet"} aria-pressed={mode === "daily"} onClick={goDaily}>Daily</button>
            <button className={mode === "practice" ? "quiet on" : "quiet"} aria-pressed={mode === "practice"} onClick={goPractice}>
              Practice
            </button>
            {mode === "practice" && !gameOver && (
              <button className="quiet reset" title="Start over with a new trait" onClick={newPractice}>Reset</button>
            )}
          </nav>
        </div>
        <div className="header-right">
          <div className="count" aria-label={`${guesses.length} of ${MAX_GUESSES} guesses used`}>
            {two(guesses.length)} / {MAX_GUESSES} guesses
          </div>
          <button className="link help" aria-label="How to play" onClick={() => setShowIntro(true)}>?</button>
          <button className={soundOn ? "quiet on" : "quiet"} aria-pressed={soundOn}
            onClick={() => { setSoundEnabled(!soundOn); setSoundOn(!soundOn); }}>
            {soundOn ? "Sound on" : "Sound off"}
          </button>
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
            end={{ mode: endMode, uxId: unexpectedId, timeline }}
          />
        </section>
        <aside>
          {gameOver ? (
            <EndState key={puzzleId} data={data} answerId={answerId} guesses={guesses} won={won} ranking={ranking}
              daily={mode === "daily" ? date : null} stats={mode === "daily" ? stats : null}
              unexpectedId={unexpectedId} guessList={guessList} stage={panelStage} animate={endMode === "play" || endMode === "fade"}
              onAgain={mode === "practice" ? newPractice : undefined} />
          ) : (
            <>
              <SearchBox traits={data.traits} usedLabel={usedLabel} disabled={gameOver} onGuess={guess}
                lastGuess={lastGuess} answerName={answer.name} />
              <HintCard data={data} domain={hintDomain} examples={hintExamples} relatives={hintRelatives}
                available={available} onShow={revealHint} />
              {guessList}
            </>
          )}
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
          onFree={newPractice}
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
