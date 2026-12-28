// Its stored state (statewalker/statewalker-root#1027): data an instance stored before `state`,
// plain JSON under the same keys, reads unchanged; a value of another shape is refused.

import { serverInstance } from "@statewalker/core.host/testing";
import { expect, test } from "vitest";
import { server } from "../src/server.js";

test("reads the notes and their sequence stored in the format before state", async () => {
  const one = serverInstance(server, { seq: 2, notes: [{ id: "n2", text: "kept", at: 1 }] });
  expect(await one.call("kept")).toEqual({
    notes: [{ id: "n2", text: "kept", at: 1 }],
    added: {},
  });
  const added = (await one.call("add", " new ")) as { id: string };
  expect(added.id).toBe("n3");
  expect(one.stored()).toMatchObject({ seq: 3, notes: [{ id: "n2" }, { id: "n3", text: "new" }] });
  expect(await one.call("remove", "n2")).toEqual({ id: "n2", text: "kept", at: 1 });
});
