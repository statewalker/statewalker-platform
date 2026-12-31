// The explorer's commands: its layouts (explorers, file panels, File Properties) and a drop onto
// a folder, each with its menu items (ADR fragment-declaration-api, point 1). The commands on
// files are the files fragment's (its operations); the explorer gives them the selection
// (state.ts, `FileSelection`) and puts them in its menus (menus.ts). Their order here keeps the
// order of the menus' items (contribution order, within each group).

import {
  type CommandToken,
  type Ctx,
  command,
  fail,
  nameOf,
  shownPath,
  Views,
} from "@statewalker/core.sdk";
import { CopyTo, MoveTo } from "@statewalker/system.files/api";
import { Workbench } from "@statewalker/system.workbench/api";
import {
  CONTEXT_MENU,
  CollapseAll,
  Drop,
  FileInfo,
  NewExplorer,
  NewPanel,
  OpenPanel,
  PANES,
  PROPERTIES_VIEW,
  Properties,
  Refresh,
  Reveal,
  ShowExplorer,
  ShownChanged,
  ShowPanes,
  TITLE_MENU,
} from "./api.js";
import { aboutFile } from "./file-info.js";
import { kindOf, type Located, locate, parentUri, within } from "./paths.js";
import { EXPLORER_TYPE, PANE_TYPE, PANEL_TYPE, PROPERTIES_TYPE, State } from "./state.js";
import { topOf } from "./tree.js";

const cancelled = { cancelled: true as const };
const FOLDERS = ["directory", "mount"];
const ANY = ["file", "directory", "mount"];

/** `uri` located, or the command's declared `not-found` (no mount holds it). */
function found<A, R>(
  token: CommandToken<A, R, { "not-found": { uri: string } }>,
  ctx: Ctx,
  uri: string,
): Located {
  try {
    return locate(ctx.workspace, uri);
  } catch {
    return fail(token, "not-found", { uri });
  }
}

const describe = async (ctx: Ctx, uris: string[]) =>
  uris.length === 1
    ? nameOf(uris[0] ?? "")
    : ctx.t("items", "{count} items", { count: uris.length });

/** The files as the caller works with them. */
export const deskOf = (ctx: Pick<Ctx, "workspace" | "caller">) =>
  ctx.workspace.require(State).ofCaller(ctx.caller);

/** One more explorer on `folder`: `explorer-<n>`, n one more than the highest open. */
async function openExplorer(ctx: Ctx, folder: string) {
  const views = ctx.get(Views);
  const n =
    Math.max(
      0,
      ...(await views.list()).map((id) => Number(id.match(/^explorer-(\d+)$/)?.[1] ?? 0)),
    ) + 1;
  const id = `explorer-${n}`;
  const desk = deskOf(ctx);
  desk.lastView = id;
  return views.open({ id, type: EXPLORER_TYPE, params: { ...desk.params, root: folder } });
}

/** A new file panel on `folder`: `panel-<n>`, n one more than the highest open. */
async function openPanel(ctx: Ctx, folder: string) {
  const views = ctx.get(Views);
  const n =
    Math.max(0, ...(await views.list()).map((id) => Number(id.match(/^panel-(\d+)$/)?.[1] ?? 0))) +
    1;
  const id = `panel-${n}`;
  const desk = deskOf(ctx);
  desk.lastView = id;
  return views.open({ id, type: PANEL_TYPE, params: { ...desk.params, folder } });
}

/** The folder `uri` names (a file's folder), else the selection's: `not-found` for a URI no mount
 * holds, `no-mount` when nothing is mounted. */
async function folderOf<A, R>(
  token: CommandToken<A, R, { "not-found": { uri: string }; "no-mount": object }>,
  ctx: Ctx,
  uri?: string,
) {
  if (!ctx.workspace.mounts().length) fail(token, "no-mount", {});
  if (uri) found(token, ctx, uri);
  return deskOf(ctx).folder(uri);
}

export const commands = () => [
  command(ShowExplorer, async (ctx) => ({ surfaceId: await deskOf(ctx).showExplorer() }), {
    menu: { menu: "view", group: "files", key: "Alt+E", icon: "files" },
  }),

  command(Drop, async (ctx, { from: dropped, to, op, onClash }) => {
    // what is inside another of them goes with it
    const from = dropped.filter((u) => !dropped.some((f) => f !== u && within(u, f)));
    const folder = found(Drop, ctx, to);
    const target = (await kindOf(folder)) === "directory" ? folder.uri : parentUri(folder.uri);
    const sameFolder = from.every((f) => parentUri(f) === target);
    let picked = op ?? (sameFolder ? "copy" : undefined);
    if (!picked) {
      const title = await ctx.t("drop.title", "Copy or move {what}?", {
        what: await describe(ctx, from),
      });
      const answer = await ctx
        .get(Workbench)
        .ask({
          title,
          message: await ctx.t("drop.message", "Into {folder}", { folder: shownPath(target) }),
          choices: [
            { id: "copy", label: await ctx.t("drop.copy", "Copy"), variant: "primary" },
            { id: "move", label: await ctx.t("drop.move", "Move") },
            { id: "cancel", label: await ctx.t("dialog.cancel", "Cancel") },
          ],
        })
        .catch((e: unknown) => {
          // no page to ask (the workbench's "unavailable"): the caller passes `op` instead
          if (e instanceof Error && e.message.startsWith("unavailable"))
            fail(Drop, "unavailable", { title });
          throw e;
        });
      if (answer.choice !== "copy" && answer.choice !== "move") return cancelled;
      picked = answer.choice;
    }
    return ctx.runtime.run(picked === "move" ? MoveTo : CopyTo, {
      from,
      to: target,
      ...(onClash ? { onClash } : {}),
    });
  }),

  command(
    Refresh,
    async (ctx) => {
      await ctx.get(State).refresh();
      return { ok: true as const };
    },
    {
      menu: [
        { menu: "commands", icon: "refresh-cw" },
        { menu: TITLE_MENU, group: "refresh", icon: "asset:refresh.svg" },
      ],
    },
  ),

  command(
    CollapseAll,
    async (ctx) => {
      const views = ctx.get(Views);
      const desk = deskOf(ctx);
      const view = await desk.lastExplorer();
      await views.update(view?.id ?? (await desk.showExplorer()), {
        expanded: [],
        closed: view?.params.root ? [view.params.root] : topOf(ctx.workspace).map((e) => e.uri),
      });
      return { ok: true as const };
    },
    {
      menu: [
        { menu: "commands", icon: "chevrons-down-up" },
        { menu: TITLE_MENU, icon: "asset:collapse.svg" },
      ],
    },
  ),

  command(Reveal, async (ctx, { uri }) => {
    await deskOf(ctx).reveal(found(Reveal, ctx, uri).uri);
    return { ok: true as const };
  }),

  command(
    Properties,
    async (ctx, { uri }) => {
      const desk = deskOf(ctx);
      if (uri) {
        found(Properties, ctx, uri);
        await desk.reveal(uri);
        desk.active = desk.lastView; // the file named, not the editor in front
      }
      // An open panel is not loaded again by open: the change reloads it, with the selection
      // reveal just made.
      ctx.workspace.publish(ShownChanged, { view: desk.active ?? "" });
      return { surfaceId: await desk.open(PROPERTIES_VIEW, PROPERTIES_TYPE) };
    },
    {
      menu: [
        {
          menu: "view",
          title: "File Properties",
          group: "files",
          order: 1,
          key: "Alt+Enter",
          icon: "info",
        },
      ],
    },
  ),

  command(
    FileInfo,
    async (ctx, { uri }) =>
      (await aboutFile(ctx, found(FileInfo, ctx, uri))) ?? fail(FileInfo, "not-found", { uri }),
    // the page shows it over the files (client/file-info.tsx, `FileInfoPanel`)
    { menu: { menu: CONTEXT_MENU, group: "about", order: 1, when: ANY, icon: "info" } },
  ),

  command(
    OpenPanel,
    async (ctx, { uri }) => ({
      surfaceId: await openPanel(ctx, await folderOf(OpenPanel, ctx, uri)),
    }),
    { menu: { menu: CONTEXT_MENU, group: "open", when: FOLDERS, icon: "columns-2" } },
  ),

  command(
    NewExplorer,
    async (ctx, { uri }) => ({
      surfaceId: await openExplorer(ctx, await folderOf(NewExplorer, ctx, uri)),
    }),
    {
      menu: [
        { menu: "file", group: "open", icon: "folder-tree" },
        {
          menu: CONTEXT_MENU,
          title: "Open in New Explorer",
          group: "open",
          when: FOLDERS,
          icon: "folder-tree",
        },
      ],
    },
  ),

  command(
    NewPanel,
    async (ctx, { uri }) => {
      const folder = uri
        ? found(NewPanel, ctx, uri).uri
        : (ctx.workspace.storages()[0]?.root ?? fail(NewPanel, "no-mount", {}));
      return { surfaceId: await openPanel(ctx, folder) };
    },
    { menu: { menu: "file", group: "open", icon: "columns-2" } },
  ),

  command(
    ShowPanes,
    async (ctx, { start, end }) => {
      const roots = ctx.workspace.storages().map((m) => m.root);
      const first = roots[0] ?? fail(ShowPanes, "no-mount", {});
      const views = ctx.get(Views);
      // each on a storage of its own, when there are two
      const folders = await Promise.all(
        [start, end].map((uri, i) => (uri ? folderOf(ShowPanes, ctx, uri) : (roots[i] ?? first))),
      );
      for (const [i, id] of PANES.entries())
        await views.open({ id, type: PANE_TYPE, params: { folder: folders[i] } });
      return { surfaceId: PANES[0] };
    },
    { menu: { menu: "view", group: "files", order: 2, icon: "columns-2" } },
  ),
];
