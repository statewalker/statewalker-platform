// What other fragments do once a member's command renamed or moved files (`FileMoves`, api.ts): the
// notes change their links.

import type { Ctx } from "@statewalker/core.sdk";
import { FileMoves } from "./api.js";

/** A file or folder that was at `from` and is at `to`. */
export interface FileMove {
  from: string;
  to: string;
}
/** It acts as that member, and the command waits for it; what it throws is logged, as the files did
 * move. */
export interface FileMovesApi {
  moved(moves: readonly FileMove[], ctx: Ctx): Promise<void>;
}

/** Tells the fragments that asked (`FileMoves`) what the caller moved. */
export async function tellMoved(ctx: Ctx, moves: readonly FileMove[]) {
  if (!moves.length) return;
  const { workspace } = ctx;
  for (const provider of workspace.registry.match(workspace, FileMoves.id))
    try {
      await (provider.create(workspace) as FileMovesApi).moved(moves, ctx);
    } catch (e) {
      console.error(`${provider.source}: did not follow the moved files:`, e);
    }
}
