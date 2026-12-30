// An e-book made for a test: its chapters by file, in their order.

import { strToU8, zipSync } from "fflate";

export function epub(
  chapters: Record<string, string>,
  o: { nav?: string; ncx?: string; spine?: string; more?: Record<string, string> } = {},
): Uint8Array {
  const names = Object.keys(chapters);
  const page = (body: string) =>
    `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>t</title></head><body>${body}</body></html>`;
  const parts: Record<string, string> = {
    mimetype: "application/epub+zip",
    "META-INF/container.xml": `<container><rootfiles><rootfile full-path='OEBPS/book.opf' media-type="application/oebps-package+xml"/></rootfiles></container>`,
    "OEBPS/book.opf": `<package><metadata><dc:title>A Book</dc:title></metadata><manifest>
      ${names.map((n, i) => `<item id="c${i}" href="${n}" media-type="application/xhtml+xml"/>`).join("")}
      ${o.nav ? '<item id="nav" href="nav.xhtml" properties="nav" media-type="application/xhtml+xml"/>' : ""}
      ${o.ncx ? '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>' : ""}
      </manifest><spine${o.ncx ? ' toc="ncx"' : ""}>${o.nav ? '<itemref idref="nav"/>' : ""}
      ${o.spine ?? names.map((_, i) => `<itemref idref="c${i}"/>`).join("")}</spine></package>`,
    ...(o.nav ? { "OEBPS/nav.xhtml": page(o.nav) } : {}),
    ...(o.ncx ? { "OEBPS/toc.ncx": o.ncx } : {}),
    ...Object.fromEntries(
      names.map((n) => [`OEBPS/${decodeURIComponent(n)}`, page(chapters[n] as string)]),
    ),
    ...o.more,
  };
  return zipSync(Object.fromEntries(Object.entries(parts).map(([n, t]) => [n, strToU8(t)])));
}
