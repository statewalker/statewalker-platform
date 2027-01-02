// An application's page served from Node, for a person or a test: the files of its `web/` (the
// page and its build), a runtime's routes, the JSON API and login (`/runtimes/<user>/<name>/…`,
// `/api/…`, `/auth/…`, `/.well-known/…`) answered by the host's `fetch`, and the page's connections
// (`/runtimes/<user>/<name>/ws/<runtime|events|storage>?token=`, or the old
// `/ws/<kind>/<name>?token=`) bridged to
// the runtime's end that `connect` gives. Moved from apps/platform-model's scripts/run.ts
// (statewalker-root#763: every application serves its page alike).

import { existsSync, statSync } from "node:fs";
import { type FileHandle, open, readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { resolve, sep } from "node:path";
import type { Duplex } from "node:stream";
import { pipeline } from "node:stream/promises";
import {
  connectionOf,
  MAX_BYTES,
  type Port,
  publicNameAt,
  tellVisitor,
} from "@statewalker/core.host";
import { type Hosting, hostingHeaders } from "@statewalker/core.sdk";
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
  woff2: "font/woff2",
  ttf: "font/ttf",
  otf: "font/otf",
};

/** Paths the host's `fetch` answers. */
const ROUTED = ["/runtimes/", "/api/", "/auth/", "/.well-known/", "/moves/", "/applications"];

/** The origins untrusted code runs on, one for each frame (`sandboxOrigin` of fragment.sandbox). */
const APART = /^sbx-[^.]*\.localhost$/;
/** They get files and nothing else, whatever page is opened there: no network, frames or workers. */
const APART_POLICY =
  "connect-src 'none'; frame-src 'none'; worker-src 'none'; form-action 'none'; base-uri 'none'";

/** The longest body of a request whose caller is not known (`ServePageOptions.known`). */
const UNKNOWN_BODY = 1024 * 1024;
/** The longest body of any other request: what the edge takes, and of an application that is moved
 * here what the host takes. A longer one would be held in memory only to be refused there. */
const longestOf = ({ pathname }: URL) =>
  pathname.startsWith("/moves/") ? 512 * 1024 * 1024 : MAX_BYTES;

/** A request's address, at the host that its `Host` names; undefined for one that is none. Its target
 * is only ever a path: `//other/api/x`, taken as a link is, would name another host than the one whose
 * origin the browser gives the answer. */
const addressOf = ({ url = "/", headers }: IncomingMessage) => {
  try {
    return url.startsWith("/") ? new URL(`http://${headers.host || "local"}${url}`) : undefined;
  } catch {
    return undefined;
  }
};

const hostnameOf = ({ hostname }: URL) => hostname.replace(/\.$/, "");

/** A connection's kind: the page's views, the runtime's events, or the page's storages. */
export type ConnectionKind = "runtime" | "events" | "storage";

export interface ServePageOptions {
  /** The application's folder: its `web/` is served. */
  root: string;
  /** 0 picks a free one (`server.address()`). */
  port: number;
  /** The address of this machine it listens on: by default only this machine reaches it. */
  listen?: string;
  /** The host's HTTP entry (the edge): the JSON API and login. None for a page whose runtime is
   * in the tab (CellB in the browser). */
  fetch?(request: Request): Promise<Response>;
  /** The host's `PUBLIC_ORIGIN`: what comes to one of its public addresses is `fetch`'s, whatever
   * the path, and gets nothing of the page's. `own`: the page's own host. */
  sites?: { origin: string; own?: string };
  /** Whether a request's `authorization` is somebody's. Given, anybody else's body over 1 MB is
   * refused before it is held in memory: for a server on the internet. */
  known?(authorization: string | undefined): boolean;
  /** The host's `TRUSTED_PROXIES`: proxies in front, elsewhere than on this machine and its private
   * network, whose word on a visitor's address is taken. */
  proxies?: string;
  /** Hosts served from a folder of their own, at their root: a request whose `Host` names one
   * (`match`, the host name without its port) gets that folder's file at its path, else the
   * folder's `index.html`. A fragment's session origins on the loopback
   * (`ps-<name>.localhost`, its session shell) are these. */
  hosts?: readonly { match: RegExp; root: string }[];
  /** A domain whose names stand for the session origins (`hosts`) where the page is not on the
   * loopback: `<name>.<zone>` is answered as `ps-<name>.localhost` is, and the page is told
   * (`peershare-session-origin`). It needs a wildcard DNS name and TLS in front. */
  sessionZone?: string;
  /** The applications' hosting needs (`hostingOf(catalog)`): their headers on everything the
   * page's origin serves, and the frame's on the `hosts` (statewalker/statewalker-root#859). */
  hosting?: Hosting;
  /** The runtime's end of a page's connection under the caller's `token`, and how to close it. */
  connect?(
    name: string,
    kind: ConnectionKind,
    token: string,
  ): Promise<{ port: Port; close(): void }>;
}

/** Serves the page on `listen`:`port`; resolves once it listens. */
export async function servePage({
  root,
  port,
  listen = "127.0.0.1",
  fetch,
  connect,
  known,
  sites,
  proxies,
  hosts = [],
  hosting = {},
  sessionZone,
}: ServePageOptions): Promise<Server> {
  const web = resolve(root, "web");
  const pageHeaders = hostingHeaders(hosting);
  const frameHeaders = hostingHeaders(hosting, "frame");
  const zone = sessionZone && `.${sessionZone.toLowerCase()}`;
  const isSession = (hostname: string) => !!zone && hostname.endsWith(zone);
  const isSite = (hostname: string) =>
    !isSession(hostname) && publicNameAt(sites?.origin, hostname, sites?.own) !== undefined;
  const answer = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const url = addressOf(req);
    if (!url) return void res.writeHead(400).end();
    let hostname = hostnameOf(url);
    const site = isSite(hostname);
    const inZone = isSession(hostname);
    if (zone && inZone) hostname = `ps-${hostname.slice(0, -zone.length)}.localhost`;
    const own = site ? undefined : hosts.find((h) => h.match.test(hostname));
    if (own) {
      for (const [k, v] of Object.entries(frameHeaders)) res.setHeader(k, v);
      return serveFolder(resolve(own.root), url.pathname, res);
    }
    // a name of the zone that is no session's: neither the page nor its API
    if (inZone) return void res.writeHead(404).end();
    if (!site) for (const [k, v] of Object.entries(pageHeaders)) res.setHeader(k, v);
    const routed = site || ROUTED.some((p) => url.pathname.startsWith(p));
    if (APART.test(hostname)) {
      res.setHeader("content-security-policy", APART_POLICY);
      if (routed) return void res.writeHead(404).end();
    }
    if (routed && fetch) {
      const longest = !known || known(req.headers.authorization) ? longestOf(url) : UNKNOWN_BODY;
      const tooLong = () => void res.writeHead(413, { connection: "close" }).end();
      if (Number(req.headers["content-length"]) > longest) return tooLong();
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const c of req) {
        size += (c as Buffer).length;
        if (size > longest) return tooLong();
        chunks.push(c as Buffer);
      }
      // every request header goes to the host (the edge keeps the credentials), and every
      // response header comes back: a server half's redirect, cache headers, types
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers))
        if (typeof value === "string") headers.set(key, value);
        else if (Array.isArray(value)) for (const v of value) headers.append(key, v);
      tellVisitor(headers, req.socket.remoteAddress, proxies);
      let response: Response;
      try {
        response = await fetch(
          // under the host the page is on, which a person's sign-in names
          new Request(url, {
            method: req.method,
            headers,
            body: req.method === "GET" || req.method === "HEAD" ? undefined : Buffer.concat(chunks),
          }),
        );
      } catch (e) {
        // never thrown out of the listener (it would stop the server)
        res.writeHead(500, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: String((e as Error)?.message ?? e) }));
        return;
      }
      const out: Record<string, string | string[]> = {};
      response.headers.forEach((value, key) => {
        if (key !== "content-length" && key !== "transfer-encoding") out[key] = value;
      });
      const cookies = response.headers.getSetCookie();
      if (cookies.length) out["set-cookie"] = cookies;
      out["content-type"] ??= "application/octet-stream";
      res.writeHead(response.status, out);
      res.end(Buffer.from(await response.arrayBuffer()));
      return;
    }
    // No host here: the page's runtime is in the tab. Its page opened without `?host=` would
    // look for one on this server (its login answered 404): it goes to `?host=browser`.
    if (!fetch && url.pathname === "/" && !url.searchParams.has("host")) {
      url.searchParams.set("host", "browser");
      return void res.writeHead(302, { location: `/${url.search}` }).end();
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
    // it keeps the page, not only the build it is in (core.host.browser offline.ts)
    if (file === resolve(web, "build/offline.js")) res.setHeader("service-worker-allowed", "/");
    if (zone && file === resolve(web, "index.html")) return sendPage(file, zone, res);
    // a chunk's name holds the hash of what is in it: it never changes
    const lasting = file.startsWith(resolve(web, "build/chunks") + sep);
    await sendFile(file, res, { asked: req.headers["if-none-match"], lasting });
  };
  // Whatever one request does (its client goes away half way, its answer breaks), the server
  // stays: a rejection nobody hears would end the process.
  const server = createServer((req, res) => {
    answer(req, res).catch(() => {
      if (res.headersSent || req.destroyed) res.destroy();
      else res.writeHead(500).end();
    });
  });
  const upgrade = async (req: IncomingMessage, socket: Duplex): Promise<void> => {
    const url = addressOf(req);
    if (!url) return void socket.end("HTTP/1.1 400 Bad Request\r\n\r\n");
    let at: ReturnType<typeof connectionOf>;
    try {
      at = connectionOf(url.pathname);
    } catch {
      // a malformed name: refused, never thrown out of the listener (it would stop the server)
      return void socket.end("HTTP/1.1 400 Bad Request\r\n\r\n");
    }
    const hostname = hostnameOf(url);
    if (!at || !connect || APART.test(hostname) || isSession(hostname) || isSite(hostname))
      return void socket.end("HTTP/1.1 404 Not Found\r\n\r\n");
    const token = url.searchParams.get("token") ?? "";
    const runtime = await connect(at.name, at.kind, token).catch(
      (e) =>
        void socket.end(`HTTP/1.1 ${(e as { status?: number }).status ?? 500} Refused\r\n\r\n`),
    );
    if (!runtime) return;
    if (socket.destroyed) return runtime.close(); // the page left while the runtime opened
    let unbridge = () => {};
    const page = acceptWebSocket(req, socket, () => {
      unbridge();
      runtime.close();
    });
    // the runtime ends it (the person's access was taken back): the page hears. A MessagePort and a
    // wrapped WebSocket both tell, though a `Port` names its messages only
    (runtime.port as unknown as EventTarget).addEventListener("close", () => page.close());
    unbridge = bridge(page, runtime.port);
  };
  server.on("upgrade", (req, socket) => {
    socket.on("error", () => socket.destroy());
    upgrade(req, socket).catch(() => socket.destroy());
  });
  await new Promise<void>((r) => server.listen(port, listen, r));
  return server;
}

/** A file of `folder` at `pathname`, never outside it; any other path is its `index.html`. */
async function serveFolder(folder: string, pathname: string, res: ServerResponse): Promise<void> {
  let path: string;
  try {
    path = decodeURIComponent(pathname);
  } catch {
    return void res.writeHead(400).end();
  }
  let file = resolve(folder, `.${path === "/" ? "/index.html" : path}`);
  if (!file.startsWith(`${folder}${sep}`) || !existsSync(file) || statSync(file).isDirectory())
    file = resolve(folder, "index.html");
  res.setHeader("cache-control", "no-store");
  return sendFile(file, res);
}

/** The page, told where its session origins are: `https://<name><zone>`. */
async function sendPage(file: string, zone: string, res: ServerResponse): Promise<void> {
  const meta = `<meta name="peershare-session-origin" content="https://{name}${zone}">`;
  const html = await readFile(file, "utf8");
  res.writeHead(200, { "content-type": "text/html" });
  res.end(html.replace(/<head[^>]*>/i, (head) => head + meta));
}

/** Sends a file as its client takes it: never the whole of it in memory, which a client that asks
 * for a large one and does not read would hold. */
async function sendFile(
  file: string,
  res: ServerResponse,
  /** For a browser that keeps the file: the version it has (`if-none-match`), and whether the file
   * never changes. Without it, nothing is said of keeping it. */
  kept?: { asked: string | undefined; lasting: boolean },
): Promise<void> {
  let from: FileHandle;
  try {
    from = await open(file);
  } catch {
    return void res.writeHead(404).end();
  }
  try {
    const stat = await from.stat();
    if (!stat.isFile()) return void res.writeHead(404).end();
    if (kept) {
      // weak: a proxy in front that compresses the file may pass it on
      const version = `W/"${stat.size.toString(36)}-${Math.round(stat.mtimeMs).toString(36)}"`;
      res.setHeader("etag", version);
      res.setHeader(
        "cache-control",
        kept.lasting ? "public, max-age=31536000, immutable" : "no-cache",
      );
      // a proxy may mark its compressed version: `"x-gzip"`
      if (kept.asked?.includes(version.slice(3, -1))) return void res.writeHead(304).end();
    }
    res.writeHead(200, {
      "content-type": TYPES[file.split(".").pop() ?? ""] ?? "application/octet-stream",
      "content-length": stat.size,
    });
    await pipeline(from.createReadStream({ autoClose: false }), res);
  } finally {
    await from.close();
  }
}
