// The explorer's state in the app runtime, one per workspace: which view was used last (an
// explorer, or a file panel: the files commands with no `uri` act on that view's selection),
// which view with a file is in front (File Properties shows that file: an editor's, else that
// selection), and each explorer's flattened tree (its whole list of rows, of which the explorer
// sends only the window shown), kept until anything in the workspace changes. The selections
// themselves are the views' fields (shared by every connection), read through `Views.get`.
//
// It is the files fragment's `FileSelection`: the files commands read the selection from it,
// reveal what they create, and tell it what moved or went away.
//
// Source: statewalker-platform apps/files fragments/system.files/client/selection.ts.

import type { Workspace } from "@statewalker/core.kernel";
import { adapterToken, Views } from "@statewalker/core.kernel";
import type { FileSelectionApi } from "@statewalker/system.files/api";
import { Workbench } from "@statewalker/system.workbench/api";
import { EXPLORER_VIEW, ID, isExplorerId, MOUNTS_VIEW, PROPERTIES_VIEW } from "./api.js";
import { kindOf, locate, parentUri, within } from "./paths.js";

export const EXPLORER_TYPE = `${ID}/explorer`;
export const PROPERTIES_TYPE = `${ID}/properties`;
export const PANEL_TYPE = `${ID}/panel`;
export const MOUNTS_TYPE = `${ID}/mounts`;
/** One connection's window of an explorer's rows (a connection view, `<explorer>@<client>`). */
export const EXPLORER_WINDOW_TYPE = `${ID}/explorer-window`;

/** Publishes the main explorer (every project a root), or finds it open. */
export const showExplorer = (workspace: Workspace) =>
  workspace.require(Views).open({ id: EXPLORER_VIEW, type: EXPLORER_TYPE });

export class FilesState implements FileSelectionApi {
  #workspace: Workspace;
  lastView = EXPLORER_VIEW;
  /** The view in front whose file File Properties shows: an explorer, a panel or an editor (a
   * view with `params.uri`), as the page reports it (the workbench's `active`). */
  active = EXPLORER_VIEW;

  /** Each explorer's rows, by the inputs they were computed from (`key`). */
  readonly trees = new Map<string, { key: string; rows: unknown[] }>();
  /** Bumped by every change of a resource: a cached tree with an older one is stale. */
  generation = 0;

  constructor(workspace: Workspace) {
    this.#workspace = workspace;
    workspace.onChange(() => {
      this.generation++;
    });
    // the page reports the view it shows in front; File Properties follows one with a file
    workspace.require(Workbench).onActive(async (id) => {
      const views = workspace.require(Views);
      const view = await views.get(id);
      const file = typeof view?.params.uri === "string" && !!view.params.uri;
      if (!view || !(file || isExplorerId(id) || view.type === PANEL_TYPE)) return;
      this.active = id;
      if (!file) this.lastView = id;
      void views.reload(PROPERTIES_VIEW);
    });
  }

  /** The explorer last used, else the main one. */
  get lastExplorer(): string {
    return isExplorerId(this.lastView) ? this.lastView : EXPLORER_VIEW;
  }

  /** The selection of the view last used (a panel's whole selection), or []. */
  async selection(): Promise<string[]> {
    const views = this.#workspace.require(Views);
    const view = (await views.get(this.lastView)) ?? (await views.get(EXPLORER_VIEW));
    if (!view) return [];
    return [...(view.fields.selection ?? [])];
  }

  /** What File Properties shows: the file of the editor in front, else the selection. */
  async shown(): Promise<string[]> {
    const view = await this.#workspace.require(Views).get(this.active);
    const uri = view?.params.uri;
    return typeof uri === "string" && uri ? [uri] : this.selection();
  }

  /** Where new entries go: the folder `uri` (or its parent when it is a file), else the
   * selection's, else the last panel's own folder, else the first project's root. */
  async folder(uri?: string): Promise<string> {
    const picked = uri ?? (await this.selection())[0];
    if (!picked) {
      const view = await this.#workspace.require(Views).get(this.lastView);
      if (view?.type === PANEL_TYPE && view.fields.folder) return view.fields.folder;
      const first = this.#workspace.mounts()[0];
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
    const workspace = this.#workspace;
    const views = workspace.require(Views);
    const last = await views.get(this.lastExplorer);
    const id =
      last && (!last.params.root || within(uri, last.params.root)) ? last.id : EXPLORER_VIEW;
    if (id === EXPLORER_VIEW) await showExplorer(workspace);
    const view = await views.get(id);
    const root = view?.params.root ?? workspace.resource(uri).mount.root;
    const expanded = new Set<string>(view?.fields.expanded ?? []);
    for (let up = parentUri(uri); up.length > root.length; up = parentUri(up)) expanded.add(up);
    const closed = (view?.fields.closed ?? []).filter((c: string) => c !== root);
    await views.update(id, {
      selected: uri,
      selection: [uri],
      anchor: uri,
      expanded: [...expanded],
      closed,
      ...(view?.fields.mode === "list" ? { folder: parentUri(uri) } : {}),
    });
    this.lastView = id;
    return id;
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
      if (id !== EXPLORER_VIEW && gone(view.fields.folder ?? view.params.root)) views.close(id);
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

  /** Reloads the explorers, the panels, File Properties and the mounts. */
  async refresh(): Promise<void> {
    const views = this.#workspace.require(Views);
    for (const id of await views.list())
      if (
        isExplorerId(id) ||
        id === PROPERTIES_VIEW ||
        id === MOUNTS_VIEW ||
        id.startsWith("panel-")
      )
        void views.reload(id);
  }
}

export const State = adapterToken<FilesState>(`${ID}/state`);
