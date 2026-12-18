// PROTOTYPE: the fragment instance: one per (app runtime, fragment), hosting the fragment's
// `server` methods. Their context: `kv` (its own storage), `storage` (the SQLite it lives in, for
// tables of the fragment's own), `appRuntime` (who called), `files(spec)`
// (a FilesApi from the host's backends, files-backends.ts; opened once per spec while the
// instance is awake; a failed open is retried on the next call, a refused grant may come later).
// `alarm` (the instance's one alarm, `ctx.alarm`) is the host's timer: when it comes, the host calls
// the cell's `alarm()`, which runs the fragment's server method `alarm` for the app runtime that
// last called it (statewalker-root#785). The host's bindings (`bindings`: a Worker Loader) reach
// the server methods of the fragments that declare them (core.kernel `bindingsOf`,
// statewalker-platform#413). `purge` deletes everything it stores: its app runtime's removal
// window has closed.

import {
  ALARM,
  bindingsOf,
  type Catalog,
  type Envelope,
  type FilesSpec,
  type HostBindings,
  type Kv,
  type ResourceAccess,
  type ServerContext,
} from "@statewalker/core.kernel";
import type { DoSqlStorage } from "@statewalker/db-sqlite-do";
import type { FilesApi } from "@statewalker/webrun-files";
import type { Env } from "./env.js";
import { openFiles, watchFiles } from "./files-backends.js";
import { sqlKv } from "./kv.js";
import { dropTables } from "./purge.js";
import type { AlarmPort } from "./runtime-cell.js";

/** Who the instance serves, kept for its alarm: the app runtime and fragment of its last call. */
const SELF = "_self";

export class FragmentCell {
  kv: Kv;
  readonly wakes: number;
  #storage: DoSqlStorage;
  #catalog: Catalog;
  #files = new Map<string, Promise<FilesApi>>();
  #runtimes: Env["RUNTIME"] | undefined;
  #alarms: AlarmPort | undefined;
  #bindings: HostBindings;

  /** `runtimes`: the app runtimes' namespace, for the batched `access/check` (none: a check for
   * the runtime's own work allows everything, and one for a caller answers no access, #428). `alarms`: the host's timer for this instance (none:
   * `ctx.alarm` does nothing). `bindings`: the host's bindings, given to the fragments that
   * declare them (none: every declared binding is undefined). */
  constructor(
    storage: DoSqlStorage,
    catalog: Catalog,
    runtimes?: Env["RUNTIME"],
    alarms?: AlarmPort,
    bindings: HostBindings = {},
  ) {
    this.#storage = storage;
    this.#catalog = catalog;
    this.#runtimes = runtimes;
    this.#alarms = alarms;
    this.#bindings = bindings;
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
    const fragment = this.#catalog.fragments.get(fragmentId);
    const fn = fragment?.server?.[method];
    if (typeof fn !== "function")
      throw new Error(`"${fragmentId}" has no server method "${method}"`);
    const self = this.kv.get<{ appRuntime: string; fragmentId: string }>(SELF);
    if (self?.appRuntime !== appRuntime || self.fragmentId !== fragmentId)
      this.kv.put(SELF, { appRuntime, fragmentId });
    const runtimes = this.#runtimes;
    const alarms = this.#alarms;
    const ctx: ServerContext = {
      ...bindingsOf(fragment, this.#bindings, appRuntime),
      kv: this.kv,
      storage: this.#storage,
      appRuntime,
      envelope: { ...envelope, appRuntime },
      access: {
        // for a caller, the runtime decides; with no runtime to ask, nothing is readable: never
        // every URI granted (#428). The runtime's own work (no principal) may read everything.
        check: async (uris) =>
          !envelope.principal
            ? Object.fromEntries(uris.map((u) => [u, "admin" as const]))
            : runtimes
              ? ((await runtimes
                  .getByName(appRuntime)
                  .call("accessCheck", [envelope, [...uris]])) as Record<string, ResourceAccess>)
              : Object.fromEntries(uris.map((u) => [u, "hidden" as const])),
      },
      files: (spec) => this.#open(spec),
      // to the app runtime that called, as its internal `instanceEvent`; lost when it is gone
      emit: (event) => {
        void runtimes
          ?.getByName(appRuntime)
          .call("instanceEvent", [fragmentId, event])
          .catch((e) => console.error(`${fragmentId}: an event to ${appRuntime} failed:`, e));
      },
      watch: async (spec, onChange) => watchFiles(spec, await this.#open(spec), onChange),
      alarm: {
        set: (at) => alarms?.set(at),
        delete: () => alarms?.delete(),
      },
    };
    return fn(ctx, ...args);
  }

  /** The host's alarm came: runs the fragment's server method `alarm` for the app runtime of the
   * instance's last call, as the runtime's own work. Nothing when it was never called or the
   * fragment has no such method. */
  async alarm() {
    const self = this.kv.get<{ appRuntime: string; fragmentId: string }>(SELF);
    if (!self) return;
    const server = this.#catalog.fragments.get(self.fragmentId)?.server;
    if (typeof server?.[ALARM] !== "function") return;
    await this.invoke(self.appRuntime, self.fragmentId, ALARM, []);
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
