// Which files' editors each page shows (the `PageTabs` command). An editor is one view object that
// every page may show, and each page has its own tabs: the runtime counts who shows it, so that the
// last page to close a file's tab closes its editor too. Kept in memory: a page says all it shows
// each time, and again when it connects.

import { type FileMoved, isEditor } from "./api.js";

/** How long a page that went is waited for: one loading again shows its files again at once. */
const AWAY = 60_000;

interface Page {
  user: string | undefined;
  page: string;
  open: ReadonlySet<string>;
  /** Since when it is not connected. */
  away?: number;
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
   * does any more (`unused`), and all that none shows (`free`). */
  show(
    user: string | undefined,
    page: string,
    open: readonly string[],
    views: readonly string[],
  ): { unused: string[]; free: string[] } {
    this.#pages.set(`${user ?? ""}/${page}`, { user, page, open: new Set(open) });
    for (const id of open) this.#shown.add(id);
    const now = this.#now();
    const held = new Set<string>();
    for (const [key, p] of this.#pages) {
      if (p.page === page && p.user === user) p.away = undefined;
      else if (this.#serves(p.page, p.user)) p.away = undefined;
      else p.away ??= now;
      if (p.away !== undefined && now - p.away >= AWAY) this.#pages.delete(key);
      else for (const id of p.open) held.add(id);
    }
    const free = views.filter((id) => isEditor(id) && !held.has(id));
    for (const id of this.#shown) if (!held.has(id) && !views.includes(id)) this.#shown.delete(id);
    return { unused: free.filter((id) => this.#shown.has(id)), free };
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
