import type { Domain } from "./config";

export interface Trait {
  id: number;
  codes: string[];
  name: string;
  description: string; // what was measured, in everyday words (concepts.csv); may be empty
  field: string; // the UK Biobank field behind the main Neale code
  members?: string[];
  synonyms: string[];
  domain: Domain;
  answerable: boolean;
  familiar: boolean;
  h2_z: number;
}

export interface RgFile {
  ids: number[];
  rg: (number | null)[][];
  se: (number | null)[][];
}

export interface Data {
  traits: Trait[];
  byId: Map<number, Trait>;
  index: Map<number, number>; // family id -> matrix row
  rg: (number | null)[][];
  se: (number | null)[][];
}

export interface Anchor {
  id: number;
  band: string; // band the anchor was meant to fill
  source: string; // band it was actually drawn from
}
