// When the Outline view comes forward by itself (platform#1144): a person opened a file, and its
// editor or viewer has parts to list. It comes beside the document: the keys, the menus and the
// toolbox stay where they were. It stays away once the person put it away (closed it, or folded its
// side), until they show it again, and it covers no view of its side that they use. Where the
// document needs the room (a phone, a tablet, the assistant's page) it does not open by itself.

import { OUTLINE_VIEW_PREFIX } from "@statewalker/system.workbench/api";
import type { DockviewApi, IDockviewPanel } from "dockview-react";
import { viewIn, zoneOf } from "./dock.js";
import type { Outlines } from "./outlines.js";
import type { Side, Sides } from "./sides.js";

/** How long a file just opened may take to tell its outline (ms). */
const TELLS = 30_000;
/** How long the view is waited for once it is asked for (ms). */
const ARRIVES = 10_000;
/** How wide it opens, and the least width it leaves to the document. */
const WIDTH = 280;
const DOCUMENT = 480;

export const isOutline = (panel: IDockviewPanel): boolean =>
  viewIn(panel).startsWith(OUTLINE_VIEW_PREFIX);

const keyOf = (runtime: string) => `statewalker.outline-away:${runtime}`;

export interface OutlineLink {
  api: DockviewApi;
  outlines: Pick<Outlines, "listed" | "teller" | "followed" | "subscribe">;
  sides: Pick<Sides, "at" | "isFolded" | "folded" | "unfold">;
  runtime: string;
  /** Whether it may open by itself here, or unfold its side: it belongs to what is shown, on a page
   * with room for it. */
  mayOpen(): boolean;
  /** Opens the view, without bringing it to the front. */
  open(): void;
}

export class OutlineComes {
  #link: OutlineLink | undefined;
  /** The file opened last, until its outline is told; `but`: who told that of the one before. */
  #file: { tab: string; but: object | undefined; until: number } | undefined;
  /** Until when the view, asked for here, is waited for. */
  #coming = 0;
  /** The view last used in each group at a side. */
  readonly #used = new Map<string, string>();

  connect(link: OutlineLink): () => void {
    this.#link = link;
    const off = link.outlines.subscribe(() => this.#told());
    return () => {
      off();
      if (this.#link === link) this.#link = undefined;
    };
  }

  /** A file was opened in the tab `id`; `changes`: it shows another one still. */
  opened(tab: string, changes: boolean): void {
    const but = changes ? this.#link?.outlines.teller(tab) : undefined;
    this.#file = { tab, but, until: Date.now() + TELLS };
    // its tab comes to the front first
    queueMicrotask(() => this.#told());
  }

  #told(): void {
    const [link, file] = [this.#link, this.#file];
    if (!link || !file) return;
    if (Date.now() > file.until) this.#file = undefined;
    else if (link.outlines.followed() === file.tab && link.outlines.listed(file.tab, file.but)) {
      this.#file = undefined;
      // not while the component that told it is drawn
      queueMicrotask(() => this.#come(file.tab));
    }
  }

  #panel = () => this.#link?.api.panels.find(isOutline);

  #come(tab: string): void {
    const link = this.#link;
    if (!link) return;
    const opens = (width: number) =>
      !this.#isAway() &&
      link.mayOpen() &&
      (link.api.getPanel(tab)?.group.api.width ?? 0) - width >= DOCUMENT;
    const panel = this.#panel();
    if (!panel) {
      if (!opens(WIDTH)) return;
      this.#coming = Date.now() + ARRIVES;
      link.open();
      return;
    }
    const { group } = panel;
    const side = link.sides.at(group.id);
    // among the documents, or in a window of its own, it is where the person wants it
    if (!side) return;
    if (!link.sides.isFolded(side)) {
      if (this.#used.get(group.id) !== group.activePanel?.id) this.#front(panel);
    } else if (opens(side === "below" ? 0 : (link.sides.folded()[side]?.[group.id] ?? WIDTH))) {
      this.#front(panel);
      link.sides.unfold(side);
    }
  }

  /** In front of its group, the dock's view in front as it was. */
  #front(panel: IDockviewPanel): void {
    if (panel.group.activePanel === panel) return;
    panel.group.model.openPanel(panel, { skipSetGroupActive: true });
  }

  /** Whether the view `surfaceId`, just here, was asked for by this page itself. */
  expects(surfaceId: string): boolean {
    return surfaceId.startsWith(OUTLINE_VIEW_PREFIX) && Date.now() < this.#coming;
  }

  /** It was added to the dock, behind the others. */
  arrived(panel: IDockviewPanel): void {
    this.#coming = 0;
    if (zoneOf(panel) === "main") return;
    if (this.#used.get(panel.group.id) !== panel.group.activePanel?.id) this.#front(panel);
  }

  /** The person uses a view: chose it, or clicked or typed in it. */
  use(id: string | undefined): void {
    const panel = id === undefined ? undefined : this.#link?.api.getPanel(id);
    if (!panel) return;
    this.#used.set(panel.group.id, panel.id);
  }

  /** The person asked for a view: the Outline is wanted again. */
  shown(id: string): void {
    if (id.startsWith(OUTLINE_VIEW_PREFIX)) this.#keep(false);
  }

  /** The person closed a view. */
  closed(panel: IDockviewPanel): void {
    if (isOutline(panel)) this.#keep(true);
  }

  /** The person folds a side: the Outline's, or the one it would open at. */
  folds(side: Side): void {
    const panel = this.#panel();
    if (side === ((panel && this.#link?.sides.at(panel.group.id)) ?? "end")) this.#keep(true);
  }

  #isAway(): boolean {
    try {
      return localStorage.getItem(keyOf(this.#link?.runtime ?? "")) !== null;
    } catch {
      return this.#away;
    }
  }
  /** Where the browser keeps nothing. */
  #away = false;
  #keep(away: boolean): void {
    this.#away = away;
    try {
      const key = keyOf(this.#link?.runtime ?? "");
      if (away) localStorage.setItem(key, "1");
      else localStorage.removeItem(key);
    } catch {
      // kept while the page is open
    }
  }
}

export const outlineComes = new OutlineComes();
