// The project change stream (statewalker-root#857, ADR projects-natures-builders-and-history 8):
// one stream per workspace, of batches of resource URIs. Writes inside the runtime feed it at once
// (every `resource.changed()`, gathered for one microtask); changes from outside come from the
// host's watcher of a storage (the paths it saw, answered by its instance's polls), else from a scan by size
// and modification time, while someone keeps the storage open (`open`, counted). An outside
// change marks its resource changed too (its memos and views recompute), and one that only echoes
// a write the runtime just made is dropped. Readers get only the URIs their caller sees.

import type { Mount, Workspace } from "@statewalker/core.sdk";
import {
  Access,
  childUri,
  command,
  isPageBackend,
  provide,
  Settings,
  Vault,
  type Writer,
} from "@statewalker/core.sdk";
import { Storage, servedHere, storageOf } from "./adapters.js";
import {
  type ChangeBatch,
  Changes,
  ID,
  ProjectChanges,
  type ProjectChangesApi,
  ProjectFiles,
  WatchFiles,
} from "./api.js";
import { refusing, resourceAt } from "./failures.js";
import { filledSpec } from "./filled.js";
import { scanner } from "./scan.js";
import { inTrash } from "./trash-paths.js";

/** How many batches a stream keeps for `since`. */
export const KEPT = 1000;
/** An outside change of a URI the runtime wrote this recently (ms) is its own write's echo. */
const ECHO_MS = 2000;

type Origin = ChangeBatch["origin"];

/** The URIs above `uri` up to its mount's root ("resource://notes/a/b.md": ".../a", ".../notes"). */
function* ancestors(uri: string) {
  const start = uri.indexOf("://") + 3;
  for (let at = uri.lastIndexOf("/"); at > start; at = uri.lastIndexOf("/", at - 1))
    yield uri.slice(0, at);
}

const uriOf = (project: Mount, path: string) =>
  path === "/" || path === "" ? project.root : childUri(project.root, path.replace(/^\//, ""));

interface Watch {
  count: number;
  watching: "watcher" | "scan";
  /** Ends it, once. */
  close(): void;
}

class Stream implements ProjectChangesApi {
  #ws: Workspace;
  #seq = 0;
  #log: ChangeBatch[] = [];
  #listeners = new Set<(batch: ChangeBatch) => void>();
  #versions = new Map<string, number>();
  #pending: Record<Origin, Set<string>> = { runtime: new Set(), outside: new Set() };
  #scheduled = false;
  #outsideNow = new Set<string>();
  #written = new Map<string, number>();
  /** Who wrote each last, where it was a member. */
  #writers = new Map<string, Writer>();
  #watches = new Map<string, Promise<Watch>>();

  constructor(ws: Workspace) {
    this.#ws = ws;
    ws.onChange((uri) => {
      if (this.#outsideNow.has(uri)) return;
      this.#written.set(uri, Date.now());
      this.#wrote(uri, ws.registry.has(Access.id) ? ws.require(Access).writer?.(uri) : undefined);
      this.#queue("runtime", uri);
    });
  }

  #wrote(uri: string, who: Writer | undefined) {
    if (who) this.#writers.set(uri, who);
    else this.#writers.delete(uri);
  }

  writer(uri: string): Writer | undefined {
    return this.#writers.get(uri);
  }

  #queue(origin: Origin, uri: string) {
    this.#pending[origin].add(uri);
    if (this.#scheduled) return;
    this.#scheduled = true;
    queueMicrotask(() => {
      this.#scheduled = false;
      for (const origin of ["runtime", "outside"] as const) {
        const uris = [...this.#pending[origin]];
        this.#pending[origin].clear();
        if (uris.length) this.#emit(origin, uris);
      }
    });
  }

  #emit(origin: Origin, uris: string[]) {
    const batch: ChangeBatch = { seq: ++this.#seq, origin, uris };
    this.#log.push(batch);
    if (this.#log.length > KEPT) this.#log.splice(0, this.#log.length - KEPT);
    for (const uri of uris) {
      this.#versions.set(uri, batch.seq);
      for (const up of ancestors(uri)) this.#versions.set(up, batch.seq);
    }
    for (const listener of [...this.#listeners])
      try {
        listener(batch);
      } catch (e) {
        console.error("system.files: a change listener failed:", e);
      }
  }

  /** Paths a storage reported from outside: each mount on it hears them. */
  outside(key: string, paths: string[]) {
    for (const project of this.#ws.mounts())
      if (JSON.stringify(storageOf(project)) === key) this.#outside(project, paths);
  }

  #outside(project: Mount, paths: string[]) {
    const now = Date.now();
    for (const path of paths) {
      if (inTrash(path)) continue;
      const uri = uriOf(project, path);
      const written = this.#written.get(uri);
      if (written !== undefined && now - written < ECHO_MS) continue; // the runtime's own write
      this.#wrote(uri, undefined);
      this.#outsideNow.add(uri);
      try {
        this.#ws.changed(uri);
      } finally {
        this.#outsideNow.delete(uri);
      }
      this.#queue("outside", uri);
    }
  }

  /** The caller's view: a URI they may see. */
  #visible(caller: string | undefined): (uri: string) => boolean {
    if (!caller) return () => true;
    const access = this.#ws.require(Access).of({ caller });
    return (uri) => access(uri) !== "hidden";
  }

  #for(batch: ChangeBatch, see: (uri: string) => boolean): ChangeBatch | undefined {
    const uris = batch.uris.filter(see);
    return uris.length ? { ...batch, uris } : undefined;
  }

  subscribe(listener: (batch: ChangeBatch) => void, options: { caller?: string } = {}) {
    const see = this.#visible(options.caller);
    const own = (batch: ChangeBatch) => {
      const mine = this.#for(batch, see);
      if (mine) listener(mine);
    };
    this.#listeners.add(own);
    return () => void this.#listeners.delete(own);
  }

  since(seq: number, options: { caller?: string } = {}) {
    const see = this.#visible(options.caller);
    const batches = this.#log.filter((b) => b.seq > seq).flatMap((b) => this.#for(b, see) ?? []);
    return { seq: this.#seq, batches };
  }

  version(uri: string): number {
    return this.#versions.get(uri.replace(/\/+$/, "")) ?? 0;
  }

  async open(uri: string) {
    const project = this.#ws.resource(uri).mount;
    let watch = this.#watches.get(project.name);
    if (!watch) {
      watch = this.#start(project);
      this.#watches.set(project.name, watch);
      watch.catch(() => this.#watches.delete(project.name));
    }
    const w = await watch;
    w.count++;
    let closed = false;
    return {
      watching: w.watching,
      close: () => {
        if (closed) return;
        closed = true;
        if (--w.count > 0) return;
        this.#watches.delete(project.name);
        w.close();
      },
    };
  }

  /** Watches a mount's storage from the start again (its storage was opened anew, or is another
   * one now), for whoever watches it. */
  async restart(name: string) {
    const kept = this.#watches.get(name);
    if (!kept) return;
    const w = await kept;
    w.close();
    const ended = () => {};
    w.close = ended;
    const next = await this.#start(this.#ws.mount(name), { waits: true });
    // closed by its last watcher, or started by another call, in the meantime
    if (this.#watches.get(name) !== kept || w.close !== ended) return next.close();
    w.watching = next.watching;
    w.close = next.close;
  }

  /** Watches a mount's storage: a storage a page holds is scanned here, through the page; any
   * other is polled in the files instance, which watches it with the host's watcher or scans it.
   * With `waits`, one out of reach is asked until it answers, instead of refused. */
  async #start(project: Mount, { waits = false } = {}): Promise<Watch> {
    // whoever serves it tells its changes itself
    if (servedHere(project)) return { count: 0, watching: "watcher", close: () => {} };
    const spec = storageOf(project);
    const key = JSON.stringify(spec);
    const interval = Number(await project.require(Settings).get(`${ID}/scan-interval`)) || 2000;
    let poll: () => Promise<{ watching: "watcher" | "scan"; paths: string[] }>;
    /** The paths a poll answered: a watcher's reach every mount on the storage. */
    let heard = (paths: string[]) => this.#outside(project, paths);
    let stop = () => {};
    if (isPageBackend(spec.backend)) {
      const scan = scanner(project.require(ProjectFiles).files);
      poll = async () => ({ watching: "scan", paths: await scan.next() });
    } else {
      const vault = project.workspace.require(Vault);
      // the runtime's own watch, whoever opened it
      const storage = project.workspace.requireFor(Storage, undefined);
      poll = async () => storage.poll(await filledSpec(project, spec));
      stop = () =>
        void vault.fill(spec).then(
          (filled) => storage.unwatch(filled),
          () => {},
        );
    }
    /** One poll: its changes delivered. A storage already watched (another mount on it) answers what
     * its watcher has seen since the last one; a scan's first is its baseline, none. */
    const polled = async () => {
      const { watching, paths } = await poll();
      if (watching === "watcher") heard = (all) => this.outside(key, all);
      if (paths.length) heard(paths);
      return watching;
    };
    const watching = await polled().catch((e) => {
      if (!waits) throw e;
      return "scan" as const;
    });
    let busy = false;
    const timer = setInterval(async () => {
      if (busy) return;
      busy = true;
      try {
        await polled();
      } catch (e) {
        console.error(`system.files: watching ${project.root} failed:`, e);
      } finally {
        busy = false;
      }
    }, interval);
    (timer as { unref?: () => void }).unref?.();
    return {
      count: 0,
      watching,
      close: () => {
        clearInterval(timer);
        stop();
      },
    };
  }
}

/** Watches the mount `name` anew, if it is watched. */
export async function restartWatch(workspace: Workspace, name: string): Promise<void> {
  const stream = workspace.get(ProjectChanges);
  if (stream instanceof Stream) await stream.restart(name);
}

export const changes = () => {
  // one stream per workspace (the contributions are data, shared by every runtime of the host)
  const streams = new WeakMap<Workspace, Stream>();
  const streamOf = (ws: Workspace) => {
    let stream = streams.get(ws);
    if (!stream) {
      stream = new Stream(ws);
      streams.set(ws, stream);
    }
    return stream;
  };
  /** The watches the `watch` command opened, per workspace by mount: closed by `open: false`. */
  const watches = new WeakMap<Workspace, Map<string, (() => void)[]>>();
  const openedIn = (ws: Workspace) => {
    let opened = watches.get(ws);
    if (!opened) {
      opened = new Map();
      watches.set(ws, opened);
    }
    return opened;
  };
  return [
    provide(ProjectChanges, { level: "workspace", create: (ws) => streamOf(ws) }),
    command(Changes, async ({ workspace, caller }, { since }) =>
      streamOf(workspace).since(since ?? 0, { caller }),
    ),
    command(
      WatchFiles,
      refusing(WatchFiles, async (ctx, { uri, open = true }) => {
        const { workspace } = ctx;
        ctx.get(Access).assert(uri, "read", ctx);
        const name = resourceAt(workspace, uri).mount.name;
        const opened = openedIn(workspace);
        if (!open) {
          for (const close of opened.get(name)?.splice(0) ?? []) close();
          return { watching: "none" as const };
        }
        const w = await streamOf(workspace).open(uri);
        opened.set(name, [...(opened.get(name) ?? []), w.close]);
        return { watching: w.watching };
      }),
    ),
  ];
};
