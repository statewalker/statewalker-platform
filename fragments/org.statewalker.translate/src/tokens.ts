// The fragment's gateways to its own server part.

import { declare } from "@statewalker/core.sdk";
import { ID } from "./api.js";
import type { Answer } from "./ask.js";
import type { TranslateParams } from "./job.js";

const { adapter } = declare(ID);

/** What was translated, by a fingerprint of the piece and of what was wanted. */
export interface KeptApi {
  /** Of each key its translation; `null`, it could not be translated; absent, it was not asked yet. */
  get(keys: string[]): Promise<Record<string, Answer>>;
  put(kept: [string, Answer][]): Promise<null>;
}
export interface TranslationsApi {
  start(title: string, params: TranslateParams): Promise<string>;
}
export const Kept = adapter<KeptApi>("kept");
export const Translations = adapter<TranslationsApi>("translations");
