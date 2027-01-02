// PROTOTYPE: the platform's one edge (the consolidated spec's §5.4, §12, T1 and T2), host-free:
// the Worker's fetch, the in-process host and the dev server all answer through it.
//
// Everything of an app runtime is under its one prefix, /runtimes/<user>/<name>/
// (statewalker/statewalker-root#834):
//   POST <prefix>/api/<method>  { args } -> { value } | { error: { code, message, data? } }
//        the app runtime's public methods only (rpc.ts METHODS.runtime.public)
//   GET  <prefix>/content?uri=<resource uri>   a resource's bytes, typed; a range of them (`Range`)
//   PUT  <prefix>/content?uri=…                body: its new bytes
//   POST <prefix>/attach  -> { value: AttachSnapshot }   a client's attach (#739)
//   GET  <prefix>/ws/runtime|events|storage   the WebSocket upgrades (the view hub, an attached
//        client's events, and the page's own connection: its storages and its vault), to the
//        runtime's Durable Object
//   POST <prefix>/mcp   the runtime's `mcp`-exposed commands as an MCP server (mcp.ts)
//   POST <prefix>/commands/<id>  <arguments> -> { value }   a command exposed to "http"
//   ANY  <prefix>/http/<fragment id>/<path>  -> <value>     a command's declared route
//        (`http: { method, path }`): its arguments the path's parameters, the query's and the
//        body's (a JSON object). Both run through `entry`, as the JSON API does.
//   ANY  <prefix>/fragments/<id>/<path>   forwarded to fragment <id>'s server half (its `fetch`,
//        #813) as data: method, path, query, headers (never `Authorization` or `Cookie`: the
//        token stays here) and body; its reply { status, headers, body } is the response
//   GET  <prefix>/.well-known/openapi.json   the runtime's OpenAPI document, filtered to what
//        the caller may call (the runtime's `openapi`)
// Outside it:
//   GET  /.well-known/host.json   the host's routes and how to sign in; with a valid token, who
//        the caller is; over a peer, only what crosses peers. Never a 401.
//   POST /auth/dev-login  { user } -> { token }   only when AUTH_DEV is "1": the development
//        issuer (Q1), a session token signed with the gateway's key (@statewalker/core.sdk/access)
//   POST /auth/challenge, /auth/sign-in, /auth/enroll   how a person signs in with their key
//        (sign-in.ts)
//   GET /applications[/<id>]   the applications the token's person may open (applications.ts)
//   POST /debug/<runtime|fragment|profile>/<method>  { name, args }   only when DEBUG_API is "1":
//        what the scenario and the tests inspect, without a token
// On a public address (`PUBLIC_ORIGIN`, visits.ts), a host name of its own, none of these: every path
// is the site's.
// Over a peer (HTTPeers, @statewalker/system.peers/mesh), only the HTTP routes under a runtime's prefix
// and host.json answer: no WebSocket, no sign-in, no debug route, no old alias.
// The old routes answer as aliases for one release: POST /api/runtime/<method> { name, args },
// GET|PUT /api/runtime/content?name=…&uri=…, GET /ws/<kind>/<name>, POST /mcp/<user>/<name>.
//
// A request for a runtime is resolved to its route first (`routeOf`), and checked once, the same
// way for every route and on every host: a token (`Authorization: Bearer`, or `?token=` on a
// WebSocket's URL), none, a forged or an expired one is a 401 here. The app runtime then
// authorizes the request (`entry`, `admit`) with its path rules: a 403 when the token's user may
// not. The token a runtime gets is the caller's narrowed to that runtime (`tokenFor`): a fragment
// installed there shares its Worker, and can use it nowhere else. Nothing else answers: the
// profile and the fragment instances have no route of their own, only their app runtime calls them.
//
// Every failure is answered `{ error: { code, message, data? } }` (ADR fragment-declaration-api,
// point 10; statewalker/statewalker-root#1006): a command's failure with its code and status
// (`invalid-input` 400, a declared code 422, `internal` 500), a refusal with the code of its status
// (`bad-request` 400, `unauthenticated` 401, `forbidden` 403, `not-found` 404,
// `method-not-allowed` 405), and anything thrown `internal` (500).

import { AuthError } from "@statewalker/core.sdk/access";
import { attestedPeer } from "@statewalker/core.sdk/access/peer";
import {
  bearer,
  forRuntime,
  issueToken,
  revocationOf,
  socketBearer,
  verifyToken,
} from "@statewalker/core.sdk/access/tokens";
import type { AnyStub, EntryReply, Env } from "../index.js";
import {
  arrivalsOf,
  connectionOf,
  isKind,
  isPublic,
  type Kind,
  PEOPLE,
  publicNameAt,
  removalDays,
  runtimeRoute,
} from "../index.js";
import { applicationsOf, useOf } from "./applications.js";
import { bytesOf, jsonOf, MAX_BYTES, MAX_IMPORT, MAX_JSON, TooLong } from "./body.js";
import { mcp } from "./mcp.js";
import { isOpen, signIn } from "./sign-in.js";
import { visit } from "./visits.js";

const BINDINGS: Record<Kind, "RUNTIME" | "FRAGMENT" | "PROFILE" | "STORE" | "ADDRESSES"> = {
  runtime: "RUNTIME",
  fragment: "FRAGMENT",
  profile: "PROFILE",
  store: "STORE",
  addresses: "ADDRESSES",
};

/** The code of a refusal by its status, when the refusal names none. */
const CODES: Record<number, string> = {
  400: "bad-request",
  401: "unauthenticated",
  403: "forbidden",
  404: "not-found",
  405: "method-not-allowed",
  409: "conflict",
  410: "gone",
  413: "too-long",
  500: "internal",
};

/** A failure's response: `{ error: { code, message, data? } }`, the code its status's unless
 * given; a refusal (`AuthError`) has its own status. */
const failed = (
  e: unknown,
  status: number = e instanceof AuthError ? e.status : 500,
  code?: string,
  data?: unknown,
) =>
  Response.json(
    {
      error: {
        code: code ?? CODES[status] ?? "internal",
        message: String((e as Error)?.message ?? e),
        ...(data !== undefined ? { data } : {}),
      },
    },
    { status },
  );

/** The response of a refused or failed reply of `entry`: its status, code and data. */
const refused = (reply: Extract<EntryReply, { status: number }>) =>
  failed(
    reply.failure?.message ?? reply.error,
    reply.status,
    reply.failure?.code,
    reply.failure?.data,
  );

const stub = (env: Env, kind: Kind, name: string) => {
  // the archive store (STORE) is optional: a host may bind none
  if (!env[BINDINGS[kind]]) throw new Error(`This host binds no ${BINDINGS[kind]}`);
  return (env[BINDINGS[kind]] as Env["RUNTIME"]).getByName(name) as unknown as AnyStub;
};

/** Who calls: their token, and the peer HTTPeers proved, when the call came over it. */
interface Caller {
  token: string;
  peer?: string;
}

/** The narrowed tokens, by the caller's token and the runtime: kept so that a call signs nothing. */
const narrowed = new Map<string, string>();

/** The caller's token as `runtime` gets it: valid at that runtime only. */
async function tokenFor(token: string, runtime: string): Promise<string> {
  const key = `${runtime} ${token}`;
  let own = narrowed.get(key);
  if (!own) {
    own = await forRuntime(token, runtime);
    if (narrowed.size >= 1000) narrowed.clear();
    narrowed.set(key, own);
  }
  return own;
}

/** A WebSocket upgrade as the runtime gets it: the caller's token narrowed (`tokenFor`), in the
 * `authorization` header, and none of their other credentials. */
async function upgradeFor(request: Request, caller: Caller, runtime: string): Promise<Request> {
  const url = new URL(request.url);
  url.searchParams.delete("token");
  const headers = new Headers(request.headers);
  for (const name of PRIVATE_HEADERS) headers.delete(name);
  headers.set("authorization", `Bearer ${await tokenFor(caller.token, runtime)}`);
  const own = new Request(url, { method: request.method, headers });
  // a browser drops `Upgrade` from a Request's headers; CellB there reads an own `headers`
  if (!own.headers.has("upgrade") || !own.headers.has("authorization"))
    Object.defineProperty(own, "headers", { value: headers, configurable: true });
  return own;
}

/** Runs a public method through the runtime's `entry`: its value, or the refusal's status. */
async function enter(env: Env, caller: Caller, name: string, method: string, args: unknown[]) {
  // asked of an address nothing is at yet: that object must stay as if never called (parts.ts)
  const at = method === "canTake" ? arrivalsOf(name) : name;
  return (await stub(env, "runtime", at).call("entry", [
    await tokenFor(caller.token, name),
    name,
    method,
    args,
    caller.peer,
  ])) as EntryReply;
}

async function api(
  request: Request,
  env: Env,
  caller: Caller,
  method: string,
  runtime: string | undefined,
) {
  let body: { name?: string; args?: unknown[] };
  try {
    const max = method === "importRuntime" ? MAX_IMPORT : MAX_JSON;
    body = ((await jsonOf(request, {}, max)) ?? {}) as typeof body;
  } catch (e) {
    if (e instanceof TooLong) throw e;
    return failed(`${method}: the body is not JSON`, 400);
  }
  const name = runtime ?? body.name;
  const args = body.args ?? [];
  if (!name) return failed(`${method}: name`, 400);
  try {
    // the token to revoke stays here: the runtime gets the id that revokes it
    if (method === "revoke" && typeof args[0] === "string")
      args[0] = revocationOf(args[0], env.AUTH_PUBLIC_KEY);
    const reply = await enter(env, caller, name, method, args);
    if ("status" in reply) return refused(reply);
    return Response.json({ value: reply.value ?? null });
  } catch (e) {
    return failed(e);
  }
}

/** `POST <prefix>/commands/<id>`: an http-exposed command, its arguments the body. */
async function httpCommand(request: Request, env: Env, caller: Caller, name: string, id: string) {
  let args: unknown;
  try {
    args = await jsonOf(request, {});
  } catch (e) {
    if (e instanceof TooLong) throw e;
    return failed("commands: the body is not JSON", 400);
  }
  try {
    const reply = await enter(env, caller, name, "httpCommand", [id, args]);
    if ("status" in reply) return refused(reply);
    return Response.json({ value: reply.value ?? null });
  } catch (e) {
    return failed(e);
  }
}

/** `<prefix>/http/<fragment>/<path>`: a command's declared route; the reply is its value. */
async function httpRoute(
  request: Request,
  url: URL,
  env: Env,
  caller: Caller,
  route: { name: string; fragment: string; path: string },
) {
  let body: unknown;
  try {
    body = request.method === "GET" ? {} : await jsonOf(request, {});
  } catch (e) {
    if (e instanceof TooLong) throw e;
    body = undefined;
  }
  if (typeof body !== "object" || body === null || Array.isArray(body))
    return failed("http: the body is not a JSON object", 400);
  const args = { ...queryOf(url), ...body };
  try {
    const reply = await enter(env, caller, route.name, "httpRoute", [
      route.fragment,
      request.method,
      route.path,
      args,
    ]);
    if ("status" in reply) return refused(reply);
    return Response.json(reply.value ?? null);
  } catch (e) {
    return failed(e);
  }
}

/** Headers a forwarded request never carries: the caller's credentials stay at the edge. */
const PRIVATE_HEADERS = new Set([
  "authorization",
  "cookie",
  "proxy-authorization",
  "x-httpeers-token",
]);

/** A request's query without `token`: a credential never travels on, also one nobody reads here. */
const queryOf = (url: URL) => {
  const query = Object.fromEntries(url.searchParams);
  delete query.token;
  return query;
};

/** Response headers a server half may not set on the platform's origin. */
const PRIVATE_REPLY_HEADERS = new Set(["set-cookie", "set-cookie2"]);

/** Statuses whose response has no body (the Fetch standard's null body statuses, those a
 * Response can carry). */
const NULL_BODY = new Set([204, 205, 304]);

/** What a server half answers a forwarded request with (core.sdk's `ForwardedResponse`). */
interface Forwarded {
  status?: number;
  headers?: Record<string, string>;
  body?: Uint8Array | string;
}

/** `<prefix>/fragments/<id>/<path>`: the request, as data, to the fragment's server half through
 * the runtime's `entry` (`forward`); its reply is the response. */
async function forward(
  request: Request,
  url: URL,
  env: Env,
  caller: Caller,
  route: { name: string; fragment: string; path: string },
) {
  const headers: Record<string, string> = {};
  request.headers.forEach((value, key) => {
    if (!PRIVATE_HEADERS.has(key)) headers[key] = value;
  });
  const bytes =
    request.method === "GET" || request.method === "HEAD"
      ? undefined
      : await bytesOf(request, MAX_BYTES);
  const forwarded = {
    method: request.method,
    path: route.path,
    query: queryOf(url),
    headers,
    ...(bytes?.length ? { body: bytes } : {}),
  };
  try {
    const reply = await enter(env, caller, route.name, "forward", [route.fragment, forwarded]);
    if ("status" in reply) return refused(reply);
    const out = (reply.value ?? {}) as Forwarded;
    const headers = Object.fromEntries(
      Object.entries(out.headers ?? {}).filter(
        ([k]) => !PRIVATE_REPLY_HEADERS.has(k.toLowerCase()),
      ),
    );
    const status = out.status ?? 200;
    // a status that carries no body (204, 205, 304): a body sent with it is dropped, never a 500
    // (#317)
    const body = NULL_BODY.has(status) ? null : ((out.body ?? null) as BodyInit | null);
    return new Response(body, { status, headers });
  } catch (e) {
    return failed(e);
  }
}

async function debug(request: Request, env: Env, kind: Kind, method: string) {
  const { name, args = [] } = (await jsonOf(request)) as { name: string; args?: unknown[] };
  try {
    return Response.json({ value: (await stub(env, kind, name).call(method, args)) ?? null });
  } catch (e) {
    return failed(e);
  }
}

/** The most bytes of one answer to a request for a range: a player asks for the next ones. */
const MAX_RANGE = 4 * 1024 * 1024;
/** The range a request asks for, one from a byte on; undefined for none, or one of another kind,
 * whose answer is the whole, as HTTP allows. */
function rangeOf(request: Request): { start: number; length: number } | undefined {
  const [, from, to] =
    /^bytes=(\d{1,15})-(\d{0,15})$/.exec(request.headers.get("range") ?? "") ?? [];
  if (!from) return undefined;
  const start = Number(from);
  const length = to ? Number(to) - start + 1 : MAX_RANGE;
  return length > 0 ? { start, length: Math.min(length, MAX_RANGE) } : undefined;
}

async function content(
  request: Request,
  url: URL,
  env: Env,
  caller: Caller,
  runtime: string | undefined,
) {
  const name = runtime ?? url.searchParams.get("name");
  const uri = url.searchParams.get("uri");
  if (!name || !uri) return failed("content: name and uri", 400);
  try {
    if (request.method === "GET") {
      const range = rangeOf(request);
      const reply = await enter(env, caller, name, "readContent", range ? [uri, range] : [uri]);
      if ("status" in reply) return refused(reply);
      const found = reply.value as { bytes: Uint8Array; mime: string; size?: number } | undefined;
      if (!found) return failed(`No content at ${uri}`, 404);
      const { mime, size } = found;
      const bytes = found.bytes as Uint8Array<ArrayBuffer>;
      if (!range || size === undefined)
        return new Response(bytes, { headers: { "content-type": mime } });
      if (!bytes.length)
        return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
      const last = range.start + bytes.length - 1;
      return new Response(bytes, {
        status: 206,
        headers: {
          "content-type": mime,
          "content-range": `bytes ${range.start}-${last}/${size}`,
        },
      });
    }
    if (request.method === "PUT") {
      const bytes = await bytesOf(request, MAX_BYTES);
      const reply = await enter(env, caller, name, "writeContent", [uri, bytes]);
      if ("status" in reply) return refused(reply);
      return new Response(null, { status: 204 });
    }
  } catch (e) {
    if (e instanceof TooLong) throw e;
    return failed(e);
  }
  return failed(`content: ${request.method}`, 405);
}

/** False in a production build (devkit.app.node's `appBuilder`), whose bundler then drops the
 * development sign-in; undefined, so on, where the sources run as they are. */
declare const STATEWALKER_DEV_LOGIN: boolean | undefined;

const DEV_LOGIN = typeof STATEWALKER_DEV_LOGIN === "undefined" || STATEWALKER_DEV_LOGIN;

async function devLogin(request: Request, env: Env) {
  const { user } = (await jsonOf(request)) as { user?: unknown };
  if (typeof user !== "string" || !/^[a-z0-9-]+$/.test(user)) return failed("dev-login: user", 400);
  if (!env.AUTH_SECRET_KEY) return failed("dev-login: no signing key", 500);
  return Response.json({ token: issueToken(env.AUTH_SECRET_KEY, user) });
}

/** What a request for a runtime asks: `name` is undefined on an old `/api/runtime` call, whose
 * body names the runtime. */
type Route =
  | { to: "api"; name?: string; method: string }
  | { to: "content"; name?: string }
  | { to: "ws"; name: string }
  | { to: "mcp"; name: string }
  | { to: "command"; name: string; id: string }
  | { to: "http"; name: string; fragment: string; path: string }
  | { to: "fragment"; name: string; fragment: string; path: string }
  | { to: "openapi"; name: string }
  | { to: "applications"; id?: string }
  | { to: "none"; name?: string };

/** The route of a request for a runtime, under its prefix or an old alias; undefined for a path
 * that is no runtime's. */
function routeOf(request: Request, url: URL): Route | undefined {
  const at = runtimeRoute(url.pathname);
  if (at) {
    const { name, rest } = at;
    const [head = "", ...tail] = rest;
    const only = (n: number) => rest.length === n;
    if (head === "api" && only(2) && request.method === "POST")
      return { to: "api", name, method: tail[0] ?? "" };
    if (head === "attach" && only(1) && request.method === "POST")
      return { to: "api", name, method: "attach" };
    if (head === "content" && only(1)) return { to: "content", name };
    if (head === "ws" && connectionOf(url.pathname)) return { to: "ws", name };
    if (head === "mcp" && only(1)) return { to: "mcp", name };
    if (head === "commands" && tail.length && request.method === "POST")
      return { to: "command", name, id: tail.join("/") };
    if (head === "http" && tail.length > 1)
      return {
        to: "http",
        name,
        fragment: tail[0] ?? "",
        // the path as the request spelled it: the route decodes each parameter
        path: url.pathname.split("/").slice(6).join("/"),
      };
    if (head === ".well-known" && tail.join("/") === "openapi.json" && request.method === "GET")
      return { to: "openapi", name };
    if (head === "fragments" && tail.length)
      return {
        to: "fragment",
        name,
        fragment: tail[0] ?? "",
        path: url.pathname.split("/").slice(6).join("/"),
      };
    return { to: "none", name };
  }
  const [, root, kind = "", method = ""] = url.pathname.split("/");
  if (root === "applications" && request.method === "GET" && !method)
    return { to: "applications", ...(kind ? { id: kind } : {}) };
  // the old routes, aliases for one release
  if (root === "api" && kind === "runtime" && method === "content") return { to: "content" };
  if (root === "api" && kind === "runtime" && request.method === "POST")
    return { to: "api", method };
  const ws = connectionOf(url.pathname);
  if (ws) return { to: "ws", name: ws.name };
  if (root === "mcp" && kind && method)
    return {
      to: "mcp",
      name: url.pathname.split("/").slice(2).map(decodeURIComponent).join("/"),
    };
  return undefined;
}

/** The routes under a runtime's prefix, as host.json lists them. */
const RUNTIME_ROUTES = [
  "api/{method}",
  "content",
  "attach",
  "ws/{kind}",
  "mcp",
  "commands/{id}",
  "http/{fragment}/{path}",
  "fragments/{id}/{path}",
  ".well-known/openapi.json",
];

/** The runtimes `caller` may reach, as each runtime describes itself to them (its `card`, through
 * `entry`): those its profile and its teams' list, each asked again; a refusal leaves it out. */
async function reachable(env: Env, caller: Caller, names: string[]) {
  const ids = new Set<string>();
  for (const name of names) {
    const listed = await stub(env, "profile", name).call("runtimes", []);
    if (Array.isArray(listed)) for (const id of listed) if (typeof id === "string") ids.add(id);
  }
  const cards: unknown[] = [];
  for (const id of [...ids].sort()) {
    const reply = await enter(env, caller, id, "card", []).catch(() => undefined);
    if (reply && !("status" in reply)) cards.push(reply.value);
  }
  return cards;
}

/** `/.well-known/host.json`: the host (its bindings and limits), the runtimes' routes and how to
 * sign in, filtered to the caller: with a valid token, who they are and the runtimes they may
 * reach; over a peer, only what crosses peers (no WebSocket, no sign-in) and only the runtimes
 * that admit that peer. */
async function hostOf(request: Request, env: Env, peer: string | undefined) {
  let caller: { user: string; teams: string[] } | undefined;
  try {
    const { user, teams } = verifyToken(bearer(request), env.AUTH_PUBLIC_KEY);
    caller = { user, teams: [...teams] };
  } catch {
    caller = undefined;
  }
  const bindings = (["RUNTIME", "FRAGMENT", "PROFILE"] as const).filter((b) => !!env[b]);
  const cards = caller
    ? await reachable(env, { token: bearer(request) as string, peer }, [
        caller.user,
        ...caller.teams,
      ])
    : undefined;
  const setup =
    !!env.AUTH_SECRET_KEY &&
    env.AUTH_SETUP === "1" &&
    !peer &&
    (await env.PROFILE.getByName(PEOPLE).call("hostIsEmpty", []));
  const enter = !peer && !setup && (await isOpen(env));
  return {
    platform: "statewalker",
    host: { bindings, limits: { runtimeRemovalDays: removalDays(env) } },
    runtimes: {
      prefix: "/runtimes/{user}/{name}",
      openapi: "/runtimes/{user}/{name}/.well-known/openapi.json",
      routes: peer ? RUNTIME_ROUTES.filter((r) => !r.startsWith("ws/")) : RUNTIME_ROUTES,
      ...(cards ? { reachable: cards } : {}),
    },
    auth: {
      scheme: "bearer",
      ...(DEV_LOGIN && env.AUTH_DEV === "1" && !peer ? { devLogin: "/auth/dev-login" } : {}),
      ...(env.AUTH_SECRET_KEY && !peer ? { signIn: "/auth/sign-in" } : {}),
      ...(env.AUTH_SECRET_KEY && env.AUTH_INVITES === "1" && !peer
        ? { invite: "/auth/invite" }
        : {}),
      // whoever comes may start, without an invite
      ...(enter ? { enter: "/auth/enter" } : {}),
      // nobody is here yet: the first visitor keeps the host
      ...(setup ? { setup: "/auth/setup" } : {}),
    },
    ...(caller ? { caller } : {}),
  };
}

/** Answers one request. `peer`: the peer HTTPeers proved (@statewalker/system.peers/mesh), never read from
 * the request itself; a request over plain HTTP has none. */
export async function edge(request: Request, env: Env, peer?: string): Promise<Response> {
  try {
    // a peer a Worker host's mesh server attested (statewalker-platform#369): the header is
    // stripped from every request, and one that does not hold is refused, never a peer
    const attested = await attestedPeer(request, env.AUTH_SECRET_KEY);
    if (attested.peer === false) return failed("The peer's attestation does not hold", 401);
    return await answer(attested.request, env, peer ?? attested.peer);
  } catch (e) {
    // a malformed percent-encoding in the path: refused, never thrown out of a host's listener
    if (e instanceof URIError)
      return failed(`Malformed path: ${new URL(request.url).pathname}`, 400);
    if (e instanceof TooLong) return failed(e, 413);
    throw e;
  }
}

async function answer(request: Request, env: Env, peer?: string): Promise<Response> {
  const url = new URL(request.url);
  // a public address is a site's own, whatever the path; none crosses peers
  const site = publicNameAt(env.PUBLIC_ORIGIN, url.hostname, env.AUTH_HOST);
  if (site !== undefined) return visit(request, env, peer ? "" : site);
  const [, root, kind = "", method = ""] = url.pathname.split("/");
  if (request.method === "GET" && url.pathname === "/.well-known/host.json")
    return Response.json(await hostOf(request, env, peer));
  // over a peer, only a runtime's HTTP routes cross (Q5; statewalker/statewalker-root#834): no
  // sign-in, no debug route, no old alias; the WebSockets are refused below
  if (peer && !runtimeRoute(url.pathname))
    return failed(`No route ${request.method} ${url.pathname} across peers`, 404);
  if (
    DEV_LOGIN &&
    request.method === "POST" &&
    url.pathname === "/auth/dev-login" &&
    env.AUTH_DEV === "1"
  )
    return devLogin(request, env);
  if (request.method === "POST" && root === "auth") {
    const reply = await signIn(request, url, env, (token, runtime, method, args) =>
      enter(env, { token }, runtime, method, args),
    );
    if (reply)
      return "error" in reply ? failed(reply.error, reply.status) : Response.json(reply.value);
  }
  if (request.method === "POST" && root === "debug" && env.DEBUG_API === "1" && isKind(kind))
    return debug(request, env, kind, method);
  const route = routeOf(request, url);
  if (!route) return failed(`No route ${request.method} ${url.pathname}`, 404);

  // the gateway's check, once for every route: a token of this platform, not expired
  const token = route.to === "ws" ? socketBearer(request) : bearer(request);
  try {
    verifyToken(token, env.AUTH_PUBLIC_KEY);
  } catch (e) {
    if (e instanceof AuthError) return failed(e, e.status);
    throw e;
  }
  const caller: Caller = { token: token as string, peer };
  switch (route.to) {
    case "ws":
      // only HTTP data crosses peers (Q5): no view connection over HTTPeers
      if (peer) return failed("No WebSocket across peers", 404);
      try {
        return await stub(env, "runtime", route.name).fetch(
          await upgradeFor(request, caller, route.name),
        );
      } catch (e) {
        if (e instanceof AuthError) return failed(e);
        throw e;
      }
    case "applications": {
      if (peer) return failed("No list of applications across peers", 404);
      if (route.id === "use")
        return Response.json(await useOf(env, caller.token, url.searchParams.get("month")));
      const applications = await applicationsOf(env, caller.token);
      const here = applications.filter(({ removed }) => !removed);
      if (route.id === undefined)
        return Response.json({
          applications: here,
          deleted: applications.filter(({ removed }) => removed),
          restorableDays: removalDays(env),
        });
      const its = here.find(({ id }) => id === route.id);
      return its
        ? Response.json(its)
        : failed("There is no such application, or you have no access to it", 404);
    }
    case "mcp":
      return mcp(request, (m, args) => enter(env, caller, route.name, m, args));
    case "content":
      return content(request, url, env, caller, route.name);
    case "api":
      if (isPublic(route.method)) return api(request, env, caller, route.method, route.name);
      break;
    case "command":
      return httpCommand(request, env, caller, route.name, route.id);
    case "http":
      return httpRoute(request, url, env, caller, route);
    case "fragment":
      return forward(request, url, env, caller, route);
    case "openapi":
      try {
        const reply = await enter(env, caller, route.name, "openapi", []);
        if ("status" in reply) return refused(reply);
        return Response.json(reply.value);
      } catch (e) {
        return failed(e);
      }
  }
  return failed(`No route ${request.method} ${url.pathname}`, 404);
}
