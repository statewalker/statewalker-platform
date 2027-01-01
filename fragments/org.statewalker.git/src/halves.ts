// What the two halves of the fragment agree on. The server part does git's work
// (statewalker/statewalker-root#1119), the runtime half decides what a caller may do and lends the
// server part what an operation needs, for the time of one call: the project's files, the mesh.

import type { bundling } from "./bundle-work.js";
import type { checkpoints } from "./checkpoint-work.js";
import type { KeptAt } from "./kept.js";
import type { serving } from "./serve-work.js";
import type { making, operations } from "./work.js";

/** What the runtime half lends for one call. */
export interface Lent {
  /** Names it while it is lent: the server part gives it with each thing it asks. */
  token: string;
  /** The project, as the caller named it. */
  project: string;
  /** Its folder's URI. */
  root: string;
  /** The mesh the runtime joined, if any (`GitMesh`); `token`: whether it gives this member's
   * token (else its `fetch` adds it). */
  mesh?: { token: boolean };
  /** Where its history is kept, for a folder whose storage lets nobody write in a `.git`. */
  keeps?: KeptAt;
}

/** What an operation answers; `changed`: the paths it wrote in the project's working tree. */
export interface Done<T> {
  value: T;
  changed?: string[];
}

/** Why an operation failed, as data: an error loses its class between a host's parts. */
export type Failure =
  /** One of the errors `command` declares. */
  | { kind: "declared"; command: string; code: string; message: string; data?: unknown }
  /** What the access rules or the remotes' refuse. */
  | { kind: "auth"; status: 401 | 403 | 404; message: string }
  /** What git refused, in its words. */
  | { kind: "refused"; reason: string };

export type Outcome<T> = Done<T> | { failure: Failure; changed?: string[] };

type Operations = typeof making &
  typeof operations &
  typeof checkpoints &
  typeof serving &
  typeof bundling;
/** The names of the operations, and what each takes and gives. */
export type Operation = keyof Operations;
export type Input<O extends Operation> = Parameters<Operations[O]>[1];
export type Value<O extends Operation> = Awaited<ReturnType<Operations[O]>>["value"];

/** The server part, as the runtime half reaches it. */
export interface GitWorkApi {
  run(operation: string, lent: Lent, input: object): Promise<Outcome<unknown>>;
  /** The version open as the mount `mount` was read at `at` (./version-folders.ts). */
  used(mount: string, at: number): Promise<void>;
  /** The folders of `storage` whose history is kept (./kept.ts). */
  histories(storage: string): Promise<string[]>;
  /** A folder moved: the histories kept for it, and in it, follow. */
  historiesMoved(from: KeptAt, to: KeptAt): Promise<void>;
  /** When each was last read. */
  usedAt(): Promise<Record<string, number>>;
}

/** What the server part asks of the runtime half (`ctx.ask`), each with the lent token first. */
export type Ask = (op: string, ...args: unknown[]) => Promise<unknown>;

/** The most bytes of one call between a host's parts, which carry 32 MB at most. */
export const PART = 8 * 1024 * 1024;

/** The origin the server part gives a peer's URLs: `<MESH_ORIGIN>/<peer>/<path>`. */
export const MESH_ORIGIN = "http://mesh.invalid";

/** A request to a peer, without its body. */
export interface MeshRequest {
  url: string;
  method: string;
  headers: [string, string][];
}

/** Its answer; `body`: whether there is one to read in parts. */
export interface MeshAnswer {
  status: number;
  headers: [string, string][];
  body: boolean;
}

/** What git said without its advice for a command line ("hint: use -f…"). */
export const withoutHints = (message: string) =>
  message.replace(/\s*\bhint:[\s\S]*$/, "").trim() || message;
