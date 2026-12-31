// A site as a website: what its own address answers. The page of the application serves it, reading
// the site's Markdown pages as its member, so nobody sees more here than in their files. What it
// answers has no script (its policy forbids any): a citation goes to its exact words in the page's
// list of sources, and a file's name opens it in the application.

import { createRenderer, escapeHtml } from "@statewalker/fragment.markdown/render";
import type { WebPage } from "../src/api.js";

export interface Website {
  name: string;
  pages: readonly WebPage[];
  /** `reader.*` texts, in the interface language. */
  labels: Readonly<Record<string, string>>;
  lang?: string;
  dir?: string;
}
export interface Reach {
  /** A file's bytes, as the member reads them; a refusal throws. */
  read(uri: string): Promise<Uint8Array | undefined>;
  /** Opens a file in the application. */
  open(uri: string): void;
}

/** The paths that are not pages: a page's name starts with no "_" folder. */
const OPEN = "/_open";
const IMAGE = "/_image";
const IMAGES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  svg: "image/svg+xml",
};
const POLICY =
  "default-src 'none'; img-src 'self' https:; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'";

export const pathOf = (page: WebPage) => `/${encodeURIComponent(page.file)}`;
/** Whether two paths or addresses are one, however they are encoded. */
export const same = (a: string, b: string) => {
  try {
    return decodeURI(a) === decodeURI(b);
  } catch {
    return a === b;
  }
};

/** A page's text as HTML, its links made the website's. */
export function bodyOf(site: Website, page: WebPage, text: string): string {
  const own = text.replace(/^---[ \t]*\r?\n(?:[\s\S]*?\n)?---[ \t]*(?:\r?\n|$)/, "");
  const doc = new DOMParser().parseFromString(createRenderer(page.uri)(own), "text/html");
  // a chart's cell runs in the built site alone: here the link to its table stands for it
  for (const cell of doc.querySelectorAll("pre"))
    if (/^\s*FileAttachment\("data\//.test(cell.textContent ?? "")) cell.remove();
  // the list of sources: every entry begins with its file
  for (const list of doc.querySelectorAll("ol")) {
    const entries = [...list.children];
    if (!entries.every((li) => li.querySelector(":scope > a[data-file-uri]") === li.firstChild))
      continue;
    entries.forEach((li, i) => {
      li.id = `source-${(Number(list.getAttribute("start")) || 1) + i}`;
    });
  }
  for (const link of doc.querySelectorAll("a[data-file-uri]")) {
    const uri = link.getAttribute("data-file-uri") ?? "";
    link.removeAttribute("data-file-uri");
    link.removeAttribute("data-file-section");
    const number = /^\d+$/.exec(link.textContent ?? "")?.[0];
    const to = site.pages.find((p) => same(p.uri, uri));
    if (number && link.getAttribute("title")) {
      link.className = "cite";
      link.setAttribute(
        "href",
        doc.getElementById(`source-${number}`)
          ? `#source-${number}`
          : `${OPEN}?uri=${encodeURIComponent(uri)}`,
      );
    } else if (to) link.setAttribute("href", pathOf(to));
    else {
      link.setAttribute("href", `${OPEN}?uri=${encodeURIComponent(uri)}`);
      link.setAttribute("title", site.labels["reader.open"] ?? "");
    }
  }
  for (const image of doc.querySelectorAll("img[data-file-src]")) {
    const uri = image.getAttribute("data-file-src") ?? "";
    image.removeAttribute("data-file-src");
    image.setAttribute("src", `${IMAGE}?uri=${encodeURIComponent(uri)}`);
  }
  return doc.body.innerHTML;
}

const STYLE = `
:root{color-scheme:light dark;--line:light-dark(#e7e5e4,#3f3b39);--soft:light-dark(#f5f5f4,#292524);--muted:light-dark(#57534e,#a8a29e)}
*{box-sizing:border-box}
body{margin:0;display:flex;min-height:100vh;font:16px/1.65 system-ui,sans-serif;color:light-dark(#1c1917,#f5f5f4);background:light-dark(#fff,#1c1917)}
nav{flex:0 0 14rem;padding:1.25rem 1rem;border-inline-end:1px solid var(--line)}
nav strong{display:block;margin:0 .5rem .5rem}
nav a{display:block;padding:.25rem .5rem;border-radius:.375rem;color:inherit;text-decoration:none;font-size:.9375rem;overflow-wrap:anywhere}
nav a:hover,nav a[aria-current]{background:var(--soft)}
nav a[aria-current]{font-weight:600}
main{flex:1;min-width:0;max-width:46rem;padding:1.5rem 2rem 4rem;overflow-wrap:anywhere}
h1{font-size:1.75rem;line-height:1.25;margin:0 0 1rem}h2{font-size:1.25rem;margin:2rem 0 .5rem}h3{font-size:1.0625rem;margin:1.5rem 0 .5rem}
main a{color:inherit;text-underline-offset:.2em}
.cite{display:inline-block;min-width:1.2em;padding:0 .3em;border-radius:.25rem;background:var(--soft);font-size:.7em;line-height:1.5;text-align:center;text-decoration:none;vertical-align:super}
li[id^=source-]{font-size:.9375rem;color:var(--muted);margin:.375rem 0}
li:target{background:var(--soft);outline:.375rem solid var(--soft);border-radius:.125rem}
img{max-width:100%}pre{overflow:auto;background:var(--soft);padding:.75rem;border-radius:.375rem}
table{border-collapse:collapse;display:block;overflow:auto}td,th{border:1px solid var(--line);padding:.25rem .5rem}
@media(max-width:40rem){body{display:block}nav{display:flex;flex-wrap:wrap;gap:.25rem;padding:.75rem;border:0;border-bottom:1px solid var(--line)}nav strong{flex-basis:100%;margin:0 .5rem}main{padding:1rem 1rem 3rem}}
@media print{nav{display:none}}
`;

function pageOf(site: Website, page: WebPage | undefined, body: string): string {
  const attrs = `${site.lang ? ` lang="${escapeHtml(site.lang)}"` : ""}${site.dir ? ` dir="${escapeHtml(site.dir)}"` : ""}`;
  const menu = site.pages
    .map(
      (p) =>
        `<a href="${pathOf(p)}"${p === page ? ' aria-current="page"' : ""}>${escapeHtml(p.title)}</a>`,
    )
    .join("");
  const title = page ? `${page.title} – ${site.name}` : site.name;
  return `<!doctype html><html${attrs}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title><style>${STYLE}</style></head><body><nav aria-label="${escapeHtml(site.labels["reader.pages"] ?? "")}"><strong>${escapeHtml(site.name)}</strong>${menu}</nav><main>${body}</main></body></html>`;
}

/** What the website's address answers to a request. */
export async function serveSite(site: Website, reach: Reach, request: Request): Promise<Response> {
  const reply = (status: number, body: BodyInit | null = null, type?: string) =>
    new Response(request.method === "HEAD" ? null : body, {
      status,
      headers: {
        "cache-control": "no-store",
        "content-security-policy": POLICY,
        "x-content-type-options": "nosniff",
        ...(type && { "content-type": type }),
      },
    });
  if (request.method !== "GET" && request.method !== "HEAD") return reply(405);
  const url = new URL(request.url);
  const uri = url.searchParams.get("uri") ?? "";
  const html = (status: number, page: WebPage | undefined, body: string) =>
    reply(status, pageOf(site, page, body), "text/html; charset=utf-8");
  const missing = () =>
    html(404, undefined, `<p>${escapeHtml(site.labels["reader.missing"] ?? "")}</p>`);
  if (url.pathname === OPEN || url.pathname === IMAGE) {
    if (!uri.startsWith("resource://")) return reply(400);
    if (url.pathname === OPEN) {
      if (request.method === "GET") reach.open(uri);
      // no other page: the reader stays where they are
      return reply(204);
    }
    const type = IMAGES[/\.([a-z]+)$/i.exec(uri)?.[1]?.toLowerCase() ?? ""];
    const bytes = type && (await reach.read(uri).catch(() => undefined));
    return bytes ? reply(200, bytes as BodyInit, type) : reply(404);
  }
  const page =
    url.pathname === "/" ? site.pages[0] : site.pages.find((p) => same(pathOf(p), url.pathname));
  const bytes = page && (await reach.read(page.uri).catch(() => undefined));
  if (!page || !bytes) return missing();
  return html(200, page, bodyOf(site, page, new TextDecoder().decode(bytes)));
}
