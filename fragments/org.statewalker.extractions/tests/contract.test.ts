// The fragment's contract as a package: its id is its api's ID. It has nothing of its own in an
// application yet, and no server part: other code calls its ./extract.

import { fragmentPackage } from "@statewalker/core.host.node/testing";
import { declaredContributions } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import fragment from "../src/index.js";

test("the fragment is org.statewalker.extractions, and contributes nothing yet", async () => {
  expect(fragment.id).toBe(api.ID);
  expect(declaredContributions(fragment)).toEqual([]);
  const paired = await fragmentPackage(new URL("..", import.meta.url));
  expect(paired.server).toBeUndefined();
  expect(paired.version).toBe("0.0.0");
});
