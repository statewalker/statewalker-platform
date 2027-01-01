// Which folders have their history in the workspace (./kept.ts), in the runtime half: those of the
// person's computer, where the browser lets no page write in a `.git`.

import { provide, type Workspace } from "@statewalker/core.sdk";
import { type FileMove, FileMoves } from "@statewalker/system.files/api";
import type { KeptAt } from "./kept.js";
import { onRepositoryWritten, serial } from "./project.js";
import { gitOf } from "./repositories.js";

/** The storages that are a folder picked in a browser: served by the page, or opened by a runtime in
 * the browser itself. */
const PICKED = new Set(["page-local", "local"]);

/** Where the history of the folder at `uri` is kept, if it is in such a storage. */
export function keptAt(workspace: Workspace, uri: string): KeptAt | undefined {
  const { mount, path } = workspace.resource(uri);
  const spec = mount.options.files as { backend: string; handle?: string } | undefined;
  if (!spec?.handle || !PICKED.has(spec.backend)) return undefined;
  // (one folder, whichever of the two serves it)
  return { storage: spec.handle, path };
}

/** The folders with a history kept, by their storage, as last asked. */
const known = new WeakMap<Workspace, Map<string, Promise<Set<string>>>>();
const forget = (workspace: Workspace) => void known.delete(workspace);
onRepositoryWritten(forget);

/** Whether the history of the folder at `uri` is kept in the workspace. */
export async function isKept(workspace: Workspace, uri: string): Promise<boolean> {
  const at = keptAt(workspace, uri);
  if (!at) return false;
  const all = known.get(workspace) ?? new Map<string, Promise<Set<string>>>();
  known.set(workspace, all);
  let its = all.get(at.storage);
  if (!its) {
    its = gitOf(workspace)
      .histories(at.storage)
      .then((paths) => new Set(paths));
    all.set(at.storage, its);
    its.catch(() => all.delete(at.storage));
  }
  return (await its).has(at.path);
}

/** What is being moved in a workspace, one after the other. */
const moving = new WeakMap<Workspace, Promise<void>>();

async function follow(workspace: Workspace, { from, to }: FileMove) {
  const [before, after] = [keptAt(workspace, from), keptAt(workspace, to)];
  // (out of such a storage, the folder leaves its history here, under its old place)
  if (!before || !after) return;
  await gitOf(workspace).historiesMoved(before, after);
  forget(workspace);
}

/** A folder renamed or moved keeps its history. */
export const keptMoves = provide(FileMoves, {
  level: "workspace",
  create: (workspace) => ({
    moved(move: FileMove) {
      const last = moving.get(workspace) ?? Promise.resolve();
      moving.set(
        workspace,
        last
          .catch(() => {})
          .then(() => serial(workspace, move.from, () => follow(workspace, move))),
      );
    },
    settled: async () => void (await moving.get(workspace)),
  }),
});
