// A small map of the world for the tests, and a server that gives ranges of it, as Protomaps' does: each
// tile is a text that names it, packed; those of the sea are one and the same piece.

import { tileIdToZxy, zxyToTileId } from "pmtiles";

const encoder = new TextEncoder();
const through = async (bytes: Uint8Array, stream: CompressionStream | DecompressionStream) =>
  new Uint8Array(
    await new Response(
      new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(stream),
    ).arrayBuffer(),
  );
export const pack = (bytes: Uint8Array) => through(bytes, new CompressionStream("gzip"));

/** The sea is west of Greenwich, and nothing at all is south of the equator east of it. */
export const textOf = (z: number, x: number, y: number): string | undefined => {
  const half = 2 ** z / 2;
  if (z > 0 && x < half) return "sea";
  if (z > 0 && y >= half) return undefined;
  return `${z}/${x}/${y} ${"land ".repeat(1 + ((x + y) % 5))}`;
};

const varints = (numbers: number[]) => {
  const out: number[] = [];
  for (let n of numbers) {
    while (n > 127) {
      out.push((n % 128) | 128);
      n = Math.floor(n / 128);
    }
    out.push(n);
  }
  return new Uint8Array(out);
};
type Row = [id: number, run: number, offset: number, length: number];
const table = (rows: Row[]) =>
  pack(
    varints([
      rows.length,
      ...rows.map(([id], i) => id - (rows[i - 1]?.[0] ?? 0)),
      ...rows.map(([, run]) => run),
      ...rows.map(([, , , length]) => length),
      ...rows.map(([, , offset]) => offset + 1),
    ]),
  );

/** A PMTiles file of the whole world down to zoom `deepest`, its tables in two layers; `heights`: of
 * pictures that say them. */
export async function worldFile(
  deepest = 7,
  made = "2026-12-30",
  heights = false,
): Promise<Uint8Array> {
  const rows: Row[] = [];
  const pieces: Uint8Array[] = [];
  const places = new Map<string, [number, number]>();
  let size = 0;
  const end = zxyToTileId(deepest + 1, 0, 0);
  for (let id = 0; id < end; id++) {
    const [z, x, y] = tileIdToZxy(id);
    const text = textOf(z, x, y);
    if (text === undefined) continue;
    let place = places.get(text);
    if (!place) {
      const piece = heights ? encoder.encode(text) : await pack(encoder.encode(text));
      place = [size, piece.length];
      places.set(text, place);
      pieces.push(piece);
      size += piece.length;
    }
    const last = rows.at(-1);
    if (last && last[0] + last[1] === id && last[2] === place[0]) last[1]++;
    else rows.push([id, 1, ...place]);
  }
  const leaves: Uint8Array[] = [];
  const tops: Row[] = [];
  let at = 0;
  for (let i = 0; i < rows.length; i += 500) {
    const leaf = await table(rows.slice(i, i + 500));
    tops.push([(rows[i] as Row)[0], 0, at, leaf.length]);
    leaves.push(leaf);
    at += leaf.length;
  }
  const root = await table(tops);
  const metadata = await pack(
    encoder.encode(
      JSON.stringify({
        attribution: heights
          ? '<a href="https://heights.example/who">© Heights</a>'
          : "OpenStreetMap",
        "planetiler:osm:osmosisreplicationtime": `${made}T00:00:00Z`,
      }),
    ),
  );
  const dataAt = 127 + root.length + metadata.length + at;
  const out = new Uint8Array(Math.max(dataAt + size, 16_384));
  out.set(encoder.encode("PMTiles"));
  const view = new DataView(out.buffer);
  view.setUint8(7, 3);
  const numbers = [
    127,
    root.length,
    127 + root.length,
    metadata.length,
    127 + root.length + metadata.length,
    at,
    dataAt,
    size,
    rows.reduce((n, r) => n + r[1], 0),
    rows.length,
    pieces.length,
  ];
  numbers.forEach((n, i) => {
    view.setBigUint64(8 + i * 8, BigInt(n), true);
  });
  for (const [i, n] of [1, 2, heights ? 1 : 2, heights ? 4 : 1, 0, deepest].entries())
    view.setUint8(96 + i, n);
  let to = 127;
  for (const part of [root, metadata, ...leaves, ...pieces]) {
    out.set(part, to);
    to += part.length;
  }
  return out;
}

/** What a request for a path of the test's world server is answered: the world, and its fonts and icons. */
export function served(world: () => Uint8Array, request: Request, heights?: Uint8Array): Response {
  const { pathname } = new URL(request.url);
  const path = decodeURIComponent(pathname);
  if (path === "/attribution.json") return Response.json([{ source: "a", license: "CC0" }]);
  if (path === "/more/attribution.json")
    return Response.json([
      { source: "a", license: "CC0" },
      { source: "b", license: "CC BY" },
    ]);
  if (path === "/world.pmtiles" || (heights && /^(\/more)?\/heights\.pmtiles$/.test(path))) {
    const bytes = heights && path !== "/world.pmtiles" ? heights : world();
    if (request.method === "HEAD")
      return new Response(null, { headers: { "last-modified": "Fri, 11 Sep 2026 14:58:22 GMT" } });
    const version = `"${bytes.length}-${bytes.at(-1)}"`;
    const wanted = request.headers.get("if-match");
    if (wanted && wanted !== version) return new Response(null, { status: 412 });
    const [, from, to] = /bytes=(\d+)-(\d+)/.exec(request.headers.get("range") ?? "") ?? [];
    const end = Math.min(Number(to) + 1, bytes.length);
    return new Response(bytes.slice(Number(from), end), {
      status: 206,
      headers: {
        etag: version,
        "content-range": `bytes ${from}-${end - 1}/${bytes.length}`,
      },
    });
  }
  if (/^\/assets\/fonts\/[^/]+\/(0|256)-\d+\.pbf$/.test(path)) return new Response(path);
  if (path === "/assets/fonts/OFL.txt") return new Response("SIL OPEN FONT LICENSE");
  if (/^\/assets\/sprites\/v4\/(light|dark)(@2x)?\.(json|png)$/.test(path))
    return new Response(path);
  return new Response(null, { status: 404 });
}
