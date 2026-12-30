// How a page that a fragment answers itself is shown (statewalker/statewalker-root#1151): the preview
// passes each request of the session origin to that fragment's HTTP route `page` (its server part's
// `fetch`), under the member's token, which stops at the edge. The request it is about travels in one
// header and the body, and its answer in the body alone: what the platform's own request and answer
// carry (the member's address, their browser, a content type on the platform's origin) is of
// neither. The runtime refuses a member who may not read the project or the page's file (404), as
// for any URI in a query, and one who may not write anything but GET and HEAD (403).

import type { ForwardedRequest, ForwardedResponse } from "@statewalker/core.sdk";

const TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8",
  htm: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  json: "application/json",
  geojson: "application/geo+json",
  map: "application/json",
  webmanifest: "application/manifest+json",
  xml: "application/xml",
  csv: "text/csv; charset=utf-8",
  tsv: "text/tab-separated-values; charset=utf-8",
  txt: "text/plain; charset=utf-8",
  md: "text/markdown; charset=utf-8",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  ico: "image/x-icon",
  pdf: "application/pdf",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  mp4: "video/mp4",
  webm: "video/webm",
  wasm: "application/wasm",
  woff2: "font/woff2",
  woff: "font/woff",
};

/** The type of a built file, by its extension. */
export const typeOf = (path: string) =>
  TYPES[path.split("/").pop()?.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream";

/** The files of the output folder that a request to `path` (decoded) may mean, the first that is
 * there: "/" and a folder are its `index.html`, a path with no extension may be a page. None for a
 * path that leaves the folder. */
export function pathsOf(path: string): string[] {
  const segments = path.split("/").filter(Boolean);
  if (segments.some((s) => s === ".." || s === "." || /[\\\0]/.test(s))) return [];
  const rel = segments.join("/");
  if (!rel || path.endsWith("/")) return [`${rel ? `${rel}/` : ""}index.html`];
  return /\.[a-z0-9]+$/i.test(rel) ? [rel] : [rel, `${rel}.html`, `${rel}/index.html`];
}

const HEADER = "x-preview-request";
/** Never told to a page, nor taken from its answer. */
const PRIVATE = new Set(["cookie", "set-cookie", "set-cookie2", HEADER]);

/** A request to a page: `project` the project's folder, `file` the file that answers. */
export interface PageRequest {
  project: string;
  file: string;
  url: string;
  method: string;
  headers: [name: string, value: string][];
  body?: Uint8Array;
}
export interface PageAnswer {
  status: number;
  headers: [name: string, value: string][];
  body?: Uint8Array;
}

const shared = (headers: Iterable<[string, string]>) =>
  [...headers].filter(([name]) => !PRIVATE.has(name.toLowerCase()));

const NO_BODY = new Set([101, 204, 205, 304]);

/** Asks a page, by `ask` (the page's `ClientContext.request`). */
export async function askPage(
  ask: (
    path: string,
    init: { method: string; headers: Record<string, string>; body?: Uint8Array },
  ) => Promise<Response>,
  { project, file }: Pick<PageRequest, "project" | "file">,
  request: Request,
): Promise<Response> {
  const { url, method } = request;
  const reads = method === "GET" || method === "HEAD";
  const about = JSON.stringify({ url, method, headers: shared(request.headers) });
  const answer = await ask(`page?${new URLSearchParams({ project, file })}`, {
    method: reads ? "GET" : method,
    headers: {
      // a header is ASCII
      [HEADER]: about.replace(
        /[^ -~]/g,
        (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`,
      ),
    },
    ...(!reads && { body: new Uint8Array(await request.arrayBuffer()) }),
  });
  if (!answer.ok) {
    const said = (await answer.json().catch(() => undefined)) as
      | { error?: { message?: string } }
      | undefined;
    return new Response(said?.error?.message ?? null, { status: answer.status });
  }
  const bytes = new Uint8Array(await answer.arrayBuffer());
  const at = bytes.indexOf(10);
  const { status, headers } = JSON.parse(new TextDecoder().decode(bytes.subarray(0, at)));
  const none = method === "HEAD" || NO_BODY.has(status);
  return new Response(none ? null : bytes.subarray(at + 1), { status, headers });
}

/** The request to a page that a forwarded one carries; undefined for any other. */
export function pageRequest(request: ForwardedRequest): PageRequest | undefined {
  const { project, file } = request.query;
  const about = request.headers[HEADER];
  if (request.path !== "page" || !project || !file || !about) return undefined;
  try {
    const { url, method, headers } = JSON.parse(about) as PageRequest;
    // what may be done was checked for the forwarded request's own method
    if (method !== request.method && !(method === "HEAD" && request.method === "GET"))
      return undefined;
    const body = method === "GET" || method === "HEAD" ? undefined : request.body;
    return { project, file, url, method, headers: shared(headers), ...(body && { body }) };
  } catch {
    return undefined;
  }
}

/** The answer of a page, as the server part's `fetch` gives it. */
export function pageAnswer({ status, headers, body }: PageAnswer): ForwardedResponse {
  const head = new TextEncoder().encode(
    `${JSON.stringify({ status, headers: shared(headers) })}\n`,
  );
  const bytes = new Uint8Array(head.length + (body?.length ?? 0));
  bytes.set(head);
  if (body) bytes.set(body, head.length);
  return {
    headers: {
      "content-type": "application/octet-stream",
      "x-content-type-options": "nosniff",
      "cache-control": "no-store",
    },
    body: bytes,
  };
}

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

/** The content type of a file of a page, by its extension. */
export const typeOf = (path: string) =>
  TYPES[path.split("/").pop()?.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream";
