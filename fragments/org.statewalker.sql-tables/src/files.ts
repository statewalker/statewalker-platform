// The files of a query: read as whoever asks, and taken to the engine in the server part, unless it
// has them already.

import { type Ctx, isFailed } from "@statewalker/core.sdk";
import { FileContent } from "@statewalker/system.files/api";
import {
  type EngineFile,
  type EngineProblem,
  MAX_BYTES,
  MAX_SAVED,
  type SiteFile,
  SqlEngine,
} from "./api.js";
import { kindOf } from "./engine/kinds.js";
import { Refused } from "./refused.js";
import { type May, mayRead, type Source, type Sources, sourcesOf, textAt } from "./sources.js";

/** The most bytes of one call between the parts of a host, which carry 32 MB at most. */
const PART = 8 * 1024 * 1024;

export const whose = (ctx: Ctx) =>
  ctx.caller ? (ctx.runtime.principal({ caller: ctx.caller }).user ?? "") : "";

/** A file of a question: its content, or why it has none. */
export type Asked = SiteFile & { problem?: string | undefined };

/** A data file that `may` be read, and what tells its content from another's. One that can't be read
 * is refused, unless it is a database's: its tables say so then. */
export async function fileAt(ctx: Ctx, { uri, name, tables }: Source, may: May): Promise<Asked> {
  const given: Asked = { uri, name, size: 0, date: 0, ...(tables && { tables }) };
  const kind = kindOf(name);
  if (!kind || kind === "xls") {
    if (tables) return { ...given, problem: kind ? "old-excel" : "not-a-table" };
    throw new Refused(kind ? "old-excel" : "not-a-table", { file: name });
  }
  let content: FileContent | undefined;
  try {
    if (may(uri)) content = ctx.workspace.resource(uri).require(FileContent);
  } catch (e) {
    if (!tables) throw e; // a project that is gone
  }
  const stats = await content?.files.stats(content.path);
  if (content && stats?.kind === "file")
    return {
      ...given,
      read: () => content.files.read(content.path),
      size: stats.size ?? 0,
      date: stats.lastModified ?? 0,
    };
  if (tables) return { ...given, problem: "not-found" };
  throw new Refused("not-found", { file: name });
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
          : problem === "large"
            ? new Refused("answer-large", { megabytes: MAX_SAVED / 1e6 })
            : problem === "old-excel"
              ? new Refused("old-excel", { file: message || name })
              : new Refused("unreadable", { reason: message });

/** The files of a question and its statement, which a .sql file among them may hold. */
export async function questionOf(ctx: Ctx, uris: readonly string[], sql: string | undefined) {
  const sources = await sourcesOf(ctx, uris, mayRead(ctx));
  const text = sql ?? (sources.query && (await textAt(ctx, sources.query)));
  // the end of a statement kept in a file
  const one = text?.replace(/[\s;]+$/, "");
  if (!one) throw new Refused("no-query");
  return { sources, sql: one };
}

type Engine = import("./api.js").SqlEngineApi;

type Ask<T> = (engine: Engine, key: string, owner: string) => Promise<T | EngineProblem | "gone">;

/** What `ask` answers of the engine over the files that `uris` ask, once it has them. */
export async function onEngine<T extends object>(
  ctx: Ctx,
  uris: readonly string[] | Sources,
  ranges: Record<string, string> | undefined,
  seconds: number,
  ask: Ask<T>,
): Promise<T> {
  const may = mayRead(ctx);
  const { sources } = "sources" in uris ? uris : await sourcesOf(ctx, uris, may);
  const files = await Promise.all(sources.map((source) => fileAt(ctx, source, may)));
  return askOver(ctx.get(SqlEngine) as Engine, whose(ctx), files, ranges, seconds, ask);
}

/** What `ask` answers of the engine over `files`, once it has them, for `owner`. */
export async function askOver<T extends object>(
  engine: Engine,
  owner: string,
  files: readonly Asked[],
  ranges: Record<string, string> | undefined,
  seconds: number,
  ask: Ask<T>,
): Promise<T> {
  if (files.reduce((sum, f) => sum + f.size, 0) > MAX_BYTES)
    throw new Refused("too-large", { megabytes: MAX_BYTES / 1e6 });
  const key = JSON.stringify([
    owner,
    files.map(({ uri, size, date, problem, tables }) => [uri, size, date, problem, tables]),
    ranges ?? {},
  ]);
  const told = files.map(
    ({ uri, name, size, tables, problem }): EngineFile => ({
      id: uri,
      name,
      size,
      ...(ranges && { ranges }),
      ...(tables && { tables }),
      ...(problem && { problem }),
    }),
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
  files: readonly Asked[],
): Promise<void> {
  for (const [i, { read, size }] of files.entries()) {
    if (!read) continue;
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
    for await (const chunk of read()) {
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
