// What the two halves of the fragment agree on. The server part keeps the versions: a repository
// per document in the instance's own storage, read and written there with webrun-vcs. The runtime
// half decides what a caller may do, takes a document apart and puts it together again, and
// reaches the server part through `VersionStorage` (src/repository.ts), as the runtime.

import type { Writer } from "@statewalker/core.sdk";
import { agentOf } from "@statewalker/core.sdk/access";

/** A part as a version holds it: its git blob id and its size. */
export interface Stored {
  id: string;
  size: number;
}

/** Parts by path, as a call carries them. */
export type Listed = [path: string, part: Stored][];

/** A version as its ref names it. */
export interface Numbered {
  id: string;
  number: number;
}

/** A version as it was saved. */
export interface Saved extends Numbered {
  /** The name given to it. */
  name?: string;
  message: string;
  author: string;
  /** When, in ms. */
  at: number;
}

export interface Author {
  name: string;
  email: string;
}

/** Who saves the versions the change stream takes (the runtime's own work). */
export const AUTO: Author = { name: "auto", email: "auto@users.noreply.statewalker" };
/** A user as the author of a version (an address of no mailbox), with the agent that wrote for them. */
export const authorNamed = ({ user, agent }: Writer): Author => ({
  name: agent === undefined ? user : `${user} (${agentOf(agent).name})`,
  email: `${user}@users.noreply.statewalker`,
});
/** The message of the versions the change stream takes. */
export const CHANGED = "Changed";

/** Bytes `at` … `at + length` of a blob. */
export interface Piece {
  id: string;
  at: number;
  length: number;
}

/** A piece of a blob of `size` bytes, to store; a blob's pieces come in order. */
export interface Sent {
  id: string;
  size: number;
  at: number;
  bytes: Uint8Array;
}

export interface Saving {
  parts: Listed;
  message: string;
  author: Author;
  /** How many versions the document keeps (0: all). */
  keep: number;
  name?: string;
}

/** One side of a part's diff; `bytes`: those the server part does not have. */
export interface Side extends Stored {
  bytes?: Uint8Array;
}

/** The server part's methods, each on the repository of the document `uri`. */
export interface VersionsServerApi {
  /** Whether it has one. */
  has(uri: string): Promise<boolean>;
  /** Every version, the newest first, and the newest `max` as they were saved; null without a
   * repository. */
  versions(uri: string, max: number): Promise<{ all: Numbered[]; saved: Saved[] } | null>;
  /** The number and the parts of the version `id`; null when there is no such version. */
  parts(uri: string, id: string): Promise<{ number: number; parts: Listed } | null>;
  /** The bytes of each piece. */
  read(uri: string, pieces: Piece[]): Promise<Uint8Array[]>;
  /** Stores blobs a version to save needs (made the repository when missing). */
  write(uri: string, sent: Sent[]): Promise<void>;
  /** Saves a version of parts whose blobs are stored; else the ids of the `missing` ones. */
  save(
    uri: string,
    saving: Saving,
  ): Promise<(Numbered & { taken: boolean }) | { missing: string[] }>;
  /** Names a version; an empty name takes it away. */
  name(uri: string, version: Numbered, name: string, author: Author): Promise<void>;
  /** The document `from`, or the folder of documents, is at `to` now: the versions go with it. Those
   * of a document that was at `to` before are set aside. */
  move(from: string, to: string): Promise<void>;
  /** A part's change as unified diff text; null: absent on that side. */
  diff(uri: string, path: string, older: Side | null, newer: Side | null): Promise<string>;
}

/** The most bytes of one call between the halves: a host's parts carry 32 MB at most. */
export const PART = 8 * 1024 * 1024;

/** The largest part whose change is written out, in bytes: beyond it the two "differ", as binary
 * parts do. A comparison takes ever longer with the lines that differ. */
export const MAX_DIFF = 1024 * 1024;
