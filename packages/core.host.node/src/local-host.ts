// The cells in one Node process on CellB (cell-host.ts), their storage by node:sqlite: in memory by
// default or in a data directory (`data`), so a host started again over it has every object and its
// alarm.

import { mkdirSync } from "node:fs";
import { nodeSqliteOpener } from "@statewalker/cellb/node";
import type { Catalog, HostBindings } from "@statewalker/core.sdk";
import { type CellHost, cellHost } from "./cell-host.js";
import { shippedIn } from "./shipped.js";

export type { Kind } from "./cell-host.js";

export function localHost(
  catalog: Catalog,
  {
    data,
    shipped,
    ...options
  }: {
    debug?: boolean;
    /** Where every object's storage is kept: a directory (one SQLite file per object, and CellB's
     * alarm index), so a host started again over it has every profile, mount, runtime and
     * fragment instance, and fires their alarms; by default in memory. */
    data?: string;
    /** More of the Worker's variables (RUNTIME_REMOVAL_DAYS). */
    env?: Record<string, string>;
    /** The host's bindings, given to the fragments that declare them (statewalker-platform#413):
     * none by default, as the in-process host has no Worker Loader of its own. */
    bindings?: HostBindings;
    /** The folder of the application's shipped files (core.sdk shipped.ts). */
    shipped?: string;
  } = {},
): CellHost {
  if (data) mkdirSync(data, { recursive: true });
  return cellHost(catalog, {
    ...options,
    openSql: nodeSqliteOpener(data),
    ...(shipped ? { shipped: shippedIn(shipped) } : {}),
  });
}
