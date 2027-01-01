// What there is to ask: the databases of the projects with their tables, and the data files beside
// them, those that scripts make too, as whoever asks may read them.

import { childUri, command, within } from "@statewalker/core.sdk";
import { ReadFile } from "@statewalker/system.files/api";
import { projectPaths } from "@statewalker/system.files/project-paths";
import { ListDatabases, MAX_DATABASES, MAX_LISTED } from "./api.js";
import { isDatabase, isDataFile, madeName, nameIn } from "./engine/kinds.js";
import { mayHave, parsed, pathOf, sourceOf, uriOf } from "./sources.js";

export const listDatabases = command(ListDatabases, async (ctx, { under }) => {
  const projects = await projectPaths(ctx);
  const folder = under && pathOf(under).replace(/\/+$/, "");
  const found = projects.flatMap(({ uri: project, paths }) => {
    const there = new Set(paths);
    return paths.flatMap((path) => {
      // a script stands for the data it makes, unless that is a file already
      const made = madeName(path);
      const is = made ? !there.has(made) : isDatabase(path) || isDataFile(path);
      const uri = childUri(project, path);
      return is && (!folder || within(pathOf(uri), folder)) ? [{ uri, made: !!made }] : [];
    });
  });
  const known = await Promise.all(
    found.map(async ({ uri, made }) => {
      if (made && !mayHave(ctx, await sourceOf(ctx, { uri, name: nameIn(uri) }))) return [];
      return [uri];
    }),
  );
  const uris = known.flat().sort((a, b) => a.localeCompare(b));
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
