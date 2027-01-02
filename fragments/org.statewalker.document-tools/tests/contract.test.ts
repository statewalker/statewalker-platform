// The fragment's contract as a package: its id, its commands and who reaches them.

import { type CommandToken, contractProblems, declaredContributions } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import runtimeHalf from "../src/index.js";
import { PAPERS } from "../src/job.js";
import { MAX_DOCUMENTS } from "../src/limits.js";
import { FORMATS } from "../src/making.js";

// biome-ignore lint/suspicious/noExplicitAny: tokens of any contract
const tokens = Object.values(api).filter((v): v is CommandToken<any, any, any> => {
  return typeof v === "object" && (v as { kind?: unknown }).kind === "command";
});

test("its commands are under its id, in a contract that stands alone", () => {
  expect(api.ID).toBe("org.statewalker.document-tools");
  expect(runtimeHalf.id).toBe(api.ID);
  expect(tokens.map(({ id }) => id).sort()).toEqual([`${api.ID}/convert`, `${api.ID}/join`]);
  expect(contractProblems(api)).toEqual([]);
});

test("agents and MCP reach each of them, and each writes", () => {
  for (const { id, expose, access } of tokens) {
    expect(expose, id).toEqual(["agent", "mcp"]);
    expect(access ?? "write", id).toBe("write");
  }
});

test("what the contract writes out is what the commands know", () => {
  for (const { id, input } of tokens) {
    const said = JSON.stringify(input);
    expect(said, id).toContain(JSON.stringify(FORMATS));
    expect(said, id).toContain(JSON.stringify(PAPERS));
    expect(said, id).toContain(`"maxItems":${MAX_DOCUMENTS}`);
  }
});

test("the runtime half stands alone: no version, no server part, its contributions as data", () => {
  expect(runtimeHalf.version).toBeUndefined();
  expect(runtimeHalf.server).toBeUndefined();
  expect(declaredContributions(runtimeHalf)?.length).toBeGreaterThan(0);
});
