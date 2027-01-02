// The fragment's contract as a package: its id, its commands and who reaches them, its halves.

import { fragmentPackage } from "@statewalker/core.host.node/testing";
import { type CommandToken, contractProblems, declaredContributions } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import runtimeHalf from "../src/index.js";

// biome-ignore lint/suspicious/noExplicitAny: tokens of any contract
const tokens = Object.values(api).filter((v): v is CommandToken<any, any, any> => {
  return typeof v === "object" && (v as { kind?: unknown }).kind === "command";
});

test("its commands are under its id, in a contract that stands alone", () => {
  expect(api.ID).toBe("org.statewalker.map-archives");
  expect(runtimeHalf.id).toBe(api.ID);
  expect(tokens.map(({ id }) => id).sort()).toEqual(
    ["download", "find-area", "list", "plan", "remove", "show"].map((its) => `${api.ID}/${its}`),
  );
  expect(contractProblems(api)).toEqual([]);
});

test("agents and MCP reach all but the view, and planning, which asks outside, needs the right to write", () => {
  for (const { id, expose, access } of tokens) {
    expect(expose ?? [], id).toEqual(id === api.ShowBaseMaps.id ? [] : ["agent", "mcp"]);
    const reads = [api.ListRegions, api.FindArea, api.ShowBaseMaps].some((its) => its.id === id);
    expect(access ?? "write", id).toBe(reads ? "read" : "write");
  }
});

test("the runtime half stands alone: no version, no server part, its contributions as data", () => {
  expect(runtimeHalf.version).toBeUndefined();
  expect(runtimeHalf.server).toBeUndefined();
  expect(declaredContributions(runtimeHalf)?.length).toBeGreaterThan(0);
});

test('a download is a job: the Workflow "region"', async () => {
  // a Workflow's name is its identity: running jobs and instances store it, so a rename fails here
  const fragment = await fragmentPackage(new URL("..", import.meta.url));
  expect(fragment.bindings?.workflows?.map((w) => w.name)).toEqual(["region"]);
});
