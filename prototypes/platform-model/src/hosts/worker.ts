// PROTOTYPE: the Worker. Three Durable Object classes, each a thin shell over a host-free cell,
// and a JSON API. Runs unchanged on workerd and CellB (wrangler.jsonc).
//
// Simplified against kernel.core (NOTES.md §3): one Worker holds every class ("stub" placement of
// do-active-runtime); one generic FragmentDO hosts every fragment's server half, named
// "<app runtime>/<fragment id>"; one RPC method per class, `call(method, args)`, instead of
// serveFragment's envelope + method allowlist.
//
// Subscribers of the runtime's view hub connect with a WebSocket: GET /ws/runtime/<name> is
// forwarded to that runtime's Durable Object, which accepts the socket and serves its hub over it
// (src/cells/runtime-cell.ts `serve`). A page serves the storages it holds to the runtime the same
// way, GET /ws/storage/<name> (`serveStorage`). The socket is a standard one (`accept()`), so the object
// stays in memory while someone watches; hibernatable sockets are not tried here (NOTES.md §11).

import { DurableObject } from "cloudflare:workers";
import { catalog } from "../../apps/catalog.ts";
import type { Env } from "../cells/env.ts";
import { FragmentCell } from "../cells/fragment-cell.ts";
import { ProfileCell } from "../cells/profile-cell.ts";
import { RuntimeCell } from "../cells/runtime-cell.ts";
import { socketPort } from "../views/runtime-views.ts";

declare const WebSocketPair: new () => { 0: WebSocket; 1: WebSocket & { accept(): void } };

abstract class Cell extends DurableObject<Env> {
  abstract cell: object;

  call(method: string, args: unknown[] = []) {
    const fn = (this.cell as Record<string, unknown>)[method];
    if (typeof fn !== "function" || method === "constructor")
      throw new Error(`No method "${method}"`);
    return fn.apply(this.cell, args);
  }
}

export class AppRuntimeDO extends Cell {
  cell = new RuntimeCell(this.ctx.storage, this.env, catalog);

  /** A subscriber connection to the view hub (/ws/runtime/…), or a page's storage connection
   * (/ws/storage/…: the storages it holds, src/storage/page-files.ts). */
  fetch(request: Request): Response {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket")
      return new Response("expected a WebSocket upgrade", { status: 426 });
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    server.accept();
    const port = socketPort(server);
    const stop = new URL(request.url).pathname.startsWith("/ws/storage/")
      ? this.cell.serveStorage(port)
      : this.cell.serve(port);
    server.addEventListener("close", () => stop());
    server.addEventListener("error", () => stop());
    return new Response(null, { status: 101, webSocket: client } as ResponseInit);
  }
}

export class FragmentDO extends Cell {
  cell = new FragmentCell(this.ctx.storage, catalog);
}

export class ProfileDO extends Cell {
  cell = new ProfileCell(this.ctx.storage);
}

const BINDINGS = { runtime: "RUNTIME", fragment: "FRAGMENT", profile: "PROFILE" } as const;

// POST /api/<runtime|fragment|profile>/<method>  { name, args }  ->  { value } | { error }
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const [, api, kind, method] = new URL(request.url).pathname.split("/");
    if (api === "ws" && (kind === "runtime" || kind === "storage") && method)
      return env.RUNTIME.getByName(decodeURIComponent(method)).fetch(request);
    const binding = BINDINGS[kind as keyof typeof BINDINGS];
    if (api !== "api" || !binding || request.method !== "POST")
      return Response.json(
        { error: "POST /api/<runtime|fragment|profile>/<method>" },
        { status: 404 },
      );
    const { name, args = [] } = (await request.json()) as { name: string; args?: unknown[] };
    try {
      const value = await env[binding].getByName(name).call(method, args);
      return Response.json({ value: value ?? null });
    } catch (e) {
      return Response.json({ error: String((e as Error)?.message ?? e) }, { status: 500 });
    }
  },
};
