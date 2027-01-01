// What a files command asks its caller's person, when the call's client answers in band (an MCP
// client's input requests): the question comes back with the call, and nothing waits for a page.

import { toolName } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import { Delete, NewFile, ReadFile, WriteFile } from "../src/api.js";
import { RT, testRuntime } from "./app.js";

type Reply = {
  result?: unknown;
  asks?: Record<string, { title: string; message: string; fields?: string[] }>;
  state?: string;
};

async function setUp() {
  const { h, run, api } = await testRuntime();
  const token = await h.login("alice");
  /** A tool call as the MCP server makes it; `answer`: what the person says to its question. */
  const call = async (id: string, args: object, answer?: object) => {
    const tool = (input: object) =>
      h.api("runtime", RT, "tool", toolName(id), args, token, input) as Promise<Reply>;
    const asked = await tool({});
    if (!answer || !asked.asks) return asked;
    const [key = ""] = Object.keys(asked.asks);
    return tool({ answers: { [key]: answer }, state: asked.state });
  };
  return { run, api, call };
}
const A = "resource://notes/a.md";

test("Delete asks in band where it is told to, with no page open: accepted it deletes, declined it doesn't", async () => {
  const { run, call } = await setUp();
  await run(WriteFile, { uri: A, text: "a" });
  const { asks } = await call(Delete.id, { uri: A, confirm: true });
  expect(Object.values(asks ?? {})).toEqual([
    {
      title: "Delete a.md?",
      message: `/notes/a.md\n\nIt stays in the trash for 30 days, and can come back from there.`,
    },
  ]);
  expect((await call(Delete.id, { uri: A, confirm: true }, { accepted: false })).result).toEqual({
    cancelled: true,
  });
  expect((await run(ReadFile, { uri: A })).text).toBe("a");
  const deleted = await call(Delete.id, { uri: A, confirm: true }, { accepted: true, values: {} });
  expect(deleted.result).toMatchObject({ deleted: [A] });
});

test("a question with a text to fill is asked in band too, and its answer is what is made", async () => {
  const { call } = await setUp();
  const args = { uri: "resource://notes" };
  const [question] = Object.values((await call(NewFile.id, args)).asks ?? {});
  expect(question?.fields).toEqual(["Name"]);
  const made = await call(NewFile.id, args, { accepted: true, values: { Name: "b.md" } });
  expect(made.result).toMatchObject({ uri: "resource://notes/b.md" });
});
