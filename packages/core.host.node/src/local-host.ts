// The cells in one Node process on CellB (cell-host.ts), their storage by node:sqlite: in memory by
// default or in a data directory (`data`), so a host started again over it has every object and its
// alarm.

import { mkdirSync } from "node:fs";
import type { CellRuntime } from "@statewalker/cellb";
import { nodeSqliteOpener } from "@statewalker/cellb/node";
import { arrivals, type MovingHost } from "@statewalker/core.host/moving";
import type { Catalog, HostBindings } from "@statewalker/core.sdk";
import { registerHostRoom } from "@statewalker/core.sdk/files";
import { NodeFilesApi } from "@statewalker/webrun-files-node";
import { roomIn } from "./backends.js";
import { type CellHost, cellHost } from "./cell-host.js";
import { cellMoving, moveLog } from "./moving.js";
import { shippedIn } from "./shipped.js";

export type { Kind } from "./cell-host.js";

export function localHost(
  catalog: Catalog,
  {
    data,
    shipped,
    arrive,
    env,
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
    /** How long an application a browser takes waits for its last step (`arrivals`). */
    arrive?: { claimMs?: number };
  } = {},
): CellHost & { moving(): Promise<Required<MovingHost>> } {
  if (data) {
    mkdirSync(data, { recursive: true });
    registerHostRoom(() => roomIn(data));
  }
  /** What answers moves (core.host moving.ts), once those a stop left half way are put right. */
  let arriving: Promise<ReturnType<typeof arrivals>> | undefined;
  const arrived = () => {
    arriving ??= moving().then(async (its) => {
      const ends = arrivals(its, moveLog(data), { ...arrive, sites: host.env });
      await ends.recover();
      return ends;
    });
    return arriving;
  };
  const host = cellHost(catalog, {
    ...options,
    env: { AUTH_ARRIVALS: "1", ...env },
    openSql: nodeSqliteOpener(data),
    ...(data ? { files: new NodeFilesApi({ rootDir: `${data}/files` }) } : {}),
    ...(shipped ? { shipped: shippedIn(shipped) } : {}),
    before: async (request) => (await arrived()).answer(request),
  });
  const moving = async () => cellMoving((await host.cells()) as CellRuntime, host.worker);
  // its `env` is a getter: added to, not copied
  return Object.assign(host, {
    /** What moves an application from here to another host (core.host/moving `departures`). */
    moving,
  });
}
