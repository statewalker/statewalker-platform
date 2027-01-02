// The fragment's contract as a package: its id, its commands and who reaches them, its halves.

import {
  type CommandToken,
  contractProblems,
  declaredContributions,
  withServer,
} from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import runtimeHalf from "../src/index.js";
import { server } from "../src/server.js";

// biome-ignore lint/suspicious/noExplicitAny: tokens of any contract
const tokens = Object.values(api).filter((v): v is CommandToken<any, any, any> => {
  return typeof v === "object" && (v as { kind?: unknown }).kind === "command";
});

test("its commands are under its id, in a contract that stands alone", () => {
  expect(api.ID).toBe("org.statewalker.geo-layers");
  expect(runtimeHalf.id).toBe(api.ID);
  expect(tokens.map(({ id }) => id).sort()).toEqual(
    ["change", "describe", "find", "redo", "turn-tiles", "undo"].map((its) => `${api.ID}/${its}`),
  );
  expect(contractProblems(api)).toEqual([]);
});

test("agents and MCP reach each of them, and only reading needs no right to write", () => {
  for (const { id, expose, access } of tokens) {
    expect(expose, id).toEqual(["agent", "mcp"]);
    expect(access ?? "write", id).toBe(
      [api.DescribeLayer.id, api.FindShapes.id].includes(id as never) ? "read" : "write",
    );
  }
});

test("its halves are declared apart, its contributions as data", () => {
  expect(runtimeHalf.version).toBeUndefined();
  expect(runtimeHalf.server).toBeUndefined();
  expect(declaredContributions(runtimeHalf)?.length).toBeGreaterThan(0);
});

test('turning a file is a job: the Workflow "turn", once its halves are paired', () => {
  // a Workflow's name is its identity: running jobs and instances store it, so a rename fails here
  expect(withServer(runtimeHalf, server).bindings?.workflows?.map((w) => w.name)).toEqual(["turn"]);
  expect(runtimeHalf.bindings?.workflows).toBeUndefined();
});
