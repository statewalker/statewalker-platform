// The fragment's contract as a package: its id, its commands and who reaches them.

import { type CommandToken, contractProblems, declaredContributions } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import runtimeHalf from "../src/index.js";

// biome-ignore lint/suspicious/noExplicitAny: tokens of any contract
const tokens = Object.values(api).filter((v): v is CommandToken<any, any, any> => {
  return typeof v === "object" && (v as { kind?: unknown }).kind === "command";
});

test("its commands are under its id, in a contract that stands alone", () => {
  expect(api.ID).toBe("org.statewalker.pdf-tools");
  expect(runtimeHalf.id).toBe(api.ID);
  expect(tokens.map(({ id }) => id).sort()).toEqual(
    [
      "arrange",
      "compress",
      "from-pictures",
      "merge",
      "protect",
      "redact",
      "split",
      "to-pictures",
      "unprotect",
    ].map((local) => `${api.ID}/${local}`),
  );
  expect(contractProblems(api)).toEqual([]);
});

test("agents and MCP reach each of them but those on passwords, and each writes", () => {
  for (const { id, expose, access } of tokens) {
    const passwords = id === api.ProtectPdf.id || id === api.UnprotectPdf.id;
    expect(expose, id).toEqual(passwords ? undefined : ["agent", "mcp"]);
    expect(access ?? "write", id).toBe("write");
  }
});

test("the runtime half stands alone: no version, no server part, its contributions as data", () => {
  expect(runtimeHalf.version).toBeUndefined();
  expect(runtimeHalf.server).toBeUndefined();
  expect(declaredContributions(runtimeHalf)?.length).toBeGreaterThan(0);
});
