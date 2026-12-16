// PROTOTYPE: the Worker. Three Durable Object classes, each a thin shell over a host-free cell,
// and a JSON API. Runs unchanged on workerd and CellB (wrangler.jsonc). On Cloudflare it is the
// app runtime's Worker: FragmentDO is not bound there, each fragment's instances live in that
// fragment's own Worker, reached through a service binding (src/hosts/cloudflare.ts `cellEnv`,
// src/hosts/fragment-worker.ts).
//
// Simplified against kernel-legacy.core (NOTES.md §3): one Worker holds every class ("stub" placement of
// do-active-runtime); one generic FragmentDO hosts every fragment's server half, named
// "<app runtime>/<fragment id>"; one RPC method per class, `call(method, args)`, answering only the
// methods its kind lists (src/cells/rpc.ts). Requests go through the edge (src/hosts/edge.ts):
// the runtime's public methods, the content route and the WebSocket upgrades; the debug routes
// only with DEBUG_API = "1".
//
// Subscribers of the runtime's view hub connect with a WebSocket: GET /ws/runtime/<name> is
// forwarded to that runtime's Durable Object, which accepts the socket and serves its hub over it
// (src/cells/runtime-cell.ts `serve`). A page serves the storages it holds to the runtime the same
// way, GET /ws/storage/<name> (`serveStorage`). The socket is a standard one (`accept()`), so the object
// stays in memory while someone watches; hibernatable sockets are not tried here (NOTES.md §11).

import { DurableObject } from "cloudflare:workers";
import { bearer } from "@statewalker/core.access";
import { catalog } from "../../apps/catalog.ts";
import type { Env } from "../cells/env.ts";
import { FragmentCell } from "../cells/fragment-cell.ts";
import { ProfileCell } from "../cells/profile-cell.ts";
import { dispatch, type Kind } from "../cells/rpc.ts";
import { type ConnectionKind, RuntimeCell } from "../cells/runtime-cell.ts";
import { socketPort } from "../views/runtime-views.ts";
import { cellEnv } from "./cloudflare.ts";
import { edge } from "./edge.ts";

declare const WebSocketPair: new () => { 0: WebSocket; 1: WebSocket & { accept(): void } };

abstract class Cell extends DurableObject<Env> {
  abstract cell: object;
  abstract kind: Kind;

  call(method: string, args: unknown[] = []) {
    return dispatch(this.kind, this.cell, method, args);
  }
}

export class AppRuntimeDO extends Cell {
  kind = "runtime" as const;
  cell = new RuntimeCell(this.ctx.storage, cellEnv(this.env), catalog, {
    set: (at) => void this.ctx.storage.setAlarm(at),
    delete: () => void this.ctx.storage.deleteAlarm(),
  });

  /** The Durable Object's alarm: a removed runtime's window closing (runtime-cell.ts). */
  alarm() {
    return this.cell.alarm();
  }

  /** A subscriber connection to the view hub (/ws/runtime/…), or a page's storage connection
   * (/ws/storage/…: the storages it holds, @statewalker/core.runtime-storage's page-files.ts). */
  fetch(request: Request): Response {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket")
      return new Response("expected a WebSocket upgrade", { status: 426 });
    const [, , path, name] = new URL(request.url).pathname.split("/");
    const kind: ConnectionKind = path === "storage" || path === "events" ? path : "runtime";
    // the edge checked the token; the runtime decides whether its user may connect
    const admitted = this.cell.admit(bearer(request) ?? "", decodeURIComponent(name ?? ""), kind);
    if ("status" in admitted) return Response.json({ error: admitted.error }, admitted);
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    server.accept();
    const port = socketPort(server);
    const stop =
      kind === "storage"
        ? this.cell.serveStorage(port)
        : kind === "events"
          ? this.cell.serveEvents(port, admitted, () => server.close(1008, "access taken back"))
          : this.cell.serve(port, admitted);
    server.addEventListener("close", () => stop());
    server.addEventListener("error", () => stop());
    return new Response(null, { status: 101, webSocket: client } as ResponseInit);
  }
}

export class FragmentDO extends Cell {
  kind = "fragment" as const;
  cell = new FragmentCell(this.ctx.storage, catalog, this.env.RUNTIME);
}

export class ProfileDO extends Cell {
  kind = "profile" as const;
  cell = new ProfileCell(this.ctx.storage);
}

export default {
  fetch: (request: Request, env: Env): Promise<Response> => edge(request, cellEnv(env)),
};
