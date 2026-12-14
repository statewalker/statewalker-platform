// The explorer's commands: its layouts (explorers, file panels, File Properties) and a drop onto
// a folder. The commands on files are the files fragment's (its operations); the explorer gives
// them the selection (state.ts, `FileSelection`) and puts them in its menus (menus.ts).

import { command } from "../../src/model/fragment.ts";
import { Views } from "../../src/model/runtime-api.ts";
import type { Workspace } from "../../src/model/workspace.ts";
import { CopyTo, MoveTo } from "../system.files/api.ts";
import { L10n, type Translate } from "../system.l10n/api.ts";
import { Workbench } from "../system.workbench/api.ts";
import {
  CollapseAll,
  Drop,
  ID as EXPLORER,
  EXPLORER_VIEW,
  NewExplorer,
  NewPanel,
  OpenPanel,
  PROPERTIES_VIEW,
  Properties,
  Refresh,
  Reveal,
  ShowExplorer,
} from "./api.ts";
import { kindOf, locate, parentUri } from "./paths.ts";
import { EXPLORER_TYPE, PANEL_TYPE, PROPERTIES_TYPE, State, showExplorer } from "./state.ts";

const cancelled = { cancelled: true as const };
const textsOf = (workspace: Workspace) => workspace.require(L10n).translator(EXPLORER);

const describe = (t: Translate, uris: string[]) =>
  uris.length === 1 ? (uris[0] ?? "") : t("items", "{count} items", { count: uris.length });

/** One more explorer on `folder`: `explorer-<n>`, n one more than the highest open. */
async function openExplorer(workspace: Workspace, folder: string) {
  const views = workspace.require(Views);
  const n =
    Math.max(
      0,
      ...(await views.list()).map((id) => Number(id.match(/^explorer-(\d+)$/)?.[1] ?? 0)),
    ) + 1;
  const id = `explorer-${n}`;
  workspace.require(State).lastView = id;
  return views.open({ id, type: EXPLORER_TYPE, params: { root: folder } });
}

/** A new file panel on `folder`: `panel-<n>`, n one more than the highest open. */
async function openPanel(workspace: Workspace, folder: string) {
  const views = workspace.require(Views);
  const n =
    Math.max(0, ...(await views.list()).map((id) => Number(id.match(/^panel-(\d+)$/)?.[1] ?? 0))) +
    1;
  const id = `panel-${n}`;
  workspace.require(State).lastView = id;
  return views.open({ id, type: PANEL_TYPE, params: { folder } });
}

export const commands = () => [
  command(
    ShowExplorer,
    async ({ workspace }) => ({ surfaceId: await showExplorer(workspace) }),
    "Explorer",
  ),

  command(
    Drop,
    async ({ workspace, runtime }, { from, to, op, onClash }) => {
      const folder = locate(workspace, to);
      const target = (await kindOf(folder)) === "directory" ? folder.uri : parentUri(folder.uri);
      const sameFolder = from.every((f) => parentUri(f) === target);
      let picked = op ?? (sameFolder ? "copy" : undefined);
      if (!picked) {
        const t = await textsOf(workspace);
        const answer = await workspace.require(Workbench).ask({
          title: t("drop.title", "Copy or move {what}?", { what: describe(t, from) }),
          message: t("drop.message", "Into {folder}", { folder: target }),
          choices: [
            { id: "copy", label: t("drop.copy", "Copy"), variant: "primary" },
            { id: "move", label: t("drop.move", "Move") },
            { id: "cancel", label: t("dialog.cancel", "Cancel") },
          ],
        });
        if (answer.choice !== "copy" && answer.choice !== "move") return cancelled;
        picked = answer.choice;
      }
      return runtime.run(picked === "move" ? MoveTo : CopyTo, {
        from,
        to: target,
        ...(onClash ? { onClash } : {}),
      });
    },
    "Drop",
  ),

  command(
    Refresh,
    async ({ workspace }) => {
      await workspace.require(State).refresh();
      return { ok: true as const };
    },
    "Refresh",
  ),

  command(
    CollapseAll,
    async ({ workspace }) => {
      const views = workspace.require(Views);
      const view = await views.get(workspace.require(State).lastExplorer);
      if (!view) await showExplorer(workspace);
      await views.update(view?.id ?? EXPLORER_VIEW, {
        expanded: [],
        closed: view?.params.root ? [view.params.root] : workspace.projects().map((p) => p.root),
      });
      return { ok: true as const };
    },
    "Collapse All",
  ),

  command(
    Reveal,
    async ({ workspace }, { uri }) => {
      await workspace.require(State).reveal(locate(workspace, uri).uri);
      return { ok: true as const };
    },
    "Reveal in Explorer",
  ),

  command(
    Properties,
    async ({ workspace }, { uri }) => {
      const state = workspace.require(State);
      if (uri) {
        await state.reveal(uri);
        state.active = state.lastView; // the file named, not the editor in front
      }
      const views = workspace.require(Views);
      // An open panel is not loaded again by open: it shows the selection reveal just made.
      if (await views.get(PROPERTIES_VIEW)) await views.reload(PROPERTIES_VIEW);
      const surfaceId = await views.open({ id: PROPERTIES_VIEW, type: PROPERTIES_TYPE });
      workspace.require(Workbench).focus(surfaceId);
      return { surfaceId };
    },
    "Properties",
  ),

  command(
    NewExplorer,
    async ({ workspace }, { uri }) => ({
      surfaceId: await openExplorer(workspace, await workspace.require(State).folder(uri)),
    }),
    "New Explorer",
  ),

  command(
    NewPanel,
    async ({ workspace }, { uri }) => {
      const folder = uri ? locate(workspace, uri).uri : (workspace.projects()[0]?.root ?? "");
      return { surfaceId: await openPanel(workspace, folder) };
    },
    "New File Panel",
  ),

  command(
    OpenPanel,
    async ({ workspace }, { uri }) => ({
      surfaceId: await openPanel(workspace, await workspace.require(State).folder(uri)),
    }),
    "Open in File Panel",
  ),
];
