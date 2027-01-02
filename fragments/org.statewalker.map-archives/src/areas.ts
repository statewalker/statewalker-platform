// The places of the world that an area is found by, by their names: no other server is asked what
// somebody looks for.

import { type Area, type Box, WORLD } from "./api.js";
import rows from "./generated/areas.js";
import { TOP } from "./world.js";

interface Known extends Area {
  /** Its names, as they are compared. */
  names: string[];
  people: number;
}

/** Without accents, case and hyphens. */
const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

const KINDS = { c: "country", r: "region", t: "town" } as const;
const THE_WORLD: Known = {
  name: "World",
  kind: "world",
  box: [-180, -TOP, 180, TOP],
  names: [WORLD, "welt", "monde", "мир"].map(plain),
  people: Number.POSITIVE_INFINITY,
};

let known: Known[] | undefined;
const all = () => {
  known ??= [
    THE_WORLD,
    ...rows.split("\n").map((row): Known => {
      const [kind, ...texts] = row.split("\t");
      const [name = "", , , , , country, people, ...box] = texts;
      return {
        name,
        ...(country ? { in: country } : {}),
        kind: KINDS[kind as keyof typeof KINDS],
        box: box.map(Number) as Box,
        names: [...new Set(texts.slice(0, 5).filter(Boolean).map(plain))],
        people: Number(people),
      };
    }),
  ];
  return known;
};

const RANK = { world: 0, country: 1, region: 2, town: 2 };

/** What has the name, or begins with it: `near` is 0 for the name itself. */
function search(text: string): { area: Known; near: number }[] {
  const [name = "", country = ""] = text.split(",").map(plain);
  if (!name) return [];
  const found: { area: Known; near: number }[] = [];
  for (const area of all()) {
    if (country && !plain(area.in ?? "").startsWith(country)) continue;
    let near = 3;
    for (const its of area.names) {
      if (its === name) near = 0;
      else if (its.startsWith(name)) near = Math.min(near, 1);
      else if (its.includes(` ${name}`)) near = Math.min(near, 2);
    }
    if (near < 3) found.push({ area, near });
  }
  return found.sort(
    (a, b) =>
      a.near - b.near ||
      RANK[a.area.kind] - RANK[b.area.kind] ||
      b.area.people - a.area.people ||
      a.area.name.localeCompare(b.area.name),
  );
}
const given = ({ area: { name, in: country, kind, box } }: { area: Known }): Area => ({
  name,
  ...(country ? { in: country } : {}),
  kind,
  box,
});

/** The areas whose name is `text`, then those that begin with it, then those that have a word that
 * does; the larger first. `Paris, France` is the one in France. */
export const areasNamed = (text: string, rows = 10): Area[] =>
  search(text).slice(0, rows).map(given);

/** The one of that very name. */
export function areaNamed(text: string): Area | undefined {
  const [first] = search(text);
  return first?.near === 0 ? given(first) : undefined;
}

/** What an area that somebody drew is called: the largest town in it, or the smallest place around it. */
export function nameOf([west, south, east, north]: Box): string | undefined {
  const inside = (x: number, y: number) => x >= west && x <= east && y >= south && y <= north;
  let town: Known | undefined;
  let around: Known | undefined;
  const size = ({ box }: Known) => (box[2] - box[0]) * (box[3] - box[1]);
  for (const area of all()) {
    const [w, s, e, n] = area.box;
    if (area.kind === "town") {
      if (inside((w + e) / 2, (s + n) / 2) && area.people > (town?.people ?? -1)) town = area;
    } else if (w <= west && s <= south && e >= east && n >= north)
      if (!around || size(area) < size(around)) around = area;
  }
  return (town ?? around)?.name;
}
