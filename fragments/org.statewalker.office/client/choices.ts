// What the editors of Word documents and of presentations both offer to choose from.

import type { LabelKey } from "../src/labels.js";

/** Values of an engine's, and how they are called. */
export type Named = readonly (readonly [value: string, name: LabelKey])[];

export const SPACINGS = [1, 1.15, 1.5, 2];
/** In points. */
export const SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36, 48, 72];
/** Colours, as Office writes them: without a "#". */
export const COLORS: Named = [
  ["000000", "color.black"],
  ["7f7f7f", "color.gray"],
  ["c00000", "color.red"],
  ["ed7d31", "color.orange"],
  ["548235", "color.green"],
  ["2f5496", "color.blue"],
  ["7030a0", "color.purple"],
];
