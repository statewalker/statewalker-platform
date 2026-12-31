// A refused argument is named as it was written: a JSON pointer's "~1" is a "/" to a reader
// (statewalker-platform#932).

import {
  type Command,
  type CommandFailure,
  command,
  commandToken,
  fail,
} from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import { checked } from "../src/command-checks.js";

test("a refused name with a slash or a tilde is told as it was written", async () => {
  const Count = commandToken("org.example.names/count", {
    title: "Count",
    input: {
      type: "object",
      properties: { files: { type: "object", additionalProperties: { type: "integer" } } },
    },
    output: { type: "object" },
  });
  const run = checked(
    { ...command(Count, async () => ({})), source: "org.example.names" } as Command,
    () => undefined,
  ).run;
  const refused = (await Promise.resolve(
    run({ files: { "data/~a.csv": "x" } } as never, {} as never),
  ).catch((e) => e)) as Error;
  expect(refused.message).toContain("data/~a.csv");
  expect(refused.message).not.toContain("~1");
});

test("a failure tells a file's place as people read it, and keeps its address in the data", async () => {
  const uri = "resource://notes/my%20trip/a.md";
  const Open = commandToken("org.example.names/open", {
    title: "Open",
    input: { type: "object" },
    output: { type: "object" },
    errors: {
      missing: {
        type: "object",
        properties: { uri: { type: "string" } },
        description: "No file {uri}",
      },
    },
  });
  const run = checked(
    {
      ...command(Open, async () => fail(Open, "missing", { uri })),
      source: "org.example.names",
    } as Command,
    () => undefined,
  ).run;
  const failed = (await Promise.resolve(run({} as never, {} as never)).catch(
    (e) => e,
  )) as CommandFailure;
  expect(failed.message).toContain("No file /notes/my trip/a.md");
  expect(failed.data).toEqual({ uri });
});
