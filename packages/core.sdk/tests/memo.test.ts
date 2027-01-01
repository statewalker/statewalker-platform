// A value a resource keeps for its version: computed once, but a failure is not kept. A storage
// that did not answer once (the browser holding it was closed) may answer the next time.

import { expect, test } from "vitest";
import { Registry } from "../src/registry.js";
import { Workspace } from "../src/workspace.js";

const resource = () =>
  new Workspace({ id: "t/w", registry: new Registry(), mounts: ["p"] }).resource(
    "resource://p/a.txt",
  );

test("a promise that fails is computed again; one that succeeds is kept", async () => {
  const r = resource();
  let n = 0;
  const read = () =>
    r.memo("text", async () => {
      if (++n === 1) throw new Error("no page");
      return n;
    });
  const both = await Promise.allSettled([read(), read()]);
  expect(both.map((b) => b.status)).toEqual(["rejected", "rejected"]);
  expect(n).toBe(1);
  expect(await read()).toBe(2);
  expect(await read()).toBe(2);
  r.changed();
  expect(await read()).toBe(3);
});
