// The fragment's contract as a package: its id, its commands and who reaches them.

import { type CommandToken, contractProblems, declaredContributions } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import runtimeHalf from "../src/index.js";
import { FORMATS, PLACES } from "../src/job.js";
import { LIMITS, MAX_PICTURES } from "../src/limits.js";

// biome-ignore lint/suspicious/noExplicitAny: tokens of any contract
const tokens = Object.values(api).filter((v): v is CommandToken<any, any, any> => {
  return typeof v === "object" && (v as { kind?: unknown }).kind === "command";
});

test("its commands are under its id, in a contract that stands alone", () => {
  expect(api.ID).toBe("org.statewalker.image-tools");
  expect(runtimeHalf.id).toBe(api.ID);
  expect(tokens.map(({ id }) => id).sort()).toEqual(
    ["clean", "convert", "edit", "hide", "watermark"].map((local) => `${api.ID}/${local}`),
  );
  expect(contractProblems(api)).toEqual([]);
});

test("agents and MCP reach each of them, and each writes", () => {
  for (const { id, expose, access } of tokens) {
    expect(expose, id).toEqual(["agent", "mcp"]);
    expect(access ?? "write", id).toBe("write");
  }
});

test("what the contract writes out is what the Worker knows", () => {
  const said = JSON.stringify([api.ConvertPictures.input, api.WatermarkPictures.input]);
  expect(said).toContain(JSON.stringify(FORMATS));
  expect(said).toContain(JSON.stringify(PLACES));
  expect(said).toContain(`"maxItems":${MAX_PICTURES}`);
  const help = JSON.stringify(runtimeHalf);
  expect(help).toBeTruthy();
  expect([LIMITS.size / 1024 ** 2, LIMITS.pixels / 1e6]).toEqual([60, 40]);
});

test("the runtime half stands alone: no version, no server part, its contributions as data", () => {
  expect(runtimeHalf.version).toBeUndefined();
  expect(runtimeHalf.server).toBeUndefined();
  expect(declaredContributions(runtimeHalf)?.length).toBeGreaterThan(0);
});
