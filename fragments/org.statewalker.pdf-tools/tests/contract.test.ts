// The fragment's contract as a package: its id, its commands and who reaches them.

import { fragmentPackage } from "@statewalker/core.host.node/testing";
import { type CommandToken, contractProblems, declaredContributions } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import runtimeHalf from "../src/index.js";

const fragment = await fragmentPackage(new URL("..", import.meta.url));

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
      "fill-form",
      "from-pictures",
      "make-searchable",
      "merge",
      "protect",
      "read-form",
      "redact",
      "sign",
      "split",
      "to-pictures",
      "unprotect",
    ].map((local) => `${api.ID}/${local}`),
  );
  expect(contractProblems(api)).toEqual([]);
});

test("agents and MCP reach each of them but those on passwords and signatures, and all but one write", () => {
  for (const { id, expose, access } of tokens) {
    const own = [api.ProtectPdf.id, api.UnprotectPdf.id, api.SignPdf.id].includes(id);
    expect(expose, id).toEqual(own ? undefined : ["agent", "mcp"]);
    expect(access ?? "write", id).toBe(id === api.ReadForm.id ? "read" : "write");
  }
});

test("the runtime half stands alone: no version, no server part, its contributions as data", () => {
  expect(runtimeHalf.version).toBeUndefined();
  expect(runtimeHalf.server).toBeUndefined();
  expect(declaredContributions(runtimeHalf)?.length).toBeGreaterThan(0);
});

test('its long work is a job: the Workflow "searchable", once its halves are paired', () => {
  // a Workflow's name is its identity: running jobs and instances store it, so a rename fails here
  expect(fragment.bindings?.workflows?.map((w) => w.name)).toEqual(["searchable"]);
  expect(runtimeHalf.bindings?.workflows).toBeUndefined();
});
