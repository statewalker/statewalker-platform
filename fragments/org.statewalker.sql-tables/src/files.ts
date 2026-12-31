// The files of a query: read as whoever asks, and taken to the engine in the server part, unless it
// has them already.

import { Access, type Ctx, fail, isFailed } from "@statewalker/core.sdk";
import { FileContent } from "@statewalker/system.files/api";
import { type EngineFile, type EngineProblem, MAX_BYTES, type QuerySql, SqlEngine } from "./api.js";
import { kindOf, nameIn } from "./engine/kinds.js";

/** The most bytes of one call between the parts of a host, which carry 32 MB at most. */
const PART = 8 * 1024 * 1024;

/** Why files are not read, by the code of the commands' error. */
export class Refused extends Error {
  readonly code: string;
  readonly data: Record<string, unknown>;
  constructor(code: string, data: Record<string, unknown> = {}) {
    super(code);
    this.code = code;
    this.data = data;
  }
}

/** `act`, what it refuses said as `token`'s error. */
export async function refusing<T>(token: object, act: () => Promise<T>): Promise<T> {
  try {
    return await act();
  } catch (e) {
    if (e instanceof Refused)
      return fail(token as typeof QuerySql, e.code as "sql", e.data as { message: string });
    throw e;
  }
}

export const whose = (ctx: Ctx) =>
  ctx.caller ? (ctx.runtime.principal({ caller: ctx.caller }).user ?? "") : "";

/** A data file the caller may read, and what tells its content from another's. */
export async function fileAt(ctx: Ctx, uri: string) {
  ctx.get(Access).assert(uri, "read", ctx);
  const name = nameIn(uri);
  const kind = kindOf(name);
  if (kind === "xls") throw new Refused("old-excel", { file: name });
  if (!kind) throw new Refused("not-a-table", { file: name });
  const content = ctx.workspace.resource(uri).require(FileContent);
  const stats = await content.files.stats(content.path);
  if (stats?.kind !== "file") throw new Refused("not-found", { file: name });
  return { name, content, size: stats.size ?? 0, date: stats.lastModified ?? 0 };
}

const refusalOf = ({ problem, message }: EngineProblem, name: string, seconds: number): Refused =>
  problem === "sql"
    ? new Refused("sql", { message })
    : problem === "time"
      ? new Refused("no-time", { seconds })
      : problem === "memory"
        ? new Refused("no-memory")
        : problem === "stopped"
          ? new Refused("stopped")
          : problem === "old-excel"
            ? new Refused("old-excel", { file: message || name })
            : new Refused("unreadable", { reason: message });

type Engine = import("./api.js").SqlEngineApi;

/** What `ask` answers of the engine over `uris`, once it has them. */
export async function onEngine<T extends object>(
  ctx: Ctx,
  uris: readonly string[],
  ranges: Record<string, string> | undefined,
  seconds: number,
  ask: (engine: Engine, key: string, owner: string) => Promise<T | EngineProblem | "gone">,
): Promise<T> {
  const files = await Promise.all([...new Set(uris)].map((uri) => fileAt(ctx, uri)));
  if (files.reduce((sum, f) => sum + f.size, 0) > MAX_BYTES)
    throw new Refused("too-large", { megabytes: MAX_BYTES / 1e6 });
  const owner = whose(ctx);
  const engine = ctx.get(SqlEngine) as Engine;
  const key = JSON.stringify([owner, uris, files.map((f) => [f.size, f.date]), ranges ?? {}]);
  const told = files.map(
    ({ name, size }): EngineFile => ({ name, size, ...(ranges && { ranges }) }),
  );
  // again: the engine may have let go of the files between two calls
  for (let tries = 0; tries < 3; tries++) {
    const state = await engine.open(key, told);
    if (state === "none") throw new Refused("no-engine");
    if (typeof state === "object")
      try {
        await bring(engine, key, state.missing, files);
      } catch (e) {
        await engine.forget(key, state.missing);
        throw e;
      }
    const answer = await ask(engine, key, owner);
    if (answer === "gone") continue;
    if ("problem" in answer) throw refusalOf(answer, files[0]?.name ?? "", seconds);
    if (isFailed(answer)) throw new Error("The engine failed");
    return answer as T;
  }
  throw new Refused("unreadable", { reason: "it changed while it was read" });
}

async function bring(
  engine: Engine,
  key: string,
  load: number,
  files: Awaited<ReturnType<typeof fileAt>>[],
): Promise<void> {
  for (const [i, { content, size }] of files.entries()) {
    let at = 0;
    let part = new Uint8Array(Math.min(PART, size));
    let filled = 0;
    const send = async () => {
      if (!filled) return;
      await engine.put(key, load, i, part.subarray(0, filled));
      at += filled;
      part = new Uint8Array(Math.min(PART, Math.max(size - at, 0)));
      filled = 0;
    };
    for await (const chunk of content.files.read(content.path)) {
      for (let from = 0; from < chunk.length; ) {
        // more than it had when it was looked at: what came first is taken
        if (at + filled >= size) break;
        const now = Math.min(chunk.length - from, part.length - filled);
        part.set(chunk.subarray(from, from + now), filled);
        filled += now;
        from += now;
        if (filled === part.length) await send();
      }
    }
    await send();
    // less than it had: it is written just now, and none waits for the rest
    if (at < size) return engine.forget(key, load);
  }
}
