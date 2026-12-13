// PROTOTYPE: the platform's one edge (the consolidated spec's §5.4, T1 and T2), host-free: the
// Worker's fetch, the in-process host and the dev server all answer through it.
//
//   POST /api/runtime/<method>  { name, args } -> { value } | { error }
//        the app runtime's public methods only (rpc.ts METHODS.runtime.edge)
//   GET  /api/runtime/content?name=<runtime>&uri=<resource uri>   a resource's bytes, typed
//   PUT  /api/runtime/content?name=…&uri=…                       body: its new bytes
//   GET  /ws/runtime/<name>, /ws/storage/<name>   the WebSocket upgrades (the view hub, and the
//        page's own connection: its storages and its vault), to the runtime's Durable Object
//   POST /debug/<runtime|fragment|profile>/<method>  { name, args }   only when DEBUG_API is "1":
//        what the scenario and the tests inspect
//
// Nothing else answers: the profile and the fragment instances have no route of their own, only
// their app runtime calls them.

import type { AnyStub, Env } from "../cells/env.ts";
import { isEdge, isKind, type Kind } from "../cells/rpc.ts";

const BINDINGS: Record<Kind, "RUNTIME" | "FRAGMENT" | "PROFILE"> = {
  runtime: "RUNTIME",
  fragment: "FRAGMENT",
  profile: "PROFILE",
};

const failed = (e: unknown, status = 500) =>
  Response.json({ error: String((e as Error)?.message ?? e) }, { status });

const stub = (env: Env, kind: Kind, name: string) =>
  env[BINDINGS[kind]].getByName(name) as unknown as AnyStub;

async function json(request: Request, env: Env, kind: Kind, method: string) {
  const { name, args = [] } = (await request.json()) as { name: string; args?: unknown[] };
  try {
    const value = await stub(env, kind, name).call(method, args);
    return Response.json({ value: value ?? null });
  } catch (e) {
    return failed(e);
  }
}

async function content(request: Request, url: URL, env: Env) {
  const name = url.searchParams.get("name");
  const uri = url.searchParams.get("uri");
  if (!name || !uri) return failed("content: name and uri", 400);
  const runtime = stub(env, "runtime", name);
  try {
    if (request.method === "GET") {
      const found = (await runtime.call("readContent", [uri])) as
        | { bytes: Uint8Array; mime: string }
        | undefined;
      if (!found) return failed(`No content at ${uri}`, 404);
      return new Response(found.bytes as Uint8Array<ArrayBuffer>, {
        headers: { "content-type": found.mime },
      });
    }
    if (request.method === "PUT") {
      await runtime.call("writeContent", [uri, new Uint8Array(await request.arrayBuffer())]);
      return new Response(null, { status: 204 });
    }
  } catch (e) {
    return failed(e);
  }
  return failed(`content: ${request.method}`, 405);
}

export async function edge(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const [, root, kind = "", method = ""] = url.pathname.split("/");
  if (root === "ws" && (kind === "runtime" || kind === "storage") && method)
    return stub(env, "runtime", decodeURIComponent(method)).fetch(request);
  if (root === "api" && kind === "runtime" && method === "content")
    return content(request, url, env);
  if (request.method === "POST") {
    if (root === "api" && kind === "runtime" && isEdge(method))
      return json(request, env, "runtime", method);
    if (root === "debug" && env.DEBUG_API === "1" && isKind(kind))
      return json(request, env, kind, method);
  }
  return failed(`No route ${request.method} ${url.pathname}`, 404);
}
