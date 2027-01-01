// What the Worker is asked to do with the picture it is given, and what it answers.

import type { JobOf, RefusalOf } from "@statewalker/fragment.pdf-tools/tools";
import type { Limits } from "./limits.js";

/** What a picture is written as. */
export const FORMATS = ["jpeg", "png", "webp"] as const;
export type Format = (typeof FORMATS)[number];
/** Where a mark goes: a corner, the middle, or over the whole again and again. */
export const PLACES = [
  "bottom-right",
  "bottom-left",
  "top-right",
  "top-left",
  "middle",
  "all",
] as const;
export type Place = (typeof PLACES)[number];
/** What hides a part of a picture. */
export const COVERS = ["black", "squares"] as const;
export type Cover = (typeof COVERS)[number];
export const TURNS = [90, 180, 270] as const;

/** A part of a picture as it is shown, in its pixels from the upper left corner. */
export interface Area {
  left: number;
  top: number;
  width: number;
  height: number;
}

export type Task =
  /** In another format, or the same; no wider and higher than asked. */
  | { do: "convert"; format?: Format; quality: number; width?: number; height?: number }
  /** Without what the camera and programs wrote of it; its pixels stay as they are. */
  | { do: "clean" }
  /** Cut to `area`, or to the largest part of a `shape` (width to height); then turned to the right,
   * then mirrored. */
  | { do: "edit"; area?: Area; shape?: [number, number]; turn?: number; mirror?: boolean }
  | { do: "hide"; areas: Area[]; cover: Cover }
  /** `text`, or the picture that is the second file, over it; `size`: a part of its width. */
  | { do: "mark"; text?: string; place: Place; size: number; strength: number }
  /** Only says what it is. */
  | { do: "look" };

/** Why the Worker made nothing. */
export type Reason =
  /** No PNG, JPEG or WebP picture, or one that was cut off. */
  | "bad-picture"
  /** Several pictures, one after the other. */
  | "moving"
  /** In the four colours of print, which no picture on a screen has. */
  | "print-colours"
  | "too-large"
  /** It is as small as it gets. */
  | "no-gain"
  /** The area is not in the picture. */
  | "no-area"
  /** No letter of the font here. */
  | "no-letters"
  | "busy"
  | "not-on-this-host";
export type Refusal = RefusalOf<Reason>;
export type Job = JobOf<Task, Limits>;

/** What comes with the bytes of a picture made, piece by piece. */
export interface Piece {
  last: boolean;
  format: Format;
  width: number;
  height: number;
}
export type Made = Omit<Piece, "last"> & { bytes: Uint8Array };
