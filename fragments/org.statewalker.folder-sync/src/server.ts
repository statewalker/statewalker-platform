// The fragment's server part: which folders are paired, what is known of each pair (the files its
// synchronization keeps, in this instance's own storage), and the instance's alarm, which has the
// runtime half work: after a change, while files are left, and when a look is due. The alarm
// outlives the runtime's sleep and the host's restart.

import { defineServer, type ServerOf } from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import type { FilesApi } from "@statewalker/webrun-files";
import {
  type FilesRpc,
  type FilesRpcServer,
  newFilesRpcServer,
} from "@statewalker/webrun-files-rpc";
import type { Looked, Pair, PairStoreApi } from "./api.js";

const STORAGE = { backend: "sqlite", root: "pairs" } as const;
/** When the runtime half could not work (it was stopped), it is asked again after so long (ms),
 * twice as long each time, to a day: the fragment may have been removed. Started again, it asks for
 * the alarm itself. */
const AGAIN = 60_000;
const DAY = 24 * 60 * AGAIN;
/** An alarm this late was lost. */
const LATE = 60_000;

const Side = s.object({ mount: s.string(), path: s.string() });
const state = {
  pairs: s.map(s.object({ id: s.string(), a: Side, b: Side })),
  looked: s.map(
    s.object({ at: s.number(), error: s.optional(s.string()), told: s.optional(s.string()) }),
  ),
  /** When the alarm comes; 0: it is not set. */
  wake: s.number({ default: 0 }),
  /** How many times in a row the runtime half could not work. */
  unanswered: s.number({ default: 0 }),
};

const servers = new WeakMap<FilesApi, FilesRpcServer>();

const methods = {
  list: ({ state }) =>
    state
      .map("pairs")
      .list()
      .map(([id, pair]) => {
        const looked = state.map("looked").get(id);
        return { pair, ...(looked && { looked }) };
      }),
  add: ({ state }, pair: Pair): null => {
    state.map("pairs").put(pair.id, pair);
    return null;
  },
  remove: async ({ state, files }, id: string): Promise<null> => {
    state.map("pairs").delete(id);
    state.map("looked").delete(id);
    await (await files(STORAGE)).remove(`/${id}`);
    return null;
  },
  looked: ({ state }, id: string, looked: Looked): null => {
    // (not of a pair that went meanwhile)
    if (state.map("pairs").get(id)) state.map("looked").put(id, looked);
    return null;
  },
  wake: ({ state, alarm }, wait: number): null => {
    const [now, set] = [Date.now(), state.get("wake")];
    const at = now + Math.max(0, wait);
    if (set > now - LATE && set <= at) return null;
    state.put("wake", at);
    alarm.set(at);
    return null;
  },
  rpc: async ({ files }, method: string, args: unknown[]): Promise<unknown> => {
    const fs = await files(STORAGE);
    let rpc = servers.get(fs);
    if (!rpc) {
      rpc = newFilesRpcServer({ fs });
      servers.set(fs, rpc);
    }
    return (rpc[method as keyof FilesRpc] as (...a: unknown[]) => Promise<unknown>)(...args);
  },
  alarm: async ({ state, alarm, ask, appRuntime }): Promise<void> => {
    state.put("wake", 0);
    let wait: number | null;
    try {
      wait = (await ask("work", [appRuntime])) as number | null;
      if (state.get("unanswered")) state.put("unanswered", 0);
    } catch (e) {
      console.error("org.statewalker.folder-sync: the folders were not synchronized:", e);
      const times = state.get("unanswered");
      state.put("unanswered", times + 1);
      wait = Math.min(DAY, AGAIN * 2 ** Math.min(times, 20));
    }
    // what was asked for meanwhile, if it is sooner
    const times = [...(wait === null ? [] : [Date.now() + wait]), state.get("wake")].filter(
      Boolean,
    );
    if (!times.length) return;
    const at = Math.min(...times);
    state.put("wake", at);
    alarm.set(at);
  },
} satisfies ServerOf<PairStoreApi, typeof state>;

export const server = defineServer(methods, { state });
