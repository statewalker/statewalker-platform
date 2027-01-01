// The rows of the file a chart names, read as whoever asks for it.

import { type Ctx, fail } from "@statewalker/core.sdk";
import { addressOf, hrefTo, pathOf } from "@statewalker/system.files/addresses";
import { ReadFile, StatFile } from "@statewalker/system.files/api";
import { projectPaths } from "@statewalker/system.files/project-paths";
import { DrawChart, MAX_BYTES, MAX_COLUMNS, MAX_DRAWN, MAX_ROWS } from "./api.js";
import { type Row, rowsOf } from "./rows.js";

/** What a chart takes at the most, as `too-large` says it. */
export const LARGE = {
  rows: MAX_ROWS,
  columns: MAX_COLUMNS,
  bytes: MAX_BYTES,
  drawn: MAX_DRAWN,
};

const ROOT = /^resource:\/\/[^/]+/;
const rootOf = (uri: string) => ROOT.exec(uri)?.[0];

/** The path of `uri` in its storage, as it is read. */
export function pathIn(uri: string): string {
  const own = uri.slice((rootOf(uri) ?? "").length + 1);
  try {
    return decodeURIComponent(own);
  } catch {
    return own; // a name with a bare "%"
  }
}

/** The address of `file` as a text in `page` names it; undefined when it is no file of a project. */
function fileFrom(file: string, page = file): string | undefined {
  const root = rootOf(file) ?? rootOf(page);
  if (!root) return;
  const path = pathOf(file, pathIn(page), root);
  return path && `${root}/${addressOf(path)}`;
}

/** How a text in `page` names `file`: from its folder in one storage, else whole. */
export const namedFrom = (file: string, page: string) =>
  rootOf(file) === rootOf(page) ? hrefTo(pathIn(file), pathIn(page)) : file;

/** The one other file of that name the caller may read, as `page` names it. */
async function meantBy(ctx: Ctx, uri: string, page: string | undefined) {
  const name = pathIn(uri).split("/").at(-1);
  const projects = await projectPaths(ctx);
  const found = new Set(
    projects
      .flatMap((p) => p.paths.map((path) => `${p.uri.replace(/\/$/, "")}/${addressOf(path)}`))
      .filter((other) => pathIn(other).split("/").at(-1) === name),
  );
  const [only] = found;
  return only && found.size === 1 ? (page ? namedFrom(only, page) : only) : undefined;
}

/** The rows of `file`, named in `page`, and which file that is, as it was then. */
export async function rowsAt(ctx: Ctx, file: string, page?: string) {
  const uri = fileFrom(file, page);
  if (!uri) return fail(DrawChart, "bad-address", { file });
  // both read it as the caller
  const at = await ctx.runtime.run(StatFile, { uri });
  if (!at.exists) {
    const storage = (rootOf(uri) ?? "").replace("resource://", "");
    const folder = [storage, ...pathIn(uri).split("/").slice(0, -1)].join("/");
    const meant = await meantBy(ctx, uri, page);
    return meant
      ? fail(DrawChart, "found-elsewhere", { file, folder, meant })
      : fail(DrawChart, "not-found", { file, folder });
  }
  if (at.kind !== "file") return fail(DrawChart, "not-rows", { file });
  if ((at.size ?? 0) > MAX_BYTES) return fail(DrawChart, "too-large", LARGE);
  const { base64 = "" } = await ctx.runtime.run(ReadFile, { uri, encoding: "base64" });
  const read = rowsOf(
    uri,
    Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)),
  );
  if (!read) return fail(DrawChart, "not-rows", { file });
  if (read === "too-large") return fail(DrawChart, read, LARGE);
  const source = { uri, ...(at.mtime === undefined ? {} : { at: at.mtime }) };
  return { rows: read as Row[], source };
}
