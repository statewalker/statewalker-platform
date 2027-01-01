// What a builder fragment builds with (statewalker/statewalker-root#859), and the one build of a
// project by one builder, with no runtime: webrun-builder's engine over the project's files, its
// state in a FilesApi (the builder fragment's own instance's storage, served to the runtime as
// webrun-files-rpc, as fragment.git's checkpoints are), its output in another. The runtime's
// side (which projects, when, as whom) is `builds.ts`; this part runs anywhere a FilesApi does,
// which the browser host test uses.

import { defineServer } from "@statewalker/core.sdk";
import { chosen, WITHOUT_COLLECTIONS } from "@statewalker/core.sdk/access";
import {
  type BuildEngine,
  type BuilderDef,
  createBuildEngine,
  FilesKV,
  type Json,
  makeProjectIgnore,
  type RunProgress,
  type RunStats,
  type TaskContext,
} from "@statewalker/webrun-builder";
import type { FilesApi } from "@statewalker/webrun-files";
import {
  type FilesRpc,
  type FilesRpcServer,
  newFilesRpcClient,
  newFilesRpcServer,
} from "@statewalker/webrun-files-rpc";
import { PROBLEMS, type Problem, SOURCES } from "./api.js";

export { PROBLEMS, SOURCES } from "./api.js";

// ---- a builder fragment's instance: its engines' state ------------------------------------------

const servers = new WeakMap<FilesApi, FilesRpcServer>();

/** Where a builder fragment's instance keeps its engines' state: its own `sqlite` storage. */
export const STATE_STORAGE = { backend: "sqlite", root: "builds" } as const;

/** Answers one call of webrun-files-rpc on an instance's `files`. */
export async function filesRpc(files: FilesApi, method: keyof FilesRpc, args: unknown[]) {
  let rpc = servers.get(files);
  if (!rpc) {
    rpc = newFilesRpcServer({ fs: files });
    servers.set(files, rpc);
  }
  return (rpc[method] as (...a: unknown[]) => Promise<unknown>)(...args);
}

/** A builder fragment's server half: its instance's storage as webrun-files-rpc
 * (the builder package's `./server` entry: `export { stateServer as server } from "…/builder"`). */
export const stateServer = defineServer({
  rpc: async ({ files }, method: keyof FilesRpc, args: unknown[]) =>
    filesRpc(await files(STATE_STORAGE), method, args),
});

/** The builder fragment's instance storage as a FilesApi in the runtime: each call goes to the
 * instance, so the state outlives the runtime's sleep. `f`: the fragment's adapter link acting as
 * the runtime, a build being the runtime's own work (`instanceStorage(f.asRuntime())` in its
 * `adapter(…)`, ADR fragment-declaration-api). */
export function instanceStorage(f: { server: { rpc(m: keyof FilesRpc, a: unknown[]): unknown } }) {
  const rpc = new Proxy({} as FilesRpc, {
    get:
      (_, method) =>
      (...args: unknown[]) =>
        f.server.rpc(method as keyof FilesRpc, args),
  });
  return newFilesRpcClient({ rpc });
}

// ---- the project's files, lent to a builder fragment's instance -----------------------------------

/** What an instance asks its runtime half (`ServerContext.ask`). */
type Ask = (op: string, args: unknown[]) => Promise<unknown>;

const FILES = "files";
const lent = new Map<string, FilesRpcServer>();

/** `files`, whose `write` reads all it is given even where the file is left as it is: the one who
 * sends it waits for that. */
const readToEnd = (files: FilesApi): FilesApi =>
  new Proxy(files, {
    get(target, prop) {
      const value = Reflect.get(target, prop, target);
      if (typeof value !== "function") return value;
      if (prop !== "write") return value.bind(target);
      return async (...[path, content]: Parameters<FilesApi["write"]>) => {
        const given = (async function* () {
          yield* content;
        })();
        await target.write(path, given);
        for await (const _ of given);
      };
    },
  });

/** Lends `files` to the builder fragment's instance while `use` runs: it reaches them with
 * `lentFiles` by the token `use` is given, and by nothing else. */
export async function lend<T>(files: FilesApi, use: (token: string) => Promise<T>): Promise<T> {
  const token = crypto.randomUUID();
  const rpc = newFilesRpcServer({ fs: readToEnd(files) });
  lent.set(token, rpc);
  try {
    return await use(token);
  } finally {
    lent.delete(token);
    await rpc.close();
  }
}

/** The runtime half's answer (`answer` of its `defineFragment`) to what its instance asks of the
 * files lent to it. */
export async function answerLent(op: string, args: unknown[]): Promise<unknown> {
  const [token, method, values] = args as [string, keyof FilesRpc, unknown[]];
  const rpc = op === FILES ? lent.get(token) : undefined;
  if (!rpc) throw new Error("Nothing is lent");
  return (rpc[method] as (...a: unknown[]) => Promise<unknown>)(...values);
}

/** The files read at once: webrun-files-rpc refuses a client with over 256 open streams. */
const READS = 64;

/** `files`, with at most `READS` files being read at once: the others wait. */
function fewReads(files: FilesApi): FilesApi {
  let reading = 0;
  const waiting: (() => void)[] = [];
  const read: FilesApi["read"] = async function* (...args) {
    if (reading < READS) reading++;
    else await new Promise<void>((go) => waiting.push(go)); // the one that ends gives its place
    try {
      yield* files.read(...args);
    } finally {
      const next = waiting.shift();
      if (next) next();
      else reading--;
    }
  };
  return new Proxy(files, {
    get(target, prop) {
      if (prop === "read") return read;
      const value = Reflect.get(target, prop, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

/** The files lent under `token`, in the instance: each call is answered by the runtime half. */
export function lentFiles(ask: Ask, token: string): FilesApi {
  const rpc = new Proxy({} as FilesRpc, {
    get:
      (_, method) =>
      (...args: unknown[]) =>
        ask(FILES, [token, method, args]),
  });
  return fewReads(newFilesRpcClient({ rpc }));
}

// ---- what a builder's tasks use -----------------------------------------------------------------

/** Reports a task's problems (`[]`: none, and the row goes away). The task's builder must list
 * `PROBLEMS` among its outputs. */
export function reportProblems(ctx: TaskContext, def: string, problems: Problem[]): void {
  if (problems.length) ctx.emit(PROBLEMS, `${def}:${ctx.key}`, problems as unknown as Json);
}

/** `files`, every path that is asked of it added to `heard` (without its "/"), found or not: a task
 * whose compiler reads the project then names what it depends on. */
export function hearing(files: FilesApi, heard: Set<string>): FilesApi {
  const reads = new Set(["read", "stats", "exists", "list"]);
  return new Proxy(files, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== "function") return value;
      if (reads.has(String(prop)))
        return (path: string, ...rest: unknown[]) => {
          heard.add(String(path).replace(/^\/+/, ""));
          return value.call(target, path, ...rest);
        };
      return value.bind(target);
    },
  });
}

/** A file's text, or undefined. */
export async function readText(files: FilesApi, path: string): Promise<string | undefined> {
  const at = path.startsWith("/") ? path : `/${path}`;
  if (!(await files.exists(at))) return undefined;
  const chunks: Uint8Array[] = [];
  for await (const c of files.read(at)) chunks.push(c);
  return new TextDecoder().decode(concat(chunks));
}

export async function writeBytes(files: FilesApi, path: string, bytes: Uint8Array | string) {
  const at = path.startsWith("/") ? path : `/${path}`;
  await files.write(at, [typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes]);
}

export function concat(chunks: Uint8Array[]): Uint8Array {
  if (chunks.length === 1) return chunks[0] as Uint8Array;
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/** FNV-1a, 32 bits, as hex: a content fingerprint (no crypto: every host has it). */
export function hashOf(bytes: Uint8Array | string): string {
  const data = typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes;
  let h = 0x811c9dc5;
  for (let i = 0; i < data.length; i++) {
    h ^= data[i] as number;
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

// ---- one engine per (builder, project) ----------------------------------------------------------

/** Which project paths are no sources: dot folders and files, node_modules, the output folder,
 * collections of documents (lists for their chats, hidden from the chats' agents), and what the project's `.projectignore` ignores. */
export async function ignoreOf(files: FilesApi, outputPath: string) {
  const own = makeProjectIgnore(await readText(files, ".projectignore"));
  const out = outputPath.replace(/^\/+|\/+$/g, "");
  return (path: string) =>
    !chosen(["**", WITHOUT_COLLECTIONS], path) ||
    path.split("/").some((s) => s.startsWith(".") || s === "node_modules") ||
    (!!out && (path === out || path.startsWith(`${out}/`))) ||
    own(path);
}

/** A source's fingerprint: its size and content hash (an edit within one clock tick, of the same
 * size, still counts). */
export async function fingerprint(files: FilesApi, path: string): Promise<Json | undefined> {
  const at = `/${path}`;
  const info = await files.stats(at);
  if (info?.kind !== "file") return undefined;
  const chunks: Uint8Array[] = [];
  for await (const c of files.read(at)) chunks.push(c);
  return { size: info.size ?? 0, hash: hashOf(concat(chunks)) };
}

/** Every file of the folder, as source keys ("src/a.ts"), the ignored ones left out. */
async function* walk(files: FilesApi, ignored: (path: string) => boolean, dir = "/") {
  const stack = [dir];
  while (stack.length) {
    const at = stack.pop() as string;
    for await (const e of files.list(at)) {
      const path = e.path.replace(/^\/+/, "");
      if (ignored(path)) continue;
      if (e.kind === "directory") stack.push(e.path);
      else yield path;
    }
  }
}

/**
 * Mirrors the project's files into the engine's `SOURCES`: all of them (`paths` absent: a full
 * scan, what vanished removed), or only `paths` (what the change stream named: each put again or
 * removed). Unchanged files write nothing. Answers how many rows changed.
 */
export async function syncSources(
  engine: BuildEngine,
  files: FilesApi,
  ignored: (path: string) => boolean,
  paths?: readonly string[],
): Promise<number> {
  let changed = 0;
  const put = async (path: string) => {
    const print = ignored(path) ? undefined : await fingerprint(files, path).catch(() => undefined);
    if (print === undefined) {
      if (await engine.remove(SOURCES, path)) changed++;
    } else if (await engine.put(SOURCES, path, print)) changed++;
  };
  if (paths) {
    for (const path of paths) {
      // a folder named: whatever it holds now, and what it held
      const info = await files.stats(`/${path}`).catch(() => undefined);
      if (info?.kind === "directory") {
        const now = new Set<string>();
        for await (const p of walk(files, ignored, `/${path}`)) {
          now.add(p);
          await put(p);
        }
        for (const key of await engine.keys(SOURCES))
          if (key.startsWith(`${path}/`) && !now.has(key)) await put(key);
      } else if (info) await put(path);
      else
        for (const key of await engine.keys(SOURCES))
          if (key === path || key.startsWith(`${path}/`)) await put(key);
    }
    return changed;
  }
  const seen = new Set<string>();
  for await (const path of walk(files, ignored)) {
    seen.add(path);
    await put(path);
  }
  for (const key of await engine.keys(SOURCES))
    if (!seen.has(key) && (await engine.remove(SOURCES, key))) changed++;
  return changed;
}

/** A builder's engine for one project: its state in `storage` under `folder` (FilesKV: a
 * snapshot and a commit log, resumable after a crash or the runtime's sleep). `version` is the
 * builder's code and the project's config: a new one runs every task again. `batchSize`: the
 * tasks committed together (the engine's default, 64, when absent; a job's build commits each
 * task alone, one step each). */
export async function openEngine(
  storage: FilesApi,
  folder: string,
  builders: BuilderDef[],
  version: string,
  { batchSize }: { batchSize?: number } = {},
): Promise<BuildEngine> {
  const store = await FilesKV.open(storage, folder);
  const engine = await createBuildEngine({
    builders,
    persistence: { kind: "custom", store },
    maxAttempts: 1,
    ...(batchSize ? { batchSize } : {}),
  });
  const meta = `${folder}/meta.json`;
  const before = await readText(storage, meta);
  if (before !== undefined && before !== version)
    for (const b of builders) await engine.invalidate(b.id);
  if (before !== version) await writeBytes(storage, meta, version);
  return engine;
}

/** The engine's problems: what its tasks reported, and every task that failed (its error). */
export async function problemsOf(engine: BuildEngine, builder: string): Promise<Problem[]> {
  const out: Problem[] = [];
  for (const row of await engine.list(PROBLEMS))
    for (const p of (row.value as unknown as Problem[]) ?? []) out.push({ ...p, builder });
  for (const d of await engine.deadLetters())
    out.push({
      builder,
      path: d.key === "*" ? "" : d.key,
      severity: "error",
      message: d.error,
    });
  return out;
}

/** Runs what is queued, batch by batch: `onProgress` hears each committed batch, `signal` stops
 * it between batches (what is left stays queued, for the next run). */
export async function runEngine(
  engine: BuildEngine,
  options: { signal?: AbortSignal; onProgress?: (p: RunProgress) => void } = {},
): Promise<RunStats> {
  const steps = engine.steps(options.signal ? { signal: options.signal } : {});
  for (;;) {
    const next = await steps.next();
    if (next.done) return next.value;
    options.onProgress?.(next.value);
  }
}

/** One build with no runtime: sources synced (all, or `paths`), the queue run, the problems. */
export async function buildOnce(o: {
  storage: FilesApi;
  folder: string;
  files: FilesApi;
  outputPath: string;
  builders: BuilderDef[];
  builder: string;
  version?: string;
  paths?: readonly string[];
}): Promise<{ stats: RunStats; problems: Problem[] }> {
  const engine = await openEngine(o.storage, o.folder, o.builders, o.version ?? "1");
  await syncSources(engine, o.files, await ignoreOf(o.files, o.outputPath), o.paths);
  const stats = await runEngine(engine);
  return { stats, problems: await problemsOf(engine, o.builder) };
}
