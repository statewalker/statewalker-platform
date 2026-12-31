// A project whose folder is renamed or moved by a member's command keeps what the fragment holds of
// it: the data, the variables, the grant, the runs, the versions and the schedules that are on.

import { type Ctx, Projects } from "@statewalker/core.sdk";
import type { FileMove, FileMovesApi } from "@statewalker/system.files/api";
import { ID } from "./api.js";
import { followSchedules } from "./following.js";
import { Building } from "./scripts.js";

/** What each command moved so far. */
const heard = new WeakMap<Ctx, FileMove[]>();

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

export const followMoves: FileMovesApi = {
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
    const its = projectMoves(
      moves,
      all.filter((p) => p.natures.includes(ID)),
    );
    // also with none: one that is in another project's folder now is no project there, and comes back
    await ctx.workspace.requireFor(Building, undefined).moved(moves, its);
    for (const { to } of its) await followSchedules(ctx, to);
  },
};
