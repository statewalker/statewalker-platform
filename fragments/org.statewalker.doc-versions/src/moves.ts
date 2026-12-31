// A document that is renamed or moved keeps its versions: their repository is named by the document's
// URI, so it moves too, and the open views of its versions show it where it is now.

import { type Ctx, provide, Views, type Workspace, within } from "@statewalker/core.sdk";
import { FileInfoChanged, type FileMove, FileMoves } from "@statewalker/system.files/api";
import { VERSIONS_TYPE } from "./api.js";
import { serial, VersionStorage } from "./documents.js";
import { showVersions } from "./views.js";

/** What is being moved in a workspace, one after the other. */
const moving = new WeakMap<Workspace, Promise<void>>();

async function follow({ from, to }: FileMove, ctx: Ctx): Promise<void> {
  const { workspace } = ctx;
  await serial(workspace, from, () => ctx.get(VersionStorage).of(from).moveTo(to));
  workspace.publish(FileInfoChanged, { uris: [from, to] });
  const views = ctx.get(Views);
  for (const id of await views.list()) {
    const view = await views.get(id);
    const uri = view?.type === VERSIONS_TYPE ? String(view.params.uri) : undefined;
    if (!view || !uri || !within(uri, from)) continue;
    const own =
      view.params.user ===
      ((ctx.caller ? ctx.runtime.principal({ caller: ctx.caller }).user : undefined) ?? "");
    await views.close(id);
    // another member's opens again when they ask for it: it is read as them
    if (own) await showVersions(ctx, to + uri.slice(from.length));
  }
}

export const versionMoves = provide(FileMoves, {
  level: "workspace",
  create: () => ({
    moved(move: FileMove, ctx: Ctx) {
      const before = moving.get(ctx.workspace) ?? Promise.resolve();
      const next = before.catch(() => {}).then(() => follow(move, ctx));
      moving.set(ctx.workspace, next);
    },
    settled: async (ctx: Ctx) => void (await moving.get(ctx.workspace)),
  }),
});
