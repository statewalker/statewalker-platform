// The files of a query: read as whoever asks, and taken to the engine in the server part, unless it
// has them already.

import { type Ctx, isFailed } from "@statewalker/core.sdk";
import { MadeData } from "@statewalker/fragment.scripts/api";
import { FileContent } from "@statewalker/system.files/api";
import {
  type EngineFile,
  type EngineProblem,
  MAX_BYTES,
  MAX_SAVED,
  type MadeInfo,
  NOT_MADE,
  SqlEngine,
  type TableInfo,
} from "./api.js";
import { kindOf, nameIn } from "./engine/kinds.js";
import { Refused } from "./refused.js";
import { type May, mayRead, type Source, type Sources, sourcesOf, textAt } from "./sources.js";

/** The most bytes of one call between the parts of a host, which carry 32 MB at most. */
const PART = 8 * 1024 * 1024;

export const whose = (ctx: Ctx) =>
  ctx.caller ? (ctx.runtime.principal({ caller: ctx.caller }).user ?? "") : "";

/** A file's content, all at once or as it comes. */
interface Content {
  bytes(): Promise<Uint8Array | undefined>;
  chunks(): AsyncIterable<Uint8Array> | Iterable<Uint8Array>;
}
/** A file of a question, and what tells its content from another's. */
export interface HeldFile {
  uri: string;
  name: string;
  size: number;
  date: number;
  content?: Content;
  tables?: Source["tables"];
  /** Why it can't be read. */
  problem?: string;
  /** Of a script's data. */
  made?: MadeInfo;
}

/** A data file that `may` be read; for a script, its file. One that can't be read is refused, unless it
 * is a database's: its tables say so then. */
export async function fileThere(
  ctx: Ctx,
  { uri, name, tables }: Source,
  may: May,
): Promise<HeldFile> {
  const given = { uri, name, size: 0, date: 0, ...(tables && { tables }) };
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
  if (content && stats?.kind === "file") {
    const { files, path } = content;
    const its = content;
    return {
      ...given,
      content: { bytes: () => its.bytes(), chunks: () => files.read(path) },
      size: stats.size ?? 0,
      date: stats.lastModified ?? 0,
    };
  }
  if (tables) return { ...given, problem: "not-found" };
  throw new Refused("not-found", { file: name });
}

/** The same with its data: a script's are made now where they are old and a person asks. `among`:
 * beside other files, which are asked all the same when the script made none. */
export async function fileAt(ctx: Ctx, source: Source, may: May, among = false): Promise<HeldFile> {
  if (!source.made) return fileThere(ctx, source, may);
  const { uri, name, tables } = source;
  const given = { uri, name, size: 0, date: 0, ...(tables && { tables }) };
  const its = may(uri) ? await ctx.get(MadeData).read(ctx, uri) : undefined;
  if (!its) {
    if (tables) return { ...given, problem: "not-found" };
    throw new Refused("not-found", { file: nameIn(uri) });
  }
  if ("refused" in its) {
    if (tables || among) return { ...given, problem: `${NOT_MADE}${its.refused}` };
    throw new Refused("not-made", { file: nameIn(uri), reason: its.refused });
  }
  const { bytes, ...made } = its;
  const content = { bytes: async () => bytes, chunks: () => [bytes] };
  return { ...given, content, size: bytes.length, date: made.at, made };
}

/** `answer` with how old the data of scripts are that it is of. */
function dated<T extends object>(answer: T, files: readonly HeldFile[]): T {
  const made = files.flatMap(({ uri, made }) => (made ? [{ file: uri, ...made }] : []));
  if (!made.length) return answer;
  if (!("tables" in answer)) return { ...answer, made };
  const tables = (answer.tables as TableInfo[]).map((t) => {
    const its = files.find((f) => f.uri === t.file)?.made;
    return its ? { ...t, made: its } : t;
  });
  return { ...answer, tables };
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

/** What `ask` answers of the engine over the files that `uris` ask, once it has them. */
export async function onEngine<T extends object>(
  ctx: Ctx,
  uris: readonly string[] | Sources,
  ranges: Record<string, string> | undefined,
  seconds: number,
  ask: (engine: Engine, key: string, owner: string) => Promise<T | EngineProblem | "gone">,
): Promise<T> {
  const may = mayRead(ctx);
  const { sources } = "sources" in uris ? uris : await sourcesOf(ctx, uris, may);
  const files = await Promise.all(
    sources.map((source) => fileAt(ctx, source, may, sources.length > 1)),
  );
  if (files.reduce((sum, f) => sum + f.size, 0) > MAX_BYTES)
    throw new Refused("too-large", { megabytes: MAX_BYTES / 1e6 });
  const owner = whose(ctx);
  const engine = ctx.get(SqlEngine) as Engine;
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
    if ("problem" in answer) {
      // the table asked may be one that a script did not make
      const none = files.filter((f) => f.problem?.startsWith(NOT_MADE));
      const why = none.map((f) => `${nameIn(f.uri)}: ${f.problem}`);
      const message =
        answer.problem === "sql" ? [answer.message, ...why].join("\n") : answer.message;
      throw refusalOf({ ...answer, message }, files[0]?.name ?? "", seconds);
    }
    if (isFailed(answer)) throw new Error("The engine failed");
    return dated(answer as T, files);
  }
  throw new Refused("unreadable", { reason: "it changed while it was read" });
}

async function bring(
  engine: Engine,
  key: string,
  load: number,
  files: readonly HeldFile[],
): Promise<void> {
  for (const [i, { content, size }] of files.entries()) {
    if (!content) continue;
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
    for await (const chunk of content.chunks()) {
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
