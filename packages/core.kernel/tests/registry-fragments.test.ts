// The registry knows its fragments (statewalker-root#857): every fragment contributed, one that
// contributes nothing too, until its source is removed. The files fragment reads it to tell which
// fragments a project's natures miss.

import { expect, test } from "vitest";
import { contribute, defineFragment } from "../src/fragment.js";
import { Registry } from "../src/registry.js";

test("a fragment contributed is in fragments(), one with no contributions too, until removed", () => {
  const registry = new Registry();
  const empty = defineFragment({ id: "org.example.empty", version: "1.0.0" });
  contribute(registry, empty, async () => undefined, {} as never);
  expect(registry.fragments()).toEqual(["org.example.empty"]);
  registry.removeSource(empty.id);
  expect(registry.fragments()).toEqual([]);
});
