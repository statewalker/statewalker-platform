// The transforms of SVG: read from an attribute, put together, and written.

/** x' = a·x + c·y + e, y' = b·x + d·y + f. */
export type Matrix = readonly [a: number, b: number, c: number, d: number, e: number, f: number];
export interface Point {
  x: number;
  y: number;
}

export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** First `n`, then `m`. */
export const times = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];
export const through = (m: Matrix, { x, y }: Point): Point => ({
  x: m[0] * x + m[2] * y + m[4],
  y: m[1] * x + m[3] * y + m[5],
});
const turned = (degrees: number): Matrix => {
  const r = (degrees * Math.PI) / 180;
  return [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0];
};
export const shift = (x: number, y: number): Matrix => [1, 0, 0, 1, x, y];

const MAKE: Record<string, (v: readonly number[]) => Matrix | undefined> = {
  matrix: (v) => (v.length === 6 ? (v as unknown as Matrix) : undefined),
  translate: ([x = 0, y = 0]) => shift(x, y),
  scale: ([x = 1, y = x]) => [x, 0, 0, y, 0, 0],
  rotate: ([by = 0, x = 0, y = 0]) => times(times(shift(x, y), turned(by)), shift(-x, -y)),
  skewX: ([by = 0]) => [1, 0, Math.tan((by * Math.PI) / 180), 1, 0, 0],
  skewY: ([by = 0]) => [1, Math.tan((by * Math.PI) / 180), 0, 1, 0, 0],
};

/** What a `transform` says; undefined when it can't be read. */
export function readTransform(text: string | undefined): Matrix | undefined {
  let all = IDENTITY;
  let rest = text?.trim() ?? "";
  while (rest) {
    const found = /^(\w+)\s*\(([^)]*)\)[\s,]*/.exec(rest);
    const values =
      found?.[2]
        ?.split(/[\s,]+/)
        .filter(Boolean)
        .map(Number) ?? [];
    const one = MAKE[found?.[1] ?? ""]?.(values);
    if (!found || !one || one.some((n) => !Number.isFinite(n))) return undefined;
    all = times(all, one);
    rest = rest.slice(found[0].length);
  }
  return all;
}

/** A number as it is written: three decimals are finer than a screen. */
export const written = (n: number): string => String(Number(n.toFixed(3)) || 0);

/** The shortest `transform` of `m`; undefined for none. */
export function writeTransform(m: Matrix): string | undefined {
  const [a, b, c, d, e, f] = m;
  const near = (x: number, y: number) => Math.abs(x - y) < 1e-6;
  if (!near(a, 1) || !near(d, 1) || !near(b, 0) || !near(c, 0))
    // the factors of a large drawing need more decimals than its places
    return `matrix(${[a, b, c, d].map((n) => String(Number(n.toFixed(6)) || 0)).join(" ")} ${written(e)} ${written(f)})`;
  const moved = `${written(e)} ${written(f)}`;
  return moved === "0 0" ? undefined : `translate(${moved})`;
}

/** What undoes `m`; undefined when nothing does (all drawn on a line). */
export function undone([a, b, c, d, e, f]: Matrix): Matrix | undefined {
  const by = a * d - b * c;
  if (!Number.isFinite(1 / by)) return undefined;
  return [d / by, -b / by, -c / by, a / by, (c * f - d * e) / by, (b * e - a * f) / by];
}
