// The files fragment's server half (its instance): the project's FilesApi, served as the
// webrun-files-rpc protocol. One protocol call per server call; streams (reads and writes in
// chunks) live in this instance's memory between calls, one RPC server per open FilesApi.
// `export` and `import` carry the files of the mounts this instance stores (the `sqlite`
// storages) in an app runtime's export bundle, as base64 by path (statewalker-root#741).

import {
  defineServer,
  fromBase64,
  type MountDeclaration,
  type ServerOf,
  toBase64,
} from "@statewalker/core.sdk";
import { pagedList, readsAhead } from "@statewalker/core.sdk/files";
import { s } from "@statewalker/core.sdk/schema";
import { type FilesApi, readFile } from "@statewalker/webrun-files";
import {
  type FilesRpc,
  type FilesRpcServer,
  newFilesRpcServer,
} from "@statewalker/webrun-files-rpc";
import type { StorageApi } from "./adapters.js";
import type { FilesSpec } from "./api.js";
import { isPicked, keptGitOf } from "./kept-git.js";
import { scanner } from "./scan.js";

const servers = new WeakMap<FilesApi, FilesRpcServer>();

/** How an open storage is watched in this instance: the host's watcher (the paths it saw since the
 * last poll), or a scanner. */
interface Watched {
  files: FilesApi;
  stop?: () => void;
  seen?: Set<string>;
  scan?: ReturnType<typeof scanner>;
}
/** By instance (its own storage), then by spec: found without opening the storage. */
const watched = new WeakMap<object, Map<string, Watched>>();
function watchedOf(instance: object): Map<string, Watched> {
  const of = watched.get(instance) ?? new Map<string, Watched>();
  watched.set(instance, of);
  return of;
}
function unwatch(instance: object, spec: FilesSpec): void {
  const all = watchedOf(instance);
  const key = JSON.stringify(spec);
  all.get(key)?.stop?.();
  all.delete(key);
}

/** The storage a project keeps in this instance, if it does (as adapters.ts `storageOf`). */
const ownStorage = (project: string | MountDeclaration): FilesSpec | undefined => {
  const p = typeof project === "string" ? { name: project } : project;
  const spec = (p.files as FilesSpec | undefined) ?? { backend: "sqlite", root: p.name };
  // (of a folder of the person's computer, its histories: kept-git.ts)
  if (isPicked(spec)) return keptGitOf(spec);
  return spec.backend === "sqlite" ? spec : undefined;
};
const nameOf = (project: string | MountDeclaration) =>
  typeof project === "string" ? project : project.name;

/** project name -> path -> base64 bytes */
export type FilesExport = Record<string, Record<string, string>>;

/** When the alarm comes for the trash (ms); 0 for never. */
const state = { trash: s.number({ default: 0 }) };
/** The trash is looked at again so long after nobody answered (ms). */
const AGAIN = 60 * 60_000;

const methods = {
  rpc: async ({ files }, spec: FilesSpec, method: keyof FilesRpc, args: unknown[]) => {
    const fs = await files(spec);
    let rpc = servers.get(fs);
    if (!rpc) {
      rpc = { ...readsAhead(newFilesRpcServer({ fs })), list: pagedList(fs) };
      servers.set(fs, rpc);
    }
    return (rpc[method] as (...a: unknown[]) => Promise<unknown>)(...args);
  },
  /** Keeps `spec` watched for outside changes and answers how, with the paths changed since the
   * last poll: those the host's watcher saw, else those a scan finds (the first poll is its
   * baseline). The runtime half polls while the storage is open; a poll after the instance
   * slept starts again. */
  poll: async (ctx, spec: FilesSpec) => {
    const fs = await ctx.files(spec);
    const all = watchedOf(ctx.storage);
    const key = JSON.stringify(spec);
    let state = all.get(key);
    if (!state || state.files !== fs) {
      state?.stop?.();
      const seen = new Set<string>();
      const stop = await ctx.watch(spec, (paths) => {
        for (const path of paths) seen.add(path);
      });
      state = stop ? { files: fs, stop, seen } : { files: fs, scan: scanner(fs) };
      all.set(key, state);
    }
    if (state.stop) {
      const paths = [...(state.seen ?? [])];
      state.seen?.clear();
      return { watching: "watcher" as const, paths };
    }
    return { watching: "scan" as const, paths: (await state.scan?.next()) ?? [] };
  },
  /** Stops watching `spec`. */
  unwatch: async (ctx, spec: FilesSpec) => unwatch(ctx.storage, spec),
  /** Opens `spec` anew (Reconnect), its watch stopped: the next poll starts another. */
  reopen: async (ctx, spec: FilesSpec) => {
    unwatch(ctx.storage, spec);
    await ctx.reopen(spec);
  },
  wakeForTrash: async ({ state, alarm }, at: number) => {
    const set = state.get("trash");
    // one that is long past did not come: set anew
    if (set && set <= at && set > Date.now() - AGAIN) return;
    state.put("trash", at);
    alarm.set(at);
  },
  alarm: async ({ state, alarm, ask, appRuntime }) => {
    state.put("trash", 0);
    let wait: number | null;
    try {
      wait = (await ask("trash", [appRuntime])) as number | null;
    } catch (e) {
      console.error("the trash is emptied later:", e);
      wait = AGAIN;
    }
    if (wait === null) return;
    const at = Math.min(Date.now() + wait, state.get("trash") || Number.POSITIVE_INFINITY);
    state.put("trash", at);
    alarm.set(at);
  },
  export: async ({ files }, o: { mounts: (string | MountDeclaration)[] }) => {
    const out: FilesExport = {};
    for (const project of o.mounts) {
      const spec = ownStorage(project);
      if (!spec) continue;
      const fs = await files(spec);
      const entries: Record<string, string> = {};
      for await (const info of fs.list("/", { recursive: true }))
        if (info.kind === "file") entries[info.path] = toBase64(await readFile(fs, info.path));
      out[nameOf(project)] = entries;
    }
    return out;
  },
  import: async ({ files }, data: FilesExport, o: { mounts: (string | MountDeclaration)[] }) => {
    for (const project of o.mounts) {
      const spec = ownStorage(project);
      const entries = data?.[nameOf(project)];
      if (!spec || !entries) continue;
      const fs = await files(spec);
      for (const [path, bytes] of Object.entries(entries))
        await fs.write(path, [fromBase64(bytes)]);
    }
  },
} satisfies ServerOf<StorageApi, typeof state>; // the gateway's methods, each with its context

export const server = defineServer(methods, { state });
