// The fragment's contract as a package: its id is its api's ID; it contributes one builder of
// that id, which the build fragment runs, and the nature of an Astro site; its server half keeps
// the builder's state and builds in a Worker its host's Worker Loader loads, which it declares.

import { Builder } from "@statewalker/fragment.build/api";
import { Nature } from "@statewalker/system.files/api";
import { expect, test } from "vitest";
import { ID } from "../src/api.js";
import fragment from "../src/index.js";

test("the fragment is org.statewalker.build-astro, its api's ID", () => {
  expect(ID).toBe("org.statewalker.build-astro");
  expect(fragment.id).toBe(ID);
});

test("it contributes its builder and its nature, keeping its state in its instance", () => {
  const f = { server: { rpc: async () => undefined } } as never;
  const contributed = fragment.contributes?.(f) ?? [];
  const ids = contributed.map((c) => (c as { id?: string }).id);
  expect(ids).toEqual([Builder.id, Nature.id]);
  expect(Object.keys(fragment.server ?? {})).toEqual(["rpc", "isolated", "build"]);
});

test("it declares the host's Worker Loader, for its server half (ctx.loader)", () => {
  expect(fragment.bindings).toEqual({ loader: true });
});
