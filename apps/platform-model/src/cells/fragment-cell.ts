// PROTOTYPE: the fragment instance: one per (app runtime, fragment), hosting the fragment's
// `server` methods. Their context: `kv` (its own storage), `appRuntime` (who called), `files(spec)`
// (a FilesApi from the host's backends, storage/files-backends.ts; opened once per spec while the
// instance is awake; a failed open is retried on the next call, a refused grant may come later).

import type { DoSqlStorage } from "@statewalker/db-sqlite-do";
import type { FilesApi } from "@statewalker/webrun-files";
import type { Catalog } from "../model/catalog.ts";
import type { ServerContext } from "../model/fragment.ts";
import { type FilesSpec, openFiles } from "../storage/files-backends.ts";
import { type Kv, sqlKv } from "../storage/kv.ts";
import "../storage/s3/backend.ts"; // the "s3" backend: every host

export class FragmentCell {
  readonly kv: Kv;
  readonly wakes: number;
  #storage: DoSqlStorage;
  #catalog: Catalog;
  #files = new Map<string, Promise<FilesApi>>();

  constructor(storage: DoSqlStorage, catalog: Catalog) {
    this.#storage = storage;
    this.#catalog = catalog;
    this.kv = sqlKv(storage.sql);
    this.wakes = (this.kv.get<number>("_wakes") ?? 0) + 1;
    this.kv.put("_wakes", this.wakes);
  }

  async invoke(appRuntime: string, fragmentId: string, method: string, args: unknown[]) {
    const fn = this.#catalog.fragments.get(fragmentId)?.server?.[method];
    if (typeof fn !== "function")
      throw new Error(`"${fragmentId}" has no server method "${method}"`);
    const ctx: ServerContext = { kv: this.kv, appRuntime, files: (spec) => this.#open(spec) };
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
