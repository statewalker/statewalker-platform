// The fragment's contract as a package: its id, its command and who reaches it.

import { fragmentPackage } from "@statewalker/core.host.node/testing";
import { contractProblems, declaredContributions } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import runtimeHalf from "../src/index.js";

const fragment = await fragmentPackage(new URL("..", import.meta.url));

test("its commands are under its id, in a contract that stands alone, and agents and MCP reach it", () => {
  expect(api.ID).toBe("org.statewalker.translate");
  expect(runtimeHalf.id).toBe(api.ID);
  expect(api.Translate.id).toBe(`${api.ID}/translate`);
  expect(api.UpdateTranslation.id).toBe(`${api.ID}/update-translation`);
  for (const token of [api.Translate, api.UpdateTranslation]) {
    expect(token.expose).toEqual(["agent", "mcp"]);
    expect(token.access ?? "write").toBe("write");
  }
  expect(contractProblems(api)).toEqual([]);
});

test("the runtime half stands alone: no version, no server part, its contributions as data", () => {
  expect(runtimeHalf.version).toBeUndefined();
  expect(runtimeHalf.server).toBeUndefined();
  expect(declaredContributions(runtimeHalf)?.length).toBeGreaterThan(0);
});

test('its work is a job: the Workflow "translate" and its steps, once its halves are paired', () => {
  // a Workflow's name is its identity: running jobs and instances store it, so a rename fails here
  expect(fragment.bindings?.workflows?.map((w) => w.name)).toEqual(["translate"]);
  expect(Object.keys(runtimeHalf.steps ?? {})).toEqual(["translate", "write", "tell"]);
});
