// What this page keeps of the views it draws (statewalker-platform#746): by view, its parts: where it
// is scrolled (view-scroll.ts), and what its components keep (`InstanceContext.state`,
// `useViewState`: an editor's cursor and folds, a zoom). A view drawn again, in another tab, after
// Back, on a phone, starts from it.
//
// The runtime keeps it too, in a view object per view that only this member's pages see
// (`viewStateId`), so a page loaded again, and the next one opened, start from it. It is told soon
// after a change, now and then while the changes go on, and at once when the view loses the focus, is
// hidden, or goes. What another page of theirs tells is read when a view is drawn, never while it
// is: two pages do not scroll each other.

import type { InstanceState } from "@statewalker/core.sdk/client";
import type { ViewState } from "@statewalker/core.sdk/views";
import { isViewStateId } from "@statewalker/core.sdk/views";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

/** How long after the last change the runtime is told, and how long it waits at most. */
const SOON = 1000;
const LATEST = 5000;
/** The longest state told, as JSON: the runtime keeps no longer one. Its longest parts stay on this
 * page alone. */
export const LONGEST = 60 * 1024;

export interface StatesLink {
  /** This page, by the id its connection claims. */
  page: string;
  keep(view: string, state: ViewState): Promise<unknown>;
  client: {
    surfaceIds(): string[];
    surface(id: string): unknown;
    model(id: string): unknown;
    onChange(listener: (id: string) => void): () => void;
  };
}

interface Entry {
  parts: Record<string, unknown>;
  /** What gives a part when the state is told, by part: reading it at each change costs. Two tabs
   * may show one view: the last drawn gives it. */
  readers: Map<string, (() => unknown)[]>;
  /** Changed since the runtime was last told. */
  changed: boolean;
  /** What it was last told, as JSON. */
  told: string;
  timer?: ReturnType<typeof setTimeout>;
  /** When the first change not told yet was made. */
  since?: number;
}

/** `state` without its longest parts, while it is longer than the runtime keeps. */
function fitting(state: Record<string, unknown>): Record<string, unknown> {
  const parts = Object.entries(state).map(
    ([name, value]) => [name, value, JSON.stringify(value).length + name.length] as const,
  );
  parts.sort((a, b) => a[2] - b[2]);
  let room = LONGEST;
  return Object.fromEntries(
    parts.flatMap(([name, value, size]) => {
      room -= size;
      return room >= 0 ? [[name, value]] : [];
    }),
  );
}

export class ViewStates {
  readonly #views = new Map<string, Entry>();
  #link: StatesLink | undefined;

  /** From now on the runtime is told, and what other pages of this member tell it is read. */
  connect(link: StatesLink): void {
    this.#link = link;
    for (const id of link.client.surfaceIds()) this.#read(id);
    link.client.onChange((id) => this.#read(id));
  }

  /** A view object that holds a state arrived, or changed. */
  #read(id: string): void {
    const link = this.#link;
    if (!link || !isViewStateId(id) || !link.client.surface(id)) return;
    const { view, state, page } = (link.client.model(id) ?? {}) as {
      view?: unknown;
      state?: unknown;
      page?: unknown;
    };
    if (typeof view !== "string" || !state || typeof state !== "object") return;
    const entry = this.#views.get(view);
    // this page's own, told a while ago; or it has newer
    if (entry && (page === link.page || entry.changed)) return;
    const parts = { ...(state as Record<string, unknown>) };
    if (entry) entry.parts = parts;
    else this.#entry(view).parts = parts;
  }

  #entry(view: string): Entry {
    let entry = this.#views.get(view);
    if (!entry) {
      entry = { parts: {}, readers: new Map(), changed: false, told: "" };
      this.#views.set(view, entry);
    }
    return entry;
  }

  /** A part of a view's state, as it was last kept. */
  get(view: string, part: string): unknown {
    return this.#views.get(view)?.parts[part];
  }

  /** Keeps a part of a view's state; undefined forgets it. */
  set(view: string, part: string, value: unknown): void {
    const { parts } = this.#entry(view);
    if (value === undefined) delete parts[part];
    else parts[part] = value;
    this.changed(view);
  }

  /** `read` gives the part from now on, when the state is told; the function returned reads it a last
   * time, and stops. */
  keep(view: string, part: string, read: () => unknown): () => void {
    const { readers } = this.#entry(view);
    readers.set(part, [...(readers.get(part) ?? []), read]);
    return () => {
      const all = readers.get(part) ?? [];
      if (!all.includes(read)) return;
      const left = all.filter((each) => each !== read);
      if (left.length) readers.set(part, left);
      else readers.delete(part);
      // moved meanwhile, or drawn again: another gives it
      if (all.at(-1) !== read || this.#views.get(view)?.readers !== readers) return;
      this.#collect(view, part, read);
      this.#entry(view).changed = true;
      this.tell(view);
    };
  }

  #collectAll(view: string): void {
    for (const [part, all] of this.#entry(view).readers) {
      const read = all.at(-1);
      if (read) this.#collect(view, part, read);
    }
  }

  #collect(view: string, part: string, read: () => unknown): void {
    const { parts } = this.#entry(view);
    try {
      const value = read();
      if (value === undefined) delete parts[part];
      else parts[part] = value;
    } catch (e) {
      // the state is an extra: what fails to give its own keeps the last one
      console.warn(`the state "${part}" of ${view} was not read`, e);
    }
  }

  /** What a part's reader gives changed: the runtime is told soon. */
  changed(view: string): void {
    const entry = this.#entry(view);
    const now = Date.now();
    entry.changed = true;
    entry.since ??= now;
    clearTimeout(entry.timer);
    const wait = Math.max(0, Math.min(SOON, entry.since + LATEST - now));
    entry.timer = setTimeout(() => this.tell(view), wait);
  }

  /** Tells the runtime a view's state now, if it changed. */
  tell(view: string): void {
    const entry = this.#views.get(view);
    if (!entry?.changed) return;
    clearTimeout(entry.timer);
    entry.since = undefined;
    this.#collectAll(view);
    entry.changed = false;
    const link = this.#link;
    if (!link) return;
    const state = fitting(entry.parts);
    const text = JSON.stringify(state);
    if (text === entry.told) return;
    entry.told = text;
    link.keep(view, state).catch(() => {
      // the runtime is away: told with the next change, or when the page is connected again
      if (entry.told !== text) return;
      entry.told = "";
      entry.changed = true;
    });
  }

  /** Tells every state that changed: the page is hidden, closes, or is connected again. */
  tellAll(): void {
    for (const view of this.#views.keys()) this.tell(view);
  }

  readonly #going = new Map<string, Set<() => void>>();
  /** Calls `leave` when the page goes to a place of `view` (`going`). */
  onGoing(view: string, leave: () => void): () => void {
    const all = this.#going.get(view) ?? new Set();
    all.add(leave);
    this.#going.set(view, all);
    return () => {
      all.delete(leave);
      if (!all.size && this.#going.get(view) === all) this.#going.delete(view);
    };
  }

  /** The page goes to a place of `view` (a search's result): the view is not scrolled back to where
   * it was, now or as it is drawn. */
  going(view: string): void {
    this.set(view, "scroll", undefined);
    for (const leave of this.#going.get(view) ?? []) leave();
  }

  /** The view `from` is `to` now: its file was moved. */
  moved(from: string, to: string): void {
    const entry = this.#views.get(from);
    if (!entry) return;
    this.#collectAll(from);
    this.#views.delete(from);
    clearTimeout(entry.timer);
    this.#entry(to).parts = entry.parts;
  }
}

/** This page's. */
export const viewStates = new ViewStates();

/** A view's state as the page gives it to a client half's component (`InstanceContext.state`). */
export const instanceState = (view: () => string, states = viewStates): InstanceState => ({
  get: (part) => states.get(view(), part),
  keep: (part, read) => states.keep(view(), part, read),
  changed: () => states.changed(view()),
});

/** The state of the view `surfaceId`, for what is read when it is stored, as a scroll is, rather
 * than drawn (`useViewState`). */
export const useInstanceState = (surfaceId: string): InstanceState =>
  useMemo(() => instanceState(() => surfaceId), [surfaceId]);

const alike = (value: unknown, as: unknown): boolean =>
  typeof value === typeof as &&
  Array.isArray(value) === Array.isArray(as) &&
  (value === null) === (as === null);

/** `useState` whose value is a part of the view's state: a view drawn again, on this page or on
 * another of its member's, starts from the last one. `value` is JSON. One kept that is not of the
 * kind of `initial` (an older version's) is passed over; `is` says it for a narrower type. Not for
 * a secret: the runtime stores it. */
export function useViewState<T>(
  surfaceId: string,
  part: string,
  initial: T,
  is: (value: unknown) => boolean = (value) => alike(value, initial),
): [T, (next: T | ((last: T) => T)) => void] {
  const kept = () => {
    const value = viewStates.get(surfaceId, part);
    return value !== undefined && is(value) ? (value as T) : initial;
  };
  const [value, setValue] = useState<T>(kept);
  const last = useRef(value);
  const set = useCallback(
    (next: T | ((last: T) => T)) => {
      const now = typeof next === "function" ? (next as (last: T) => T)(last.current) : next;
      if (Object.is(now, last.current)) return;
      last.current = now;
      viewStates.set(surfaceId, part, now);
      setValue(now);
    },
    [surfaceId, part],
  );
  useEffect(() => () => viewStates.tell(surfaceId), [surfaceId]);
  return [value, set];
}
