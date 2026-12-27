// Where the fragments' views would like to open (`viewType({ place })`; statewalker/statewalker-root#1057):
// a wish to open beside another view names its type by a string, which nothing else checks.

import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import type { ViewPlace } from "../packages/core.sdk/src/views.js";

const FRAGMENTS = join(import.meta.dirname, "..", "fragments");

interface TypeWithPlace {
  type: string;
  place?: ViewPlace | readonly ViewPlace[];
}

/** Every view type the repository's fragments contribute. */
async function viewTypes(): Promise<TypeWithPlace[]> {
  const types: TypeWithPlace[] = [];
  for (const id of readdirSync(FRAGMENTS)) {
    const index = join(FRAGMENTS, id, "src", "index.ts");
    if (!existsSync(index)) continue;
    const { default: fragment } = await import(index);
    for (const c of fragment?.contributes ?? []) if (c.kind === "viewType") types.push(c);
  }
  return types;
}

test("a view opens beside a view type that exists, and falls back to a zone", async () => {
  const types = await viewTypes();
  const known = new Set(types.map((t) => t.type));
  const placed = types.filter((t) => t.place);
  expect(placed.length).toBeGreaterThan(0);
  for (const { type, place } of placed) {
    const wishes = [place ?? []].flat() as ViewPlace[];
    for (const wish of wishes)
      if ("beside" in wish)
        expect(known, `${type} opens beside ${wish.beside}`).toContain(wish.beside);
    expect("zone" in (wishes.at(-1) as ViewPlace), `${type}'s last wish is a zone`).toBe(true);
  }
}, 120_000);

test("the views that find, follow or describe the work open beside it, not over it", async () => {
  const zones = Object.fromEntries(
    (await viewTypes()).flatMap(({ type, place }) => {
      const last = ([place ?? []].flat() as ViewPlace[]).at(-1);
      return last && "zone" in last ? [[type, last.zone]] : [];
    }),
  );
  expect(zones).toMatchObject({
    "org.statewalker.git/history": "side",
    "org.statewalker.search/view": "side",
    "org.statewalker.search/indexes": "side",
    "system.jobs/jobs": "aside",
    "system.jobs/job": "aside",
    "org.statewalker.doc-versions/versions": "aside",
    "org.statewalker.todos/todos": "aside",
    "org.statewalker.tally/tally": "aside",
    "org.statewalker.notes-export/exports": "aside",
  });
}, 120_000);

test("a type with one view per object joins the views of its type already open", async () => {
  const types = await viewTypes();
  for (const type of ["system.jobs/job", "org.statewalker.doc-versions/versions"]) {
    const place = types.find((t) => t.type === type)?.place;
    expect([place ?? []].flat()[0]).toEqual({ beside: type, side: "tab" });
  }
}, 120_000);
