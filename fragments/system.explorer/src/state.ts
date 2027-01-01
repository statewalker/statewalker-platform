// The explorer's state in the app runtime: for each member (`Desk`) which view they used last (an
// explorer, or a file panel: the files commands with no `uri` act on that view's selection) and
// which view with a file is in front of them (File Properties shows that file: an editor's, else that
// selection); and one per workspace (`FilesState`), each explorer's flattened tree (its whole list of
// rows, of which the explorer sends only the window shown), kept until anything in the workspace
// changes. The selections themselves are the views' fields (shared by every connection of the
// member), read through `Views.get`.
//
// A member's desk is the files fragment's `FileSelection`: the files commands read the selection from it,
// reveal what they create, and tell it what moved or went away.
//
// Source: statewalker-platform apps/files fragments/system.files/client/selection.ts.

import type { Workspace } from "@statewalker/core.sdk";
import { Access, SettingChanged, Views } from "@statewalker/core.sdk";
import { declare } from "@statewalker/core.sdk/schema";
import {
  FileActions,
  FileFields,
  FileInfoChanged,
  FilePreview,
  FileProgress,
  type FileSelectionApi,
  FileStatus,
} from "@statewalker/system.files/api";
import { Workbench } from "@statewalker/system.workbench/api";
import {
  EXPLORER_TYPE,
  EXPLORER_VIEW,
  FilesRefreshed,
  ID,
  isExplorerId,
  isMainExplorer,
  MOUNTS_VIEW,
  ownView,
  ShownChanged,
} from "./api.js";
import { Listings } from "./listings.js";
import { kindOf, locate, parentUri, within } from "./paths.js";
import { above, holds, type Listing, pathTo, TOP } from "./tree.js";

const { adapter, change, key } = declare(ID);

export { EXPLORER_TYPE };
export const PROPERTIES_TYPE = key("properties");
export const PANEL_TYPE = key("panel");
/** One of the two panes, and one connection's folder, order and selection in it (a connection view,
 * `<pane>@<client>`): what a file panel is, for that connection alone. */
export const PANE_TYPE = key("pane");
export const PANE_WINDOW_TYPE = key("pane-window");
/** Whether a view of this type lists one folder, with a selection of several. */
export const listsFolder = (type: string) => type === PANEL_TYPE || type === PANE_WINDOW_TYPE;
export const MOUNTS_TYPE = key("mounts");
/** One connection's window of an explorer's rows (a connection view, `<explorer>@<client>`). */
export const EXPLORER_WINDOW_TYPE = key("explorer-window");

/** Another storage stopped answering, or answers again: the settings' list of mounts reloads. */
export const MountsChecked = change("mounts-checked");

/** A folder that an explorer went on without is there: the explorers draw it. */
export const FoldersListed = change("folders-listed");

/** Which folders of an explorer's tree are open: those of its top unless they are in `closed`, the
 * others when they are in `expanded`. The function says whether `uri` is open; with `change`, it
 * opens or closes it first. */
export function toggled(object: {
  // biome-ignore lint/suspicious/noExplicitAny: a view's fields are any JSON
  fields: Record<string, any>;
  // biome-ignore lint/suspicious/noExplicitAny: as its params
  params: Record<string, any>;
}) {
  const top: string = object.params.root ?? TOP;
  const sets = {
    closed: new Set<string>(object.fields.closed ?? []),
    expanded: new Set<string>(object.fields.expanded ?? []),
  };
  return (uri: string, change = false): boolean => {
    const key = (top === TOP ? above(uri) === TOP : uri === top) ? "closed" : "expanded";
    const set = sets[key];
    if (change) {
      if (!set.delete(uri)) set.add(uri);
      object.fields[key] = [...set];
    }
    return set.has(uri) === (key === "expanded");
  };
}

/** Whose a view is: the member it is for, "" when everyone's. */
const userOf = (view: { params: Record<string, unknown> } | undefined) =>
  typeof view?.params.user === "string" ? view.params.user : "";

/** The file a view shows; a rendition (`resource+html://…`) names the one it is made from. */
const fileIn = ({ uri, source }: Record<string, unknown>) => String(source ?? uri);

/** The files as one member works with them ("": the runtime's own work, and pages of no one): the
 * view they used last, and the selection in it. */
export class Desk implements FileSelectionApi {
  readonly user: string;
  /** Whether they may have the views named without a member (`explorer`): an owner does. */
  owns = false;
  #workspace: Workspace;
  #state: FilesState;
  /** The view used last; none: their main explorer. */
  lastView: string | undefined;
  /** The view in front whose file File Properties shows: an explorer, a panel or an editor (a
   * view with `params.uri`), as the page reports it (the workbench's `active`). */
  active: string | undefined;
  /** The file in front last, whatever was in front since. */
  file: string | undefined;

  constructor(workspace: Workspace, state: FilesState, user: string) {
    this.#workspace = workspace;
    this.#state = state;
    this.user = user;
  }

  /** The params of a view of theirs. */
  get params(): { user?: string } {
    return this.user ? { user: this.user } : {};
  }

  /** The id of their view `base` ("explorer"), open or not. */
  async #idOf(base: string): Promise<string> {
    if (!this.user) return base;
    const own = ownView(base, this.user);
    const views = this.#workspace.require(Views);
    if (await views.get(own)) return own;
    const shared = await views.get(base);
    if (userOf(shared) === this.user) return base;
    return this.owns && !userOf(shared) ? base : own;
  }

  /** Opens their view `base`, or finds it open. */
  async open(base: string, type: string): Promise<string> {
    const views = this.#workspace.require(Views);
    const id = await this.#idOf(base);
    // one that everybody shared, from before each had their own
    if (this.user && id === base && (await views.get(id)) && !userOf(await views.get(id)))
      views.close(id);
    return views.open({ id, type, params: this.params });
  }

  /** Their main explorer (the whole tree). */
  showExplorer = () => this.open(EXPLORER_VIEW, EXPLORER_TYPE);

  /** The view `id` is worked in: the files commands act on its selection, which File Properties
   * shows. */
  use(id: string): void {
    this.lastView = id;
    this.active = id;
    this.#workspace.publish(ShownChanged, { view: id });
  }

  async #last() {
    const views = this.#workspace.require(Views);
    const last = this.lastView && (await views.get(this.lastView));
    return last || views.get(await this.#idOf(EXPLORER_VIEW));
  }

  /** The explorer last used, else the main one, when it is open. */
  async lastExplorer() {
    const views = this.#workspace.require(Views);
    const last =
      this.lastView && isExplorerId(this.lastView) ? await views.get(this.lastView) : undefined;
    return last ?? views.get(await this.#idOf(EXPLORER_VIEW));
  }

  /** The selection of the view last used (a panel's whole selection), or []. */
  async selection(): Promise<string[]> {
    return [...((await this.#last())?.fields.selection ?? [])];
  }

  /** What File Properties shows: the file of the editor in front, else the selection. */
  async shown(): Promise<string[]> {
    const { active } = this;
    const view = active ? await this.#workspace.require(Views).get(active) : undefined;
    const uri = view?.params.uri;
    return typeof uri === "string" && uri ? [uri] : this.selection();
  }

  /** Where new entries go: the folder `uri` (or its parent when it is a file), else the
   * selection's, else the last panel's own folder, else the first project's root. */
  async folder(uri?: string): Promise<string> {
    const picked = uri ?? (await this.selection())[0];
    if (!picked) {
      const view = await this.#last();
      if (view && listsFolder(view.type) && view.fields.folder) return view.fields.folder;
      const first = this.#workspace.storages()[0];
      if (!first) throw new Error("No project to create in");
      return first.root;
    }
    const at = locate(this.#workspace, picked);
    return (await kindOf(at)) === "directory" ? at.uri : parentUri(at.uri);
  }

  /** Selects `uri` in the explorer last used, if it holds it (an explorer on a folder holds only
   * what is under it), else in the main one; its root and every folder above it open, and the
   * list mode shows the folder it is in. */
  async reveal(uri: string): Promise<string> {
    const last = await this.lastExplorer();
    const id = last && holds(last.params.root ?? TOP, uri) ? last.id : await this.showExplorer();
    await this.#state.select(id, uri);
    this.lastView = id;
    return id;
  }

  // what moved or went away, everybody's views follow
  moved = (from: string, to: string) => this.#state.moved(from, to);
  removed = (uris: string[]) => this.#state.removed(uris);
  refresh = () => this.#state.refresh();
}

export class FilesState {
  #workspace: Workspace;
  #desks = new Map<string, Desk>();

  /** Each explorer's rows, by the inputs they were computed from (`key`). */
  readonly trees = new Map<string, { key: string; rows: unknown[] }>();
  /** Bumped by every change of a resource, and by `FilesRefreshed` (a storage replaced under the
   * same name changes no resource): a cached tree with an older one is stale. */
  generation = 0;
  /** Each panel's folder as listed (`key`: the folder and the generation), so that what other
   * fragments say about files changes without listing it again. */
  readonly listings = new Map<string, { key: string; listing: Listing }>();
  /** How many folders came after a view went on without them: its rows are made again. */
  listed = 0;
  /** What the storages listed last, for all of them. */
  readonly stored: Listings;
  /** The explorers whose cursor the keys moved since a file was clicked or followed there: a file
   * that comes to the front late does not take it away. */
  readonly steered = new Set<string>();
  /** Why each storage that did not answer when it was last asked did not, by its mount's root. */
  silent: Record<string, string> = {};
  #checks = 0;
  /** When the list was last told of a change: the load it causes does not ask again (a storage may
   * say something else each time, as a request's id). */
  #told = { at: 0, generation: -1 };
  /** Bumped when what other fragments say about files changes (`FileInfoChanged`). */
  #said = 0;

  constructor(workspace: Workspace) {
    this.#workspace = workspace;
    this.stored = new Listings(workspace, () => {
      this.listed++;
      workspace.publish(FoldersListed, {});
    });
    workspace.onChange((uri) => {
      this.stored.changed(uri);
      this.generation++;
    });
    workspace.onPublish((change) => {
      // (a setting may choose what is said)
      if (change === FileInfoChanged.id || change === SettingChanged.id) this.#said++;
      if (change === FilesRefreshed.id) {
        this.stored.clear();
        this.generation++;
      }
    });
    // the page reports the view it shows in front; File Properties follows one with a file
    workspace.require(Workbench).onActive(async (id, user) => {
      const views = workspace.require(Views);
      const view = await views.get(id);
      const file = typeof view?.params.uri === "string" && !!view.params.uri;
      if (!view || !(file || isExplorerId(id) || view.type === PANEL_TYPE)) return;
      const desk = this.of(user);
      desk.active = id;
      if (!file) desk.lastView = id;
      workspace.publish(ShownChanged, { view: id });
      if (!file) return;
      const before = desk.file;
      desk.file = fileIn(view.params);
      await this.follow(view.params, user, before);
    });
  }

  /** The files as `user` works with them. */
  of(user = ""): Desk {
    let desk = this.#desks.get(user);
    if (!desk) {
      desk = new Desk(this.#workspace, this, user);
      this.#desks.set(user, desk);
    }
    return desk;
  }

  /** The files as whoever calls works with them. */
  ofCaller(caller: string | undefined): Desk {
    const { registry } = this.#workspace;
    const access = registry.has(Access.id) ? this.#workspace.require(Access) : undefined;
    const who = caller ? access?.who?.({ caller }) : undefined;
    const desk = this.of(who?.user);
    if (who) desk.owns = who.level === "admin";
    return desk;
  }

  /** When to ask what other fragments know about files: a page showing files asks (`FilesInfo`,
   * as its member) whenever this changes. "" while no fragment has anything to say. */
  get info(): string {
    const { registry } = this.#workspace;
    const sources = [FileProgress, FileStatus, FileFields, FilePreview, FileActions];
    return sources.some((s) => registry.has(s.id)) ? `${this.generation}.${this.#said}` : "";
  }

  /** Selects the file of the view in front of `user`, by its `params`, in every explorer of theirs
   * that holds it and follows it (its field `follow`), or whose mark is on `before`, the file that
   * was in front (not a cursor the keys put there: `steered`). The view last used stays the one the files commands act on. Nobody waits for it,
   * so it fails in the log alone. */
  async follow(params: Record<string, unknown>, user = "", before?: string): Promise<void> {
    const uri = fileIn(params);
    try {
      this.#workspace.resource(uri);
    } catch {
      return; // no file of this workspace (any more): its project was unmounted
    }
    try {
      const views = this.#workspace.require(Views);
      for (const id of await views.list()) {
        const view = isExplorerId(id) ? await views.get(id) : undefined;
        if (!view || (userOf(view) && userOf(view) !== user)) continue;
        if (view.fields.selected === uri) {
          this.steered.delete(id);
          continue;
        }
        // the mark of the file in front goes with the front: back to a page, to another tab
        const marked =
          !!before &&
          view.fields.selected === before &&
          (view.fields.selection ?? []).length < 2 &&
          !this.steered.has(id);
        if (view.fields.follow !== true && !marked) continue;
        if (holds(view.params.root ?? TOP, uri)) await this.select(id, uri);
      }
    } catch (e) {
      console.warn(`the explorer does not follow ${uri}`, e);
    }
  }

  /** Selects `uri` in the explorer `id`, its folders open. */
  async select(id: string, uri: string): Promise<void> {
    const views = this.#workspace.require(Views);
    const view = await views.get(id);
    const top = view?.params.root ?? TOP;
    const folder = above(uri);
    this.steered.delete(id);
    // the folders above it open; those of the top are open unless closed
    const opened = [top, ...(holds(top, folder) ? pathTo(top, folder) : [])];
    const expanded = [...new Set([...(view?.fields.expanded ?? []), ...opened.slice(1)])];
    const closed = (view?.fields.closed ?? []).filter((c: string) => !opened.includes(c));
    await views.update(id, {
      selected: uri,
      selection: [uri],
      anchor: uri,
      expanded,
      closed,
      ...(view?.fields.mode === "list" ? { folder } : {}),
    });
  }

  /** `from` is now `to` (a rename, a mount point changed): each explorer keeps its state under
   * the new URI; a panel or an explorer on a folder inside it closes. */
  async moved(from: string, to: string): Promise<void> {
    const views = this.#workspace.require(Views);
    const move = (u: unknown) =>
      typeof u === "string" && within(u, from) ? to + u.slice(from.length) : u;
    for (const id of await views.list()) {
      const view = await views.get(id);
      if (!view) continue;
      if (view.type === PANE_WINDOW_TYPE) {
        await views.update(id, {
          folder: move(view.fields.folder),
          selection: (view.fields.selection ?? []).map(move),
        });
        continue;
      }
      if (isExplorerId(id) && !(view.params.root && within(view.params.root, from)))
        await views.update(id, {
          selected: move(view.fields.selected),
          selection: (view.fields.selection ?? []).map(move),
          anchor: move(view.fields.anchor),
          folder: move(view.fields.folder),
          expanded: (view.fields.expanded ?? []).map(move),
          closed: (view.fields.closed ?? []).map(move),
        });
      else if (
        (isExplorerId(id) || view.type === PANEL_TYPE) &&
        within(String(view.fields.folder ?? view.params.root), from) &&
        from !== to
      )
        views.close(id);
    }
  }

  /** `uris` are gone (deleted, unmounted): the explorers forget them; a panel or an explorer on a
   * folder inside one closes. */
  async removed(uris: string[]): Promise<void> {
    const views = this.#workspace.require(Views);
    const gone = (u: unknown) => typeof u === "string" && uris.some((d) => within(u, d));
    for (const id of await views.list()) {
      const view = await views.get(id);
      if (!view || !(isExplorerId(id) || view.type === PANEL_TYPE)) continue;
      if (!isMainExplorer(id) && gone(view.fields.folder ?? view.params.root)) views.close(id);
      else if (
        isExplorerId(id) &&
        (gone(view.fields.selected) || (view.fields.selection ?? []).some(gone))
      )
        await views.update(id, {
          selected: gone(view.fields.selected) ? "" : view.fields.selected,
          selection: (view.fields.selection ?? []).filter((u: string) => !gone(u)),
        });
    }
  }

  /** Asks the storages again (`ask`) and tells the mounts' list when the answer changed. The last
   * one asked says it: a slower, older one is left out. `loading`: the list loads, for this change
   * maybe. */
  async check(ask: () => Promise<Record<string, string>>, loading = false): Promise<void> {
    if (loading && this.#told.generation === this.generation && Date.now() - this.#told.at < 2000)
      return;
    const check = ++this.#checks;
    const silent = await ask();
    if (check !== this.#checks || JSON.stringify(silent) === JSON.stringify(this.silent)) return;
    this.silent = silent;
    // a view that opens hears no change until its first load ends, and this may be sooner
    const views = this.#workspace.require(Views);
    for (let tries = 0; tries < 50 && !(await views.get(MOUNTS_VIEW)); tries++)
      await new Promise((done) => setTimeout(done, 100));
    this.#told = { at: Date.now(), generation: this.generation };
    this.#workspace.publish(MountsChecked, {});
  }

  /** Lists the files again: the cached trees are stale, and the explorers, the panels, File
   * Properties and the mounts reload (their types declare `FilesRefreshed`). */
  async refresh(): Promise<void> {
    this.#workspace.publish(FilesRefreshed, {});
  }
}

export const State = adapter<FilesState>("state");
