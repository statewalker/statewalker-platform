// What other fragments do when a member's command renames or moves files (`FileMoves`, api.ts): the
// notes change their links.

import type { Ctx } from "@statewalker/core.sdk";
import { FileMoves } from "./api.js";

/** A file or folder that was at `from` and is at `to`. */
export interface FileMove {
  from: string;
  to: string;
}
/** It acts as that member. What it throws is logged, as the files did move. */
export interface FileMovesApi {
  /** Hears of each file as soon as it moved: a command that moves several may ask the member
   * something between two of them, while others go on. */
  moved(move: FileMove, ctx: Ctx): void;
  /** The command moved its last file, and waits for this before it answers. */
  settled(ctx: Ctx): Promise<void>;
}

/** Tells the fragments that asked (`FileMoves`) what the caller moves. */
export function movesOf(ctx: Ctx) {
  const { workspace } = ctx;
  const told = workspace.registry.match(workspace, FileMoves.id).map((provider) => ({
    source: provider.source,
    api: provider.create(workspace) as FileMovesApi,
  }));
  const failed = (source: string, e: unknown) =>
    console.error(`${source}: did not follow the moved files:`, e);
  let any = false;
  return {
    moved(move: FileMove) {
      any = true;
      for (const { source, api } of told)
        try {
          api.moved(move, ctx);
        } catch (e) {
          failed(source, e);
        }
    },
    async settled() {
      if (!any) return;
      for (const { source, api } of told)
        try {
          await api.settled(ctx);
        } catch (e) {
          failed(source, e);
        }
    },
  };
}
