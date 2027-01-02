// Light and shadow of the ground, worked out from its heights for a browser without WebGL. It is what
// MapLibre's hillshade does: light from the northwest, and steeper slopes the farther one looks from, as
// else a country would be flat.

/** In the pictures of heights red, green and blue say meters: see `heightsOf`. */
const meters = (rgba: Uint8ClampedArray, at: number) =>
  (rgba[at] as number) * 256 + (rgba[at + 1] as number) + (rgba[at + 2] as number) / 256;

const AROUND = 40_075_017;
/** Where the light comes from, clockwise from north, and how high it stands. */
const FROM = (335 * Math.PI) / 180;
const HIGH = Math.PI / 4;
const LIGHT = [
  Math.sin(FROM) * Math.cos(HIGH),
  Math.cos(FROM) * Math.cos(HIGH),
  Math.sin(HIGH),
] as const;
/** How dark the darkest slope is, and how bright the brightest, of 255. */
const DARK = 110;
const BRIGHT = 90;

/** The heights of the tile in line `y` of zoom `z`, `side` pixels wide, as the shadows that lie on a map:
 * black and white that is seen through, and nothing where the ground is flat. */
export function shadeOf(
  heights: Uint8ClampedArray,
  side: number,
  { z, y }: { z: number; y: number },
): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(side * side * 4);
  const steeper = 2 ** (Math.max(0, 15 - z) * 0.3);
  const [east, north, up] = LIGHT;
  for (let line = 0; line < side; line++) {
    const lat = Math.PI * (1 - (2 * (y + (line + 0.5) / side)) / 2 ** z);
    const pixel = AROUND / Math.cosh(lat) / 2 ** z / side;
    // at an edge the slope is the one beside it: what lies beyond is in another picture
    const row = Math.min(side - 2, Math.max(1, line));
    for (let x = 0; x < side; x++) {
      const column = Math.min(side - 2, Math.max(1, x));
      const at = (px: number, py: number) => meters(heights, (py * side + px) * 4);
      const dx = ((at(column + 1, line) - at(column - 1, line)) / (2 * pixel)) * steeper;
      const dy = ((at(x, row - 1) - at(x, row + 1)) / (2 * pixel)) * steeper;
      // how much light falls there, beside what falls on flat ground
      const light = (up - dx * east - dy * north) / Math.hypot(dx, dy, 1) - up;
      const to = (line * side + x) * 4;
      const white = light > 0;
      out.fill(white ? 255 : 0, to, to + 3);
      out[to + 3] = white ? (light / (1 - up)) * BRIGHT : (-light / up) * DARK;
    }
  }
  return out;
}
