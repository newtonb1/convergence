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

export const DOMAINS = [
  "Mood & personality",
  "Sleep & energy",
  "Pain & general health",
  "Lung function",
  "Immune & allergy",
  "Heart & blood pressure",
  "Lipids & metabolism",
  "Blood cells",
  "Body size",
  "Pigmentation & hair",
  "Diet & lifestyle",
  "Cognition & education",
] as const;
export type Domain = (typeof DOMAINS)[number];

/** Short names shown on the board and in the hint card. */
export const DOMAIN_LABELS: Record<Domain, string> = {
  "Mood & personality": "Mood",
  "Sleep & energy": "Sleep",
  "Pain & general health": "Pain & health",
  "Lung function": "Lung",
  "Immune & allergy": "Immune",
  "Heart & blood pressure": "Cardiovascular",
  "Lipids & metabolism": "Metabolism",
  "Blood cells": "Blood cells",
  "Body size": "Body size",
  "Pigmentation & hair": "Pigmentation",
  "Diet & lifestyle": "Lifestyle",
  "Cognition & education": "Cognition",
};

/** Shorter names for small boards (under 500 px wide), where the full names would collide. */
export const DOMAIN_SHORT: Record<Domain, string> = {
  "Mood & personality": "Mood",
  "Sleep & energy": "Sleep",
  "Pain & general health": "Pain",
  "Lung function": "Lung",
  "Immune & allergy": "Immune",
  "Heart & blood pressure": "Heart",
  "Lipids & metabolism": "Metab",
  "Blood cells": "Blood",
  "Body size": "Body",
  "Pigmentation & hair": "Pigment",
  "Diet & lifestyle": "Lifestyle",
  "Cognition & education": "Cognition",
};
