// Every animation timing in the game. Tune here; the board and labels read these and nothing else.

/** Each starting-trait line drawing out from the centre, on game start. */
export const OPENING_DRAW_MS = 1800;
/** Gap between the starting traits' starts... */
export const OPENING_STAGGER_MS = 450;
/** ...plus up to this much seeded jitter, so no two ever start together. */
export const OPENING_JITTER_MS = 150;
/** Each new guess's line. */
export const GUESS_DRAW_MS = 1300;
/** Bubble scale-in once its line arrives. */
export const POP_MS = 300;
/** Left-to-right reveal of a label. */
export const LABEL_REVEAL_MS = 700;
/** Time a label stays fully visible. */
export const LABEL_HOLD_MS = 2500;
/** Label exit: the reveal run backwards, so the text unwrites from its end to its start. */
export const LABEL_FADE_MS = 600;
/** The opening line "The closer to the centre…" comes first: it reveals, holds, unwrites, then the branches grow. */
export const CAPTION_DELAY_MS = 250; // from page load (or a new game) to the caption starting to reveal
export const CAPTION_HOLD_MS = 2800;
export const CAPTION_AFTER_MS = 250; // pause between the caption leaving and the first branch starting
/** Hover card: the background fade comes up, then the text reveals left to right like a label. */
export const HOVER_FADE_MS = 200;
export const HOVER_REVEAL_MS = 320;
/** Hover card closing: everything fades out together. */
export const HOVER_OUT_MS = 160;
/** Guesses from earlier in a game in progress fade in once the starting traits have landed. */
export const RESTORE_FADE_MS = 400;
/** Under prefers-reduced-motion: no drawing, pop or sweep; labels just fade in and out this fast. */
export const REDUCED_FADE_MS = 150;

// ---- end of game: the win sequence (a loss plays it too). Generous on purpose; tune after play-testing. ----
/** Step 1: the "?" disc swells and brightens, and the "?" fades. */
export const WIN_CENTRE_MS = 900;
/** Step 1: a pulse of light runs out along every link on the board, like an action potential down a neurite.
 * Each link's pulse leaves within the first WIN_PULSE_STAGGER_MS, and the longest takes WIN_PULSE_TRAVEL_MS. */
export const WIN_PULSE_STAGGER_MS = 600;
export const WIN_PULSE_TRAVEL_MS = 1200;
/** Step 1: as the last pulses arrive, the chromosome bands around the rim light up in an uneven cascade. */
export const BAND_CASCADE_MS = 700; // first band to last band starting
export const BAND_FLASH_MS = 650; // each band's own flash
/** With the bands, the film grain thickens and settles again over this long. */
export const GRAIN_SURGE_MS = 1600;
/** Step 1: the answer's name revealed left to right under the centre. */
export const WIN_NAME_REVEAL_MS = 1400;
/** Pause after the name, before step 2. */
export const WIN_NAME_HOLD_MS = 2500;
/** Step 2: the link out to the unexpected connection (the opening's slow speed). */
export const CONNECTION_DRAW_MS = 2200;
/** Step 2: its name and rg then show like any guess's label (LABEL_REVEAL_MS, LABEL_HOLD_MS, LABEL_FADE_MS),
 * while the side panel explains the connection. Then this pause before step 3. */
export const STEP_PAUSE_MS = 500;
/** Step 3: each network link's own draw time. */
export const NETWORK_LINE_DRAW_MS = 1600;
/** Step 3: from the first network link starting to the last bubble landing. */
export const NETWORK_TOTAL_MS = 10000;
/** Step 3: the first links start this far apart; the gaps then shrink so the rest finish near NETWORK_TOTAL_MS. */
export const NETWORK_FIRST_GAP_MS = 300;

/** When each part of the win sequence starts, in ms from the end of the final guess's own animation. */
export interface WinTimeline {
  pulse: number; // the pulses leave the centre
  name: number; // answer's name starts revealing
  result: number; // name fully revealed: the panel's result appears
  connection: number; // step 2: link to the unexpected connection starts
  label: number; // its label starts revealing; the panel's unexpected connection appears
  network: number; // step 3 and the panel's accordion
  done: number; // last network bubble has landed
}
/** `lead`: time before step 1, e.g. the losing guess's own line and bubble. `drawConnection`: false if the
 * unexpected connection was already on the board, so there is no link to draw. */
export function winTimeline(lead: number, drawConnection: boolean): WinTimeline {
  const pulse = lead + WIN_CENTRE_MS;
  const name = pulse + WIN_PULSE_STAGGER_MS + WIN_PULSE_TRAVEL_MS;
  const result = name + WIN_NAME_REVEAL_MS;
  const connection = result + WIN_NAME_HOLD_MS;
  const label = connection + (drawConnection ? CONNECTION_DRAW_MS + POP_MS : 0);
  const network = label + LABEL_REVEAL_MS + LABEL_HOLD_MS + LABEL_FADE_MS + STEP_PAUSE_MS;
  return { pulse, name, result, connection, label, network, done: network + NETWORK_TOTAL_MS };
}

/**
 * Step 3's start times for n links: the first gap is NETWORK_FIRST_GAP_MS and each later gap shrinks by a fixed
 * ratio, chosen so the last link's bubble lands at NETWORK_TOTAL_MS. Few links just keep the first gap.
 */
export function networkStarts(n: number): number[] {
  if (n <= 0) return [];
  const span = NETWORK_TOTAL_MS - NETWORK_LINE_DRAW_MS - POP_MS; // first start to last start
  const g = NETWORK_FIRST_GAP_MS;
  const sum = (r: number) => (Math.abs(1 - r) < 1e-9 ? g * (n - 1) : (g * (1 - Math.pow(r, n - 1))) / (1 - r));
  let r = 1;
  if (sum(1) > span) {
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 60; i++) {
      const mid = (lo + hi) / 2;
      if (sum(mid) > span) hi = mid;
      else lo = mid;
    }
    r = lo;
  }
  const out = [0];
  for (let i = 1, gap = g; i < n; i++, gap *= r) out.push(out[i - 1] + gap);
  return out;
}

/** Lines slow as they arrive. */
export const DRAW_EASE = "cubic-bezier(0.22, 0.61, 0.36, 1)";
/** Scales 0 -> slightly over 1 -> 1 (the overshoot lives in the keyframes). */
export const POP_EASE = "ease-out";

export function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}
