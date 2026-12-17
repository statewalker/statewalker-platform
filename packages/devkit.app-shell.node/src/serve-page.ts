// An application's page served from Node, for a person or a test: the files of its `web/` (the
// page and its build), the JSON API and login (`/api/…`, `/auth/…`) answered by the host's
// `fetch`, and the page's connections (`/ws/<runtime|events|storage>/<name>?token=`) bridged to
// the runtime's end that `connect` gives. Moved from apps/platform-model's scripts/run.ts
// (statewalker-root#763: every application serves its page alike).

import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { resolve, sep } from "node:path";
import type { Port } from "@statewalker/core.app-runtime";
import { acceptWebSocket, bridge } from "./ws-server.js";

const TYPES: Record<string, string> = {
  html: "text/html",
  js: "text/javascript",
  mjs: "text/javascript",
  wasm: "application/wasm",
  json: "application/json",
  css: "text/css",
  png: "image/png",
  svg: "image/svg+xml",
};

/** A connection's kind: the page's views, the runtime's events, or the page's storages. */
export type ConnectionKind = "runtime" | "events" | "storage";

export interface ServePageOptions {
  /** The application's folder: its `web/` is served. */
  root: string;
  /** 0 picks a free one (`server.address()`). */
  port: number;
  /** The host's HTTP entry (the edge): the JSON API and login. None for a page whose runtime is
   * in the tab (CellB in the browser). */
  fetch?(request: Request): Promise<Response>;
  /** The runtime's end of a page's connection under the caller's `token`, and how to close it. */
  connect?(
    name: string,
    kind: ConnectionKind,
    token: string,
  ): Promise<{ port: Port; close(): void }>;
}

/** Serves the page on 127.0.0.1:`port`; resolves once it listens. */
export async function servePage({ root, port, fetch, connect }: ServePageOptions): Promise<Server> {
  const web = resolve(root, "web");
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://local");
    if ((url.pathname.startsWith("/api/") || url.pathname.startsWith("/auth/")) && fetch) {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const response = await fetch(
        new Request(url, {
          method: req.method,
          headers: req.headers.authorization ? { authorization: req.headers.authorization } : {},
          body: req.method === "GET" || req.method === "HEAD" ? undefined : Buffer.concat(chunks),
        }),
      );
      res.writeHead(response.status, {
        "content-type": response.headers.get("content-type") ?? "application/octet-stream",
      });
      res.end(Buffer.from(await response.arrayBuffer()));
      return;
    }
    // a decoded path inside web/ only ("..", encoded or not, never leaves it)
    let path: string;
    try {
      path = decodeURIComponent(url.pathname);
    } catch {
      return void res.writeHead(400).end();
    }
    const file = resolve(web, `.${path === "/" ? "/index.html" : path}`);
    if (!file.startsWith(`${web}${sep}`)) return void res.writeHead(404).end();
    try {
      const body = readFileSync(file);
      res.writeHead(200, {
        "content-type": TYPES[file.split(".").pop() ?? ""] ?? "application/octet-stream",
      });
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  server.on("upgrade", async (req, socket) => {
    const [, kind, name] = /^\/ws\/(runtime|events|storage)\/([^/?]+)/.exec(req.url ?? "") ?? [];
    if (!name || !connect) return void socket.end("HTTP/1.1 404 Not Found\r\n\r\n");
    let runtimeName: string;
    try {
      runtimeName = decodeURIComponent(name);
    } catch {
      // a malformed name: refused, never thrown out of the listener (it would stop the server)
      return void socket.end("HTTP/1.1 400 Bad Request\r\n\r\n");
    }
    const token = new URL(req.url ?? "/", "http://local").searchParams.get("token") ?? "";
    const runtime = await connect(runtimeName, kind as ConnectionKind, token).catch(
      (e) =>
        void socket.end(`HTTP/1.1 ${(e as { status?: number }).status ?? 500} Refused\r\n\r\n`),
    );
    if (!runtime) return;
    let unbridge = () => {};
    const page = acceptWebSocket(req, socket, () => {
      unbridge();
      runtime.close();
    });
    unbridge = bridge(page, runtime.port);
  });
  await new Promise<void>((r) => server.listen(port, "127.0.0.1", r));
  return server;
}
