// What the page's editors and viewers tell it of themselves (an outline, tools), and the view the
// page follows: the last one worked in. A view is named by its panel on this page: two tabs may show
// one file, each with its own. Page state alone: the runtime never hears of it.

export interface Published<T> {
  /** The panel it is in: a file's tab, else the view itself (its surface's id). */
  panelId: string;
  /** The component that told it. */
  by: object;
  value: T;
}

export class FollowedViews<T> {
  /** One per view: a view shows one document. */
  protected readonly published = new Map<string, Published<T>>();
  #followed: string | undefined;
  /** The view in front. */
  #front: string | undefined;
  #listeners = new Set<() => void>();

  /** What `by`, a component of `panelId`, tells; undefined: nothing any more. */
  publish(panelId: string, by: object, value: T | undefined): void {
    if (value === undefined) {
      if (this.published.get(panelId)?.by !== by) return;
      this.published.delete(panelId);
    } else {
      this.published.set(panelId, { panelId, by, value });
      // the view was in front before it had anything to tell (it was still loading)
      if (this.#front === panelId) this.#followed = panelId;
    }
    this.emit();
  }

  /** The views still open: what the others told goes. */
  keep(panelIds: readonly string[]): void {
    if (this.#front && !panelIds.includes(this.#front)) this.#front = undefined;
    let changed = false;
    for (const id of [...this.published.keys(), ...(this.#followed ? [this.#followed] : [])])
      if (!panelIds.includes(id)) {
        this.published.delete(id);
        if (this.#followed === id) this.#followed = undefined;
        this.closed(id);
        changed = true;
      }
    if (changed) this.emit();
  }

  /** A view came to the front. It is followed when it told something, or when it is worked in
   * (`worked`: in the centre), which then has nothing to show; a panel at the side (the files, the
   * Outline itself) changes nothing. */
  inFront(panelId: string, worked: boolean): void {
    this.#front = panelId;
    if (!worked && !this.published.has(panelId)) return;
    if (this.#followed === panelId) return;
    this.#followed = panelId;
    this.emit();
  }

  /** The view followed and what it told, if it told anything. */
  current = (): Published<T> | undefined =>
    this.#followed === undefined ? undefined : this.published.get(this.#followed);

  /** The view followed, whether or not it told anything. */
  followed = (): string | undefined => this.#followed;

  /** The view in front, followed or not. */
  front = (): string | undefined => this.#front;

  /** Whether the view told anything. */
  has = (panelId: string): boolean => this.published.has(panelId);

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  };

  /** A view was closed. */
  protected closed(_panelId: string): void {}

  protected emit(): void {
    for (const l of this.#listeners) l();
  }
}
