// What is shown in what: the views calls opened in the slots of other views (`ViewType.slots`,
// `runtime.run(Command, args, { target: { slot, in } })`). The hub (runtime-views.ts) keeps one
// `Slots`; it alone writes it, so no page, command or view can hide what it is embedded in.
//
// It stops views from being shown inside themselves without end (a page that shows a search that
// shows the page):
//   - a call, or a view, already in the chain from the outermost view down is not shown again;
//   - a chain is at most MAX_DEPTH slots deep: a call whose arguments change each time ends there;
//   - an outermost view holds at most MAX_FILLINGS of them, for each member; one that goes on
//     growing (a chat) says of what part each slot is (`ViewSlot.part`), and each part holds that;
//     so does each thing a fragment shows in it unasked (`filling()`).
// A link stands in the place of what is not shown.

import type { SlotTarget, ViewRef } from "@statewalker/core.sdk/views";
import { stableJson } from "./tool-input.js";

/** How many slots deep views are shown in one another. */
export const MAX_DEPTH = 3;
/** How many views the slots of one outermost view hold, those in other slots included. */
export const MAX_FILLINGS = 20;

/** The longest answer drawn, as JSON. */
export const MAX_RESULT = 256 * 1024;
/** How much of the answers drawn the hub's snapshot keeps, as JSON: it is one row of storage, which
 * holds 2 MB. Those over it are gone after the runtime slept. */
export const MAX_RESULTS_KEPT = 2 * MAX_RESULT;

/** Why a call is not shown in a slot; the last ones, only the slot's own call (`ViewSlot.call`). */
export type Closed =
  | "repeated"
  | "deep"
  | "full"
  | "large"
  | "empty"
  | "unknown"
  | "refused"
  | "asks"
  | "running"
  | "failed";

/** A view in a slot, as the hub's snapshot keeps it. */
export interface Filling extends SlotTarget {
  /** The call that showed it (`callKey`), and the view it opened (`viewKey`). */
  call: string;
  view: string;
  /** The id the view opens with where it is in no slot. */
  of: string;
  /** The run of the call that last showed it: a later one has a higher number. */
  run: number;
  /** Its place among the others: its first run's, or in a slot for one its last. */
  order: number;
  /** In a slot for one view. */
  one?: true;
  /** Shown by the slot's own call (`ViewSlot.call`). */
  own?: true;
  /** The member it is for; none: everyone who sees the view it is in. */
  user?: string;
  /** A link, not a view. */
  closed?: true;
}

/** The place of a running call (`CallPlace.within`). */
export class Within {
  constructor(
    readonly call: { command: string; args: unknown; key: string },
    /** The calls and views it is in, itself included. */
    readonly chain: ReadonlySet<string>,
    readonly depth: number,
    readonly user: string | undefined,
    /** The number of this run (`Filling.run`). */
    readonly run: number,
  ) {}
}

/** A call's own key. Its arguments can be long (a file's text), and each view keeps its call's. */
export const callKey = (command: string, args: unknown): string =>
  `run ${command} ${hashOf(args ?? {})}`;

/** A view's own key: a file's address is in its id or its params. A file is the same one in each of
 * its editors and where it is only shown (`editorRef`, `fileRef`). */
export const viewKey = (ref: Pick<ViewRef, "id" | "params">): string => {
  if (isResultId(ref.id)) return `view ${ref.id}`;
  const file = /^(?:editor|file):([^#]*)/.exec(ref.id)?.[1];
  return file ? `file ${file}` : `view ${ref.id} ${stableJson(ref.params ?? {})}`;
};

/** The id of the view of what a call of `user` answered: it stands for all of its params. */
export const resultId = (
  call: { command: string; args: unknown },
  result: unknown,
  user = "",
): string => `result:${hashOf([call.command, call.args ?? {}, result, user])}`;
export const isResultId = (id: string): boolean => /^(slot:[0-9a-z]+:)?result:/.test(id);

/** A short name of `value`, the same for equal JSON: FNV-1a over 64 bits: enough to tell the views and slots of a workspace apart. */
export function hashOf(value: unknown): string {
  let h = 0xcbf29ce484222325n;
  for (const ch of stableJson(value)) {
    h ^= BigInt(ch.codePointAt(0) as number);
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return h.toString(36);
}

/** The id of view `id` in a slot: a copy of its own. It ends with the view's id, so an address in
 * it is still seen where the runtime hides what a member may not read. */
export function fillingId(target: SlotTarget, view: string, id: string): string {
  return `slot:${hashOf([target.in, target.slot, view])}:${id}`;
}

/** Whether `id` is one `fillingId` made. */
export const isFillingId = (id: string): boolean => /^slot:[0-9a-z]+:/.test(id);

/** The key of the link that says a view is full: one for all the calls it did not run. */
export const FULL = "full";

/** The fillings, by the ids of the views in the slots. */
export class Slots {
  readonly #all = new Map<string, Filling>();
  readonly #leaving = new Map<string, Filling>();
  #last = 0;

  get(id: string): Filling | undefined {
    return this.#all.get(id);
  }

  /** Set before the view opens, so views opening at once count each other. */
  set(id: string, filling: Filling): void {
    this.#all.set(id, filling);
    // those a restart brings back were numbered before
    this.#last = Math.max(this.#last, filling.run);
  }

  delete(id: string): void {
    const filling = this.#all.get(id);
    if (!filling) return;
    this.#all.delete(id);
    // its removal is told to the connections in this turn: whether they had it hangs on its hosts
    this.#leaving.set(id, filling);
    queueMicrotask(() => this.#leaving.delete(id));
  }

  /** The number of the next run. */
  next(): number {
    return ++this.#last;
  }

  /** The copies of view `id`: those of `view` (its key) alone, where it is given. */
  copies(id: string, view?: string): string[] {
    return [...this.#all]
      .filter(([, f]) => !f.closed && f.of === id && (view === undefined || f.view === view))
      .map(([copy]) => copy);
  }

  /** The views `id` is in, from the nearest out. */
  hosts(id: string): string[] {
    const at = this.#all.get(id) ?? this.#leaving.get(id);
    return at ? [at.in, ...this.hosts(at.in)] : [];
  }

  /** What `filling`, shown as `id`, takes the place of, of what earlier runs showed in its slot: in
   * a slot for one, every view of the same people; in one for many, what the same call showed; and
   * links to it, or that said the view was full. */
  replaced(id: string, filling: Filling, asker: string | undefined): string[] {
    return this.in(filling.in, filling.slot).filter((other) => {
      const f = this.#all.get(other) as Filling;
      if (other === id || f.run >= filling.run) return false;
      if (f.closed && f.user !== asker) return false;
      if (!f.closed && f.user !== filling.user) return false;
      return !!filling.one || f.call === filling.call || f.call === FULL;
    });
  }

  /** The ids of what is in `host`, in slot `slot` or in any. */
  in(host: string, slot?: string): string[] {
    return [...this.#all]
      .filter(([, f]) => f.in === host && (slot === undefined || f.slot === slot))
      .map(([id]) => id);
  }

  /** The outermost view `id` is in; itself when it is in none. */
  outermost(id: string): string {
    const at = this.#all.get(id);
    return at ? this.outermost(at.in) : id;
  }

  /** The views with something in their slots, of those under outermost view `root` and itself. */
  hostsUnder(root: string): string[] {
    const hosts = new Set([...this.#all.values()].map((f) => f.in));
    return [...hosts].filter((host) => this.outermost(host) === root);
  }

  /** The slot of the outermost view that `at` is in. */
  outermostSlot(at: SlotTarget): SlotTarget {
    const above = this.#all.get(at.in);
    return above ? this.outermostSlot(above) : at;
  }

  /** The calls and views from the outermost view down to `id`, and how many slots deep it is.
   * `outer` gives the key of the outermost view. */
  chain(id: string, outer: (id: string) => string | undefined): { keys: string[]; depth: number } {
    const at = this.#all.get(id);
    if (!at) {
      const key = outer(id);
      return { keys: key === undefined ? [] : [key], depth: 0 };
    }
    const above = this.chain(at.in, outer);
    return { keys: [...above.keys, at.call, at.view], depth: above.depth + 1 };
  }

  /** How many views `user` sees in the slots under outermost view `root` (`undefined`: everyone's),
   * those `except` picks left out. */
  count(
    root: string,
    user: string | undefined,
    except: (id: string, f: Filling) => boolean,
  ): number {
    let n = 0;
    for (const [id, f] of this.#all)
      if (
        !f.closed &&
        !except(id, f) &&
        (user === undefined || f.user === undefined || f.user === user) &&
        this.outermost(id) === root
      )
        n++;
    return n;
  }
}
