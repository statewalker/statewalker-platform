// The fragment's contract as a package: its id is its api's ID, and it carries only an agent
// plugin, declared as data; it has no server part, and its version is its package's.

import { fragmentPackage } from "@statewalker/core.host.node/testing";
import { declaredContributions } from "@statewalker/core.kernel";
import { AgentPlugin } from "@statewalker/fragment.assistant/api";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import fragment from "../src/index.js";

test("the fragment is org.statewalker.planner and contributes only an agent plugin", () => {
  expect(fragment.id).toBe(api.ID);
  const contributions = (declaredContributions(fragment) ?? []) as readonly {
    kind: string;
    id?: string;
  }[];
  expect(contributions.map((c) => [c.kind, c.id])).toEqual([["adapter", AgentPlugin.id]]);
});

test("it has no server part; its version is its package's", async () => {
  expect(fragment.version).toBeUndefined();
  const paired = await fragmentPackage(new URL("..", import.meta.url));
  expect(paired.server).toBeUndefined();
  expect(paired.version).toBe("0.0.0");
});
