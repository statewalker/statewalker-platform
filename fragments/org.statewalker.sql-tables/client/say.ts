import type { TextKey } from "../src/texts.js";

/** The view's text of `key`, in the member's language. */
export type Say = (key: TextKey, params?: Record<string, string | number>) => string;
