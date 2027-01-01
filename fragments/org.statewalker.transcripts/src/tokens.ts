// The fragment's gateway to its own server part.

import { declare } from "@statewalker/core.sdk";
import type { LentFile } from "@statewalker/fragment.ocr/ranges";
import { ID } from "./api.js";
import type { Trouble } from "./containers/track.js";
import type { Phrase } from "./hearing.js";
import type { TranscribeParams } from "./job.js";
import type { Limits } from "./limits.js";

export type { Heard } from "./whisper.js";

const { adapter } = declare(ID);

/** A recording: its content's hash instead of its bytes. `language`: the one it is heard in; its own
 * is found when it is not given. */
export interface Sound {
  hash: string;
  language?: string;
}
export interface State {
  done: boolean;
  /** Up to which second it is heard, of how many where that is known; and the share of the whole. */
  heard: number;
  seconds?: number;
  share: number;
  language?: string;
  /** Why it was not heard, or not to its end. */
  trouble?: Trouble | "too-long";
}

export interface TranscriberApi {
  look(sound: Sound): Promise<State | undefined>;
  hear(sound: Sound, file: LentFile, limits?: Partial<Limits>): Promise<State>;
  text(sound: Sound): Promise<Phrase[]>;
}
/** As the runtime: what it is lent was read as the caller. */
export const Transcriber = adapter<TranscriberApi>("transcriber");

/** Its jobs, each its caller's. */
export interface TranscriptJobsApi {
  start(title: string, params: TranscribeParams): Promise<string>;
}
export const TranscriptJobs = adapter<TranscriptJobsApi>("jobs");
