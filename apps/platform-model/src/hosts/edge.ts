// PROTOTYPE: the platform's one edge (the consolidated spec's §5.4, §12, T1 and T2), host-free:
// the Worker's fetch, the in-process host and the dev server all answer through it.
//
//   POST /auth/dev-login  { user } -> { token }   only when AUTH_DEV is "1": the development
//        issuer (Q1), a session token signed with the gateway's key (@statewalker/core.access)
//   POST /api/runtime/<method>  { name, args } -> { value } | { error }
//        the app runtime's public methods only (rpc.ts METHODS.runtime.public)
//   GET  /api/runtime/content?name=<runtime>&uri=<resource uri>   a resource's bytes, typed
//   PUT  /api/runtime/content?name=…&uri=…                       body: its new bytes
//   POST /api/runtime/attach  { name } -> { value: AttachSnapshot }   a client's attach (#739)
//   GET  /ws/runtime/<name>, /ws/events/<name>, /ws/storage/<name>   the WebSocket upgrades (the
//        view hub, an attached client's events, and the page's own connection: its storages and
//        its vault), to the runtime's Durable Object
//   POST /mcp/<user>/<name>   the runtime's `mcp`-exposed commands as an MCP server (mcp.ts)
//   POST /debug/<runtime|fragment|profile>/<method>  { name, args }   only when DEBUG_API is "1":
//        what the scenario and the tests inspect, without a token
//
// Every /api, /ws and /mcp route needs a token (`Authorization: Bearer`, or `?token=` on a WebSocket's
// URL): none, a forged or an expired one is a 401 here. The app runtime then authorizes the
// request (`entry`, `admit`): a 403 when the token's user may not. Nothing else answers: the
// profile and the fragment instances have no route of their own, only their app runtime calls them.

import { AuthError, bearer, issueToken, verifyToken } from "@statewalker/core.access";
import type { AnyStub, Env } from "../cells/env.ts";
import { isKind, isPublic, type Kind } from "../cells/rpc.ts";
import type { EntryReply } from "../cells/runtime-cell.ts";
import { mcp } from "./mcp.ts";

const BINDINGS: Record<Kind, "RUNTIME" | "FRAGMENT" | "PROFILE"> = {
  runtime: "RUNTIME",
  fragment: "FRAGMENT",
  profile: "PROFILE",
};

const failed = (e: unknown, status = 500) =>
  Response.json({ error: String((e as Error)?.message ?? e) }, { status });

const stub = (env: Env, kind: Kind, name: string) =>
  env[BINDINGS[kind]].getByName(name) as unknown as AnyStub;

/** Who calls: their token, and the peer HTTPeers proved, when the call came over it. */
interface Caller {
  token: string;
  peer?: string;
}

/** Runs a public method through the runtime's `entry`: its value, or the refusal's status. */
async function enter(env: Env, caller: Caller, name: string, method: string, args: unknown[]) {
  return (await stub(env, "runtime", name).call("entry", [
    caller.token,
    name,
    method,
    args,
    caller.peer,
  ])) as EntryReply;
}

async function api(request: Request, env: Env, caller: Caller, method: string) {
  const { name, args = [] } = (await request.json()) as { name: string; args?: unknown[] };
  try {
    const reply = await enter(env, caller, name, method, args);
    if ("status" in reply) return failed(reply.error, reply.status);
    return Response.json({ value: reply.value ?? null });
  } catch (e) {
    return failed(e);
  }
}

async function debug(request: Request, env: Env, kind: Kind, method: string) {
  const { name, args = [] } = (await request.json()) as { name: string; args?: unknown[] };
  try {
    return Response.json({ value: (await stub(env, kind, name).call(method, args)) ?? null });
  } catch (e) {
    return failed(e);
  }
}

async function content(request: Request, url: URL, env: Env, caller: Caller) {
  const name = url.searchParams.get("name");
  const uri = url.searchParams.get("uri");
  if (!name || !uri) return failed("content: name and uri", 400);
  try {
    if (request.method === "GET") {
      const reply = await enter(env, caller, name, "readContent", [uri]);
      if ("status" in reply) return failed(reply.error, reply.status);
      const found = reply.value as { bytes: Uint8Array; mime: string } | undefined;
      if (!found) return failed(`No content at ${uri}`, 404);
      return new Response(found.bytes as Uint8Array<ArrayBuffer>, {
        headers: { "content-type": found.mime },
      });
    }
    if (request.method === "PUT") {
      const bytes = new Uint8Array(await request.arrayBuffer());
      const reply = await enter(env, caller, name, "writeContent", [uri, bytes]);
      if ("status" in reply) return failed(reply.error, reply.status);
      return new Response(null, { status: 204 });
    }
  } catch (e) {
    return failed(e);
  }
  return failed(`content: ${request.method}`, 405);
}

async function devLogin(request: Request, env: Env) {
  const { user } = (await request.json()) as { user?: unknown };
  if (typeof user !== "string" || !/^[a-z0-9-]+$/.test(user)) return failed("dev-login: user", 400);
  if (!env.AUTH_SECRET_KEY) return failed("dev-login: no signing key", 500);
  return Response.json({ token: issueToken(env.AUTH_SECRET_KEY, user) });
}

/** Answers one request. `peer`: the peer HTTPeers proved (src/hosts/peers.ts), never read from
 * the request itself; a request over plain HTTP has none. */
export async function edge(request: Request, env: Env, peer?: string): Promise<Response> {
  const url = new URL(request.url);
  const [, root, kind = "", method = ""] = url.pathname.split("/");
  if (request.method === "POST" && url.pathname === "/auth/dev-login" && env.AUTH_DEV === "1")
    return devLogin(request, env);
  if (request.method === "POST" && root === "debug" && env.DEBUG_API === "1" && isKind(kind))
    return debug(request, env, kind, method);
  const api_ = root === "api" && kind === "runtime";
  const ws =
    root === "ws" && (kind === "runtime" || kind === "events" || kind === "storage") && !!method;
  const tools = root === "mcp" && !!kind && !!method;
  if (!api_ && !ws && !tools) return failed(`No route ${request.method} ${url.pathname}`, 404);

  // the gateway's check: a token of this platform, not expired
  const token = bearer(request);
  try {
    verifyToken(token, env.AUTH_PUBLIC_KEY);
  } catch (e) {
    if (e instanceof AuthError) return failed(e, e.status);
    throw e;
  }
  const caller: Caller = { token: token as string, peer };
  // only HTTP data crosses peers (Q5): no view connection over HTTPeers
  if (ws && peer) return failed("No WebSocket across peers", 404);
  if (ws) return stub(env, "runtime", decodeURIComponent(method)).fetch(request);
  if (tools) {
    const name = url.pathname.split("/").slice(2).map(decodeURIComponent).join("/");
    return mcp(request, (m, args) => enter(env, caller, name, m, args));
  }
  if (method === "content") return content(request, url, env, caller);
  if (request.method === "POST" && isPublic(method)) return api(request, env, caller, method);
  return failed(`No route ${request.method} ${url.pathname}`, 404);
}
