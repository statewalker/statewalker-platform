// The databases of several files: made from data files, changed table by table, and followed when the
// files they name move.

import {
  Access,
  type Ctx,
  childUri,
  command,
  provide,
  type Workspace,
  within,
} from "@statewalker/core.sdk";
import {
  FileContent,
  type FileMove,
  FileMoves,
  ReadFile,
  WriteFile,
} from "@statewalker/system.files/api";
import { projectPaths } from "@statewalker/system.files/project-paths";
import { ChangeDatabase, MAX_TABLES, MakeDatabase } from "./api.js";
import { isDatabase, nameIn } from "./engine/kinds.js";
import { sheetsOf } from "./engine/sheets.js";
import { fileAt, fileThere } from "./files.js";
import { Refused, refusing } from "./refused.js";
import {
  type Entries,
  entriesAt,
  fileName,
  mayRead,
  parsed,
  pathOf,
  sourceOf,
  uriOf,
  written,
} from "./sources.js";
import { showSql } from "./view.js";

const has = (tables: Entries, name: string) =>
  Object.keys(tables).find((t) => t.toLowerCase() === name.toLowerCase());

/** `tables` with those of the files at `uris`: a file's own name, or its tabs'. */
async function withFiles(ctx: Ctx, tables: Entries, uris: readonly string[]): Promise<Entries> {
  const all = { ...tables };
  const add = (wanted: string, entry: Entries[string]) => {
    let name = wanted;
    for (let n = 2; has(all, name) !== undefined; n++) name = `${wanted} ${n}`;
    all[name] = entry;
  };
  for (const uri of new Set(uris)) {
    const source = await sourceOf(ctx, { uri, name: nameIn(uri) });
    // (a script runs for the names of its tabs alone)
    const at = /\.xls[xm]$/i.test(source.name) ? fileAt : fileThere;
    const { name, read } = await at(ctx, source, mayRead(ctx));
    const file = pathOf(uri);
    if (!/\.xls[xm]$/i.test(name)) {
      add(name.replace(/\.\w+$/, ""), { file });
      continue;
    }
    // (a script's data, not its code)
    const chunks: BlobPart[] = [];
    if (read) for await (const chunk of read()) chunks.push(chunk as Uint8Array<ArrayBuffer>);
    const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());
    if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new Refused("old-excel", { file: name });
    let tabs: Awaited<ReturnType<typeof sheetsOf>>;
    try {
      tabs = await sheetsOf(bytes);
    } catch (e) {
      throw new Refused("unreadable", { reason: (e as Error).message });
    }
    // a tab with nothing in it is no table
    for (const tab of tabs) if (tab.range) add(tab.name, { file, tab: tab.name });
  }
  return all;
}

const answer = (uri: string, tables: Entries) => ({ uri, tables: Object.keys(tables) });

/** The changes of a database, one after the other: each finds what the one before wrote. */
const changing = new WeakMap<Workspace, Promise<unknown>>();
function inTurn<T>({ workspace }: Ctx, act: () => Promise<T>): Promise<T> {
  const next = (changing.get(workspace) ?? Promise.resolve()).then(act);
  changing.set(
    workspace,
    next.catch(() => {}),
  );
  return next;
}

const makeDatabase = command(MakeDatabase, (ctx, { files, name, folder, open }) =>
  refusing(MakeDatabase, async () => {
    const tables = await withFiles(ctx, {}, files);
    if (Object.keys(tables).length > MAX_TABLES)
      throw new Refused("too-many", { most: MAX_TABLES });
    const first = files[0] as string;
    const into = (folder ?? first.slice(0, first.lastIndexOf("/"))).replace(/\/+$/, "");
    const own = name?.trim() || nameIn(into) || "data";
    const uri = await inTurn(ctx, async () => {
      for (let n = 1; ; n++) {
        const free = childUri(into, fileName(n === 1 ? own : `${own} ${n}`));
        const { files: at, path } = ctx.workspace.resource(free).require(FileContent);
        if (await at.exists(path)) continue;
        await ctx.runtime.run(WriteFile, { uri: free, text: written(tables) });
        return free;
      }
    });
    if (open) await showSql(ctx, uri);
    return answer(uri, tables);
  }),
);

const changeDatabase = command(
  ChangeDatabase,
  (ctx, { database: uri, add = [], remove = [], rename = {}, cells = {} }) =>
    refusing(ChangeDatabase, () =>
      inTurn(ctx, async () => {
        const file = nameIn(uri);
        if (!isDatabase(file))
          throw new Refused("not-a-database", { file, reason: "its name ends otherwise" });
        ctx.get(Access).assert(uri, "write", ctx);
        const now = await entriesAt(ctx, uri);
        const the = (table: string) => {
          const own = has(now, table);
          if (own === undefined) throw new Refused("no-table", { table });
          return own;
        };
        const gone = new Set(remove.map(the));
        const names = new Map(Object.entries(rename).map(([old, name]) => [the(old), name.trim()]));
        const ranges = new Map(Object.entries(cells).map(([table, range]) => [the(table), range]));
        const next: Entries = {};
        for (const [old, entry] of Object.entries(now)) {
          if (gone.has(old)) continue;
          const name = names.get(old) || old;
          if (has(next, name) !== undefined) throw new Refused("name-taken", { table: name });
          const { cells: were, ...its } = entry;
          const range = ranges.get(old) ?? were;
          next[name] = { ...its, ...(range && { cells: range.toUpperCase() }) };
        }
        const all = await withFiles(ctx, next, add);
        if (Object.keys(all).length > MAX_TABLES)
          throw new Refused("too-many", { most: MAX_TABLES });
        await ctx.runtime.run(WriteFile, { uri, text: written(all) });
        return answer(uri, all);
      }),
    ),
);

/** What each member has moved since their last command ended. */
const moved = new WeakMap<Workspace, Map<string | undefined, FileMove[]>>();

/** Writes where the files are now into the databases that name them, those the mover may write. */
async function follow(ctx: Ctx, moves: readonly FileMove[]): Promise<void> {
  const projects = await projectPaths(ctx);
  const all = projects.flatMap(({ uri, paths }) =>
    paths.filter(isDatabase).map((path) => childUri(uri, path)),
  );
  for (const uri of all) {
    const { text = "" } = await ctx.runtime
      .run(ReadFile, { uri })
      .catch((): { text?: string } => ({}));
    const tables = parsed(text);
    if (typeof tables === "string") continue;
    let changed = false;
    for (const entry of Object.values(tables)) {
      let at = uriOf(entry.file);
      for (const { from, to } of moves) if (within(at, from)) at = to + at.slice(from.length);
      if (at === uriOf(entry.file)) continue;
      entry.file = pathOf(at);
      changed = true;
    }
    // one they may only read says that the file is not there
    if (changed) await ctx.runtime.run(WriteFile, { uri, text: written(tables) }).catch(() => {});
  }
}

const moves = provide(FileMoves, {
  level: "workspace",
  create: () => ({
    moved(move: FileMove, ctx: Ctx) {
      const all = moved.get(ctx.workspace) ?? new Map();
      moved.set(ctx.workspace, all);
      all.set(ctx.caller, [...(all.get(ctx.caller) ?? []), move]);
    },
    async settled(ctx: Ctx) {
      const its = moved.get(ctx.workspace);
      const mine = its?.get(ctx.caller);
      its?.delete(ctx.caller);
      if (mine) await inTurn(ctx, () => follow(ctx, mine));
    },
  }),
});

export const databases = [makeDatabase, changeDatabase, moves];
