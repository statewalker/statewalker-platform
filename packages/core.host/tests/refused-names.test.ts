// A refused argument is named as it was written: a JSON pointer's "~1" is a "/" to a reader
// (statewalker-platform#932).

import { type Command, command, commandToken } from "@statewalker/core.sdk";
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
