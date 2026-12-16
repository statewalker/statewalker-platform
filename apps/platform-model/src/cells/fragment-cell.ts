// PROTOTYPE: the fragment instance: one per (app runtime, fragment), hosting the fragment's
// `server` methods. Their context: `kv` (its own storage), `appRuntime` (who called), `files(spec)`
// (a FilesApi from the host's backends, storage/files-backends.ts; opened once per spec while the
// instance is awake; a failed open is retried on the next call, a refused grant may come later).
// `purge` deletes everything it stores: its app runtime's removal window has closed.

import type { Catalog, Envelope, ResourceAccess, ServerContext } from "@statewalker/core.kernel";
import { type FilesSpec, type Kv, openFiles, sqlKv } from "@statewalker/core.runtime-storage";
import type { DoSqlStorage } from "@statewalker/db-sqlite-do";
import type { FilesApi } from "@statewalker/webrun-files";
import { dropTables } from "./purge.ts";
import "../storage/s3/backend.ts"; // the "s3" backend: every host
import type { Env } from "./env.ts";

export class FragmentCell {
  kv: Kv;
  readonly wakes: number;
  #storage: DoSqlStorage;
  #catalog: Catalog;
  #files = new Map<string, Promise<FilesApi>>();
  #runtimes: Env["RUNTIME"] | undefined;

  /** `runtimes`: the app runtimes' namespace, for the batched `access/check` (none: every check
   * answers as the runtime's own work would). */
  constructor(storage: DoSqlStorage, catalog: Catalog, runtimes?: Env["RUNTIME"]) {
    this.#storage = storage;
    this.#catalog = catalog;
    this.#runtimes = runtimes;
    this.kv = sqlKv(storage.sql);
    this.wakes = (this.kv.get<number>("_wakes") ?? 0) + 1;
    this.kv.put("_wakes", this.wakes);
  }

  /** Runs a server method. `envelope`: who the call is for, set by the app runtime on a link only
   * the host routes (statewalker-root#722), trusted as given. */
  async invoke(
    appRuntime: string,
    fragmentId: string,
    method: string,
    args: unknown[],
    envelope: Envelope = { appRuntime },
  ) {
    const fn = this.#catalog.fragments.get(fragmentId)?.server?.[method];
    if (typeof fn !== "function")
      throw new Error(`"${fragmentId}" has no server method "${method}"`);
    const runtimes = this.#runtimes;
    const ctx: ServerContext = {
      kv: this.kv,
      appRuntime,
      envelope: { ...envelope, appRuntime },
      access: {
        check: async (uris) =>
          envelope.principal && runtimes
            ? ((await runtimes
                .getByName(appRuntime)
                .call("accessCheck", [envelope, [...uris]])) as Record<string, ResourceAccess>)
            : Object.fromEntries(uris.map((u) => [u, "admin" as const])),
      },
      files: (spec) => this.#open(spec),
    };
    return fn(ctx, ...args);
  }

  #open(spec: FilesSpec): Promise<FilesApi> {
    const key = JSON.stringify(spec);
    let opened = this.#files.get(key);
    if (!opened) {
      opened = openFiles(spec, { storage: this.#storage });
      opened.catch(() => this.#files.delete(key));
      this.#files.set(key, opened);
    }
    return opened;
  }

  /** Deletes everything this instance stores: its kv and every storage it holds (its app
   * runtime's removal window closed, statewalker-root#741). It reads as never used after. */
  purge() {
    this.#files.clear();
    dropTables(this.#storage);
    this.kv = sqlKv(this.#storage.sql);
  }

  stats() {
    return { wakes: this.wakes, keys: this.kv.list().map(([k]) => k) };
  }

  /** Everything in its kv and the tables beside it (the `sqlite` storages' files), as the host's
   * disk holds them (debug: the checks that no secret is kept). */
  dump() {
    const { sql } = this.#storage;
    const tables = sql
      .exec("SELECT name FROM sqlite_master WHERE type = 'table'")
      .toArray()
      .map((r) => String(r.name));
    return Object.fromEntries(
      tables.map((t) => [
        t,
        sql
          .exec(`SELECT * FROM "${t}"`)
          .toArray()
          .map((row) =>
            Object.values(row).map((v) => (v instanceof Uint8Array ? `<${v.length} bytes>` : v)),
          ),
      ]),
    );
  }
}
