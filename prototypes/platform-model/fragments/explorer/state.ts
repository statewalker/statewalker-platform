// The explorer's state in the app runtime, one per workspace: which view was used last (an
// explorer, or a file panel: a command with no `uri` acts on that view's selection), which view
// with a file is in front (File Properties shows that file: an editor's, else that selection), the
// clipboard of Copy and Cut, and each explorer's flattened tree (its whole list of rows, of which
// the explorer sends only the window shown), kept until anything in the workspace changes. The selections themselves are the views' fields (shared by every
// connection), read through `Views.get`.
//
// Source: statewalker-platform apps/files fragments/files/client/selection.ts. Simplified: the
// clipboard lives in memory (a runtime put to sleep forgets it).

import { Views } from "../../src/model/runtime-api.ts";
import { adapterToken } from "../../src/model/tokens.ts";
import type { Workspace } from "../../src/model/workspace.ts";
import { Workbench } from "../workbench/api.ts";
import { EXPLORER_VIEW, isExplorerId, PROPERTIES_VIEW } from "./api.ts";
import { kindOf, locate, parentUri } from "./ops.ts";

export const EXPLORER_TYPE = "explorer/explorer";
export const PROPERTIES_TYPE = "explorer/properties";
export const PANEL_TYPE = "explorer/panel";
export const MOUNTS_TYPE = "explorer/mounts";

export class FilesState {
  #workspace: Workspace;
  lastView = EXPLORER_VIEW;
  /** The view in front whose file File Properties shows: an explorer, a panel or an editor (a
   * view with `params.uri`), as the page reports it (the workbench's `active`). */
  active = EXPLORER_VIEW;
  clipboard: { uris: string[]; cut: boolean } | undefined;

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

  /** `uri`, else the selection's first entry; throws when there is none. */
  async target(uri: string | undefined): Promise<string> {
    const picked = uri ?? (await this.selection())[0];
    if (!picked) throw new Error("Select a file or folder first");
    return picked;
  }

  /** `uris`, else [`uri`], else the selection. */
  async targets(uri?: string, uris?: string[]): Promise<string[]> {
    const picked = uris?.length ? uris : uri ? [uri] : await this.selection();
    if (!picked.length) throw new Error("Select a file or folder first");
    return picked;
  }

  /** Where new entries go: the folder `uri` (or its parent when it is a file), else the
   * selection's, else the last panel's own folder, else the first project's root. */
  async folder(uri?: string): Promise<string> {
    const picked = uri ?? (await this.selection())[0];
    if (!picked) {
      const view = await this.#workspace.require(Views).get(this.lastView);
      if (view?.type === PANEL_TYPE && view.fields.folder) return view.fields.folder;
      const first = this.#workspace.projects()[0];
      if (!first) throw new Error("No project to create in");
      return first.root;
    }
    const at = locate(this.#workspace, picked);
    return (await kindOf(at)) === "directory" ? at.uri : parentUri(at.uri);
  }
}

export const State = adapterToken<FilesState>("explorer/state");
