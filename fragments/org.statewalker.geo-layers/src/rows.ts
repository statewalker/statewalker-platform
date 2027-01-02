// Shapes out of the rows of an answer: a place of two columns, longitude and latitude, or a shape of
// one, GeoJSON. What else a row says is the shape's properties.

/** Where the shape of a row is: the numbers of its columns. */
export type Where = { lng: number; lat: number } | { shape: number };

const PAIRS = [
  ["longitude", "latitude"],
  ["lon", "lat"],
  ["lng", "lat"],
  ["long", "lat"],
  ["lon", "latitude"],
  ["x", "y"],
];
const SHAPE = ["geojson", "geometry", "geom", "shape", "the_geom"];

/** The columns that are called so, the surest first: which of them hold places, their rows say. */
export function wheresIn(columns: readonly { name: string }[]): Where[] {
  const at = (wanted: string | undefined) =>
    columns.findIndex(({ name }) => name.trim().toLowerCase() === wanted);
  return [
    ...SHAPE.map((name) => ({ shape: at(name) })).filter(({ shape }) => shape >= 0),
    ...PAIRS.map(([x, y]) => ({ lng: at(x), lat: at(y) })).filter(
      ({ lng, lat }) => lng >= 0 && lat >= 0,
    ),
  ];
}

const number = (v: unknown) =>
  typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : Number.NaN;
type Json = Record<string, unknown>;

function geometryOf(value: unknown): { geometry: unknown; properties?: Json } | undefined {
  let its = value;
  if (typeof its === "string")
    try {
      its = JSON.parse(its);
    } catch {
      return undefined;
    }
  if (!its || typeof its !== "object") return undefined;
  const { type, geometry, properties, coordinates } = its as Json;
  if (type === "Feature") return { geometry, properties: (properties ?? {}) as Json };
  return typeof type === "string" && Array.isArray(coordinates) ? { geometry: its } : undefined;
}

/** The rows as a GeoJSON file, a shape a line; `count`: those that are somewhere. */
export function shapesOf(
  columns: readonly { name: string }[],
  rows: readonly (readonly unknown[])[],
  where: Where,
): { text: string; count: number } {
  const lines: string[] = [];
  const taken = new Set(Object.values(where));
  for (const row of rows) {
    let its: { geometry: unknown; properties?: Json } | undefined;
    if ("shape" in where) its = geometryOf(row[where.shape]);
    else {
      const [lng, lat] = [number(row[where.lng]), number(row[where.lat])];
      if (Math.abs(lng) <= 180 && Math.abs(lat) <= 90)
        its = { geometry: { type: "Point", coordinates: [lng, lat] } };
    }
    if (!its) continue;
    const properties: Json = { ...its.properties };
    for (const [i, { name }] of columns.entries())
      if (!taken.has(i) && row[i] !== null && row[i] !== undefined) properties[name] = row[i];
    lines.push(JSON.stringify({ type: "Feature", properties, geometry: its.geometry }));
  }
  return {
    text: `{"type":"FeatureCollection","features":[\n${lines.join(",\n")}\n]}\n`,
    count: lines.length,
  };
}
