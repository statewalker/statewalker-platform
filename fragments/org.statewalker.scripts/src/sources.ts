// The data sources of a project (statewalker/statewalker-root#1163): a web service, a SQL database
// over HTTP, a folder of any storage mounted here. The project's manifest names them; what each name
// stands for, its address and what it may do, is kept beside the scripts, where an administrator
// connects it, and its key in the owner's vault. A script asks by name: the platform does the asking,
// so the key never reaches the script.

import type { ProjectManifest } from "@statewalker/core.sdk";
import type { Connection, NamedSource, SourceKind, Statement } from "./api.js";
import type { ScriptRequest, ScriptResponse } from "./harness.js";
import { MAX_BODY, SOURCE_KINDS, SOURCE_NAME } from "./limits.js";

/** What a script asks of a source. */
export type SourceAsk =
  | ["fetch", request: ScriptRequest]
  | ["sql", statement: string | string[], values: unknown[]]
  | ["read" | "list" | "delete", path: string]
  | ["write", path: string, bytes: Uint8Array];

/** How long a service or a database may take to answer (ms). */
const PATIENCE = 60_000;
const REDIRECTS = 5;

const LOOPBACK = /^(localhost|127(\.\d+){3}|\[::1\]|.*\.localhost)$/;

// ---- the manifest --------------------------------------------------------------------------------

const entriesOf = (manifest: ProjectManifest | undefined): Record<string, unknown> => {
  const { sources } = (manifest?.scripts ?? {}) as { sources?: unknown };
  return sources && typeof sources === "object" && !Array.isArray(sources)
    ? (sources as Record<string, unknown>)
    : {};
};

/** The sources that a manifest names, with their kinds. */
export function sourcesOf(manifest: ProjectManifest | undefined): Record<string, SourceKind> {
  const named = Object.entries(entriesOf(manifest)).flatMap(([name, its]) => {
    const { kind } = (its ?? {}) as { kind?: unknown };
    const known = SOURCE_KINDS.find((k) => k === kind);
    return known && new RegExp(SOURCE_NAME).test(name) ? [[name, known] as const] : [];
  });
  return Object.fromEntries(named);
}

/** `manifest` with the source `name` of this kind, or without it; the rest stays. */
export function withSource(
  manifest: ProjectManifest,
  name: string,
  kind: SourceKind | undefined,
): ProjectManifest {
  const { [name]: had, ...others } = entriesOf(manifest);
  const sources = kind ? { ...others, [name]: { ...(had as object | undefined), kind } } : others;
  return { ...manifest, scripts: { ...(manifest.scripts as object | undefined), sources } };
}

/** The sources of a project, those its manifest names and those connected, as a list shows them. */
export function listed(
  named: Record<string, SourceKind>,
  connected: Record<string, Connection>,
): NamedSource[] {
  const names = [...new Set([...Object.keys(named), ...Object.keys(connected)])].sort();
  return names.map((name) => {
    const its = connected[name];
    const kind = its?.kind ?? (named[name] as SourceKind);
    return { name, kind, connected: !!its, ...(its && { to: its }) };
  });
}

// ---- a connection --------------------------------------------------------------------------------

/** `text` as the address of a service or a database; throws for one that can't be. */
export function addressOf(text: string, withKey: boolean): string {
  let url: URL;
  try {
    url = new URL(text.trim().replace(/^libsql:/, "https:"));
  } catch {
    throw new Error("The address is no URL");
  }
  if (url.username || url.password || url.search || url.hash)
    throw new Error("The address has only a host and a path: give a key as the key, not in it");
  const near = LOOPBACK.test(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && (near || !withKey)))
    throw new Error("The address begins with https://, so that the key is not sent in clear");
  return url.href;
}

/** `path` under the service at `base`; throws for one that leaves it. */
export function under(base: string, path: string): URL {
  const root = new URL(base);
  if (!root.pathname.endsWith("/")) root.pathname += "/";
  const url = new URL(path.replace(/^\/+/, "./"), root);
  if (url.origin !== root.origin || !`${url.pathname}/`.startsWith(root.pathname))
    throw new Error(`"${path}" is no address of this source`);
  return url;
}

const tooLong = () => new Error(`The answer is too long: at most ${MAX_BODY / 1_000_000} MB`);

/** A body whole, given up as soon as it is too long. */
async function whole(answer: Response): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  let length = 0;
  const reader = answer.body?.getReader();
  for (let part = await reader?.read(); part && !part.done; part = await reader?.read()) {
    parts.push(part.value);
    length += part.value.length;
    if (length <= MAX_BODY) continue;
    await reader?.cancel();
    throw tooLong();
  }
  const all = new Uint8Array(length);
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

/** Headers of a script's request that are the platform's to say, and of an answer that are not for
 * the script: its body comes decoded, and a session of the service is the key's. */
const NOT_ASKED = new Set(["host", "cookie", "content-length", "connection"]);
const NOT_TOLD = new Set(["set-cookie", "content-encoding", "content-length", "transfer-encoding"]);

async function askService(
  { url: base, header, writes }: Extract<Connection, { kind: "service" }>,
  key: string | undefined,
  { url: path, method, headers, body }: ScriptRequest,
  fetching: typeof fetch,
): Promise<ScriptResponse> {
  if (!writes && method !== "GET" && method !== "HEAD")
    throw new Error("This source is only read: an administrator lets scripts send to it");
  const given = new Headers(headers.filter(([name]) => !NOT_ASKED.has(name.toLowerCase())));
  if (key !== undefined) given.set(header ?? "authorization", header ? key : `Bearer ${key}`);
  let url = under(base, path);
  let how: RequestInit = { method, headers: given, ...(body && { body: body as BodyInit }) };
  for (let n = 0; ; n++) {
    const answer = await fetching(url, {
      ...how,
      // the key goes to no other address
      redirect: "manual",
      signal: AbortSignal.timeout(PATIENCE),
    });
    const to = answer.status >= 300 && answer.status < 400 && answer.headers.get("location");
    if (!to) {
      const told = [...answer.headers].filter(([name]) => !NOT_TOLD.has(name.toLowerCase()));
      return { status: answer.status, headers: told, body: await whole(answer) };
    }
    await answer.body?.cancel();
    if (n === REDIRECTS) throw new Error("It redirects without end");
    const next = new URL(to, url);
    url = under(base, next.href);
    const again = answer.status === 307 || answer.status === 308;
    if (!again && method !== "GET" && method !== "HEAD") {
      given.delete("content-type");
      how = { method: "GET", headers: given };
    }
  }
}

// ---- the databases -------------------------------------------------------------------------------

type Row = Record<string, unknown>;

const base64Of = (bytes: Uint8Array) => {
  let text = "";
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text);
};
const bytesOf = (value: unknown): Uint8Array | undefined =>
  value instanceof ArrayBuffer
    ? new Uint8Array(value)
    : ArrayBuffer.isView(value)
      ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
      : undefined;
/** A value as JSON takes it. */
const plain = (value: unknown) => (value instanceof Date ? value.toISOString() : (value ?? null));

/** A value of libSQL's HTTP: a whole number is a text there. */
function argOf(given: unknown): Row {
  const value = plain(given);
  const bytes = bytesOf(value);
  if (bytes) return { type: "blob", base64: base64Of(bytes) };
  if (value === null) return { type: "null" };
  if (typeof value === "boolean") return { type: "integer", value: value ? "1" : "0" };
  if (typeof value === "bigint" || Number.isSafeInteger(value))
    return { type: "integer", value: String(value) };
  if (typeof value === "number") return { type: "float", value };
  if (typeof value === "string") return { type: "text", value };
  throw new Error("A value is a text, a number, a boolean, bytes, a date or null");
}
function cellOf({ type, value, base64 }: { type: string; value?: unknown; base64?: string }) {
  if (type === "null") return null;
  if (type === "integer") {
    const n = Number(value);
    return Number.isSafeInteger(n) ? n : String(value);
  }
  if (type === "blob") return Uint8Array.from(atob(base64 ?? ""), (c) => c.charCodeAt(0));
  return value;
}

const json = (body: unknown, headers: Record<string, string>): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json", ...headers },
  body: JSON.stringify(body),
  // workerd knows no "error" here; an answer that redirects is not `ok`, so it is refused
  redirect: "manual",
  signal: AbortSignal.timeout(PATIENCE),
});

/** What a database's answer says, or why it failed, as it tells. */
async function said(answer: Response): Promise<Row> {
  const text = new TextDecoder().decode(await whole(answer));
  let it: Row | undefined;
  try {
    it = JSON.parse(text);
  } catch {
    // no JSON: a proxy's page, or nothing
  }
  if (answer.ok && it) return it;
  const { message, error, errors } = (it ?? {}) as {
    message?: string;
    error?: string | { message?: string };
    errors?: { message?: string }[];
  };
  const why =
    message ?? (typeof error === "string" ? error : error?.message) ?? errors?.[0]?.message;
  throw new Error(`The database answered ${answer.status}${why ? `: ${why}` : ""}`);
}

/** Where Neon answers SQL over HTTP for a connection string. */
function neonOf(connection: string): string {
  let host = "";
  try {
    // a URL of a scheme that is not the web's has no host on every engine
    host = new URL(connection.replace(/^postgres(ql)?:/, "https:")).hostname;
  } catch {
    // told below
  }
  if (!host.includes(".")) throw new Error("The key is the database's connection string");
  return `https://${host.replace(/^[^.]+\./, "api.")}/sql`;
}

type Protocol = Extract<Connection, { kind: "database" }>["protocol"];

/** The parts of a template as one statement: Postgres marks a value by its number. */
const joined = (protocol: Protocol, parts: readonly string[]) =>
  parts.reduce((all, part, i) => `${all}${protocol === "postgres" ? `$${i}` : "?"}${part}`);

const bearing = (key: string | undefined): Record<string, string> =>
  key === undefined ? {} : { authorization: `Bearer ${key}` };

async function askDatabase(
  { protocol, url = "" }: Extract<Connection, { kind: "database" }>,
  key: string | undefined,
  given: string | string[],
  values: unknown[],
  fetching: typeof fetch,
): Promise<Row[]> {
  const statement = typeof given === "string" ? given : joined(protocol, given);
  const bearer = bearing(key);
  if (protocol === "libsql") {
    const execute = { type: "execute", stmt: { sql: statement, args: values.map(argOf) } };
    const body = { requests: [execute, { type: "close" }] };
    const { results } = (await said(
      await fetching(under(url, "v2/pipeline"), json(body, bearer)),
    )) as { results?: Row[] };
    const [first] = (results ?? []) as {
      type: string;
      error?: { message?: string };
      response?: { result?: Result };
    }[];
    const result = first?.response?.result;
    if (!result) throw new Error(first?.error?.message ?? "The database answered no result");
    return rowsIn(result);
  }
  if (values.some((v) => bytesOf(v))) throw new Error("This database takes no bytes as a value");
  const params = values.map(plain);
  if (protocol === "d1") {
    const answer = (await said(
      await fetching(under(url, "query"), json({ sql: statement, params }, bearer)),
    )) as { success?: boolean; errors?: { message?: string }[]; result?: { results?: Row[] }[] };
    if (!answer.success) throw new Error(answer.errors?.[0]?.message ?? "The statement failed");
    return answer.result?.at(-1)?.results ?? [];
  }
  if (key === undefined) throw new Error("The database needs its connection string, as the key");
  const headers = { "neon-connection-string": key };
  const answer = (await said(
    await fetching(neonOf(key), json({ query: statement, params }, headers)),
  )) as { rows?: Row[] };
  return answer.rows ?? [];
}

/** libSQL's result of a statement. */
interface Result {
  cols: { name: string }[];
  rows: Parameters<typeof cellOf>[0][][];
}
const rowsIn = ({ cols, rows }: Result): Row[] =>
  rows.map((row) =>
    Object.fromEntries(row.map((cell, i) => [cols[i]?.name ?? String(i), cellOf(cell)])),
  );

/** Runs all statements or none. */
async function transact(
  { protocol, url = "" }: Extract<Connection, { kind: "database" }>,
  key: string | undefined,
  statements: readonly Statement[],
  fetching: typeof fetch,
): Promise<Row[][]> {
  const all = statements.map(({ sql, values }) => ({ sql: joined(protocol, sql), values }));
  if (protocol === "libsql") {
    // each goes on when the one before went well; what was not committed is taken back
    const ok = (step: number) => ({ type: "ok", step });
    const last = all.length + 1;
    const steps = [
      { stmt: { sql: "begin immediate" } },
      ...all.map(({ sql, values }, i) => ({
        condition: ok(i),
        stmt: { sql, args: values.map(argOf) },
      })),
      { condition: ok(last - 1), stmt: { sql: "commit" } },
      {
        condition: { type: "and", conds: [ok(0), { type: "not", cond: ok(last) }] },
        stmt: { sql: "rollback" },
      },
    ];
    const body = { requests: [{ type: "batch", batch: { steps } }, { type: "close" }] };
    const { results } = (await said(
      await fetching(under(url, "v2/pipeline"), json(body, bearing(key))),
    )) as { results?: Row[] };
    const [first] = (results ?? []) as {
      error?: { message?: string };
      response?: {
        result?: {
          step_results: (Result | null)[];
          step_errors: ({ message?: string } | null)[];
        };
      };
    }[];
    const result = first?.response?.result;
    const wrong = first?.error ?? result?.step_errors.find((e) => e);
    if (wrong || !result?.step_results[last])
      throw new Error(wrong?.message ?? "The database answered no result");
    return result.step_results.slice(1, last).map((r) => (r ? rowsIn(r) : []));
  }
  const queries = all.map(({ sql, values }) => {
    if (values.some((v) => bytesOf(v))) throw new Error("This database takes no bytes as a value");
    return { sql, params: values.map(plain) };
  });
  if (protocol === "d1") {
    const answer = (await said(
      await fetching(under(url, "query"), json({ batch: queries }, bearing(key))),
    )) as { success?: boolean; errors?: { message?: string }[]; result?: { results?: Row[] }[] };
    if (!answer.success || answer.result?.length !== all.length)
      throw new Error(answer.errors?.[0]?.message ?? "The statements failed");
    return answer.result.map((r) => r.results ?? []);
  }
  if (key === undefined) throw new Error("The database needs its connection string, as the key");
  const body = { queries: queries.map(({ sql, params }) => ({ query: sql, params })) };
  const answer = (await said(
    await fetching(neonOf(key), json(body, { "neon-connection-string": key })),
  )) as { results?: { rows?: Row[] }[] };
  if (answer.results?.length !== all.length) throw new Error("The database answered no result");
  return answer.results.map((r) => r.rows ?? []);
}

/** Why a source gave nothing, by its name, and without its key. */
const unanswered = (name: string, key: string | undefined, e: unknown) => {
  const text = String((e as Error)?.message ?? e);
  return new Error(`The source "${name}": ${key ? text.replaceAll(key, "•••") : text}`);
};

/** What a database answers to statements that are run all or not at all, asked with its key. */
export async function askTransaction(
  name: string,
  to: Extract<Connection, { kind: "database" }>,
  key: string | undefined,
  statements: readonly Statement[],
  fetching: typeof fetch = (...args) => fetch(...args),
): Promise<Row[][]> {
  try {
    return await transact(to, key, statements, fetching);
  } catch (e) {
    throw unanswered(name, key, e);
  }
}

/** What a service or a database answers a script, asked with its key; the key is in no message. */
export async function askSource(
  name: string,
  to: Exclude<Connection, { kind: "folder" }>,
  key: string | undefined,
  ask: SourceAsk,
  fetching: typeof fetch = (...args) => fetch(...args),
): Promise<unknown> {
  const [what] = ask;
  try {
    if (to.kind === "service" && what === "fetch")
      return await askService(to, key, ask[1], fetching);
    if (to.kind === "database" && what === "sql")
      return await askDatabase(to, key, ask[1], ask[2], fetching);
  } catch (e) {
    throw unanswered(name, key, e);
  }
  throw notOf(name, to.kind, what);
}

const HAS: Record<SourceKind, string> = {
  service: "a web service: use its fetch",
  database: "a database: use its sql",
  folder: "a folder: use its read, list, write and delete",
};
export const notConnected = (name: string) =>
  new Error(
    `The source "${name}" is not connected: an administrator connects it, in the view of the variables and the grant`,
  );
export const notOf = (name: string, kind: SourceKind, what: string) =>
  new Error(`The source "${name}" has no "${what}", it is ${HAS[kind]}`);
