// The fragment's contract as a package: its id is its api's ID, its server part is paired with it, and it
// contributes its four commands, the menu entry of a definition and its help. Other code calls ./extract.

import { fragmentPackage } from "@statewalker/core.host.node/testing";
import { contractProblems, declaredContributions } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import fragment from "../src/index.js";

test("the fragment is org.statewalker.extractions, with its commands and its server part", async () => {
  expect(fragment.id).toBe(api.ID);
  expect([api.Run, api.Ask, api.Try, api.Status].map((c) => c.id)).toEqual(
    ["run", "ask", "try", "status"].map((name) => `${api.ID}/${name}`),
  );
  expect(JSON.stringify(declaredContributions(fragment))).toContain(api.Run.id);
  const paired = await fragmentPackage(new URL("..", import.meta.url));
  expect(paired.server).toBeDefined();
  // running jobs store these names
  expect(paired.bindings?.workflows?.map((w) => w.name)).toEqual(["fill"]);
  expect(Object.keys(paired.steps ?? {}).sort()).toEqual(["begin", "read", "write"]);
  expect(contractProblems(api)).toEqual([]);
  expect(paired.version).toBe("0.0.0");
});
