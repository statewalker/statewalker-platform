// What a move of a whole application needs of its two hosts, and the data both ends pass each other
// (../moving.ts says how a move goes).

import type { RuntimeParts, TakeAnswer, TakeReason } from "../parts.js";
import { apiPath } from "../rpc.js";

/** An object on its way (CellB's `MovedObject`). */
export interface MovedObject {
  cellKey: string;
  uniqueKey: string;
  name?: string;
  alarm?: number;
  history: string[];
  files: { name: string; bytes: Uint8Array; sha256: string }[];
}

/** What CellB's `stop` answers and `receive` takes. */
export interface MovedObjects {
  format: "cellb-move/1";
  moveId: string;
  from?: string;
  at: string;
  objects: MovedObject[];
}

interface MoveRecord {
  direction: "out" | "in";
  state: string;
  /** When it came to this state, as an ISO date. */
  at: string;
  /** The objects, by their keys. */
  objects: string[];
  /** What the objects were sent as coming from (`MovedObjects.from`). */
  peer?: string;
}

/** CellB's `runtime.moves`, as far as a move here uses it. */
export interface ObjectMoves {
  stop(
    moveId: string,
    objects: (
      | string
      | { binding: string; name: string }
      | { workflow: string; instance: string }
    )[],
    options?: { from?: string; to?: string; graceMs?: number },
  ): Promise<MovedObjects>;
  handOver(moveId: string): Promise<unknown>;
  takeBack(moveId: string): Promise<unknown>;
  receive(moved: MovedObjects): Promise<unknown>;
  open(moveId: string): Promise<unknown>;
  cancel(moveId: string): Promise<unknown>;
  get(moveId: string): MoveRecord | undefined;
}

/** A database read from its bytes. */
export interface StoredDatabase {
  rows(sql: string): Record<string, unknown>[];
  close(): void;
}

/** What a host gives the moves to and from it. */
export interface MovingHost {
  /** The application's Worker (its edge). */
  fetch(request: Request): Promise<Response>;
  moves: ObjectMoves;
  /** An object of the Worker's, as its other objects call it. */
  object(
    kind: "runtime" | "profile",
    name: string,
  ): { call(method: string, args: unknown[]): Promise<unknown> };
  read(bytes: Uint8Array): Promise<StoredDatabase> | StoredDatabase;
  /** V8's structured clone, which a Workflow's instance stores its records in: a target needs it
   * (`arrivals`), as it believes no database it did not check. */
  deserialize?(bytes: Uint8Array): unknown;
}

/** A move refused, or a step that failed on the other host, with the status it answers. */
export class MoveRefused extends Error {
  readonly status: number;
  readonly reasons?: TakeReason[];
  constructor(status: number, message: string, reasons?: TakeReason[]) {
    super(message);
    this.status = status;
    if (reasons) this.reasons = reasons;
  }
}

/** Where a host asks its Worker, or another host's, with a token. */
export type Ask = (path: string, init: RequestInit) => Promise<Response>;

/** A method of a runtime's public API. */
export async function askRuntime<T>(
  ask: Ask,
  id: string,
  method: "parts" | "canTake",
  ...args: unknown[]
): Promise<T> {
  const res = await ask(apiPath("runtime", method, id), {
    method: "POST",
    body: JSON.stringify({ args }),
  });
  const reply = (await res.json().catch(() => ({}))) as { value?: T; error?: { message?: string } };
  if (res.ok && reply.value) return reply.value;
  throw new MoveRefused(res.ok ? 502 : res.status, reply.error?.message ?? "No answer");
}
export const partsOf = (ask: Ask, id: string) => askRuntime<RuntimeParts>(ask, id, "parts");
/** Whether the host that `ask` reaches takes `parts` from the person of its token. */
export const askTake = (ask: Ask, parts: RuntimeParts) =>
  askRuntime<TakeAnswer>(ask, parts.id, "canTake", parts);

/** `host`'s own Worker, under `token`. */
export const ownWorker =
  (host: MovingHost, token: string): Ask =>
  (path, init) =>
    host.fetch(
      new Request(new URL(path, "http://local"), {
        ...init,
        headers: { ...init.headers, authorization: `Bearer ${token}` },
      }),
    );

/** The reasons an application can't go without. */
export const firm = (reasons: readonly TakeReason[]) => reasons.filter((r) => !r.optional);

/** `/moves/<runtime>/<move id>/<step>`: what a host answers another about an application. The last
 * move has the id "last". */
export type Step = "receive" | "open" | "cancel" | "send" | "hand-over" | "state" | "take-back";
const STEP = /^\/moves\/([^/]+)\/([^/]+)\/(receive|open|cancel|send|hand-over|state|take-back)$/;
export const movePath = (runtime: string, moveId: string, step: Step) =>
  `/moves/${encodeURIComponent(runtime)}/${encodeURIComponent(moveId)}/${step}`;
export function stepOf(url: string): { runtime: string; moveId: string; step: Step } | undefined {
  const found = STEP.exec(new URL(url).pathname);
  if (!found) return undefined;
  const [, runtime = "", moveId = "", step] = found.map(decodeURIComponent);
  return { runtime, moveId, step: step as Step };
}

/** Where an application that moved is, as a host keeps it: the last move of each. */
export interface MoveNote {
  /** The move as CellB knows it here. */
  moveId: string;
  runtime: string;
  /** The other place: a host's address, or what a browser calls itself. */
  to: string;
  /**
   * Leaving:
   * - `leaving`: not handed over; undone if it stops here;
   * - `undone`: it goes on here, and the other host may still hold what it received;
   * - `opening`: the other host has it, and has not said that it is active;
   * - `gone`: it is active there.
   *
   * Coming:
   * - `taking`: asked for, not yet opened here;
   * - `here`: active here, since that move.
   */
  state: "leaving" | "undone" | "opening" | "gone" | "taking" | "here";
  /** When it came to this state, as an ISO date. */
  at: string;
  /** Who took it from this host, and who owns it. */
  by?: string;
  owner?: string;
  /** The place it came from last, if it came from one. */
  from?: { place: string; at: string };
  /** The note to come back to when this move comes to nothing. */
  before?: MoveNote;
  /** The tokens revoked on the application when it left: it can't be asked while it is away. */
  revoked?: string[];
  /** The move that is bringing it back, received and not yet opened. */
  coming?: string;
}

/** Where a host keeps its notes: one per runtime. */
export interface MoveLog {
  get(runtime: string): Promise<MoveNote | undefined>;
  put(note: MoveNote): Promise<void>;
  delete(runtime: string): Promise<void>;
  list(): Promise<MoveNote[]>;
}

/** Notes in memory: for a host whose objects are too. */
export function memoryLog(): MoveLog {
  const kept = new Map<string, MoveNote>();
  return {
    get: async (runtime) => kept.get(runtime),
    put: async (note) => void kept.set(note.runtime, note),
    delete: async (runtime) => void kept.delete(runtime),
    list: async () => [...kept.values()],
  };
}

export const now = () => new Date().toISOString();

/** Runs what is asked about one runtime one after the other. */
export function oneByOne() {
  const last = new Map<string, Promise<unknown>>();
  return <T>(runtime: string, work: () => Promise<T>): Promise<T> => {
    const run = (last.get(runtime) ?? Promise.resolve()).then(work);
    const end: Promise<unknown> = run
      .catch(() => {})
      .then(() => {
        if (last.get(runtime) === end) last.delete(runtime);
      });
    last.set(runtime, end);
    return run;
  };
}

/** The note is what it was before `note`'s move, which came to nothing. */
export const restore = (log: MoveLog, note: MoveNote) =>
  note.before ? log.put(note.before) : log.delete(note.runtime);
