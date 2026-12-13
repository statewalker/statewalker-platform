// The explorer's state in the app runtime, one per workspace: which view was used last (the
// explorer, or a file panel: a command with no `uri` acts on that view's selection), and the
// clipboard of Copy and Cut. The selections themselves are the views' fields (shared by every
// connection), read through `Views.get`.
//
// Source: statewalker-platform apps/files fragments/files/client/selection.ts. Simplified: the
// clipboard lives in memory (a runtime put to sleep forgets it).

import { Views } from "../../src/model/runtime-api.ts";
import { adapterToken } from "../../src/model/tokens.ts";
import type { Workspace } from "../../src/model/workspace.ts";
import { EXPLORER_VIEW } from "./api.ts";
import { kindOf, locate, parentUri } from "./ops.ts";

export const EXPLORER_TYPE = "explorer/explorer";
export const PROPERTIES_TYPE = "explorer/properties";
export const PANEL_TYPE = "explorer/panel";

export class FilesState {
  #workspace: Workspace;
  lastView = EXPLORER_VIEW;
  clipboard: { uris: string[]; cut: boolean } | undefined;

  constructor(workspace: Workspace) {
    this.#workspace = workspace;
  }

  /** The selection of the view last used (a panel's whole selection), or []. */
  async selection(): Promise<string[]> {
    const views = this.#workspace.require(Views);
    const view = (await views.get(this.lastView)) ?? (await views.get(EXPLORER_VIEW));
    if (!view) return [];
    if (view.type === PANEL_TYPE) return [...(view.fields.selection ?? [])];
    return view.fields.selected ? [view.fields.selected] : [];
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
      return `resource://${first.name}`;
    }
    const at = locate(this.#workspace, picked);
    return (await kindOf(at)) === "directory" ? at.uri : parentUri(at.uri);
  }
}

export const State = adapterToken<FilesState>("explorer/state");
