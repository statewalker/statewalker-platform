// PROTOTYPE: what a fragment's client half gets from the page: a renderer to define catalog
// components on, and what the runtime's edge offers a client (src/hosts/edge.ts): its commands,
// and resources' bytes by URI. Never an adapter's method: the runtime's edge is closed. A client half
// builds plain DOM (or renders into it with the page's React, a shared chunk of the page's build),
// so it needs no framework of the page's: the page wraps each element in a React component of
// its registry (core.shell.browser/src/components.tsx).

import type { Contribution, RuntimeLink } from "./index.js";

export interface ClientContext extends RuntimeLink {
  /** Runs a command of the app runtime the page is attached to; its reply is JSON. */
  run(command: string, args?: unknown): Promise<unknown>;
  /** Resources' bytes, by URI, through the runtime's content route. */
  content: ResourceContent;
  /** A request to the HTTP routes of fragment `fragment` (its server part's `fetch`), under the
   * page's token, which the server part never gets. The answer's bytes; what the runtime refuses
   * comes as its status. Optional: a page with no such route has none. */
  request?(
    fragment: string,
    path: string,
    init?: { method?: string; headers?: Record<string, string>; body?: Uint8Array },
  ): Promise<Response>;
  /** A link to the same runtime under the page's token narrowed by `code`: a Biscuit block of
   * facts and checks (core.sdk/access `attenuate`), its values in `params`, never spliced into the
   * text. A narrowing can only take rights away, so what the runtime allows the link is what both
   * the page's user and the checks allow. What a sandbox's broker runs a grant with
   * (statewalker/statewalker-root#848). Optional: a page without session tokens has none. */
  narrow?(code: string, params?: Readonly<Record<string, string>>): Promise<NarrowedLink>;
}

/** A link under a narrowed token (`ClientContext.narrow`). */
export interface NarrowedLink {
  /** Runs a command under the narrowed token: the runtime's authorizer refuses what its checks
   * do not allow (a 403). */
  run(command: string, args?: unknown): Promise<unknown>;
  /** Revokes the narrowed token, and every token narrowed from it, on the runtime (the runtime's
   * `revoke`, run with the page's own token): a later `run` is refused. */
  revoke(): Promise<void>;
}

export interface ResourceContent {
  /** The bytes; undefined when the resource has none. */
  read(uri: string): Promise<Uint8Array | undefined>;
  write(uri: string, bytes: Uint8Array): Promise<void>;
}

/** What one instance of a component gets: the page's context, and its surface's input. */
export interface InstanceContext extends ClientContext {
  /** Writes a bound property's value into its view object (a draft field every connection
   * shares): what a TextField does with what is typed. */
  write(prop: string, value: unknown): void;
  /** Runs an action of the component's view object (`save`). */
  action(name: string, context?: Record<string, unknown>): void;
  /** Opens a file from this instance (a link followed in it): in its own tab, whose Back returns
   * here, or in a new tab; at `place`, when its editor knows how to go there. The page says a failure in a notification. Optional: a page without tabs
   * has none. */
  open?(uri: string, options?: { newTab?: boolean; place?: DocumentPlace }): Promise<void>;
  /** Hears each change of the file at `uri`, whoever made it, until the returned function is called;
   * also when a change may have been missed. Optional: a page without it tells of none. */
  watch?(uri: string, changed: () => void): () => void;
  /** Draws in `element` what the slot `name` of the component's view shows, and has the slot's own
   * call run (`ViewSlot.call`), its text there while nothing is shown, until the returned function is called. Optional: a page without
   * slots has none. */
  embed?(element: HTMLElement, name: string): () => void;
  /** Tells the page the outline of what this instance shows now (a document's headings, a
   * module's declarations), or undefined when it has none; called again as it changes, unsaved
   * typing included. The page's Outline view shows it while the instance's view is the one worked
   * in. Optional: a page without that view has none. */
  outline?(outline: DocumentOutline | undefined): void;
  /** Gives the page the tools of what this instance edits or shows, or undefined when it has none;
   * called again as they change (Undo has nothing left to undo). The page shows them while the
   * instance's view is the one worked in: buttons in the toolbox under the menu bar, entries in
   * the menu bar's menus. Optional: a page without a toolbox has none. */
  tools?(tools: readonly EditorTool[] | undefined): void;
  /** Gives the page how to go to a place of the document this instance shows (`openFile` with a
   * `place`), once it can: the page goes to a place asked for before that. Undefined when it no
   * longer can. Optional: a page that opens no file at a place has none. */
  places?(go: GoToPlace | undefined): void;
  /** What this instance keeps of the view beside its values: a cursor, folds, a zoom. An instance
   * made later for the view starts from it: in another tab, after Back, on a page loaded again. The
   * page keeps where everything is scrolled by itself. Optional: a page without it keeps nothing. */
  state?: InstanceState;
}

/** The state of a view (`InstanceContext.state`), by part. It is its member's own, and the runtime
 * stores it: no secrets. */
export interface InstanceState {
  /** The part as it was last kept, by this version of the component or an older one: check it. */
  get(part: string): unknown;
  /** `read` gives the part, as JSON (undefined: nothing to keep), each time the state is stored. The
   * function returned reads it a last time and stops: call it as the instance is disposed. */
  keep(part: string, read: () => unknown): () => void;
  /** What a part's `read` gives changed: it is stored soon. */
  changed(): void;
}

/** A place in a document, as what names it knows it (a search result): each kind of document reads
 * its own fields, and goes nowhere when it knows none of them. */
export interface DocumentPlace {
  /** Lines of a text, from 1. */
  startLine?: number;
  endLine?: number;
  /** A page, from 1. */
  page?: number;
  /** A slide, from 1. */
  slide?: number;
  /** A sheet of a workbook, by its name, and rows of it, from 1. */
  sheet?: string;
  startRow?: number;
  endRow?: number;
  /** A section, by its key (system.files' `DocumentSection`); "" for what is before the first
   * heading. */
  section?: string;
}

/** Shows a place of a document. */
export type GoToPlace = (place: DocumentPlace) => void;

/** A tool of an editor or a viewer: a button of the page's toolbox, an entry of a menu, or both. */
export interface EditorTool {
  /** Its name among the editor's tools. `undo` and `redo` take the place of the Edit menu's. */
  id: string;
  /** Its title: a key of the workbench's texts and its English, with the values of their `{names}`,
   * or a text already translated. */
  label:
    | string
    | readonly [key: string, english: string, params?: Readonly<Record<string, string | number>>];
  /** The button's icon (core.ui.view-shadcn's `Icon` names); without one its title is shown. */
  icon?: string;
  /** Tools of one group are together, apart from the others. */
  group?: string;
  /** The menu that lists it too: one of the menu bar's ("file", "edit", "view"), or one there is
   * only while the editor is worked in ("format", "insert"). "statusbar": the bar at the page's
   * foot, where it says something of the document (the cursor's line). */
  menu?: string;
  /** Only in its menu, with no button. */
  menuOnly?: boolean;
  /** Its keys ("Ctrl+B"), Ctrl being Cmd on a Mac. The page runs it for them while the focus is in
   * the editor's view, except in a field or an editable text, which handles its own keys. */
  key?: string;
  /** False: shown, and greyed. */
  enabled?: boolean;
  /** A switch, and whether it is on. */
  pressed?: boolean;
  run(): void;
}

/** An entry of an outline: a heading, a declaration, a key, an element. */
export interface OutlineEntry {
  /** Its name in this outline: unique, and the same after a change elsewhere in the document, so
   * that what was collapsed stays so. */
  id: string;
  label: string;
  /** What it is, in a word of the document's own language ("function", "@media"); a heading has
   * none. */
  kind?: string;
  children?: readonly OutlineEntry[];
}

/** What an editor or a viewer shows, as a tree of its parts (`InstanceContext.outline`). */
export interface DocumentOutline {
  entries: readonly OutlineEntry[];
  /** The entry the cursor is in. */
  active?: string;
  /** Whether the document has more entries than these. */
  more?: boolean;
  /** Goes to an entry: moves the cursor there, shows it, takes the focus. */
  go(id: string): void;
}

/** A component's instance: its element, and, when it can, an update in place (an editor keeps its
 * cursor and history while its text echoes back). Without `update`, a change of a property builds
 * the element again. */
export interface ClientElement {
  element: HTMLElement;
  update?(props: Record<string, string>): void;
  dispose?(): void;
}

export type ComponentRender<P> = (
  props: P,
  context: InstanceContext,
) => HTMLElement | ClientElement;

export interface ClientRenderer {
  /** Defines a component type the runtime's surfaces may send. `props` names its properties,
   * each a string or a binding to one: the page declares them to web_core, which resolves the
   * bindings (a type it has no schema for renders a fallback). */
  // biome-ignore lint/suspicious/noExplicitAny: each component declares its own props
  define(name: string, render: ComponentRender<any>, props: readonly string[]): void;
  /** Defines a component type drawn by the page's own renderer, in its tree: for the platform's
   * page (core.shell.browser) a React component of webrun-views-react
   * (`ComponentProps`) that draws its view object's whole data model. Optional: a page without
   * one only takes `define`. */
  component?(name: string, component: unknown): void;
  /** Describes the surfaces of the fragment's views to the page: their tabs' titles and icons,
   * and where the page places them (statewalker/statewalker-root#836: the page names no
   * fragment's views). */
  surface?(info: SurfaceInfo): void;
  /** Adds menu items only a page can run (a folder picker needs a user gesture) to the
   * workbench's menu `menu` ("file", "edit", …). */
  pageItems?(menu: string, items: readonly PageItem[]): void;
  /** Draws small pictures of the files of a MIME type a browser has no image of (a PDF's first
   * page), for whatever shows files. */
  thumbnail?(mime: string, draw: DrawThumbnail): void;
  /** Names the command that opens a file in its editor, for the links and the tabs of the page. It
   * takes `{ uri, editor?, reveal?, focus? }` (`focus: false`: the page itself shows it) and answers
   * `{ surfaceId }`. */
  opensFiles?(command: string): void;
}

/** A small picture of a file, from its bytes, within `width` and `height` pixels; nothing when it
 * has none. A file may be written by anyone: `signal` aborts when it took too long, and the work
 * must end then. */
export type DrawThumbnail = (
  bytes: Uint8Array,
  options: { width: number; height: number; signal: AbortSignal },
) => Promise<Blob | undefined>;

/** A translation of the page: a key of the workbench's texts, its English, its parameters. */
export type PageTranslate = (
  key: string,
  english: string,
  params?: Record<string, unknown>,
) => string;

/** A group of the main area (`SurfaceInfo.group`). */
export interface SurfaceGroup {
  id: string;
  /** The group it splits from; the editors' group when it is not open. */
  from?: string;
  /** Where it splits off: at the end (the right, or the left under right-to-left) or below.
   * `"right"` is the old name of `"end"`, read as `"end"` for one release
   * (statewalker/statewalker-root#913). */
  direction: "end" | "below" | /** @deprecated use `"end"` */ "right";
}

/** What a page knows of some surfaces (`match`: an id, or a test of ids). */
export interface SurfaceInfo {
  match: string | ((surfaceId: string) => boolean);
  /** The tab's title: a key of the workbench's texts and its English, or computed from the
   * surface's id and its view object's data model, with that of this page's own connection view of
   * it over it, if there is one. */
  title?:
    | [key: string, english: string]
    | ((surfaceId: string, model: unknown, t: PageTranslate) => string);
  /** A short title for a phone's tab bar. */
  shortTitle?: [key: string, english: string];
  /** The tab's icon (core.ui.view-shadcn's `Icon` names). */
  icon?: string;
  /** Where the page places it: `main`, with the editors (the default); `side`, a column left of
   * them (the first one `home`, more stacked below the last); `aside`, a column on their right;
   * `settings`, inside the settings dialog, never a panel. */
  zone?: "main" | "side" | "aside" | "settings";
  /** The column's width in pixels, for `side` and `aside`. */
  width?: number;
  /** For a `main` view: a group of the main area it opens in, as a tab, beside the editors' group
   * instead of among the editors. The group's first view splits off in `direction` from the group
   * `from` names (if open) or the editors; the views of a fragment with many panels open in an
   * arrangement this way (statewalker-platform#356). */
  group?: SurfaceGroup;
  /** The id of the view it is one of a pair with, side by side (the file panes): a file opened
   * from one (`openOpposite` of core.shell.browser) shows over the other, and so does one opened
   * from elsewhere, over the one opposite the one last used. */
  opposite?: string;
  /** The page's home view: the phone's first tab, and closed only to hide (it comes back with a
   * fresh layout). */
  home?: boolean;
  /** It shows an embedded page (an `<iframe>`): the page keeps it in place in the document, so it
   * isn't loaded again when its tab is hidden, floated or docked elsewhere. */
  embeds?: boolean;
}

/** A menu item a page runs itself. */
export interface PageItem {
  label: [key: string, english: string];
  icon?: string;
  /** Its keys ("Ctrl+O"; Ctrl is Cmd on a Mac). They work while typing too, unless the editor
   * typed in uses them itself. */
  key?: string;
  /** Its group in the menu, and its place there, as a menu item's (`MenuItem`). */
  group?: string;
  order?: number;
  /** Whether this page offers it (a browser without folder pickers does not). */
  available?(): boolean;
  run(): void | Promise<void>;
}

/** A fragment's client module: `activate` defines its components; `contributes` gives the
 * adapters it provides on the client's Workspace (statewalker/statewalker-root#739), with the
 * same tokens as the runtime's, each working locally or over the runtime's commands
 * (`proxyCommand`). Only adapters: commands, views and menus live in the runtime. */
export interface ClientModule {
  activate?(renderer: ClientRenderer): void;
  contributes?(link: RuntimeLink): Contribution[];
  /** Runs once the page shows its runtime, in the order of the snapshot's client halves (the
   * explorer opens itself). */
  start?(context: ClientContext): void | Promise<void>;
}

/** A text property bound to a draft field, edited in place (an editor's document): `local` sends
 * what was typed (batched, `flush` at once), `remote` takes a value from the surface and calls
 * `apply` only for another writer's text, never for the echo of this one's own writes, which may
 * arrive after newer typing. Typing not yet sent wins over another writer's text: `remote` sends
 * it at once and drops that text (statewalker/statewalker-root#906). `flush` writes nothing when
 * nothing was typed since: an editor that closes with an older text must not write it over a newer
 * one. */
export function draftText(
  context: InstanceContext,
  prop: string,
  initial: string,
  apply: (text: string) => void,
) {
  const sent: string[] = [];
  let last = initial;
  /** The field's text as this editor knows it: last read, or last written by it. */
  let known = initial;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    if (last === known) return;
    known = last;
    sent.push(last);
    if (sent.length > 64) sent.shift();
    context.write(prop, last);
  };
  return {
    get text() {
      return last;
    },
    local(text: string) {
      last = text;
      clearTimeout(timer);
      timer = setTimeout(flush, 120);
    },
    flush,
    remote(text: string) {
      const echo = sent.indexOf(text);
      if (echo >= 0) {
        sent.splice(0, echo + 1);
        return;
      }
      if (last !== known) return flush();
      if (text === last) return;
      last = known = text;
      apply(text);
    },
    dispose: () => clearTimeout(timer),
  };
}

/** Nested entries from a document's headings, in its order, each under the last one of a lower
 * level; `ids` are theirs, one per heading. An entry's id is its label under its parent's (a
 * repeated one numbered), so it stays the same while the text around it changes. */
export function headingEntries(headings: readonly { level: number; label: string }[]): {
  entries: OutlineEntry[];
  ids: string[];
} {
  type Open = { id: string; level: number; children: OutlineEntry[]; names: Map<string, number> };
  const root: Open = { id: "", level: 0, children: [], names: new Map() };
  const open = [root];
  const ids = headings.map(({ level, label }) => {
    while (open.length > 1 && (open.at(-1) as Open).level >= level) open.pop();
    const parent = open.at(-1) as Open;
    const id = entryId(parent.id, label, parent.names);
    const children: OutlineEntry[] = [];
    parent.children.push({ id, label, children });
    open.push({ id, level, children, names: new Map() });
    return id;
  });
  return { entries: root.children, ids };
}

/** An outline entry's id: its label under its parent's id, numbered when `names` (its siblings'
 * so far) has it already. */
export function entryId(parent: string, label: string, names: Map<string, number>): string {
  const n = (names.get(label) ?? 0) + 1;
  names.set(label, n);
  return `${parent}/${encodeURIComponent(label)}${n > 1 ? `~${n}` : ""}`;
}
