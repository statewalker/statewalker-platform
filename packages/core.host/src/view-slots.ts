// What is shown in what: the views calls opened in the slots of other views (`ViewType.slots`,
// `runtime.run(Command, args, { target: { slot, in } })`). The hub (runtime-views.ts) keeps one
// `Slots`; it alone writes it, so no page, command or view can hide what it is embedded in.
//
// It stops views from being shown inside themselves without end (a page that shows a search that
// shows the page):
//   - a call, or a view, already in the chain from the outermost view down is not shown again;
//   - a chain is at most MAX_DEPTH slots deep: a call whose arguments change each time ends there;
//   - an outermost view holds at most MAX_FILLINGS of them, for each member.
// A link stands in the place of what is not shown.

import type { SlotTarget, ViewRef } from "@statewalker/core.sdk/views";
import { stableJson } from "./tool-input.js";

/** How many slots deep views are shown in one another. */
export const MAX_DEPTH = 3;
/** How many views the slots of one outermost view hold, those in other slots included. */
export const MAX_FILLINGS = 20;

/** Why a call is not shown in a slot. */
export type Closed = "repeated" | "deep" | "full";

/** A view in a slot, as the hub's snapshot keeps it. */
export interface Filling extends SlotTarget {
  /** The call that showed it (`callKey`), and the view it opened (`viewKey`). */
  call: string;
  view: string;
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
  ) {}
}

export const callKey = (command: string, args: unknown): string =>
  `run ${command} ${stableJson(args ?? {})}`;

/** A view's own key: a file's address is in its id or its params. */
export const viewKey = (ref: Pick<ViewRef, "id" | "params">): string =>
  `view ${ref.id} ${stableJson(ref.params ?? {})}`;

/** The id of view `id` in a slot: a copy of its own. It ends with the view's id, so an address in
 * it is still seen where the runtime hides what a member may not read. */
export function fillingId(target: SlotTarget, view: string, id: string): string {
  // FNV-1a over 64 bits: enough to tell the slots of a workspace's open views apart
  let h = 0xcbf29ce484222325n;
  for (const ch of stableJson([target.in, target.slot, view])) {
    h ^= BigInt(ch.codePointAt(0) as number);
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return `slot:${h.toString(36)}:${id}`;
}

/** The fillings, by the ids of the views in the slots. */
export class Slots {
  readonly #all = new Map<string, Filling>();

  get(id: string): Filling | undefined {
    return this.#all.get(id);
  }

  /** Set before the view opens, so views opening at once count each other. */
  set(id: string, filling: Filling): void {
    this.#all.set(id, filling);
  }

  delete(id: string): void {
    this.#all.delete(id);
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
