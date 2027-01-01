// The fragment's contract as a package: its id, its command and who reaches it.

import { fragmentPackage } from "@statewalker/core.host.node/testing";
import { contractProblems, declaredContributions } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import runtimeHalf from "../src/index.js";

const fragment = await fragmentPackage(new URL("..", import.meta.url));

test("its commands are under its id, in a contract that stands alone; agents and MCP reach the one that transcribes", () => {
  expect(api.ID).toBe("org.statewalker.transcripts");
  expect(runtimeHalf.id).toBe(api.ID);
  expect(api.Transcribe.id).toBe(`${api.ID}/transcribe`);
  expect(api.Transcribe.expose).toEqual(["agent", "mcp"]);
  expect(api.Transcribe.access ?? "write").toBe("write");
  expect(api.ReadPhrases.id).toBe(`${api.ID}/read-phrases`);
  // the player's: others have read-document
  expect(api.ReadPhrases.expose).toBeUndefined();
  for (const its of [api.SetServiceKey, api.ForgetServiceKey]) {
    expect(its.id.startsWith(`${api.ID}/`)).toBe(true);
    expect(its.access).toBe("admin");
    // no agent gives or takes the owner's key
    expect(its.expose).toBeUndefined();
  }
  expect(contractProblems(api)).toEqual([]);
});

test("the runtime half stands alone: no version, no server part, its contributions as data", () => {
  expect(runtimeHalf.version).toBeUndefined();
  expect(runtimeHalf.server).toBeUndefined();
  expect(declaredContributions(runtimeHalf)?.length).toBeGreaterThan(0);
});

test('its work is jobs: the Workflows "transcribe" and "listen" and their steps, once its halves are paired', () => {
  // a Workflow's name is its identity: running jobs and instances store it, so a rename fails here
  expect(fragment.bindings?.workflows?.map((w) => w.name)).toEqual(["transcribe", "listen"]);
  expect(Object.keys(runtimeHalf.steps ?? {})).toEqual(["part", "hear", "write"]);
});
