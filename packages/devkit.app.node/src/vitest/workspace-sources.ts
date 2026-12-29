// The workspace's own packages from their sources, whatever their `dist/` holds: nothing has to be
// built before a test, and a test in watch mode reruns when a source it imports changes, whichever
// package holds it. Only a package outside `node_modules` (linked from the workspace): a published
// one may name TypeScript under the same `source` export, which is not ours to run.

import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Vite } from "vitest/node";

type Exports = Record<string, { source?: string } | string | undefined>;

const BARE = /^(@[a-z0-9-~][\w.-]*\/[\w.-]+|[a-z0-9-~][\w.-]*)(\/.*)?$/;

/** The sources of the package in `folder`: subpath -> file. */
function sourcesIn(folder: string): Map<string, string> {
  const pkg = JSON.parse(readFileSync(join(folder, "package.json"), "utf8")) as {
    exports?: Exports;
  };
  const sources = new Map<string, string>();
  for (const [subpath, entry] of Object.entries(pkg.exports ?? {}))
    if (typeof entry === "object" && entry.source) sources.set(subpath, join(folder, entry.source));
  return sources;
}

/** The folder of the package `name` as `importer` finds it. */
function folderOf(name: string, importer: string): string | undefined {
  for (let dir = dirname(importer); ; dir = dirname(dir)) {
    const folder = join(dir, "node_modules", name);
    if (existsSync(folder)) return realpathSync(folder);
    if (dirname(dir) === dir) return undefined;
  }
}

export function workspaceSources(): Vite.Plugin {
  /** The sources of each linked package, by its folder: subpath -> file. */
  const packages = new Map<string, Map<string, string>>();
  const sourcesOf = (folder: string) => {
    let sources = packages.get(folder);
    if (!sources) {
      sources = sourcesIn(folder);
      packages.set(folder, sources);
    }
    return sources;
  };
  return {
    name: "statewalker:workspace-sources",
    enforce: "pre",
    resolveId(source, importer) {
      const [, name, subpath = ""] = BARE.exec(source) ?? [];
      if (!name || !importer) return null;
      const folder = folderOf(name, importer.split("?")[0] as string);
      if (!folder || folder.includes("/node_modules/")) return null;
      return sourcesOf(folder).get(`.${subpath}`) ?? null;
    },
  };
}

/**
 * `fragmentPackage(dir)` imports the fragment's halves by an address it computes, which Vite cannot
 * see: an edit of the fragment would rerun no test. A test file that calls it gets an import of each
 * half that Vite sees and nothing runs.
 */
export function watchedFragment(root: string): Vite.Plugin {
  return {
    name: "statewalker:watched-fragment",
    enforce: "pre",
    transform(code, id) {
      if (!id.startsWith(root) || !/\bfragmentPackage\(/.test(code)) return null;
      const sources = sourcesIn(root);
      const halves = [sources.get("."), sources.get("./server")].filter((file) => file);
      const imports = halves.map((file) => `import(${JSON.stringify(file)})`).join(", ");
      return { code: `${code}\nvoid (() => [${imports}]);\n`, map: null };
    },
  };
}
