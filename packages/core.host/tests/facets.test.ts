// The facets a fragment starts in its instance (`ctx.facets`,
// statewalker/statewalker-platform#381): given with the loader it declares, and erased with the
// instance, also those that an earlier wake started.

import {
  defineFragment,
  defineServer,
  type InstanceFacets,
  newCatalog,
  type ServerContext,
  withServer,
} from "@statewalker/core.sdk";
import { newFakeDoStorage } from "@statewalker/db-sqlite-do/fake";
import { expect, it } from "vitest";
import { FragmentCell } from "../src/index.js";

const RT = "alice/rt";
const server = defineServer({
  start: (ctx: ServerContext, name: string) => {
    ctx.facets?.get(name, async () => ({ class: undefined }));
    return ctx.facets !== undefined;
  },
  end: (ctx: ServerContext, name: string) => ctx.facets?.delete?.(name),
});
const fragment = (id: string, bindings = {}) =>
  withServer(defineFragment({ id, bindings, contributes: [] }), server);
const LOADS = "org.example.loads";
const NOT = "org.example.not";
const catalog = newCatalog([], [fragment(LOADS, { loader: true }), fragment(NOT)]);

it("a facet is erased when the fragment asks, and all of them with the instance", async () => {
  const erased: string[] = [];
  const facets: InstanceFacets = {
    get: (name) => name,
    abort: () => {},
    delete: (name) => void erased.push(name),
  };
  const storage = newFakeDoStorage();
  const loader = { get: () => ({ getEntrypoint: () => ({}) as never }) };
  /** The instance, as it is each time it wakes. */
  const cell = () => new FragmentCell(storage, catalog, undefined, undefined, { loader, facets });
  expect(await cell().invoke(RT, NOT, "start", ["a"])).toBe(false);
  for (const name of ["Room/a", "Room/b", "Room/c"])
    expect(await cell().invoke(RT, LOADS, "start", [name])).toBe(true);
  await cell().invoke(RT, LOADS, "end", ["Room/b"]);
  expect(erased).toEqual(["Room/b"]);
  await cell().purge();
  expect(erased).toEqual(["Room/b", "Room/a", "Room/c"]);
});
