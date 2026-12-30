// Which instance of a fragment's server part holds a project's: one by the project's folder, that
// goes with the folder when a member's command renames or moves it.

import { type ProjectData, Projects, type Ctx as RuntimeCtx } from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import type { ServerContext } from "@statewalker/core.sdk/server";
import type { FileMove, FileMovesApi } from "@statewalker/system.files/api";

/** The key of the instance of the project whose folder is `uri`, unless a project was moved there
 * (`keyAt`). */
export async function projectKey(uri: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(uri));
  const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `project-${hex.slice(0, 32)}`;
}

/** The keys of the projects whose folders were moved, by where they are now. */
export type Moved = Record<string, string>;

/** Where the projects' instances are, as the main instance keeps it. */
export const places = {
  moved: s.json<Moved>({ type: "object" }, { default: {} }),
  /** The addresses asked for, so where projects are, or were. A folder that is moved takes those in it
   * along, also where it is no project for a while. */
  known: s.json<string[]>({ type: "array" }, { default: [] }),
  /** The keys no address leads to any more, as another project was moved where theirs was. What they
   * hold is not erased. */
  displaced: s.json<{ uri: string; key: string; at: number }[]>({ type: "array" }, { default: [] }),
};
type Ctx = ServerContext<typeof places>;

/** A key that no address leads to by itself. */
const newKey = () => `project-${crypto.randomUUID().replaceAll("-", "")}`;

/** The key of the instance of the project whose folder is `uri` now. */
export const keyAt = async ({ state }: Pick<Ctx, "state">, uri: string): Promise<string> =>
  state.get("moved")[uri] ?? (await projectKey(uri));

/** `uri` is where a project is. */
export function know({ state }: Pick<Ctx, "state">, uri: string): void {
  const known = state.get("known");
  if (!known.includes(uri)) state.put("known", [...known, uri]);
}

/** What the project at `uri` kept is erased: one made there later has another instance. Answers the
 * key of the one that was there. */
export async function leave(ctx: Pick<Ctx, "state">, uri: string): Promise<string> {
  const { state } = ctx;
  const key = await keyAt(ctx, uri);
  // the first key of this address may be that of a project that was moved away
  if (key !== (await projectKey(uri)))
    state.put("moved", { ...state.get("moved"), [uri]: newKey() });
  state.put(
    "known",
    state.get("known").filter((known) => known !== uri),
  );
  return key;
}

/** Whether `uri` is `folder` or in it. */
const isIn = (uri: string, folder: string) => uri === folder || uri.startsWith(`${folder}/`);

/** Folders were moved, and `projects` are in them now, by where they were: their instances go with
 * them. `holds`: whether the instance of a key has anything. */
export async function follow(
  ctx: Pick<Ctx, "state">,
  folders: readonly FileMove[],
  projects: readonly FileMove[],
  holds: (key: string) => Promise<boolean>,
): Promise<void> {
  const { state } = ctx;
  for (const folder of folders) {
    const inIt = state.get("known").filter((uri) => isIn(uri, folder.from));
    const listed = projects.filter((p) => isIn(p.from, folder.from)).map((p) => p.from);
    for (const from of new Set([...inIt, ...listed])) {
      const to = folder.to + from.slice(folder.from.length);
      const key = await keyAt(ctx, from);
      const there = await keyAt(ctx, to);
      // one with nothing at all takes what is kept there, as one made there does: it was moved
      // by git, say, and comes back by a command
      const taken = await holds(there);
      const stays = taken && !(await holds(key));
      const own = await projectKey(to);
      const { [to]: _, ...moved } = state.get("moved");
      const its = stays ? there : key;
      state.put("moved", {
        ...moved,
        ...(its !== own && { [to]: its }),
        // a project made there later has nothing of this one
        [from]: newKey(),
      });
      if (taken && !stays)
        state.put("displaced", [
          ...state.get("displaced"),
          { uri: to, key: there, at: Date.now() },
        ]);
      state.put("known", [...state.get("known").filter((uri) => uri !== from && uri !== to), to]);
    }
  }
}

/** The project folders in what was moved, where they were and where they are. */
export function projectMoves(
  moves: readonly FileMove[],
  projects: readonly { uri: string }[],
): FileMove[] {
  return moves.flatMap(({ from, to }) =>
    projects
      .filter(({ uri }) => uri === to || uri.startsWith(`${to}/`))
      .map(({ uri }) => ({ from: from + uri.slice(to.length), to: uri })),
  );
}

/** Hears what members' commands move, and tells `moved` of it once the command is over, with the
 * projects among it that are `its`: also with none, since one that is in another project's folder now is
 * no project there, and comes back. */
export function followingMoves(
  its: (project: ProjectData) => boolean,
  moved: (ctx: RuntimeCtx, folders: FileMove[], projects: FileMove[]) => Promise<void>,
): FileMovesApi {
  /** What each command moved so far. */
  const heard = new WeakMap<RuntimeCtx, FileMove[]>();
  return {
    moved(move, ctx) {
      const moves = heard.get(ctx);
      if (moves) moves.push(move);
      else heard.set(ctx, [move]);
    },
    async settled(ctx) {
      const moves = heard.get(ctx);
      heard.delete(ctx);
      if (!moves) return;
      // the runtime's own work: the project is the same, whoever moved it
      const all = await ctx.workspace.requireFor(Projects, undefined).list();
      await moved(ctx, moves, projectMoves(moves, all.filter(its)));
    },
  };
}
