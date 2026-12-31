// What the databases of a moved application say of themselves. They may come from a person's own
// machine, so a target believes nothing in them: a forged one could name another person's
// application, whose objects it would then reach as its own.

import {
  instanceName,
  LOADED_WORKFLOW,
  loadedWorkflowScopeOf,
  workflowNameOf,
  workflowScopeOf,
} from "@statewalker/core.sdk";
import { type MovedObject, MoveRefused, type MovingHost, type StoredDatabase } from "./host.js";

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

/** The files of the facets that a fragment runs a project's Durable Objects in, named
 * `<class>/<id>`: theirs to fill as they like, and never read as the platform's. The platform's own
 * facets have no "/" in their names. The index (`.facets`) is read as CellB reads it: its magic
 * number, then `[parent u16, length u16, name]` for each facet from 1 on, up to a damaged one. */
function projectFiles(o: MovedObject): Set<string> {
  const out = new Set<string>();
  const bytes = o.files.find((f) => f.name === ".facets")?.bytes;
  if (!bytes) return out;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const seen = new Set<string>();
  /** Whether each facet is a project's, or inside one; the root is 0. */
  const theirs = [false];
  for (let at = 8; at + 4 <= bytes.byteLength; ) {
    const [parent, length] = [view.getUint16(at, true), view.getUint16(at + 2, true)];
    const end = at + 4 + length;
    if (!length || end > bytes.byteLength || parent >= theirs.length) break;
    const name = new TextDecoder().decode(bytes.subarray(at + 4, end));
    if (seen.has(`${parent}/${name}`)) break;
    seen.add(`${parent}/${name}`);
    const its = !!theirs[parent] || (parent === 0 && name.includes("/"));
    if (its) out.add(`.${theirs.length}.sqlite`);
    theirs.push(its);
    at = end;
  }
  return out;
}

/** An object's databases: its own, and its facets' (a supervised object's state is there), but
 * those of a project's code. */
async function stored(host: MovingHost, p: Part, o: MovedObject): Promise<StoredDatabase[]> {
  const out: StoredDatabase[] = [];
  const skipped = p.kind === "fragment" ? projectFiles(o) : new Set<string>();
  for (const f of o.files)
    if (f.name.endsWith(".sqlite") && f.bytes.byteLength && !skipped.has(f.name)) {
      const db = await host.read(f.bytes);
      out.push(db);
      // an index that says otherwise than its table: the object would read what no check here saw
      if (!sound(db)) {
        for (const d of out) d.close();
        throw refuse("a database of it is damaged");
      }
    }
  return out;
}
function sound(db: StoredDatabase): boolean {
  try {
    const said = db.rows("PRAGMA integrity_check");
    return said.length === 1 && said[0]?.integrity_check === "ok";
  } catch {
    return false;
  }
}
/** A table as the platform makes its own: plain columns, and nothing that computes, compares or
 * stores otherwise. */
const COLUMN = String.raw`"?\w+"? (?:text|integer|real|blob)(?: not null)?(?: primary key)?(?: default 0)?`;
const PLAIN = new RegExp(
  String.raw`^create table (?:if not exists )?"?\w+"? ?\( ?${COLUMN}(?: ?, ?(?:${COLUMN}|primary key ?\([\w, ]+\)))* ?\)(?: without rowid)?$`,
);
/** Whether `db` has `table`: a plain one, that answers here what it will answer to the object.
 * Refused: a view or a virtual table in its place, keys that compare otherwise, and a trigger that
 * could write to it once it was checked. */
function has(db: StoredDatabase, table: string): boolean {
  const name = table.toLowerCase();
  const found = db.rows(
    `SELECT type, lower(sql) AS sql FROM sqlite_master WHERE type IN ('table', 'view') AND lower(name) = '${name}'`,
  );
  const triggers = db.rows(
    `SELECT 1 AS yes FROM sqlite_master WHERE type = 'trigger' AND instr(lower(sql), '${name}') > 0`,
  );
  const plain = found.every(
    ({ type, sql }) => type === "table" && PLAIN.test(String(sql).replace(/\s+/g, " ")),
  );
  if (triggers.length || found.length > 1 || !plain)
    throw refuse(`its table ${table} is not one of ours`);
  return !!found.length;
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
 * or says so: `id` and `owner` are the asked ones, never the databases'. `emptied`: the keys of
 * objects that were its own in an earlier move here, and may come without anything in them; the
 * source, which empties them, is told the keys of the others (`named`).
 */
export async function checkArrival(
  host: MovingHost,
  { id, owner }: { id: string; owner: string },
  objects: readonly MovedObject[],
  emptied: ReadonlySet<string> = new Set(),
  named?: Set<string>,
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
    for (const db of await stored(host, p, o))
      try {
        if (p.kind === "runtime") queue.push(...runtimeSays(db, { id, owner }));
        else if (p.kind === "fragment") queue.push(...(await fragmentSays(db, id, p)));
        else await instanceSays(host, db, { id, owner }, p);
      } finally {
        db.close();
      }
  }
  const known = new Set(parts.keys());
  for (const key of known) named?.add(key);
  for (const o of objects)
    if (!known.has(o.cellKey) && !(emptied.has(o.cellKey) && (named || !o.files.length)))
      throw refuse(`${o.cellKey} is no part of ${id}`);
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
