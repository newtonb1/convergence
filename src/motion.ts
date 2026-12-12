// Every animation timing in the game. Tune here; the board and labels read these and nothing else.

/** Each starting-trait line drawing out from the centre, on game start. */
export const OPENING_DRAW_MS = 1800;
/** Gap between the starting traits' starts... */
export const OPENING_STAGGER_MS = 450;
/** ...plus up to this much seeded jitter, so no two ever start together. */
export const OPENING_JITTER_MS = 150;
/** Each new guess's line. */
export const GUESS_DRAW_MS = 900;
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
