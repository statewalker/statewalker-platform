// A whole application moved, running, from one host to another
// (statewalker/statewalker-root#1222; ADR one-active-place). Both ends are hosts that run the
// application's Worker on CellB, whose `runtime.moves` stops chosen objects, carries them and opens
// them elsewhere. That is the host's, not the Worker's: no Durable Object may reach it, so this
// module sits beside the Worker, in the tab's worker (core.host.browser) and in the server's process
// (devkit.app.node), over what each gives it (`MovingHost`).
//
//   the source (`departures`)                     the target (`arrivals`), under /moves/
//   parts of the runtime
//   canTake? ──────────────────────────────────►  its Worker's public API
//   stop the objects
//   receive ───────────────────────────────────►  checked, stored, closed
//   hand over: from here only the target may
//   open ──────────────────────────────────────►  active: jobs and alarms go on
//
// Every step may be repeated with the same move id. Before the hand-over the source undoes the move
// alone; after it, it repeats `open` until it is answered.
//
// The databases come from a person's own machine, so the target believes nothing they say of
// themselves (`checkArrival`): a forged one could name another person's application, whose objects
// it would then reach as its own.

import {
  instanceName,
  LOADED_WORKFLOW,
  loadedWorkflowScopeOf,
  workflowNameOf,
  workflowScopeOf,
} from "@statewalker/core.sdk";
import type { RuntimeParts, TakeAnswer, TakeReason } from "./parts.js";
import { apiPath } from "./rpc.js";

export type { RuntimeParts, TakeAnswer, TakeReason };

/** An object on its way (CellB's `MovedObject`). */
export interface MovedObject {
  cellKey: string;
  uniqueKey: string;
  name?: string;
  alarm?: number;
  history: string[];
  files: { name: string; bytes: Uint8Array; sha256: string }[];
}

/** What CellB's `stop` answers and `receive` takes. */
export interface MovedObjects {
  format: "cellb-move/1";
  moveId: string;
  from?: string;
  at: string;
  objects: MovedObject[];
}

interface MoveRecord {
  direction: "out" | "in";
  state: string;
  /** What the objects were sent as coming from (`MovedObjects.from`). */
  peer?: string;
}

/** CellB's `runtime.moves`, as far as a move here uses it. */
export interface ObjectMoves {
  stop(
    moveId: string,
    objects: ({ binding: string; name: string } | { workflow: string; instance: string })[],
    options?: { from?: string; to?: string; graceMs?: number },
  ): Promise<MovedObjects>;
  handOver(moveId: string): Promise<unknown>;
  receive(moved: MovedObjects): Promise<unknown>;
  open(moveId: string): Promise<unknown>;
  cancel(moveId: string): Promise<unknown>;
  get(moveId: string): MoveRecord | undefined;
}

/** A database read from its bytes. */
export interface StoredDatabase {
  rows(sql: string): Record<string, unknown>[];
  close(): void;
}

/** What a host gives the moves to and from it. */
export interface MovingHost {
  /** The application's Worker (its edge). */
  fetch(request: Request): Promise<Response>;
  moves: ObjectMoves;
  /** An object of the Worker's, as its other objects call it. */
  object(
    kind: "runtime" | "profile",
    name: string,
  ): { call(method: string, args: unknown[]): Promise<unknown> };
  read(bytes: Uint8Array): Promise<StoredDatabase> | StoredDatabase;
  /** V8's structured clone, which a Workflow's instance stores its records in: a target needs it
   * (`arrivals`), as it believes no database it did not check. */
  deserialize?(bytes: Uint8Array): unknown;
}

// ---- what a move carries over HTTP -------------------------------------------------------------

const MAGIC = "sw-move1";

interface Sent {
  parts: RuntimeParts;
  moved: MovedObjects;
}

/** A move's objects as one body: a JSON head, then every file's bytes one after the other. */
export function encodeMove({ parts, moved }: Sent): Uint8Array<ArrayBuffer> {
  const files = moved.objects.flatMap((o) => o.files);
  const head = new TextEncoder().encode(
    JSON.stringify({
      parts,
      moved: {
        ...moved,
        objects: moved.objects.map((o) => ({
          ...o,
          files: o.files.map(({ name, sha256, bytes }) => ({
            name,
            sha256,
            size: bytes.byteLength,
          })),
        })),
      },
    }),
  );
  const start = MAGIC.length + 4 + head.byteLength;
  const out = new Uint8Array(files.reduce((n, f) => n + f.bytes.byteLength, start));
  out.set(new TextEncoder().encode(MAGIC));
  new DataView(out.buffer).setUint32(MAGIC.length, head.byteLength);
  out.set(head, MAGIC.length + 4);
  let at = start;
  for (const { bytes } of files) {
    out.set(bytes, at);
    at += bytes.byteLength;
  }
  return out;
}

export function decodeMove(body: Uint8Array): Sent {
  const bad = () => new MoveRefused(400, "Not a move");
  if (new TextDecoder().decode(body.subarray(0, MAGIC.length)) !== MAGIC) throw bad();
  const size = new DataView(body.buffer, body.byteOffset).getUint32(MAGIC.length);
  let at = MAGIC.length + 4 + size;
  try {
    const { parts, moved } = JSON.parse(
      new TextDecoder().decode(body.subarray(MAGIC.length + 4, at)),
    );
    for (const o of moved.objects)
      for (const f of o.files) {
        if (!Number.isInteger(f.size) || f.size < 0 || at + f.size > body.byteLength) throw bad();
        f.bytes = body.slice(at, at + f.size);
        at += f.size;
        delete f.size;
      }
    return { parts, moved };
  } catch {
    throw bad();
  }
}

/** A move refused, or a step that failed on the other host, with the status it answers. */
export class MoveRefused extends Error {
  readonly status: number;
  readonly reasons?: TakeReason[];
  constructor(status: number, message: string, reasons?: TakeReason[]) {
    super(message);
    this.status = status;
    if (reasons) this.reasons = reasons;
  }
}

// ---- what is in the databases ------------------------------------------------------------------

const sha256 = async (bytes: Uint8Array) =>
  new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>));
const toHex = (bytes: Uint8Array) =>
  [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");

/** The id of the object `name` of the namespace `uniqueKey`, as workerd and CellB derive it. */
export async function objectId(uniqueKey: string, name: string): Promise<string> {
  const text = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    (await sha256(text.encode(uniqueKey))) as Uint8Array<ArrayBuffer>,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = async (data: Uint8Array) =>
    new Uint8Array(await crypto.subtle.sign("HMAC", key, data as Uint8Array<ArrayBuffer>)).slice(
      0,
      16,
    );
  const first = await mac(text.encode(name));
  return toHex(first) + toHex(await mac(first));
}

/** An object the runtime is made of: how CellB is asked for it, and how its key ends. */
type Part =
  | { kind: "runtime" | "fragment"; name: string; fragment?: string; key?: string }
  | { kind: "workflow"; name: string; workflow: string };

const storageOf = (p: Part) =>
  p.kind === "workflow"
    ? `miniflare-workflows-${p.workflow}`
    : p.kind === "runtime"
      ? "AppRuntimeDO"
      : "FragmentDO";

/** An object's databases: its own, and its facets' (a supervised object's state is there). */
async function stored(host: MovingHost, o: MovedObject): Promise<StoredDatabase[]> {
  const out: StoredDatabase[] = [];
  for (const f of o.files)
    if (f.name.endsWith(".sqlite") && f.bytes.byteLength) out.push(await host.read(f.bytes));
  return out;
}
/** Whether `db` has `table`: a plain one, that answers here what it will answer to the object.
 * Refused: a view in its place, keys that compare otherwise, and a trigger that could write to it
 * once it was checked. */
function has(db: StoredDatabase, table: string): boolean {
  const name = table.toLowerCase();
  const [found] = db.rows(
    `SELECT type, lower(sql) AS sql FROM sqlite_master WHERE type IN ('table', 'view') AND lower(name) = '${name}'`,
  );
  const triggers = db.rows(
    `SELECT 1 AS yes FROM sqlite_master WHERE type = 'trigger' AND instr(lower(sql), '${name}') > 0`,
  );
  const plain = found?.type === "table" && !/collate|generated|\bas\b/.test(String(found.sql));
  if (triggers.length || (found && !plain)) throw refuse(`its table ${table} is not one of ours`);
  return !!found;
}
/** Every row, a key given twice too: which one the object would read is not ours to guess. */
const kvOf = (db: StoredDatabase): [string, unknown][] =>
  has(db, "kv")
    ? db.rows("SELECT k, v FROM kv").map((r) => [String(r.k), JSON.parse(String(r.v))])
    : [];

const refuse = (why: string) => new MoveRefused(400, `This is not the application it says: ${why}`);

type Config = { id?: string; owner?: string };

/** Reads what the objects of runtime `id` say of themselves, and answers the parts they name that
 * are not among them (made since the list, or left out). Throws when one is another application's,
 * or says so: `id` and `owner` are the asked ones, never the databases'. */
export async function checkArrival(
  host: MovingHost,
  { id, owner }: { id: string; owner: string },
  objects: readonly MovedObject[],
): Promise<Part[]> {
  /** Every part the databases name, itself found among `objects` or not. */
  const parts = new Map<string, Part>();
  const missing: Part[] = [];
  const wanted = async (p: Part) => {
    const uniqueKeys = new Set(
      objects.filter((o) => o.cellKey.startsWith(`${storageOf(p)}/`)).map((o) => o.uniqueKey),
    );
    for (const u of uniqueKeys) {
      const key = `${storageOf(p)}/${await objectId(u, p.name)}`;
      const o = objects.find((x) => x.cellKey === key);
      if (o) return { key, o };
    }
    return { key: `${storageOf(p)}/?${p.name}`, o: undefined };
  };
  const queue: Part[] = [{ kind: "runtime", name: id }];
  for (let p = queue.shift(); p; p = queue.shift()) {
    const { key, o } = await wanted(p);
    if (parts.has(key)) continue;
    parts.set(key, p);
    if (!o) {
      missing.push(p);
      continue;
    }
    if (o.name !== undefined && o.name !== p.name) throw refuse(`${p.name} goes by ${o.name}`);
    for (const db of await stored(host, o))
      try {
        if (p.kind === "runtime") queue.push(...runtimeSays(db, { id, owner }));
        else if (p.kind === "fragment") queue.push(...(await fragmentSays(db, id, p)));
        else await instanceSays(host, db, { id, owner }, p);
      } finally {
        db.close();
      }
  }
  const known = new Set(parts.keys());
  for (const o of objects)
    if (!known.has(o.cellKey)) throw refuse(`${o.cellKey} is no part of ${id}`);
  return missing;
}

/** A runtime's database: its configuration, one that waits too, names this application. */
function runtimeSays(db: StoredDatabase, { id, owner }: { id: string; owner: string }): Part[] {
  const out: Part[] = [];
  const check = (c: Config | undefined) => {
    if (c && (c.id !== id || c.owner !== owner)) throw refuse(`its configuration is of ${c.id}`);
  };
  for (const [k, v] of kvOf(db)) {
    if (k === "config") check(v as Config);
    else if (k === "pending") check((v as { config?: Config } | null)?.config);
    else if (k === "instances")
      for (const fragment of v as string[])
        out.push({ kind: "fragment", name: instanceName(id, fragment), fragment });
  }
  return out;
}

/** A fragment instance's: whose it is, its keyed instances, the Workflow instances it started. */
async function fragmentSays(
  db: StoredDatabase,
  id: string,
  p: { fragment?: string; key?: string },
): Promise<Part[]> {
  const fragment = p.fragment ?? "";
  const out: Part[] = [];
  const keys = "_instances/";
  for (const [k, v] of kvOf(db)) {
    if (k === "_self") {
      const self = v as { appRuntime?: string; fragmentId?: string; key?: string };
      if (self.appRuntime !== id || self.fragmentId !== fragment || self.key !== p.key)
        throw refuse(`an instance of ${fragment} is of ${self.appRuntime}`);
    } else if (k.startsWith(keys) && p.key === undefined) {
      const key = k.slice(keys.length);
      out.push({ kind: "fragment", name: instanceName(id, fragment, key), fragment, key });
    }
  }
  const started = [
    ...(has(db, "_job") ? db.rows("SELECT * FROM _job WHERE workflow IS NOT NULL") : []),
    ...(has(db, "_workflow_instance") ? db.rows("SELECT * FROM _workflow_instance") : []),
  ];
  for (const r of started) {
    const workflow = String(r.workflow);
    const loaded = Number(r.loaded ?? 0) === 1;
    const scope = await (loaded
      ? loadedWorkflowScopeOf(id, fragment, workflow)
      : workflowScopeOf(id));
    out.push({
      kind: "workflow",
      name: `${scope}${r.id}`,
      workflow: loaded ? LOADED_WORKFLOW : workflowNameOf(fragment, workflow),
    });
  }
  return out;
}

/** A Workflow instance's: every record names this instance, and its parameters, sealed with whose
 * they are (core.sdk workflows.ts), this application. */
async function instanceSays(
  host: MovingHost,
  db: StoredDatabase,
  { id, owner }: { id: string; owner: string },
  p: { name: string },
): Promise<void> {
  const { deserialize } = host;
  if (!deserialize || !has(db, "_cf_KV")) return;
  for (const { key, value } of db.rows("SELECT key, value FROM _cf_KV")) {
    const k = String(key);
    if (k !== "meta" && !k.startsWith("l:")) continue;
    const r = deserialize(new Uint8Array(value as Uint8Array)) as {
      id?: unknown;
      instanceId?: unknown;
      params?: Record<string, { appRuntime?: string; code?: { owner?: string } } | undefined>;
    };
    if ((k === "meta" ? r.id : r.instanceId) !== p.name) throw refuse(`${p.name} is another job`);
    if (r.params === undefined) continue;
    const seal = r.params?.["statewalker.workflow"];
    if (seal?.appRuntime !== id || (seal.code && seal.code.owner !== owner))
      throw refuse(`${p.name} is a job of ${seal?.appRuntime}`);
  }
}

// ---- the target --------------------------------------------------------------------------------

/** `/moves/<runtime>/<move id>/<step>`. */
const STEP = /^\/moves\/([^/]+)\/([^/]+)\/(receive|open|cancel)$/;
export const movePath = (runtime: string, moveId: string, step: "receive" | "open" | "cancel") =>
  `/moves/${encodeURIComponent(runtime)}/${encodeURIComponent(moveId)}/${step}`;

/** Asks a host's Worker whether it takes `parts` from the bearer of `authorization`. */
async function askTake(
  send: (path: string, init: RequestInit) => Promise<Response>,
  parts: RuntimeParts,
): Promise<TakeAnswer> {
  const res = await send(apiPath("runtime", "canTake", parts.id), {
    method: "POST",
    body: JSON.stringify({ args: [parts] }),
  });
  const reply = (await res.json().catch(() => ({}))) as {
    value?: TakeAnswer;
    error?: { message?: string };
  };
  if (!res.ok || !reply.value)
    throw new MoveRefused(
      res.status === 200 ? 502 : res.status,
      reply.error?.message ?? "No answer",
    );
  return reply.value;
}

const firm = (reasons: readonly TakeReason[]) => reasons.filter((r) => !r.optional);
const words = (reasons: readonly TakeReason[]) => reasons.map((r) => r.message).join("; ");

/** The most a move may carry: what a host holds in memory at once. */
const MAX_MOVE = 512 * 1024 * 1024;

/** A request's body, up to the most a move may carry. */
async function bodyOf(request: Request): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of (request.body ?? []) as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > MAX_MOVE) throw new MoveRefused(413, "The application is too large to move");
    chunks.push(chunk);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.byteLength;
  }
  return out;
}

/** The target's end: answers the requests under `/moves/`, undefined for any other. */
export function arrivals(
  host: MovingHost & Required<Pick<MovingHost, "deserialize">>,
): (request: Request) => Promise<Response | undefined> {
  /** Whether the caller may bring an application to this address: the Worker decides. */
  const mayBring = async (request: Request, runtime: string, parts?: RuntimeParts) => {
    const owner = runtime.split("/")[0] ?? "";
    const { reasons } = await askTake(
      (path, init) =>
        host.fetch(
          new Request(new URL(path, request.url), {
            ...init,
            headers: { authorization: request.headers.get("authorization") ?? "" },
          }),
        ),
      parts ?? {
        id: runtime,
        owner,
        application: { id: "", version: "" },
        fragments: [],
        storages: [],
        objects: [],
        workflows: [],
        unlisted: [],
        bytes: 0,
      },
    );
    const no = parts ? firm(reasons) : reasons.filter((r) => r.kind === "permission");
    if (no.length)
      throw new MoveRefused(no.some((r) => r.kind === "permission") ? 403 : 409, words(no), no);
  };
  /** The move `moveId`, if it brings the application at this address: `receive` stored so. */
  const brings = (runtime: string, moveId: string) => {
    const move = host.moves.get(moveId);
    return move?.direction === "in" && move.peer === runtime;
  };
  const steps = {
    async receive(request: Request, runtime: string, moveId: string) {
      await mayBring(request, runtime); // before its body is read
      const { parts, moved } = decodeMove(await bodyOf(request));
      if (parts?.id !== runtime || moved?.moveId !== moveId)
        throw new MoveRefused(400, "Not this move");
      await mayBring(request, runtime, parts);
      const missing = await checkArrival(host, parts, moved.objects);
      if (missing.length) throw refuse(`${missing[0]?.name} is missing`);
      await host.moves.receive({ ...moved, from: runtime });
    },
    async open(request: Request, runtime: string, moveId: string) {
      await mayBring(request, runtime);
      if (!brings(runtime, moveId)) throw new MoveRefused(404, "No such move");
      await host.moves.open(moveId);
      await host.object("runtime", runtime).call("arrived", []);
    },
    async cancel(request: Request, runtime: string, moveId: string) {
      await mayBring(request, runtime);
      if (brings(runtime, moveId)) await host.moves.cancel(moveId);
    },
  };
  return async (request) => {
    const step = STEP.exec(new URL(request.url).pathname);
    if (!step || request.method !== "POST") return undefined;
    const [, runtime = "", moveId = "", name] = step.map((s) => decodeURIComponent(s));
    try {
      await steps[name as keyof typeof steps](request, runtime, moveId);
      return Response.json({ value: null });
    } catch (e) {
      const status = e instanceof MoveRefused ? e.status : 500;
      return Response.json(
        {
          error: {
            code: status === 403 ? "forbidden" : status === 500 ? "internal" : "refused",
            message: (e as Error)?.message ?? String(e),
            ...(e instanceof MoveRefused && e.reasons ? { data: { reasons: e.reasons } } : {}),
          },
        },
        { status },
      );
    }
  };
}

// ---- the source --------------------------------------------------------------------------------

/** A move as its source keeps it, from before the first step on. */
export interface Departure {
  moveId: string;
  runtime: string;
  /** The other host's address, and the application's page there. */
  to: string;
  /** `leaving`: not handed over, undone if it stops here; `undone`: it goes on here, and the other
   * host may still hold what it received; `opening`: the other host has it and has not said it is
   * active; `gone`: it is active there. */
  state: "leaving" | "undone" | "opening" | "gone";
  at: string;
}

/** Where a source keeps its departures: one per runtime, the last. */
export interface DepartureLog {
  get(runtime: string): Promise<Departure | undefined>;
  put(departure: Departure): Promise<void>;
  delete(runtime: string): Promise<void>;
  list(): Promise<Departure[]>;
}

export interface MoveRequest {
  runtime: string;
  /** The other host's address. */
  to: string;
  /** The owner's token on this host, and on the other. */
  token: string;
  theirToken: string;
  /** Go without what can't move (`TakeReason.optional`). */
  without?: boolean;
}

export type MoveAnswer = { ok: true; departure: Departure } | { ok: false; reasons: TakeReason[] };

/** How many times the list of parts is made again, when the application made another meanwhile. */
const LISTS = 3;

/** The source's end. `send`: how this host reaches the other (`fetch`). */
export function departures(
  host: MovingHost,
  log: DepartureLog,
  send: (request: Request) => Promise<Response> = (r) => fetch(r),
) {
  const theirs =
    ({ to, theirToken }: { to: string; theirToken: string }) =>
    (path: string, init: RequestInit) =>
      send(
        new Request(new URL(path, to), {
          ...init,
          headers: { ...init.headers, authorization: `Bearer ${theirToken}` },
        }),
      );
  const step = async (
    d: { runtime: string; moveId: string; to: string; theirToken: string },
    name: "receive" | "open" | "cancel",
    body?: Uint8Array<ArrayBuffer>,
  ) => {
    const res = await theirs(d)(movePath(d.runtime, d.moveId, name), {
      method: "POST",
      ...(body ? { body, headers: { "content-type": "application/octet-stream" } } : {}),
    });
    const reply = (await res.json().catch(() => undefined)) as
      | { error?: { message?: string; data?: { reasons?: TakeReason[] } } }
      | undefined;
    if (res.ok && reply && !reply.error) return;
    const { message, data } = reply?.error ?? {};
    throw new MoveRefused(
      res.ok ? 502 : res.status,
      message ?? `${new URL(d.to).host} takes no applications`,
      data?.reasons,
    );
  };
  const partsOf = async (runtime: string, token: string): Promise<RuntimeParts> => {
    const res = await host.fetch(
      new Request(new URL(apiPath("runtime", "parts", runtime), "http://local"), {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ args: [] }),
      }),
    );
    const reply = (await res.json()) as { value?: RuntimeParts; error?: { message?: string } };
    if (!reply.value) throw new MoveRefused(res.status, reply.error?.message ?? "No answer");
    return reply.value;
  };
  /** Stops everything the application is made of. What it made after `parts` listed it shows in
   * the stopped databases: then all go on, and it is listed again. */
  const stop = async (parts: RuntimeParts, moveId: string, d: MoveRequest) => {
    for (let n = 0; n < LISTS; n++) {
      const its = n ? await partsOf(d.runtime, d.token) : parts;
      const id = n ? `${moveId}.${n}` : moveId;
      const moved = await host.moves.stop(
        id,
        [
          ...its.objects.map(({ kind, name }) => ({ binding: kind.toUpperCase(), name })),
          ...its.workflows,
        ],
        { to: d.to },
      );
      try {
        if (!(await checkArrival(host, its, moved.objects)).length) return { parts: its, moved };
      } catch (e) {
        await host.moves.cancel(id);
        throw e;
      }
      await host.moves.cancel(id);
    }
    throw new MoveRefused(409, "The application is too busy to move now: try again in a while");
  };
  /** The last step, repeated until it is answered: whoever calls tries again later. */
  const finish = async (d: Departure, theirToken: string): Promise<Departure> => {
    await step({ ...d, theirToken }, "open");
    const gone: Departure = { ...d, state: "gone", at: new Date().toISOString() };
    await log.put(gone);
    return gone;
  };
  return {
    /** What the other host says of this application, before anything is stopped. */
    async ask(d: MoveRequest): Promise<TakeAnswer> {
      return askTake(theirs(d), await partsOf(d.runtime, d.token));
    },

    /** Moves the application. Refused, or failed before the hand-over, it goes on here; failed
     * after, it is the other host's, and `resume` finishes the move. */
    async move(d: MoveRequest): Promise<MoveAnswer> {
      const parts = await partsOf(d.runtime, d.token);
      const { reasons } = await askTake(theirs(d), parts);
      const no = d.without ? firm(reasons) : reasons;
      if (no.length) return { ok: false, reasons: no };
      // what the other host still holds of a move undone while it could not be reached
      const before = await log.get(d.runtime);
      if (before?.state === "undone") await step({ ...before, theirToken: d.theirToken }, "cancel");
      const { parts: its, moved } = await stop(parts, crypto.randomUUID(), d);
      const { moveId } = moved;
      const departure: Departure = {
        moveId,
        runtime: d.runtime,
        to: d.to,
        state: "leaving",
        at: moved.at,
      };
      const there = { ...d, moveId };
      try {
        await log.put(departure);
        await step(there, "receive", encodeMove({ parts: its, moved }));
        // said before it is done: a stop between the two is seen in what CellB keeps
        await log.put({ ...departure, state: "opening" });
        await host.moves.handOver(moveId);
      } catch (e) {
        await this.undo(departure, d.theirToken);
        if (e instanceof MoveRefused && e.reasons) return { ok: false, reasons: e.reasons };
        throw e;
      }
      await host
        .object("profile", its.owner)
        .call("unlistRuntime", [d.runtime])
        .catch(() => {});
      return {
        ok: true,
        departure: await finish({ ...departure, state: "opening" }, d.theirToken),
      };
    },

    /** Undoes a move that was not handed over: the application goes on here at once; the other
     * host forgets it when it can be reached (`theirToken`). */
    async undo(d: Departure, theirToken?: string): Promise<void> {
      await host.moves.cancel(d.moveId);
      await log.put({ ...d, state: "undone" });
      if (!theirToken) return;
      await step({ ...d, theirToken }, "cancel").then(
        () => log.delete(d.runtime),
        () => {},
      );
    },

    /** Where the application is, when it left here; a move that stopped before the hand-over (the
     * page closed) is undone first. */
    async state(runtime: string): Promise<Departure | undefined> {
      const d = await log.get(runtime);
      if (d?.state === "undone") return undefined;
      if (!d || d.state === "gone") return d;
      if (host.moves.get(d.moveId)?.state === "handed-over") return { ...d, state: "opening" };
      await this.undo(d);
      return undefined;
    },

    /** Finishes a move whose last step was not answered. */
    async resume(runtime: string, theirToken: string): Promise<Departure | undefined> {
      const d = await this.state(runtime);
      return d?.state === "opening" ? finish(d, theirToken) : d;
    },
  };
}

/** What a page asks of the host that runs its application, by POST: `MoveRequest` for `ask` and
 * `move`, `{ runtime, theirToken }` for `resume`, `{ runtime }` for `state`. */
export const DEPARTURE_PATH = "/departures/";

/** Answers those, undefined for any other request. For a host only its own page can ask (a tab):
 * nothing here checks who asks. */
export function departureRoutes(ends: ReturnType<typeof departures>) {
  const does: Record<string, (body: MoveRequest) => Promise<unknown>> = {
    ask: (d) => ends.ask(d),
    move: (d) => ends.move(d),
    state: ({ runtime }) => ends.state(runtime),
    resume: ({ runtime, theirToken }) => ends.resume(runtime, theirToken),
  };
  return async (request: Request): Promise<Response | undefined> => {
    const { pathname } = new URL(request.url);
    if (request.method !== "POST" || !pathname.startsWith(DEPARTURE_PATH)) return undefined;
    const name = pathname.slice(DEPARTURE_PATH.length);
    const act = Object.hasOwn(does, name) ? does[name] : undefined;
    if (!act) return undefined;
    try {
      return Response.json({ value: (await act(await request.json())) ?? null });
    } catch (e) {
      const status = e instanceof MoveRefused ? e.status : 502;
      const message = String((e as Error)?.message ?? e);
      return Response.json({ error: { code: "not-moved", message } }, { status });
    }
  };
}
