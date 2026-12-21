// A fragment's answer to its objects' calls back, declared as data (`answer`, ADR
// fragment-declaration-api, amendment of 2026-12-21: side effects become declarations;
// statewalker/statewalker-root#1019): the host's `answer` receives it when the fragment's
// contributions are made, with no `f.answer(...)` call in `contributes`.

import { expect, test } from "vitest";
import { type CommandScope, contribute, defineFragment, Registry } from "../src/index.js";

test("a declared `answer` is handed to the host when the fragment contributes", async () => {
  const fragment = defineFragment({
    id: "org.example.objects",
    answer: (op: string, args: unknown[]) => `${op}:${args.length}`,
    contributes: [],
  });
  let handler: ((op: string, args: unknown[]) => unknown) | undefined;
  contribute(
    new Registry(),
    fragment,
    async () => undefined,
    {} as CommandScope,
    undefined,
    (h) => {
      handler = h;
      return () => {};
    },
  );
  expect(handler?.("ping", [1, 2])).toBe("ping:2");
});

test("a fragment that declares none sets no handler", () => {
  let set = false;
  contribute(
    new Registry(),
    defineFragment({ id: "org.example.quiet", contributes: [] }),
    async () => undefined,
    {} as CommandScope,
    undefined,
    () => {
      set = true;
      return () => {};
    },
  );
  expect(set).toBe(false);
});
