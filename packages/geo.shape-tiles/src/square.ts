// The flat square that all shapes lie on, and its tiles. Zoom 0 shows all of it in one tile of 512
// pixels: at zoom 11 a unit is a pixel. The square's middle is the place (0, 0).

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** The box around `boxes`, one at least. */
export function joined(boxes: readonly Box[]): Box {
  let [x, y, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const b of boxes) {
    if (b.x < x) x = b.x;
    if (b.y < y) y = b.y;
    if (b.x + b.w > right) right = b.x + b.w;
    if (b.y + b.h > bottom) bottom = b.y + b.h;
  }
  return { x, y, w: right - x, h: bottom - y };
}

/** Units in the square's side. */
export const SIDE = 2 ** 20;
/** Where a unit is a pixel. */
export const ZOOM = Math.log2(SIDE / 512);
/** The last zoom that has tiles of its own: closer, these are drawn larger. */
export const DEEPEST = 18;
/** What is cut lies over the tile's edge by so much of its side, so that no edge is seen. */
export const OVER = 1 / 8;

export interface Tile {
  z: number;
  x: number;
  y: number;
}
export const nameOfTile = ({ z, x, y }: Tile) => `${z}/${x}/${y}`;

/** Whether there is such a tile. */
export const isTile = ({ z, x, y }: Tile, deepest = DEEPEST): boolean =>
  [z, x, y].every((n) => Number.isInteger(n) && n >= 0) && z <= deepest && x < 2 ** z && y < 2 ** z;

/** What a tile shows, with what it takes over its edges. */
export function boxOfTile({ z, x, y }: Tile): Box {
  const side = SIDE / 2 ** z;
  const over = side * OVER;
  return {
    x: x * side - SIDE / 2 - over,
    y: y * side - SIDE / 2 - over,
    w: side + 2 * over,
    h: side + 2 * over,
  };
}

/** The tiles at zoom `z` that show some of `box`: the first and the last, across and down. */
export function tilesOver(box: Box, z: number) {
  const side = SIDE / 2 ** z;
  const place = (v: number) => Math.max(0, Math.min(2 ** z - 1, Math.floor((v + SIDE / 2) / side)));
  const over = side * OVER;
  return {
    left: place(box.x - over),
    right: place(box.x + box.w + over),
    top: place(box.y - over),
    bottom: place(box.y + box.h + over),
  };
}
