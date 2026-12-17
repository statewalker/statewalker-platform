// The fragment's contract as a package: its id is its api's ID, and it carries only an agent
// plugin.

import { AgentPlugin } from "@statewalker/fragment.assistant/api";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import fragment from "../src/index.js";

test("the fragment is org.statewalker.planner and contributes only an agent plugin", () => {
  expect(fragment.id).toBe(api.ID);
  // biome-ignore lint/suspicious/noExplicitAny: a link the contributions only close over
  const contributions = fragment.contributes?.({} as any) as { kind: string; id?: string }[];
  expect(contributions.map((c) => [c.kind, c.id])).toEqual([["adapter", AgentPlugin.id]]);
});
