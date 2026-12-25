// Which files' editors each page shows (the `PageTabs` command). An editor is one view object that
// every page may show, and each page has its own tabs: the runtime counts who shows it, so that the
// last page to close a file's tab closes its editor too. Kept in memory: a page says all it shows
// each time, and again when it connects.

import { type FileMoved, isEditor } from "./api.js";

/** How long a page that left is waited for: one loading again shows its files again at once. */
const AWAY = 60_000;
/** How many pages of a member are remembered: the ones not connected go first, the oldest first. */
const PAGES = 50;

interface Page {
  user: string | undefined;
  page: string;
  open: ReadonlySet<string>;
  /** When it said that it leaves (closed, or loading again). One that only lost its connection did
   * not: what was typed there may still come, so its editors stay open. */
  left?: number;
}

/** How many moves are kept for the pages to follow. */
const KEEP = 50;

export class OpenTabs {
  readonly #serves: (page: string, user: string | undefined) => boolean;
  readonly #now: () => number;
  #pages = new Map<string, Page>();
  /** The open editors a page showed. */
  readonly #shown = new Set<string>();
  readonly #moves = new Map<string | undefined, FileMoved[]>();
  #count: number;

  constructor(
    serves: (page: string, user: string | undefined) => boolean,
    now: () => number = Date.now,
  ) {
    this.#serves = serves;
    this.#now = now;
    this.#count = now();
  }

  /** `page` of `user` shows `open` now. Of the open `views`: the editors that pages showed and none
   * does any more (`unused`), and all that none shows (`free`). With `leaving`, the page goes. */
  show(
    user: string | undefined,
    page: string,
    open: readonly string[],
    views: readonly string[],
    leaving = false,
  ): { unused: string[]; free: string[] } {
    const now = this.#now();
    const key = `${user ?? ""}/${page}`;
    this.#pages.delete(key); // the last told is the last in the map
    this.#pages.set(key, { user, page, open: new Set(open), ...(leaving ? { left: now } : {}) });
    for (const id of open) this.#shown.add(id);
    this.#forget(user);
    const held = new Set<string>();
    for (const [key, p] of this.#pages) {
      if (p.left !== undefined && now - p.left >= AWAY) this.#pages.delete(key);
      else for (const id of p.open) held.add(id);
    }
    const free = views.filter((id) => isEditor(id) && !held.has(id));
    for (const id of this.#shown) if (!held.has(id) && !views.includes(id)) this.#shown.delete(id);
    return { unused: free.filter((id) => this.#shown.has(id)), free };
  }

  /** Forgets the oldest pages of a member over `PAGES`, of those not connected. */
  #forget(user: string | undefined): void {
    const pages = [...this.#pages].filter(([, p]) => p.user === user);
    let over = pages.length - PAGES;
    for (const [key, p] of pages) {
      if (over <= 0) return;
      if (this.#serves(p.page, p.user)) continue;
      this.#pages.delete(key);
      over--;
    }
  }

  /** The editor `from` is now `to` (its file was moved): the members whose pages show it, to tell. */
  moved(from: string, to: string): (string | undefined)[] {
    const users = new Set<string | undefined>();
    for (const p of this.#pages.values()) {
      if (!p.open.has(from)) continue;
      p.open = new Set([...p.open].map((id) => (id === from ? to : id)));
      users.add(p.user);
    }
    if (this.#shown.delete(from)) this.#shown.add(to);
    const move = { from, to, n: ++this.#count };
    for (const user of users)
      this.#moves.set(user, [...(this.#moves.get(user) ?? []), move].slice(-KEEP));
    return [...users];
  }

  /** The moves a member's pages follow. */
  movesOf(user?: string): readonly FileMoved[] {
    return this.#moves.get(user) ?? [];
  }
}
