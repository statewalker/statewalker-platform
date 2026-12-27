// The state of the views people have open, which their pages draw them from: where each was scrolled,
// an editor's cursor and folds, a PDF's zoom (statewalker-platform#746). A page tells the runtime of
// it while the view is used and as it goes; every drawing of the view after that starts from it: in
// another tab, after Back, on a page loaded again, in another browser.
//
// Each state is one member's of one view. It is kept in the runtime's storage, and shown to that
// member's pages alone as a view object of its own (`viewStateId`, `params.user`), which goes when
// their last page does. A page never follows another's: it reads the state as it draws a view.

import type { Kv } from "@statewalker/core.sdk";
import type { ViewState } from "@statewalker/core.sdk/views";

/** The longest state kept, as JSON. */
export const MAX_STATE = 64 * 1024;
/** How many states are kept for a member, and how long all of them are, as JSON: beyond, the ones
 * kept the longest ago go. */
export const MAX_STATES = 100;
export const MAX_STATES_SIZE = 1024 * 1024;
/** The longest view id a state is kept for. */
const MAX_ID = 4096;

/** A state as stored. `page`: the page that told it. */
export interface KeptState {
  state: ViewState;
  page?: string;
  at: number;
}

const PREFIX = "view-state/";
const prefixOf = (user: string) => `${PREFIX}${encodeURIComponent(user)}/`;

/** What each state takes, the one kept the longest ago first. */
type Sizes = Map<string, number>;

export class ViewStateStore {
  readonly #kv: Kv;
  readonly #now: () => number;
  readonly #sizes = new Map<string, Sizes>();

  constructor(kv: Kv, now: () => number = Date.now) {
    this.#kv = kv;
    this.#now = now;
  }

  #of(user: string): Sizes {
    let sizes = this.#sizes.get(user);
    if (!sizes) {
      const prefix = prefixOf(user);
      const rows = this.#kv.list(prefix) as [string, KeptState][];
      rows.sort(([, a], [, b]) => a.at - b.at);
      sizes = new Map(rows.map(([k, v]) => [k.slice(prefix.length), JSON.stringify(v).length]));
      this.#sizes.set(user, sizes);
    }
    return sizes;
  }

  get(user: string, view: string): KeptState | undefined {
    return this.#kv.get<KeptState>(prefixOf(user) + view);
  }

  /** The views `user` has a state of, the one kept the longest ago first. */
  views(user: string): string[] {
    return [...this.#of(user).keys()];
  }

  /** Keeps `state` of `view`; an empty one is forgotten. Returns the views whose states went to make
   * room, or undefined when this one is too long to keep: the one kept before stays. */
  put(user: string, view: string, state: ViewState, page?: string): string[] | undefined {
    if (!Object.keys(state).length) {
      this.delete(user, view);
      return [];
    }
    const kept: KeptState = { state, ...(page ? { page } : {}), at: this.#now() };
    const size = JSON.stringify(kept).length;
    if (size > MAX_STATE || view.length > MAX_ID) return undefined;
    const sizes = this.#of(user);
    sizes.delete(view); // the last kept is the last in the map
    sizes.set(view, size);
    this.#kv.put(prefixOf(user) + view, kept);
    let total = 0;
    for (const each of sizes.values()) total += each;
    const gone: string[] = [];
    for (const [oldest, each] of sizes) {
      if (sizes.size - gone.length <= MAX_STATES && total <= MAX_STATES_SIZE) break;
      gone.push(oldest);
      total -= each;
    }
    for (const oldest of gone) this.delete(user, oldest);
    return gone;
  }

  delete(user: string, view: string): void {
    this.#of(user).delete(view);
    this.#kv.delete(prefixOf(user) + view);
  }

  /** Forgets every state of `user`: they are no member any more. */
  forget(user: string): void {
    for (const view of this.views(user)) this.delete(user, view);
  }

  /** The view `from` is `to` now (its file was moved), for every member. Returns whose it was. */
  moved(from: string, to: string): string[] {
    const users = (this.#kv.list(PREFIX) as [string, KeptState][]).flatMap(([k]) => {
      const rest = k.slice(PREFIX.length);
      const at = rest.indexOf("/");
      return rest.slice(at + 1) === from ? [decodeURIComponent(rest.slice(0, at))] : [];
    });
    for (const user of users) {
      const kept = this.get(user, from) as KeptState;
      this.delete(user, from);
      this.put(user, to, kept.state, kept.page);
    }
    return users;
  }
}

/** A store that lasts as long as the hub: where no storage is given. */
export function memoryKv(): Kv {
  const rows = new Map<string, string>();
  return {
    get: <T>(k: string) => {
      const row = rows.get(k);
      return row === undefined ? undefined : (JSON.parse(row) as T);
    },
    put: (k, v) => void rows.set(k, JSON.stringify(v)),
    delete: (k) => void rows.delete(k),
    list: (prefix = "") =>
      [...rows]
        .filter(([k]) => k.startsWith(prefix))
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([k, v]) => [k, JSON.parse(v)]),
  };
}
