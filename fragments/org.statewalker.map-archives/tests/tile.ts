// A small vector tile made by hand: each layer has squares and points that say their `id`.

const varint = (n: number): number[] => (n > 127 ? [(n & 127) | 128, ...varint(n >>> 7)] : [n]);
const zigzag = (n: number) => varint(n < 0 ? -2 * n - 1 : 2 * n);
const field = (id: number, bytes: number[]) => [
  ...varint((id << 3) | 2),
  ...varint(bytes.length),
  ...bytes,
];
const text = (s: string) => [...new TextEncoder().encode(s)];

/** `at` in the tile's own 4096 units: a square of that side there, or a point without one. */
export interface Put {
  id: string;
  at: [number, number];
  side?: number;
}
export function tileOf(layers: Record<string, Put[]>): ArrayBuffer {
  const bytes = Object.entries(layers).flatMap(([name, puts]) =>
    field(3, [
      ...field(1, text(name)),
      ...puts.flatMap(({ at: [x, y], side }, i) =>
        field(2, [
          ...field(2, [...varint(0), ...varint(i)]),
          ...[(3 << 3) | 0, side ? 3 : 1],
          ...field(4, [
            ...[9, ...zigzag(x), ...zigzag(y)],
            ...(side
              ? [(3 << 3) | 2, ...zigzag(side), 0, 0, ...zigzag(side), ...zigzag(-side), 0, 15]
              : []),
          ]),
        ]),
      ),
      ...field(3, text("id")),
      ...puts.flatMap(({ id }) => field(4, field(1, text(id)))),
      ...[(5 << 3) | 0, ...varint(4096), (15 << 3) | 0, 2],
    ]),
  );
  return Uint8Array.from(bytes).buffer;
}

/** A page whose fragment answers tiles by their names: none of one that is not known. */
export function pageWith(tiles: Record<string, ArrayBuffer | 204>) {
  const asked: string[] = [];
  return {
    asked,
    request: async (_: string, path: string) => {
      const name = path.split("/").slice(-3).join("/");
      asked.push(name);
      const tile = tiles[name];
      if (tile === undefined) return new Response(null, { status: 404 });
      return tile === 204 ? new Response(null, { status: 204 }) : new Response(tile);
    },
  };
}
