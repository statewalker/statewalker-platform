// Which groups of a document's tools stand over it as palettes, and where: pulled out of the
// toolbox or off the canvas's edge by the person (palettes-view.tsx). Kept in this browser per
// runtime and kind of document, as its layouts are (layouts.ts).

import type { EditorTool } from "@statewalker/core.sdk/client";
import { RUNTIME } from "../connection/index.js";

/** A palette's corner, in px from the start and the top of the document's area. */
export interface PalettePlace {
  x: number;
  y: number;
}
type Kept = Record<string, Record<string, PalettePlace>>;

/** The tools of the hand, as a group: the strip at the canvas's edge. */
export const HAND = "#hand";

/** The group a tool is pulled out with. */
export const groupOf = (tool: EditorTool): string => (tool.inHand ? HAND : (tool.group ?? tool.id));

/** The kind of document a view shows: its editor, the same for all of its files. */
export const kindOf = (surfaceId: string): string =>
  surfaceId.startsWith("editor:") ? (surfaceId.split("#").at(-1) ?? surfaceId) : surfaceId;

const isPlace = (p: unknown): p is PalettePlace =>
  typeof p === "object" &&
  p !== null &&
  Number.isFinite((p as PalettePlace).x) &&
  Number.isFinite((p as PalettePlace).y);

const NONE: Readonly<Record<string, PalettePlace>> = {};

export class Palettes {
  readonly #runtime: () => string;
  #loaded: Kept | undefined;
  readonly #listeners = new Set<() => void>();

  /** `runtime` is asked at the first use: a page knows it only once the person is signed in. */
  constructor(runtime: () => string) {
    this.#runtime = runtime;
  }

  get #key(): string {
    return `statewalker.tool-palettes:${this.#runtime()}`;
  }

  get #kept(): Kept {
    this.#loaded ??= this.#load();
    return this.#loaded;
  }

  #load(): Kept {
    try {
      const saved = JSON.parse(localStorage.getItem(this.#key) ?? "{}") as Kept;
      return Object.fromEntries(
        Object.entries(saved ?? {}).map(([kind, groups]) => [
          kind,
          Object.fromEntries(Object.entries(groups ?? {}).filter(([, p]) => isPlace(p))),
        ]),
      );
    } catch {
      return {};
    }
  }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  };

  /** The palettes of a kind of document, by their group. */
  of = (kind: string): Readonly<Record<string, PalettePlace>> => this.#kept[kind] ?? NONE;

  /** Puts a group over the documents of `kind`, or moves it there. */
  float(kind: string, group: string, at: PalettePlace): void {
    const place = { x: Math.max(0, Math.round(at.x)), y: Math.max(0, Math.round(at.y)) };
    this.#set({ ...this.#kept, [kind]: { ...this.#kept[kind], [group]: place } });
  }

  /** Puts a group back where it stands by itself; without one, all of `kind`'s. */
  dock(kind: string, group?: string): void {
    const { [kind]: groups = {}, ...others } = this.#kept;
    const left =
      group === undefined ? [] : Object.entries(groups).filter(([name]) => name !== group);
    this.#set(left.length ? { ...others, [kind]: Object.fromEntries(left) } : others);
  }

  /** Puts all back, for every kind. */
  reset(): void {
    this.#set({});
  }

  #set(kept: Kept): void {
    this.#loaded = kept;
    try {
      if (Object.keys(kept).length) localStorage.setItem(this.#key, JSON.stringify(kept));
      else localStorage.removeItem(this.#key);
    } catch {
      // storage refused or full: kept until the page closes
    }
    for (const listener of this.#listeners) listener();
  }
}

export const pagePalettes = new Palettes(() => RUNTIME);
