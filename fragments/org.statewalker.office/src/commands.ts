// The cells of a workbook read by their names, for whoever changes them. And what the runtime does
// for a document or a presentation edited in the page: says who may edit it, and before
// each save checks that the file is still the one edited and has a version of it kept.

import { Access, command, fail, fromBase64, isFail, type Resource } from "@statewalker/core.sdk";
import { SaveVersion } from "@statewalker/fragment.doc-versions/api";
import { FileContent, ReadFile, type RunsCommand, StatFile } from "@statewalker/system.files/api";
import { unreadableReason } from "@statewalker/system.files/content";
import { CanEdit, PrepareSave, ReadCells } from "./api.js";
import { csvCells } from "./csv/edit.js";
import { excelCells } from "./excel/edit.js";
import { MAX_FILE } from "./parts.js";
import { revisionOf } from "./revision.js";
import { type NamedCells, namedTable } from "./table.js";

/** The formats the engines write: not the old binary ones, nor OpenDocument. */
const EDITABLE = /\.(docx|docm|dotx|dotm|pptx|pptm|ppsx|potx)$/i;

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
  command(ReadCells, async (ctx, { uri, sheet, range }) => {
    const [kind] = /(?<=\.)(xlsx|xlsm|xltx|xltm|csv|tsv)$/i.exec(uri) ?? [];
    if (!kind) return fail(ReadCells, "not-a-table", { uri });
    // as whoever asks may read it
    const stats = await ctx.runtime.run(StatFile, { uri });
    if (!stats.exists || stats.kind !== "file") return fail(ReadCells, "not-a-table", { uri });
    if ((stats.size ?? 0) > MAX_FILE)
      return fail(ReadCells, "unreadable", { uri, reason: "too-large" });
    const { base64 = "" } = await ctx.runtime.run(ReadFile, { uri, encoding: "base64" });
    const bytes = fromBase64(base64);
    try {
      const read: { sheets: string[]; sheet?: string; cells?: NamedCells } = /^x/i.test(kind)
        ? excelCells(bytes, sheet)
        : { sheets: [], cells: csvCells(uri, bytes) };
      if (!read.cells)
        return fail(ReadCells, "no-sheet", {
          ...{ uri, sheet: sheet ?? "", sheets: read.sheets.join(", ") },
        });
      const table = namedTable(read.cells, range);
      if (!table) return fail(ReadCells, "no-range", { range: range ?? "" });
      return {
        sheets: read.sheets,
        ...(read.sheet === undefined ? {} : { sheet: read.sheet }),
        ...table,
      };
    } catch (e) {
      const reason = unreadableReason(e);
      if (!reason) throw e;
      return fail(ReadCells, "unreadable", { uri, reason });
    }
  }),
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
