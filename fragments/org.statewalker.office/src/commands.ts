// What the runtime does for a Word document edited in the page: says who may edit it, and before
// each save checks that the file is still the one edited and has a version of it kept.

import { Access, command, isFail, type Resource } from "@statewalker/core.sdk";
import { SaveVersion } from "@statewalker/fragment.doc-versions/api";
import { FileContent, type RunsCommand } from "@statewalker/system.files/api";
import { CanEdit, PrepareSave } from "./api.js";
import { revisionOf } from "./revision.js";

/** The formats the engine writes: not the old binary one, nor OpenDocument. */
const EDITABLE = /\.(docx|docm|dotx|dotm)$/i;

/** Keeps a version of a file as it is, as whoever asks, where the application keeps versions of its
 * format; throws when it should be kept and cannot. */
export async function keepVersion(
  { uri, workspace }: Resource,
  run: RunsCommand,
): Promise<"kept" | "none"> {
  if (!workspace.registry.command(SaveVersion.id)) return "none";
  try {
    await run(SaveVersion, { uri });
    return "kept";
  } catch (e) {
    if (isFail(e, SaveVersion, "no-format")) return "none";
    throw e;
  }
}

export const commands = () => [
  command(CanEdit, async (ctx, { uri }) => {
    if (!EDITABLE.test(uri)) return { editable: false };
    try {
      ctx.get(Access).assert(uri, "write", ctx);
      return { editable: true };
    } catch {
      return { editable: false };
    }
  }),
  command(PrepareSave, async (ctx, { uri, rev }) => {
    ctx.get(Access).assert(uri, "write", ctx);
    const bytes = await ctx.workspace.resource(uri).require(FileContent).bytes();
    // a file taken away meanwhile is no conflict: the save makes it again
    if (!bytes) return { state: "ready" as const, version: "none" as const };
    if (revisionOf(bytes) !== rev) return { state: "changed" as const };
    if (!ctx.workspace.registry.command(SaveVersion.id))
      return { state: "ready" as const, version: "none" as const };
    try {
      await ctx.command(SaveVersion)({ uri });
      return { state: "ready" as const, version: "kept" as const };
    } catch {
      return { state: "ready" as const, version: "failed" as const };
    }
  }),
];
