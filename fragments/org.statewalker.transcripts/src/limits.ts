// What the two Workers are asked and what they answer, and how much of it.

import type { Cursor, Trouble } from "./containers/track.js";

/** Of the Worker that takes the sound out. */
export interface SoundAsk {
  from?: Cursor;
}
/** A piece, whose samples come with it: none where nothing is to be heard. */
export interface PieceHead {
  start: number;
  end: number;
  next: Cursor;
  /** The recording's length, where its file says so. */
  seconds?: number;
}
export type SoundHead = PieceHead | { trouble: Trouble; detail: string };

/** A model as it is shipped (scripts/ship-speech.ts): its files in parts, as no host takes one of any
 * size. */
export interface Manifest {
  model: string;
  runtime: string;
  encoder: Part[];
  decoder: Part[];
  words: string;
}
export interface Part {
  file: string;
  size: number;
}

export interface Limits {
  /** The largest file, in bytes; the longest recording, in seconds. */
  size: number;
  seconds: number;
  /** How long a step of the job hears, in milliseconds: what it heard is kept after each piece. */
  share: number;
  /** How long nothing may come from the sound's Worker, and how long a piece may take to hear. */
  sound: number;
  speech: number;
}
export const LIMITS: Limits = {
  size: 20 * 1024 ** 3,
  seconds: 12 * 3600,
  share: 60_000,
  sound: 60_000,
  speech: 150_000,
};
