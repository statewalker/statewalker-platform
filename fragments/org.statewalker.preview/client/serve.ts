// What the preview's session origin answers (statewalker/statewalker-root#859): a request's path
// read from the project's output folder, as the page's member reads it (the content route, under
// their token), typed by its extension. "/" and a folder are its `index.html`; a path with no
// extension may be a page (`/about` → `about.html` or `about/index.html`). Nothing outside the
// output folder. On a cross-origin isolated page, what the frame loads must allow it: COEP and
// CORP on every answer (the session origin's ServiceWorker passes them on).

import { childUri } from "@statewalker/core.sdk";
import { askPage } from "../src/pages.js";
import { FRAME_SCRIPT, withFrameScript } from "./frame.js";

/** A resource's bytes by URI, as the member reads them; undefined when there are none. A
 * refusal throws (its `status`, 403 or 404). */
export type Read = (uri: string) => Promise<Uint8Array | undefined>;

const TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8",
  htm: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  json: "application/json",
  map: "application/json",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  ico: "image/x-icon",
  wasm: "application/wasm",
  txt: "text/plain; charset=utf-8",
  woff2: "font/woff2",
  woff: "font/woff",
};

export const typeOf = (path: string) =>
  TYPES[path.split("/").pop()?.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream";

/** The headers an isolated page's frame needs on everything it loads. */
export const isolationHeaders = (isolated: boolean): Record<string, string> =>
  isolated
    ? {
        "cross-origin-embedder-policy": "require-corp",
        "cross-origin-resource-policy": "cross-origin",
      }
    : {};

/** What the studio's own frame adds to what it is served; a page opened in a tab gets it too, and
 * it does nothing there. */
export interface Live {
  /** The script of `FRAME_SCRIPT` (`frameScript`). */
  script: string;
  /** A module of the output as it is run: with its breakpoints. */
  module(path: string, code: string): Promise<string>;
}

/** What a page that a fragment answers itself says to a request, asked by `ask`; with the studio's
 * script in what is HTML. */
export async function servePage(
  ask: Parameters<typeof askPage>[0],
  page: Parameters<typeof askPage>[1],
  request: Request,
  isolated = false,
  script?: string,
): Promise<Response> {
  const more = { "cache-control": "no-store", ...isolationHeaders(isolated) };
  if (script && new URL(request.url).pathname === FRAME_SCRIPT)
    return new Response(script, { headers: { ...more, "content-type": typeOf("a.js") } });
  const answer = await askPage(ask, page, request);
  const headers = new Headers(answer.headers);
  for (const [name, value] of Object.entries(more)) headers.set(name, value);
  const html = script && answer.body && /^text\/html\b/i.test(headers.get("content-type") ?? "");
  if (html) headers.delete("content-length");
  const body = html ? withFrameScript(await answer.text()) : answer.body;
  return new Response(body, { status: answer.status, headers });
}

/** The output folder's file a request asks for, or a 404 (403 when refused). */
export async function serveOutput(
  read: Read,
  output: string,
  request: Request,
  isolated = false,
  live?: Live,
): Promise<Response> {
  const headers = { "cache-control": "no-store", ...isolationHeaders(isolated) };
  const reply = (status: number) => new Response(null, { status, headers });
  if (request.method !== "GET" && request.method !== "HEAD") return reply(405);
  let path: string;
  try {
    path = decodeURIComponent(new URL(request.url).pathname);
  } catch {
    return reply(400);
  }
  if (live && path === FRAME_SCRIPT)
    return new Response(live.script, { headers: { ...headers, "content-type": typeOf("a.js") } });
  const segments = path.split("/").filter(Boolean);
  if (segments.some((s) => s === ".." || s === "." || s.includes("\\"))) return reply(404);
  const rel = segments.join("/");
  const tries =
    !rel || path.endsWith("/")
      ? [`${rel ? `${rel}/` : ""}index.html`]
      : /\.[a-z0-9]+$/i.test(rel)
        ? [rel]
        : [rel, `${rel}.html`, `${rel}/index.html`];
  for (const at of tries) {
    let bytes: Uint8Array | undefined;
    try {
      bytes = await read(childUri(output, at));
    } catch (e) {
      const status = (e as { status?: number }).status;
      if (status === 403) return reply(403);
      continue;
    }
    if (bytes === undefined) continue;
    if (live && /\.(html?|m?js)$/i.test(at)) {
      const text = new TextDecoder().decode(bytes);
      const told = /\.html?$/i.test(at)
        ? withFrameScript(text)
        : await live.module(at, text).catch(() => text);
      if (told !== text) bytes = new TextEncoder().encode(told);
    }
    return new Response(request.method === "HEAD" ? null : (bytes as BodyInit), {
      status: 200,
      headers: { ...headers, "content-type": typeOf(at) },
    });
  }
  return reply(404);
}
