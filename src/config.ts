// Game tuning. Some values can be overridden from the URL for play-testing (see readOverrides in App.tsx).

export const MAX_GUESSES = 15;
export const ANCHOR_COUNT = 3; // allowed 3 to 5
export const ANCHOR_MAX_RG = 0.6;
export const ANCHOR_MAX_SE = 0.1;
// Hints, each shown once that many guesses have been used without a win (0 turns a stage off).
export const HINT1_AFTER = 5; // highlight the answer's wedge and list a few other traits in it
export const HINT2_AFTER = 10; // put the answer's closest relatives on the board
export const HINT_EXAMPLES = 5; // traits listed by hint 1
export const HINT_NEIGHBOURS = 2; // relatives revealed by hint 2
export const FAMILY_RG = 0.95; // used by prep/build_data.R; listed here for reference
export type RadiusScale = "linear" | "sqrt";
export const RADIUS_SCALE: RadiusScale = "linear";

/** The board's wedges, clockwise from the top. The biggest (Food & drink, Activity & lifestyle) sit at the bottom. */
export const DOMAINS = [
  "Mood & cognition",
  "Sleep & energy",
  "Pain & general health",
  "Eyes, ears & teeth",
  "Heart & lungs",
  "Food & drink",
  "Activity & lifestyle",
  "Gut & metabolism",
  "Blood & immune",
  "Body size",
  "Family & social life",
  "Education & work",
] as const;
export type Domain = (typeof DOMAINS)[number];

/** Short names shown on the board and in the hint card. */
export const DOMAIN_LABELS: Record<Domain, string> = {
  "Mood & cognition": "Mood & cognition",
  "Sleep & energy": "Sleep",
  "Pain & general health": "Pain & health",
  "Eyes, ears & teeth": "Senses & teeth",
  "Heart & lungs": "Heart & lungs",
  "Food & drink": "Food & drink",
  "Activity & lifestyle": "Lifestyle",
  "Gut & metabolism": "Gut & metabolism",
  "Blood & immune": "Blood & immune",
  "Body size": "Body size",
  "Family & social life": "Family & social",
  "Education & work": "School & work",
};

/** Shorter names for small boards (under 500 px wide), where the full names would collide. */
export const DOMAIN_SHORT: Record<Domain, string> = {
  "Mood & cognition": "Mood",
  "Sleep & energy": "Sleep",
  "Pain & general health": "Pain",
  "Eyes, ears & teeth": "Senses",
  "Heart & lungs": "Heart",
  "Food & drink": "Food",
  "Activity & lifestyle": "Lifestyle",
  "Gut & metabolism": "Gut",
  "Blood & immune": "Blood",
  "Body size": "Body",
  "Family & social life": "Family",
  "Education & work": "Work",
};
