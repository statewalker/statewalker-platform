// What there is to ask: the databases of the projects with their tables, and the data files beside
// them, as whoever asks may read them.

import { childUri, command, within } from "@statewalker/core.sdk";
import { ReadFile } from "@statewalker/system.files/api";
import { projectPaths } from "@statewalker/system.files/project-paths";
import { ListDatabases, MAX_DATABASES, MAX_LISTED } from "./api.js";
import { isDatabase, isDataFile } from "./engine/kinds.js";
import { parsed, pathOf, uriOf } from "./sources.js";

export const listDatabases = command(ListDatabases, async (ctx, { under }) => {
  const projects = await projectPaths(ctx);
  const folder = under && pathOf(under).replace(/\/+$/, "");
  const uris = projects
    .flatMap(({ uri, paths }) =>
      paths.filter((p) => isDatabase(p) || isDataFile(p)).map((path) => childUri(uri, path)),
    )
    .filter((uri) => !folder || within(pathOf(uri), folder))
    .sort((a, b) => a.localeCompare(b));
  const all = uris.filter(isDatabase);
  const databases = await Promise.all(
    all.slice(0, MAX_DATABASES).map(async (uri) => {
      const { text = "" } = await ctx.runtime.run(ReadFile, { uri }).catch(() => ({ text: "" }));
      const found = parsed(text);
      if (typeof found === "string") return { uri, tables: [], problem: found };
      const tables = Object.entries(found).map(([name, { file, tab }]) => ({
        name,
        file: uriOf(file),
        ...(tab !== undefined && { tab }),
      }));
      return { uri, tables };
    }),
  );
  const held = new Set(databases.flatMap(({ tables }) => tables.map((t) => pathOf(t.file))));
  const files = uris.filter((uri) => !isDatabase(uri) && !held.has(pathOf(uri)));
  return {
    databases,
    files: files.slice(0, MAX_LISTED),
    more:
      all.length > MAX_DATABASES ||
      files.length > MAX_LISTED ||
      projects.some((p) => p.truncated && (!folder || overlaps(pathOf(p.uri), folder))),
  };
});

const overlaps = (a: string, b: string) => within(a, b) || within(b, a);
