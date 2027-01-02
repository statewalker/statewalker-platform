// Makes src/generated/areas.ts and client/generated/land.ts from Natural Earth (public domain,
// naturalearthdata.com): countries, regions and towns with the box around each and their names, and the
// outline of the land, which an area is drawn on before any base map is here. Run it again for a new
// release of Natural Earth:
//
//   node scripts/make-areas.ts

import { mkdirSync, writeFileSync } from "node:fs";

// biome-ignore lint/suspicious/noExplicitAny: GeoJSON as it comes
type Json = any;
type Box = [number, number, number, number];
const FROM = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson";
const features = async (name: string): Promise<Json[]> => {
  const response = await fetch(`${FROM}/${name}.geojson`);
  if (!response.ok) throw new Error(`${name}: ${response.status}`);
  return ((await response.json()) as Json).features;
};

const boxOf = (ring: [number, number][]): Box => {
  const box: Box = [180, 90, -180, -90];
  for (const [x, y] of ring) {
    box[0] = Math.min(box[0], x);
    box[1] = Math.min(box[1], y);
    box[2] = Math.max(box[2], x);
    box[3] = Math.max(box[3], y);
  }
  return box;
};
const size = (b: Box) => (b[2] - b[0]) * (b[3] - b[1]);
const join = (a: Box, b: Box): Box => [
  Math.min(a[0], b[0]),
  Math.min(a[1], b[1]),
  Math.max(a[2], b[2]),
  Math.max(a[3], b[3]),
];
const gap = (a: Box, b: Box) => Math.max(a[0] - b[2], b[0] - a[2], a[1] - b[3], b[1] - a[3]);

/** The box of its largest part with the parts near it: France without Guiana. */
function main(geometry: Json, near: number): Box {
  const parts = (geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates)
    .map((polygon: Json) => boxOf(polygon[0]))
    .sort((a: Box, b: Box) => size(b) - size(a)) as Box[];
  let box = parts[0] as Box;
  for (let more = true; more; ) {
    more = false;
    for (const part of parts) {
      const both = join(box, part);
      if (gap(box, part) < near && size(both) > size(box) + 1e-9) {
        box = both;
        more = true;
      }
    }
  }
  return box;
}
const rounded = (b: Box) => [
  Math.floor(b[0] * 100) / 100,
  Math.floor(b[1] * 100) / 100,
  Math.ceil(b[2] * 100) / 100,
  Math.ceil(b[3] * 100) / 100,
];
const of = (p: Json, name: string) => p[name] ?? p[name.toLowerCase()] ?? "";
/** In English, then those of German, French and Russian that differ, and its own. */
const names = (p: Json, own = "") => {
  const english = of(p, "NAME_EN") || of(p, "NAME");
  return [english, of(p, "NAME_DE"), of(p, "NAME_FR"), of(p, "NAME_RU"), own].map((n, i) =>
    i && n === english ? "" : n,
  );
};

const [countries, states, towns, land] = (await Promise.all(
  [
    "ne_50m_admin_0_countries",
    "ne_10m_admin_1_states_provinces",
    "ne_10m_populated_places",
    "ne_110m_land",
  ].map(features),
)) as [Json[], Json[], Json[], Json[]];

const rows: unknown[][] = [];
for (const { properties: p, geometry } of countries)
  rows.push(["c", ...names(p), "", Number(p.POP_EST) || 0, ...rounded(main(geometry, 3))]);
/** Départements and provinces, as the regions that they are parts of. */
const larger = new Map<string, { name: string; in: string; box: Box; parts: number }>();
for (const { properties: p, geometry } of states) {
  if (!(p.name || p.name_en) || !geometry) continue;
  const box = main(geometry, 1);
  rows.push(["r", ...names(p, p.name_local ?? ""), p.admin ?? "", 0, ...rounded(box)]);
  if (!p.region || !["FRA", "ITA", "ESP", "GBR", "BEL"].includes(p.adm0_a3)) continue;
  const key = `${p.adm0_a3}/${p.region}`;
  const its = larger.get(key);
  // what lies across an ocean is no part of it here
  if (its && gap(its.box, box) < 2)
    larger.set(key, { ...its, box: join(its.box, box), parts: its.parts + 1 });
  else if (!its) larger.set(key, { name: p.region, in: p.admin, box, parts: 1 });
}
for (const { name, in: country, box, parts } of larger.values())
  if (parts > 1) rows.push(["r", name, "", "", "", "", country, 0, ...rounded(box)]);
for (const { properties: p } of towns) {
  const people = Number(p.POP_MAX) || 0;
  if (people < 10_000 && !p.ADM0CAP) continue;
  const km = people > 5e6 ? 35 : people > 1e6 ? 22 : people > 2e5 ? 13 : 8;
  const up = km / 111.3;
  const across = up / Math.max(0.2, Math.cos((p.LATITUDE * Math.PI) / 180));
  const box: Box = [
    Math.max(-180, p.LONGITUDE - across),
    p.LATITUDE - up,
    Math.min(180, p.LONGITUDE + across),
    p.LATITUDE + up,
  ];
  rows.push(["t", ...names(p), p.ADM0NAME ?? "", people, ...rounded(box)]);
}

const made =
  "// Made by scripts/make-areas.ts from Natural Earth, which is in the public domain.\n";
mkdirSync(new URL("../src/generated/", import.meta.url), { recursive: true });
mkdirSync(new URL("../client/generated/", import.meta.url), { recursive: true });
writeFileSync(
  new URL("../src/generated/areas.ts", import.meta.url),
  `${made}/** One a line: kind, name in English, German, French, Russian, its own, country, people, box. */
export default ${JSON.stringify(rows.map((row) => row.join("\t")).join("\n"))};\n`,
);
const outline = land.flatMap(({ geometry: g }) =>
  (g.type === "Polygon" ? [g.coordinates] : g.coordinates).map((polygon: [number, number][][]) =>
    polygon.map((ring) =>
      ring.map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]),
    ),
  ),
);
writeFileSync(
  new URL("../client/generated/land.ts", import.meta.url),
  `${made}export default ${JSON.stringify(JSON.stringify(outline))};\n`,
);
console.log(rows.length, "areas");
