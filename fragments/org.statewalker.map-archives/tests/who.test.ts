// Who may bring base maps to a server, asked of its server part: a test's host knows keepers alone.

import type { ServerContext } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import { server } from "../src/server.js";

const as = (who: "keeper" | "person" | "visitor") =>
  ({ storage: {}, bigFiles: {}, standing: async () => who }) as unknown as ServerContext;
const wanted = { area: "Germany", detail: 7 };

test("addresses of one's own are a keeper's alone: what comes from them is everybody's", async () => {
  for (const given of [
    { source: "http://own.example/world.pmtiles" },
    { assets: "http://own.example" },
    { source: "http://own.example/world.pmtiles", assets: "http://own.example" },
  ]) {
    for (const ask of [server.plan, server.download])
      expect(await ask(as("person"), wanted, given)).toMatchObject({
        "~failed": { code: "keepers-source" },
      });
  }
});

test("visitors bring none", async () => {
  for (const ask of [server.plan, server.download])
    expect(await ask(as("visitor"), wanted, {})).toMatchObject({
      "~failed": { code: "not-allowed" },
    });
});
