// The fragment's gateway to its own server part.

import { declare } from "@statewalker/core.sdk";
import type { Waiting } from "@statewalker/fragment.ocr/background";
import type { LentFile } from "@statewalker/fragment.ocr/ranges";
import { ID, type Phrases } from "./api.js";
import type { Trouble } from "./containers/track.js";
import type { Phrase } from "./hearing.js";
import type { TranscribeParams } from "./job.js";
import type { Limits } from "./limits.js";
import type { Refused, Service } from "./service.js";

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
  /** Why the owner's service did not hear it now. It is not kept: it may hear it later. */
  refused?: Refused;
}

export interface TranscriberApi {
  look(sound: Sound): Promise<State | undefined>;
  /** `by`: the service, with its key. */
  hear(sound: Sound, file: LentFile, limits?: Partial<Limits>, by?: Service): Promise<State>;
  text(sound: Sound): Promise<Phrase[]>;
}
/** As the runtime: what it is lent was read as the caller. */
export const Transcriber = adapter<TranscriberApi>("transcriber");

/** What there is of a recording that is read as a document. `failed`: this host can't hear it. */
export type Found =
  | { is: "heard"; phrases: Phrase[]; trouble?: State["trouble"] }
  | { is: "waiting"; job?: string }
  | { is: "failed" };
/** The recordings that wait to be heard, for the search. */
export interface ListenerApi extends Waiting {
  /** The recording `hash` at `uri`: one not heard yet waits from now on. Undefined where none can be
   * heard. */
  find(uri: string, hash: string): Promise<Found | undefined>;
  /** What is said in the recording `hash`, as far as it is known, without what the caller has;
   * undefined where none can be heard. */
  phrases(hash: string, known?: { text: string; count: number }): Promise<Phrases | undefined>;
  /** Hears a part of the one that waits as `key`, while no person waits for another. */
  listen(
    key: string,
    file: LentFile,
    limits?: Partial<Limits>,
    by?: Service,
  ): Promise<number | "away">;
  /** The recording was heard: null when nobody is to be told of its text. */
  changed(hash: string): Promise<{ job?: string } | null>;
}
export const Listener = adapter<ListenerApi>("listener");
/** Whether recordings are heard for the search (the setting `LISTEN`). */
export const Listening = adapter<{ on(): Promise<boolean> }>("listening");

/** Its jobs, each its caller's. */
export interface TranscriptJobsApi {
  start(title: string, params: TranscribeParams): Promise<string>;
}
/** The server part's methods as they are called with who hears: `by` is a service's name, and our own
 * model hears without one. */
export interface ServerApi extends TranscriptJobsApi {
  look(sound: Sound, by?: string): Promise<State | undefined>;
  hear(sound: Sound, file: LentFile, limits?: Partial<Limits>, by?: Service): Promise<State>;
  text(sound: Sound, by?: string): Promise<Phrase[]>;
  find(uri: string, hash: string, by?: string): Promise<Found | undefined>;
  phrases(
    hash: string,
    known?: { text: string; count: number },
    by?: string,
  ): Promise<Phrases | undefined>;
  listen(
    key: string,
    file: LentFile,
    limits?: Partial<Limits>,
    by?: Service,
  ): Promise<number | "away">;
  turn(by?: string): ReturnType<Waiting["turn"]>;
  changed: ListenerApi["changed"];
  begin: Waiting["start"];
  told: Waiting["told"];
  later: Waiting["later"];
  waits: Waiting["waits"];
  forget: Waiting["forget"];
}
export const TranscriptJobs = adapter<TranscriptJobsApi>("jobs");
