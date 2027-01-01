// The platform that a fragment's tests run on (statewalker/statewalker-platform#829): the modules they
// import, the test application that needs no Node, and its SQLite. The application ships them for this
// fragment (scripts/build-platform.mjs), as they are too large for its code; without them, a project's
// `@statewalker/*` imports are packages like any other.

import type { ShippedFiles } from "@statewalker/core.sdk";

/** What a fragment's test files import on Node, and what they get here. */
export const TESTING = "@statewalker/core.host.node/testing";
export const TESTING_WORKER = "@statewalker/core.host.node/testing-worker";
/** SQLite's module beside a test's. */
export const SQLITE = "sqlite3.wasm";

type Module = string | { js: string };

export interface Platform {
  /** Whether the platform has the module `specifier`. */
  has(specifier: string): boolean;
  /** The modules that those of `specifiers` need, themselves included. */
  modulesFor(specifiers: Iterable<string>): Record<string, Module>;
  sqlite: Uint8Array;
}

async function read(shipped: ShippedFiles): Promise<Platform | undefined> {
  const [text, sqlite] = await Promise.all([shipped.read("modules.json"), shipped.read(SQLITE)]);
  if (!text || !sqlite) return undefined;
  const { modules, imports } = JSON.parse(new TextDecoder().decode(text)) as {
    modules: Record<string, Module>;
    imports: Record<string, string[]>;
  };
  // a module's file and the chunks end in `.js`; a specifier does not
  const has = (specifier: string) =>
    !specifier.endsWith(".js") && Object.hasOwn(modules, specifier);
  return {
    has,
    sqlite,
    modulesFor(specifiers) {
      const out: Record<string, Module> = {};
      const todo = [...specifiers];
      for (let name = todo.pop(); name !== undefined; name = todo.pop()) {
        const module = modules[name];
        if (module === undefined || out[name] !== undefined) continue;
        out[name] = module;
        todo.push(...(imports[name] ?? []));
      }
      return out;
    },
  };
}

const known = new WeakMap<ShippedFiles, Promise<Platform | undefined>>();

/** The platform among the fragment's shipped files, read once; undefined when it is not there. */
export function platformIn(shipped: ShippedFiles | undefined): Promise<Platform | undefined> {
  if (!shipped) return Promise.resolve(undefined);
  let platform = known.get(shipped);
  if (!platform) {
    platform = read(shipped);
    platform.catch(() => known.delete(shipped));
    known.set(shipped, platform);
  }
  return platform;
}
