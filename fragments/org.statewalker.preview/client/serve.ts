// What the preview's session origin answers (statewalker/statewalker-root#859): a request's path
// read from the project's output folder, as the page's member reads it (the content route, under
// their token), typed by its extension. "/" and a folder are its `index.html`; a path with no
// extension may be a page (`/about` → `about.html` or `about/index.html`). Nothing outside the
// output folder. On a cross-origin isolated page, what the frame loads must allow it: COEP and
// CORP on every answer (the session origin's ServiceWorker passes them on).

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

/** The output folder's file a request asks for, or a 404 (403 when refused). */
export async function serveOutput(
  read: Read,
  output: string,
  request: Request,
  isolated = false,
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
      bytes = await read(`${output}/${at}`);
    } catch (e) {
      const status = (e as { status?: number }).status;
      if (status === 403) return reply(403);
      continue;
    }
    if (bytes === undefined) continue;
    return new Response(request.method === "HEAD" ? null : (bytes as BodyInit), {
      status: 200,
      headers: { ...headers, "content-type": typeOf(at) },
    });
  }
  return reply(404);
}
