// This page's tabs of files (statewalker/statewalker-root#1082, step 8). A file's editor is one view
// object that every page may show; which of them this page shows, in which tab, and what each tab
// showed before, is the page's own. A tab shows one editor at a time: a link followed in it takes
// its place, Back returns. The tabs are kept in the window's session, so a page loaded again has
// them, and in the browser, so a new window starts from the last ones.

import type { DocumentPlace } from "@statewalker/core.sdk/client";
import { isEditor, PageTabs as TellTabs } from "@statewalker/system.workbench/api";
import type { ClientStub } from "@statewalker/webrun-views";
import { fileOf } from "./recent.js";

/** How many places a tab remembers on each side. */
const KEEP = 50;
/** How long an editor just opened is waited for. */
const ARRIVES = 10_000;
/** How long changes of the tabs are gathered before the runtime is told. */
const TELL = 100;

export interface Tab {
  /** Its own: two tabs may show one file. */
  readonly id: string;
  /** The editor it shows. */
  readonly surfaceId: string;
  /** What it showed before, the last one last; what Back left, the next one last. */
  readonly back: readonly string[];
  readonly forward: readonly string[];
  /** The view it was opened from, when that is one of a pair (the file panes). */
  readonly opener?: string;
}

/** The editor (a provider id) an editor's view names, when it is not the file's default. */
const editorOf = (surfaceId: string) => /#(.+)$/.exec(surfaceId)?.[1];

/** Whether an editor asks which text to keep, the typed one or the one written elsewhere. */
const inConflict = (model: unknown): boolean =>
  !!(model as { conflict?: unknown[] } | undefined)?.conflict?.length;

export interface TabsLink {
  /** This page, by the id its connection claims. */
  page: string;
  /** Runs a command of the runtime, as this page. */
  run(command: string, args: object): Promise<unknown>;
  /** Closes an editor for everyone. */
  close(surfaceId: string): Promise<unknown>;
  client: Pick<ClientStub, "surface" | "model" | "onChange">;
}

let made = 0;
const newId = () => `tab-${Date.now().toString(36)}-${(++made).toString(36)}`;

export class PageTabs {
  #tabs: readonly Tab[] = [];
  /** Who the keys go to once the file opened from a pane comes to the front. */
  #keys: { opener: string; toFile: boolean } | undefined;
  /** The tab to bring to the front, until the dock has. */
  #wanted: string | undefined;
  /** The file tab last in front. */
  #last: string | undefined;
  #link: TabsLink | undefined;
  /** The command that opens a file, as a client half names it (`ClientRenderer.opensFiles`). */
  #opener: string | undefined;
  #telling: ReturnType<typeof setTimeout> | undefined;
  /** The editors this page is closing, and those it is opening. */
  readonly #ending = new Map<string, Promise<unknown>>();
  #opening = 0;
  #asked = 0;
  #listeners = new Set<() => void>();
  #openings = new Set<(id: string, changes: boolean) => void>();
  readonly #store: (tabs: readonly Tab[]) => void;

  /** `store` keeps the tabs after each change. */
  constructor(store: (tabs: readonly Tab[]) => void = () => {}) {
    this.#store = store;
  }

  opensWith(command: string): void {
    this.#opener = command;
  }

  connect(link: TabsLink): void {
    this.#link = link;
  }

  /** Tells the runtime which editors this page shows, and closes those no page shows any more (an
   * editor saves what was typed before it closes). One whose file changed elsewhere meanwhile stays
   * open until that is answered: closing it would drop what was typed. Returns the open ones that
   * no page shows. */
  async tell(): Promise<string[]> {
    const link = this.#link;
    if (!link) return [];
    // told when what is opening is in its tab
    if (this.#opening) return [];
    const { unused, free, asked } = (await link.run(TellTabs.id, {
      page: link.page,
      open: this.#shown(),
    })) as { unused: string[]; free: string[]; asked: number };
    this.#asked = asked;
    for (const id of unused) {
      // shown again meanwhile, or perhaps about to be
      if (this.#opening || this.#tabs.some((t) => t.surfaceId === id)) continue;
      if (!link.client.surface(id) || inConflict(link.client.model(id))) continue;
      this.#ending.set(
        id,
        link.close(id).then(
          () => this.#ending.delete(id),
          () => this.#ending.delete(id),
        ),
      );
    }
    return free;
  }

  /** How many views had been asked to the front when the runtime was last told. */
  asked = (): number => this.#asked;

  /** Tells the runtime that this page closes, or loads again. */
  leave(): void {
    const link = this.#link;
    void link
      ?.run(TellTabs.id, { page: link.page, open: this.#shown(), leaving: true })
      .catch(() => undefined);
  }

  #shown = (): string[] => [...new Set(this.#tabs.map((t) => t.surfaceId))];

  /** Tells it soon, once for the changes until then. */
  #tellSoon(): void {
    if (!this.#link) return;
    clearTimeout(this.#telling);
    // a runtime away now is told when the page is connected again
    this.#telling = setTimeout(() => void this.tell().catch(() => undefined), TELL);
  }

  all = (): readonly Tab[] => this.#tabs;
  get = (id: string | undefined): Tab | undefined => this.#tabs.find((t) => t.id === id);
  wanted = (): string | undefined => this.#wanted;

  /** The view a panel shows: a tab's editor, else the panel's own view. */
  surfaceOf = (id: string): string => this.get(id)?.surfaceId ?? id;

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  };

  /** Hears each file opened here, by its tab; not those shown again as the page starts, nor Back.
   * `changes`: the tab shows another file still. */
  onOpened(listener: (id: string, changes: boolean) => void): () => void {
    this.#openings.add(listener);
    return () => void this.#openings.delete(listener);
  }

  /** A file is opened in the tab `id`. */
  opened(id: string, changes = false): void {
    for (const l of this.#openings) l(id, changes);
  }

  /** Starts from `tabs` (those kept). */
  restore(tabs: readonly Tab[]): void {
    this.#set(tabs);
  }

  /** Shows an editor: the tab that has it, the last one in front first, else a new one (always a
   * new one with `another`). Returns the tab. */
  show(surfaceId: string, { another = false }: { another?: boolean } = {}): string {
    const having = this.#tabs.filter((t) => t.surfaceId === surfaceId);
    const found = another ? undefined : (having.find((t) => t.id === this.#last) ?? having[0]);
    const tab = found ?? { id: newId(), surfaceId, back: [], forward: [] };
    this.#wanted = tab.id;
    this.#set(found ? this.#tabs : [...this.#tabs, tab]);
    return tab.id;
  }

  /** The panel `id` is in front: what was wanted is there. */
  inFront(id: string): void {
    if (this.#wanted === id) this.#wanted = undefined;
    if (this.#last === id || !this.get(id)) return;
    this.#last = id;
    this.#emit();
  }

  /** The file tab last in front. */
  last = (): Tab | undefined => this.get(this.#last);

  close(id: string): void {
    if (this.#wanted === id) this.#wanted = undefined;
    if (this.#last === id) this.#last = undefined;
    this.#set(this.#tabs.filter((t) => t.id !== id));
  }

  /** The editor closed (its file was deleted, its storage taken away): so do its tabs. */
  gone(surfaceId: string): void {
    for (const t of this.#tabs) if (t.surfaceId === surfaceId) this.close(t.id);
  }

  /** The file of the editor `from` moved: `to` is its editor now. */
  moved(from: string, to: string): void {
    const at = (id: string) => (id === from ? to : id);
    this.#set(
      this.#tabs.map((t) => ({
        ...t,
        surfaceId: at(t.surfaceId),
        back: t.back.map(at),
        forward: t.forward.map(at),
      })),
    );
  }

  /** Opens a file where it is asked for: in the tab `from`, whose Back returns to what it showed,
   * or in a new tab (`newTab`, or without such a tab). `found`: in the tab that shows it already, if
   * one does, and in the editor chosen there: what is opened from a view beside the files is no step
   * of the one in front. Returns the tab, none for a folder. Fails as the command does. */
  async open(
    uri: string,
    { from, newTab, found }: { from?: string; newTab?: boolean; found?: boolean } = {},
  ): Promise<string | undefined> {
    const having = found && !newTab ? this.#tabs.filter((t) => fileOf(t.surfaceId) === uri) : [];
    const its = having.find((t) => t.id === this.#last) ?? having[0];
    const editor = its && editorOf(its.surfaceId);
    const surfaceId = await this.#opened({ uri, ...(editor ? { editor } : {}) });
    if (!surfaceId) return undefined; // a folder: the explorer shows it
    const has = found && this.#tabs.some((t) => t.surfaceId === surfaceId);
    const tab = newTab || has ? undefined : this.get(from);
    if (!tab) {
      const id = this.show(surfaceId, { another: !!newTab });
      this.opened(id);
      return id;
    }
    this.opened(tab.id, tab.surfaceId !== surfaceId);
    if (tab.surfaceId !== surfaceId)
      this.#change(tab.id, {
        surfaceId,
        back: [...tab.back, tab.surfaceId].slice(-KEEP),
        forward: [],
      });
    this.#want(tab.id);
    return tab.id;
  }

  /** Where a section of a file that is open is, by its key: `place` as it is when nothing tells. */
  async placeOf(uri: string, section: string): Promise<DocumentPlace> {
    const link = this.#link;
    if (!link || !this.#opener) return { section };
    const args = { uri, section, focus: false, reveal: false };
    const reply = (await link.run(this.#opener, args).catch(() => undefined)) as
      | { place?: DocumentPlace }
      | undefined;
    return { ...reply?.place, section };
  }

  /** Opens a file from the view `opener`, one of a pair, over the opposite one: in the tab of the
   * file opened from it before, or in a new one (`newTab`). `focus`: the keys go to the file; else
   * they stay in the view. Returns the tab, none for a folder. */
  async openFrom(
    opener: string,
    uri: string,
    { newTab, focus }: { newTab?: boolean; focus?: boolean } = {},
  ): Promise<string | undefined> {
    // the selection the commands act on stays the pane's
    const surfaceId = await this.#opened({ uri, reveal: false });
    if (!surfaceId) return undefined;
    const own = this.#tabs.filter((t) => t.opener === opener);
    const tab = own.find((t) => t.surfaceId === surfaceId) ?? (newTab ? undefined : own.at(-1));
    const id = tab?.id ?? newId();
    this.#wanted = id;
    this.#keys = { opener, toFile: !!focus };
    this.opened(id, !!tab && tab.surfaceId !== surfaceId);
    if (!tab) this.#set([...this.#tabs, { id, surfaceId, back: [], forward: [], opener }]);
    // looking through files leaves no history: Back is for what is followed in one
    else if (tab.surfaceId !== surfaceId) this.#change(id, { surfaceId, back: [], forward: [] });
    else this.#emit();
    return id;
  }

  /** The panel the keys go to now that the tab `id`, opened from a pane, came to the front: the
   * pane or the file. Said once. */
  keysTo(id: string): string | undefined {
    const keys = this.#keys;
    this.#keys = undefined;
    return keys && this.get(id)?.opener === keys.opener
      ? keys.toFile
        ? id
        : keys.opener
      : undefined;
  }

  canGo = (id: string | undefined, way: "back" | "forward"): boolean =>
    !!this.get(id)?.[way].length;

  /** Goes back, or forward, in a tab. A place whose file is no more is forgotten, and fails. */
  async go(id: string, way: "back" | "forward"): Promise<void> {
    const place = this.get(id)?.[way].at(-1);
    if (!place) return;
    let opened: string | undefined;
    try {
      opened = await this.#reopened(place);
    } finally {
      const tab = this.get(id);
      // gone elsewhere meanwhile: this answer is late
      if (tab && tab[way].at(-1) === place) {
        const other = way === "back" ? "forward" : "back";
        this.#change(id, {
          [way]: tab[way].slice(0, -1),
          ...(opened
            ? { surfaceId: opened, [other]: [...tab[other], tab.surfaceId].slice(-KEEP) }
            : {}),
        });
      }
    }
  }

  /** Opens again the editors the kept tabs show and that closed meanwhile; a tab whose file is no
   * more goes. */
  async reopen(): Promise<void> {
    const link = this.#link;
    const closed = new Set(
      this.#tabs.map((t) => t.surfaceId).filter((id) => !link?.client.surface(id)),
    );
    await Promise.all(
      [...closed].map(async (id) => {
        const opened = await this.#reopened(id).catch(() => undefined);
        if (!opened) this.gone(id);
        else if (opened !== id) this.moved(id, opened);
      }),
    );
  }

  #reopened(surfaceId: string) {
    const editor = editorOf(surfaceId);
    // a view of a file (`resource+<view>://…`) opens by its own address
    const uri = fileOf(surfaceId) ?? surfaceId.slice("editor:".length);
    return this.#opened({ uri, ...(editor ? { editor } : {}), reveal: false });
  }

  /** Opens an editor without bringing it to the front, and waits until this page has it. */
  async #opened(args: { uri: string; editor?: string; reveal?: boolean }) {
    const link = this.#link;
    const command = this.#opener;
    if (!link || !command) return undefined;
    this.#opening++;
    try {
      return await this.#openedBy(link, command, args);
    } finally {
      this.#opening--;
      this.#tellSoon();
    }
  }

  async #openedBy(link: TabsLink, command: string, args: object): Promise<string | undefined> {
    // an editor closing now is opened again after, not found open
    await Promise.all(this.#ending.values());
    const reply = (await link.run(command, { ...args, focus: false })) as { surfaceId?: string };
    const id = reply?.surfaceId;
    if (!id || !isEditor(id)) return undefined;
    if (!link.client.surface(id))
      await new Promise<void>((resolve) => {
        const end = () => {
          clearTimeout(timer);
          off();
          resolve();
        };
        const timer = setTimeout(end, ARRIVES);
        const off = link.client.onChange((changed) => {
          if (changed === id && link.client.surface(id)) end();
        });
      });
    return id;
  }

  #want(id: string): void {
    this.#wanted = id;
    this.#emit();
  }

  #change(id: string, to: Partial<Tab>): void {
    this.#set(this.#tabs.map((t) => (t.id === id ? { ...t, ...to } : t)));
  }

  #set(tabs: readonly Tab[]): void {
    if (tabs !== this.#tabs) this.#tellSoon();
    this.#tabs = tabs;
    this.#store(tabs);
    this.#emit();
  }

  #emit(): void {
    for (const l of [...this.#listeners]) l();
  }
}

const keyOf = (runtime: string) => `statewalker.tabs:${runtime}`;
const texts = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((id) => typeof id === "string" && isEditor(id));

/** The tabs kept for a runtime: this window's, else the browser's last. */
export const keptTabs = {
  /** Undefined when none were ever kept. */
  load(runtime: string): Tab[] | undefined {
    try {
      const text = sessionStorage.getItem(keyOf(runtime)) ?? localStorage.getItem(keyOf(runtime));
      const kept: unknown = text ? JSON.parse(text) : undefined;
      if (!Array.isArray(kept)) return undefined;
      return kept.filter(
        (t) =>
          typeof t?.id === "string" && texts([t.surfaceId]) && texts(t.back) && texts(t.forward),
      );
    } catch {
      return undefined;
    }
  },
  save(runtime: string, tabs: readonly Tab[]): void {
    const text = JSON.stringify(tabs);
    for (const storage of ["sessionStorage", "localStorage"] as const)
      try {
        globalThis[storage].setItem(keyOf(runtime), text);
      } catch {
        // storage refused or full: the tabs are not remembered
      }
  },
};
