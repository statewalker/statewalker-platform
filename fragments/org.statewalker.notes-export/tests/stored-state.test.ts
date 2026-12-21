// Its stored state (statewalker/statewalker-root#1027): data an instance stored before `state`,
// plain JSON under the same keys, reads unchanged; a value of another shape is refused.

import { serverInstance } from "@statewalker/core.app-runtime/testing";
import { expect, test } from "vitest";
import { server } from "../src/server.js";

const made = { id: "e1", at: 1, version: "1.0.0", notes: [{ id: "n1", text: "a", at: 1 }] };

test("reads the exports stored in the format before state", async () => {
  const one = serverInstance(server, { seq: 1, exports: [made] });
  expect(await one.call("list")).toEqual([made]);
  const next = (await one.call("add", [], "2.0.0")) as { id: string };
  expect(next.id).toBe("e2");
  expect(one.stored()).toMatchObject({ seq: 2, exports: [made, { id: "e2", version: "2.0.0" }] });
});

test("an export job keeps its export once, under job/<id>", async () => {
  const one = serverInstance(server);
  const first = (await one.call("add", [], "1.0.0", "j1")) as { id: string };
  expect(await one.call("add", [], "1.0.0", "j1")).toEqual(first);
  expect(one.stored()).toMatchObject({ seq: 1, "job/j1": first.id });
});
