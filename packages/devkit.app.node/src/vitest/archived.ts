// The fragment under test as it is published: built alone into its archive (archive.ts), which the
// `archive` project's tests run instead of its sources. Its runtime half takes the place of
// `src/index.ts` wherever a test imports it, its server part that of `src/server.ts`, and the tests'
// Worker installs the server part from the host's store (workerd/main.ts).

import { join } from "node:path";
import { FACET_SPECIFIER } from "@statewalker/core.host.workerd";
import type { Vite } from "vitest/node";
import {
  archiveOf,
  buildFragmentArchive,
  buildSharedModules,
  hostImportsOf,
  readArchive,
} from "../archive.js";

const MODULE = "virtual:statewalker/archive";

async function build(root: string) {
  const { dir } = await buildFragmentArchive(root, {
    shared: [
      "@statewalker/core.sdk",
      ...(await hostImportsOf(root)),
      // what a server part may import beside them: every host's release provides it
      "@statewalker/core.sdk/access",
      "@statewalker/core.sdk/schema",
    ],
  });
  const archive = readArchive(dir);
  const { runtime, server } = archiveOf(archive.manifest).halves;
  // what its server part's Worker is given: the platform's modules, one copy of each
  const own = join(import.meta.dirname, "..", "..");
  const shared = await buildSharedModules(
    [FACET_SPECIFIER, ...(server ? [...server.imports, ...(server.optional ?? [])] : [])].filter(
      (s) => s.startsWith("@statewalker/"),
    ),
    { from: (s) => (s === FACET_SPECIFIER ? own : root) },
  );
  return {
    archive,
    shared: { modules: shared.modules, imports: shared.imports, hash: shared.hash },
    /** Each source entry's built module. */
    entries: new Map([
      [join(root, "src", "index.ts"), join(dir, runtime.file)],
      ...(server && server.file !== runtime.file
        ? [[join(root, "src", "server.ts"), join(dir, server.file)] as [string, string]]
        : []),
    ]),
  };
}

/** Gives the tests' Worker the archive of the fragment in `root`, built when first asked for;
 * without `archived`, says that there is none. */
export function archivedFragment(root: string, archived: boolean): Vite.Plugin {
  let built: ReturnType<typeof build> | undefined;
  const once = () => {
    // told here: a failed import of the tests' Worker says only that the module is not found
    built ??= build(root).catch((e: unknown) => {
      console.error(`The archive of ${root} does not build:`, e);
      throw e;
    });
    return built;
  };
  return {
    name: "statewalker:archived-fragment",
    enforce: "pre",
    async resolveId(source, importer) {
      if (source === MODULE) return `\0${MODULE}`;
      if (!archived || !/(^|\/)src\/(index|server)\.[jt]s$/.test(source)) return null;
      const resolved = await this.resolve(source, importer, { skipSelf: true });
      return (resolved && (await once()).entries.get(resolved.id)) ?? null;
    },
    async load(id) {
      if (id !== `\0${MODULE}`) return null;
      if (!archived) return "export const ARCHIVED = undefined;";
      const { archive, shared } = await once();
      return `export const ARCHIVED = ${JSON.stringify({ archive, shared })};`;
    },
  };
}
