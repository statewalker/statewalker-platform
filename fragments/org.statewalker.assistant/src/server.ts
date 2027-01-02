// The assistant fragment's server part, its package's `./server` entry, built and loaded apart
// from the runtime half: each member's Chat view transcript, kept in the fragment's instance (one
// per app runtime), so the view survives the runtime's sleep. The session itself is the
// harness's (system.agents). `user` is whose session ("": the runtime's own work); a member never
// reaches another's (#324). It announces each change of a transcript as `TranscriptChanged`, and
// the Chat views reload. It keeps too the calls that wait for a member's review
// (statewalker/statewalker-root#1241) and the files its agent changed in a draft (#1243), and
// announces both as `WaitingChanged`.

import { changed, defineServer, type ServerContext, type ServerOf } from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import {
  type DecidedChange,
  type DraftEntry,
  type DraftsApi,
  EventSchema,
  type GrantsApi,
  GrantsChanged,
  isFolderEntry,
  type KeptCall,
  type KeptRead,
  linesOf,
  MAX_DECIDED,
  MAX_DRAFT,
  MAX_DRAFT_ENTRIES,
  MAX_READS_TOLD,
  MAX_WAITING,
  type ReadsApi,
  type RestrictedApi,
  type RestrictedSource,
  type SessionEvent,
  TranscriptChanged,
  type TranscriptsApi,
  type WaitingCallsApi,
  WaitingChanged,
} from "./api.js";

/** The events kept, the newest. */
const KEEP = 200;

/** The longest words kept of a decided change (characters). */
const MAX_ABOUT = 500;

const Events = s.array(EventSchema, { default: [] });

/** Its stored state: each member's transcript (`events/<user>`), and the runtime's own work's
 * (`own`; before typed state, the key `events`, which a family's name now holds). */
const Call = s.object({
  id: s.string(),
  thread: s.string(),
  command: s.string(),
  args: s.string(),
  within: s.array(s.array(s.string())),
  changes: s.optional(s.string()),
  at: s.number(),
  state: s.enum(["waiting", "failed", "done", "discarded"]),
  said: s.optional(s.string()),
});
const state = {
  events: s.map(Events),
  own: Events,
  // each member's calls that wait for their review (`calls/<user>/<id>`), and the last id's number
  calls: s.map(Call),
  next: s.integer({ default: 0 }),
  // the connections each conversation was given (`grants/<user>/<thread>`)
  grants: s.map(s.array(s.string(), { default: [] })),
  // the restricted sources each conversation read from (`restricted/<user>/<thread>`)
  restricted: s.map(s.array(s.object({ id: s.string(), title: s.string() }), { default: [] })),
};
type Ctx = ServerContext<typeof state>;

const read = ({ state }: Ctx, user: string): SessionEvent[] =>
  user ? state.map("events").get(user) : state.get("own");
const write = ({ state }: Ctx, user: string, events: SessionEvent[]) =>
  user ? state.map("events").put(user, events) : state.put("own", events);

/** A member's calls are under their name, whatever is in it. */
const callsOf = (user: string) => `${encodeURIComponent(user)}/`;
/** The most connections of a conversation. */
const MAX_GRANTS = 100;
const grantsOf = (user: string, thread: string) => callsOf(user) + encodeURIComponent(thread);
const mine = ({ state }: Ctx, user: string) =>
  state
    .map("calls")
    .list(callsOf(user))
    .map(([, call]) => call);
const isDecided = ({ state }: KeptCall) => state === "done" || state === "discarded";
/** Forgets those of the member's calls that `gone` says; whether there were any. */
const forget = (ctx: Ctx, user: string, gone: (call: KeptCall) => boolean) => {
  const all = mine(ctx, user).filter(gone);
  for (const { id } of all) ctx.state.map("calls").delete(callsOf(user) + id);
  return all.length > 0;
};

/** Drafts are files: in tables of their own, their bytes in parts. */
const PART = 1_000_000;
const ready = new WeakSet<object>();
function drafts({ storage }: Ctx) {
  const sql = (query: string, ...values: unknown[]) => storage.sql.exec(query, ...values).toArray();
  if (!ready.has(storage)) {
    sql(`CREATE TABLE IF NOT EXISTS draft (user TEXT NOT NULL, thread TEXT NOT NULL,
      path TEXT NOT NULL, uri TEXT NOT NULL, kind TEXT NOT NULL, size INTEGER NOT NULL, at INTEGER NOT NULL,
      base TEXT NOT NULL, within TEXT NOT NULL, state TEXT NOT NULL, failed TEXT,
      PRIMARY KEY (user, thread, path))`);
    sql(`CREATE TABLE IF NOT EXISTS draft_part (user TEXT NOT NULL, thread TEXT NOT NULL,
      path TEXT NOT NULL, n INTEGER NOT NULL, bytes BLOB NOT NULL,
      PRIMARY KEY (user, thread, path, n))`);
    // what each member decided lately, of files and calls
    sql(`CREATE TABLE IF NOT EXISTS decided (n INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT NOT NULL,
      thread TEXT NOT NULL, command TEXT, about TEXT NOT NULL, accepted INTEGER NOT NULL,
      at INTEGER NOT NULL)`);
    ready.add(storage);
  }
  return sql;
}
/** What was read, in a table of its own: a long conversation reads much. */
const MAX_READS = 5_000;
/** A chat deleted comes back within a day; an hour more, for who is just doing it. */
const COMES_BACK = 25 * 60 * 60_000;
const readsReady = new WeakSet<object>();
function readsIn({ storage }: Ctx) {
  const sql = (query: string, ...values: unknown[]) => storage.sql.exec(query, ...values).toArray();
  if (!readsReady.has(storage)) {
    sql(`CREATE TABLE IF NOT EXISTS kept_read (n INTEGER PRIMARY KEY AUTOINCREMENT,
      user TEXT NOT NULL, thread TEXT NOT NULL, turn INTEGER NOT NULL, key TEXT NOT NULL,
      at INTEGER NOT NULL, body TEXT NOT NULL, gone INTEGER, UNIQUE (user, thread, turn, key))`);
    readsReady.add(storage);
  }
  return sql;
}
const AT = "user = ? AND thread = ? AND path = ?";
type Sql = ReturnType<typeof drafts>;
const dropParts = (sql: Sql, user: string, thread: string, path: string) =>
  sql(`DELETE FROM draft_part WHERE ${AT}`, user, thread, path);
const waitingChanged = (ctx: Ctx, user: string) => ctx.emit(changed(WaitingChanged, { user }));

/** Remembers what a member decided, among the latest. */
const remember = (
  sql: Sql,
  user: string,
  { thread, command, about, accepted, at }: DecidedChange,
) => {
  sql(
    "INSERT INTO decided (user, thread, command, about, accepted, at) VALUES (?, ?, ?, ?, ?, ?)",
    ...[user, thread, command ?? null, about.slice(0, MAX_ABOUT), accepted ? 1 : 0, at],
  );
  sql(
    `DELETE FROM decided WHERE user = ? AND n NOT IN
     (SELECT n FROM decided WHERE user = ? ORDER BY n DESC LIMIT ?)`,
    ...[user, user, MAX_DECIDED],
  );
};

const methods = {
  lately: (ctx, user: string): DecidedChange[] =>
    drafts(ctx)("SELECT * FROM decided WHERE user = ? ORDER BY n DESC", user).map((r) => ({
      thread: String(r.thread),
      ...(r.command === null ? {} : { command: String(r.command) }),
      about: String(r.about),
      accepted: !!r.accepted,
      at: Number(r.at),
    })),
  entries: (ctx, user: string, thread?: string): DraftEntry[] => {
    const sql = drafts(ctx);
    const rows =
      thread === undefined
        ? sql("SELECT * FROM draft WHERE user = ? ORDER BY thread, path", user)
        : sql("SELECT * FROM draft WHERE user = ? AND thread = ? ORDER BY path", user, thread);
    return rows.map((r) => ({
      thread: String(r.thread),
      path: String(r.path),
      uri: String(r.uri),
      kind: r.kind as DraftEntry["kind"],
      size: Number(r.size),
      at: Number(r.at),
      base: String(r.base),
      within: JSON.parse(String(r.within)),
      state: r.state as DraftEntry["state"],
      ...(r.failed === null ? {} : { failed: String(r.failed) }),
    }));
  },
  content: (ctx, user: string, thread: string, path: string, kept?: number): Uint8Array | null => {
    const sql = drafts(ctx);
    const [row] = sql(
      `SELECT size, at FROM draft WHERE ${AT} AND kind = 'file'`,
      user,
      thread,
      path,
    );
    if (!row || (kept !== undefined && Number(row.at) !== kept)) return null;
    const bytes = new Uint8Array(Number(row.size));
    let at = 0;
    for (const r of sql(
      `SELECT bytes FROM draft_part WHERE ${AT} ORDER BY n`,
      user,
      thread,
      path,
    )) {
      const part = new Uint8Array(r.bytes as ArrayBuffer);
      bytes.set(part, at);
      at += part.length;
    }
    return at === bytes.length ? bytes : null;
  },
  put: (ctx, user: string, entry: DraftEntry, content?: Uint8Array): boolean => {
    const { thread, path, uri, kind, size, base, within, state } = entry;
    const sql = drafts(ctx);
    // two versions of one file never have the same time: it is what tells them apart
    const [before] = sql(`SELECT at FROM draft WHERE ${AT}`, user, thread, path);
    const at = Math.max(entry.at, before ? Number(before.at) + 1 : 0);
    const [kept] = sql(
      `SELECT count(*) AS n, coalesce(sum(size), 0) AS size FROM draft
       WHERE user = ? AND thread = ? AND path <> ? AND state = 'waiting'`,
      user,
      thread,
      path,
    );
    if (Number(kept?.n) >= MAX_DRAFT_ENTRIES || Number(kept?.size) + size > MAX_DRAFT) return false;
    // (nothing is awaited in between: they are kept together, or not at all)
    dropParts(sql, user, thread, path);
    sql(
      `INSERT OR REPLACE INTO draft (user, thread, path, uri, kind, size, at, base, within, state)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ...[user, thread, path, uri, kind, size, at, base, JSON.stringify(within), state],
    );
    for (let n = 0; content && n * PART < content.length; n++) {
      const part = content.slice(n * PART, (n + 1) * PART);
      sql("INSERT INTO draft_part VALUES (?, ?, ?, ?, ?)", user, thread, path, n, part);
    }
    waitingChanged(ctx, user);
    return true;
  },
  undraft: (ctx, user: string, thread: string, paths: string[]): void => {
    const sql = drafts(ctx);
    for (const path of paths) {
      dropParts(sql, user, thread, path);
      sql(`DELETE FROM draft WHERE ${AT}`, user, thread, path);
    }
    waitingChanged(ctx, user);
  },
  decide: (
    ctx,
    user: string,
    thread: string,
    entries: Pick<DraftEntry, "path" | "at" | "state" | "failed">[],
  ): void => {
    const sql = drafts(ctx);
    for (const { path, at, state, failed } of entries) {
      const row = sql(
        `UPDATE draft SET state = ?, failed = ?${state === "waiting" ? "" : ", size = 0"}
         WHERE ${AT} AND at = ? RETURNING uri, kind, base`,
        ...[state, failed ?? null, user, thread, path, at],
      );
      if (!row[0] || state === "waiting") continue;
      dropParts(sql, user, thread, path);
      const { uri, kind, base } = row[0] as unknown as DraftEntry;
      // a folder that went with its files is not told apart
      if (!isFolderEntry({ kind, base }))
        remember(sql, user, {
          ...{ thread, about: uri, accepted: state === "accepted", at: Date.now() },
        });
    }
    waitingChanged(ctx, user);
  },
  told: (ctx, user: string, thread: string, paths: string[]): void => {
    const sql = drafts(ctx);
    for (const path of paths)
      sql(`DELETE FROM draft WHERE ${AT} AND state <> 'waiting'`, user, thread, path);
  },
  dropDraft: (ctx, user: string, thread: string): void => {
    const sql = drafts(ctx);
    for (const table of ["draft_part", "draft", "decided"])
      sql(`DELETE FROM ${table} WHERE user = ? AND thread = ?`, user, thread);
    waitingChanged(ctx, user);
  },
  events: (ctx, user: string): SessionEvent[] => read(ctx, user),
  append: (ctx, user: string, added: SessionEvent[]): SessionEvent[] => {
    const events = [...read(ctx, user), ...added].slice(-KEEP);
    write(ctx, user, events);
    ctx.emit(changed(TranscriptChanged, { user }));
    return events;
  },
  drop: (ctx, user: string, taken: SessionEvent[]): SessionEvent[] => {
    // by what they say, not by how many: a turn that ended meanwhile may have pushed the oldest out
    const gone = new Set(taken.map((e) => JSON.stringify(e)));
    const left = read(ctx, user).filter((e) => !gone.has(JSON.stringify(e)));
    write(ctx, user, left);
    ctx.emit(changed(TranscriptChanged, { user }));
    return left;
  },
  clear: (ctx, user: string): SessionEvent[] => {
    const { emit } = ctx;
    write(ctx, user, []);
    emit(changed(TranscriptChanged, { user }));
    return [];
  },
  keep: (ctx, user: string, call: Omit<KeptCall, "id" | "state" | "said">): boolean => {
    const there = mine(ctx, user);
    if (there.filter((c) => !isDecided(c)).length >= MAX_WAITING) return false;
    // outcomes nobody was told: their conversations did not go on
    const old = new Set(
      there
        .filter(isDecided)
        .slice(0, -MAX_WAITING)
        .map((c) => c.id),
    );
    if (old.size) forget(ctx, user, ({ id }) => old.has(id));
    const n = ctx.state.get("next") + 1;
    ctx.state.put("next", n);
    // listed by their keys: in the order they were made
    const id = `c${String(n).padStart(10, "0")}`;
    ctx.state.map("calls").put(callsOf(user) + id, { ...call, id, state: "waiting" });
    ctx.emit(changed(WaitingChanged, { user }));
    return true;
  },
  calls: (ctx, user: string, thread?: string): KeptCall[] =>
    mine(ctx, user).filter((c) => thread === undefined || c.thread === thread),
  take: (ctx, user: string, id: string): KeptCall | null => {
    const call = ctx.state.map("calls").get(callsOf(user) + id);
    if (!call || isDecided(call)) return null;
    // not announced: it is over in a moment, unless the runtime stops
    ctx.state.map("calls").put(callsOf(user) + id, { ...call, state: "failed", said: "" });
    return call;
  },
  settle: (
    ctx,
    user: string,
    id: string,
    became: Pick<KeptCall, "state" | "said" | "changes">,
  ): void => {
    const call = ctx.state.map("calls").get(callsOf(user) + id);
    if (!call) return; // its conversation was deleted meanwhile
    const { said: _, ...bare } = call;
    ctx.state.map("calls").put(callsOf(user) + id, { ...bare, ...became });
    const { thread, command, args } = call;
    if (became.state === "done" || became.state === "discarded")
      remember(drafts(ctx), user, {
        ...{ thread, command, about: linesOf(JSON.parse(args)).split("\n")[0] ?? "" },
        ...{ accepted: became.state === "done", at: Date.now() },
      });
    ctx.emit(changed(WaitingChanged, { user }));
  },
  forget: (ctx, user: string, ids: string[]): void => {
    forget(ctx, user, (c) => isDecided(c) && ids.includes(c.id));
  },
  noteReads: (
    ctx,
    user: string,
    thread: string,
    reads: (Omit<KeptRead, "turn"> & { key: string })[],
  ): void => {
    const sql = readsIn(ctx);
    for (const { key, at, ...body } of reads)
      sql(
        `INSERT INTO kept_read (user, thread, turn, key, at, body) VALUES (?, ?, 0, ?, ?, ?)
          ON CONFLICT (user, thread, turn, key) DO UPDATE SET at = excluded.at, body = excluded.body`,
        user,
        thread,
        key,
        at,
        JSON.stringify(body),
      );
    sql(
      `DELETE FROM kept_read WHERE user = ? AND thread = ? AND n <= (SELECT n FROM kept_read
        WHERE user = ? AND thread = ? ORDER BY n DESC LIMIT 1 OFFSET ${MAX_READS})`,
      user,
      thread,
      user,
      thread,
    );
    sql("DELETE FROM kept_read WHERE gone < ?", Date.now() - COMES_BACK);
  },
  settleReads: (ctx, user: string, thread: string, turn: number): number =>
    readsIn(ctx)(
      "UPDATE kept_read SET turn = ? WHERE user = ? AND thread = ? AND turn = 0 RETURNING n",
      turn,
      user,
      thread,
    ).length,
  reads: (ctx, user: string, thread: string, turn?: number): KeptRead[] =>
    readsIn(ctx)(
      `SELECT at, turn, body FROM kept_read WHERE user = ? AND thread = ?
        ${turn === undefined ? "" : "AND turn = ?"} ORDER BY n DESC LIMIT ${MAX_READS_TOLD + 1}`,
      user,
      thread,
      ...(turn === undefined ? [] : [turn]),
    )
      .map(({ at, turn, body }) => ({
        ...(JSON.parse(String(body)) as Omit<KeptRead, "at" | "turn">),
        at: Number(at),
        turn: Number(turn),
      }))
      .reverse(),
  dropReads: (ctx, user: string, thread: string, forGood: boolean): void => {
    const sql = readsIn(ctx);
    if (forGood) {
      sql("DELETE FROM kept_read WHERE user = ? AND thread = ?", user, thread);
      ctx.state.map("restricted").delete(grantsOf(user, thread));
    } else
      sql("UPDATE kept_read SET gone = ? WHERE user = ? AND thread = ?", Date.now(), user, thread);
  },
  keepReads: (ctx, user: string, thread: string): void => {
    readsIn(ctx)("UPDATE kept_read SET gone = NULL WHERE user = ? AND thread = ?", user, thread);
  },
  restrictedBy: ({ state }, user: string, thread: string): RestrictedSource[] =>
    state.map("restricted").get(grantsOf(user, thread)),
  restrict: (ctx, user: string, thread: string, by: RestrictedSource): void => {
    const marks = ctx.state.map("restricted");
    const known = marks.get(grantsOf(user, thread));
    if (known.some(({ id }) => id === by.id)) return;
    marks.put(grantsOf(user, thread), [...known, { id: by.id, title: by.title }]);
    ctx.emit(changed(GrantsChanged, { user }));
  },
  given: ({ state }, user: string, thread: string): string[] =>
    state.map("grants").get(grantsOf(user, thread)),
  give: (ctx, user: string, thread: string, ids: string[], on: boolean): string[] => {
    const grants = ctx.state.map("grants");
    const others = grants.get(grantsOf(user, thread)).filter((id) => !ids.includes(id));
    const now = on ? [...others, ...new Set(ids)].slice(-MAX_GRANTS) : others;
    if (now.length) grants.put(grantsOf(user, thread), now);
    else grants.delete(grantsOf(user, thread));
    ctx.emit(changed(GrantsChanged, { user }));
    return now;
  },
  dropCalls: (ctx, user: string, thread: string): void => {
    ctx.state.map("grants").delete(grantsOf(user, thread));
    if (forget(ctx, user, (c) => c.thread === thread)) ctx.emit(changed(WaitingChanged, { user }));
  },
} satisfies ServerOf<
  TranscriptsApi & WaitingCallsApi & DraftsApi & GrantsApi & ReadsApi & RestrictedApi,
  typeof state
>; // the gateway's methods, each with its context

export const server = defineServer(methods, { state });
