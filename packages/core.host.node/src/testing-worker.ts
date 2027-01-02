// `@statewalker/core.host.node/testing` where there is no Node (statewalker/statewalker-platform#829):
// the same tests' API in any Worker, a browser tab's included. The host is the same one, CellB in this
// process (cell-host.ts), over SQLite as WebAssembly, in memory. It reads no disk: what holds the
// tests gives SQLite's compiled module (`useSqlite`) and a fragment package's modules
// (`packageOf`), which a bundler knows (org.statewalker.build-tests).

import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { type OpenCellSql, type SyncSqlDriver, wasmMemoryOpener } from "@statewalker/cellb";
import {
  type TestApplicationOptions,
  testApplicationOn,
  type UpgradeOptions,
  upgradeKeepsOn,
} from "@statewalker/core.host/testing";
import { type AnyFragment, type Catalog, withServer } from "@statewalker/core.sdk";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { cellHost } from "./cell-host.js";

export type { TestApplicationOptions, UpgradeOptions } from "@statewalker/core.host/testing";

/** What the tests run on: the in-process host, as on Node. */
export const testHost = "node" as "node" | "workerd" | "archive";

let sqlite: Promise<OpenCellSql> | undefined;

/** SQLite's own WebAssembly file, compiled: a Worker compiles none from its bytes. */
export function useSqlite(module: WebAssembly.Module): void {
  // none of its storages in a browser's files, which it would report as missing here
  Object.assign(globalThis, {
    sqlite3ApiConfig: {
      disable: { vfs: { kvvfs: true, opfs: true, "opfs-vfs": true, "opfs-wl": true } },
    },
  });
  const init = sqlite3InitModule as unknown as (options: object) => Promise<unknown>;
  sqlite = init({
    print() {},
    printErr() {},
    instantiateWasm(imports: WebAssembly.Imports, done: (...made: unknown[]) => void) {
      WebAssembly.instantiate(module, imports).then((instance) => done(instance, module));
      return {};
    },
  }).then((ready) => wasmMemoryOpener(ready as Parameters<typeof wasmMemoryOpener>[0]));
  sqlite.catch(() => {}); // seen by the test that starts a host
}

/** The databases of each `data`, by cell key: a host started again over it finds them. */
const kept = new Map<string, Map<string, SyncSqlDriver>>();

/** `open`, whose databases stay when a host closes them. */
function keeping(open: OpenCellSql, data: string): OpenCellSql {
  const drivers = kept.get(data) ?? new Map<string, SyncSqlDriver>();
  kept.set(data, drivers);
  return ((cellKey: string) => {
    let driver = drivers.get(cellKey);
    if (!driver) {
      const opened = open(cellKey);
      // as a real close: what was not committed is gone, else the next host starts inside it
      opened.close = () => {
        try {
          opened.exec("ROLLBACK", []);
        } catch {
          // nothing was open
        }
      };
      drivers.set(cellKey, opened);
      driver = opened;
    }
    return driver;
  }) as OpenCellSql;
}

interface Options extends Omit<Parameters<typeof cellHost>[1], "openSql" | "shipped"> {
  data?: string;
  shipped?: string;
}

/** What each `data` keeps that is no object's (the big files). */
const keptFiles = new Map<string, MemFilesApi>();
const filesOf = (data: string) => {
  const files = keptFiles.get(data) ?? new MemFilesApi();
  keptFiles.set(data, files);
  return files;
};

const hostWith =
  (open: OpenCellSql) =>
  (catalog: Catalog, { data, shipped, ...options }: Options) => {
    if (shipped) throw new Error("Shipped files are read from a folder, which only Node has");
    return cellHost(catalog, {
      ...options,
      openSql: data ? keeping(open, data) : open,
      ...(data ? { files: filesOf(data) } : {}),
    });
  };

async function started() {
  if (!sqlite) throw new Error("testApplication: `useSqlite` was not called");
  return hostWith(await sqlite);
}

type Entry = string | { source?: string; import?: string; default?: string };

/** The modules of a fragment's package, as what bundled them has them. */
export interface PackageModules {
  /** Its `package.json`. */
  pkg: { version?: string; exports?: Record<string, Entry> };
  /** Imports its entry (`.`, `./server`), undefined where it has none. */
  load(entry: string): Promise<Record<string, unknown>> | undefined;
}

/** `fragmentPackage` for the one package whose modules these are. */
export const packageOf =
  ({ pkg, load }: PackageModules) =>
  async (dir: URL): Promise<AnyFragment> => {
    const runtime = (await load("."))?.default as AnyFragment | undefined;
    if (!runtime) throw new Error(`fragmentPackage: ${dir.href} has no default export at "."`);
    const server = (await load("./server"))?.server as AnyFragment["server"];
    return withServer(runtime, server, { version: pkg.version });
  };

/** An app runtime of a minimal application of `fragments` (core.host's test-application.ts). */
export const testApplication = async (
  fragments: AnyFragment[],
  options: TestApplicationOptions = {},
) => testApplicationOn(await started(), fragments, options);

/** The upgrade test (core.host's test-upgrade.ts), over databases kept in memory meanwhile. */
export const upgradeKeeps = async (
  fragments: AnyFragment[],
  options: UpgradeOptions,
): Promise<void> => {
  const data = crypto.randomUUID();
  try {
    await upgradeKeepsOn(await started(), data, fragments, options);
  } finally {
    kept.delete(data);
    keptFiles.delete(data);
  }
};
