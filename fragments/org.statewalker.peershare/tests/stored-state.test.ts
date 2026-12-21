// Its stored state (statewalker/statewalker-root#1027): data an instance stored before `state`,
// plain JSON under the same keys, reads unchanged; a value of another shape is refused.

import { serverInstance } from "@statewalker/core.app-runtime/testing";
import { expect, test } from "vitest";
import { server } from "../src/server.js";

const sharer = {
  name: "Dirk",
  services: [
    {
      id: "dev",
      name: "dev",
      kind: "bridged",
      target: "http://localhost:3000",
      enabled: true,
      isDefault: true,
    },
  ],
};

test("reads the Sharers stored in the format before state", async () => {
  const one = serverInstance(server, { "sharer/alice": sharer });
  expect(await one.call("sharer", "alice")).toEqual(sharer);
  expect(await one.call("sharer", "bob")).toEqual({ name: "", services: [] });
  await one.call("setName", "alice", " Ann ");
  expect(one.stored()["sharer/alice"]).toEqual({ ...sharer, name: "Ann" });
});
