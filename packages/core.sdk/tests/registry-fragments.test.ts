// The registry knows its fragments (statewalker-root#857): every fragment contributed, one that
// contributes nothing too, until its source is removed. The files fragment reads it to tell which
// fragments a project's natures miss.

import { expect, test } from "vitest";
import { contribute, defineFragment } from "../src/fragment.js";
import { Registry } from "../src/registry.js";

test("a fragment contributed is in fragments(), one with no contributions too, until removed", () => {
  const registry = new Registry();
  const empty = defineFragment({ id: "org.example.empty" });
  contribute(registry, empty, async () => undefined, {} as never);
  expect(registry.fragments()).toEqual(["org.example.empty"]);
  registry.removeSource(empty.id);
  expect(registry.fragments()).toEqual([]);
});

test("what a fragment shows in others' slots goes with it, and shows nothing without its command", () => {
  const registry = new Registry();
  const spec = { slot: "side", title: "T", args: async () => ({}), titled: async () => "T" };
  registry.addCommand({ id: "a/show", source: "a", input: {}, run: async () => ({}) } as never);
  registry.addFilling({ ...spec, command: "a/show", source: "b", order: 2 });
  registry.addFilling({ ...spec, command: "a/show", source: "a", order: 1 });
  registry.addFilling({ ...spec, command: "a/gone", source: "b" });
  const from = () => registry.fillings("side").map((f) => f.source);
  expect(from()).toEqual(["a", "b"]);
  registry.removeSource("b");
  expect(from()).toEqual(["a"]);
});
