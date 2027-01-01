// lineclip brings no types.
declare module "lineclip" {
  type Point = [number, number];
  /** Left, top, right, bottom. */
  type Edges = [number, number, number, number];
  export function clipPolyline(points: readonly Point[], box: Edges): Point[][];
  export function clipPolygon(points: readonly Point[], box: Edges): Point[];
}
