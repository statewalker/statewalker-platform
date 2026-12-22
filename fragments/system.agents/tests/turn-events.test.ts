// A running turn as its member watches it: the answer the model is writing (the harness's
// `partial`) follows the turn's items, and its item takes its place.

import { expect, test } from "vitest";
import { turnEvents } from "../src/agents.js";

const asked = { kind: "message", role: "user", text: "why?" };
const call = { kind: "tool_call", name: "read", args: { path: "/a.md" } };

test("the answer being written is shown after the turn's items, and is not one of its events", () => {
  const { done, shown } = turnEvents(
    { status: "running", items: [asked, call], partial: { id: "pt-1", text: "Because" } },
    7,
  );
  expect(done).toEqual([{ role: "tool", text: 'read {"path":"/a.md"}', at: 7 }]);
  expect(shown).toEqual([...done, { role: "agent", text: "Because", at: 7 }]);
});

test("without one (its item came, or the harness tells none) only the items are shown", () => {
  const answer = { kind: "message", role: "assistant", text: "Because it is." };
  const { done, shown } = turnEvents({ status: "completed", items: [asked, answer] }, 7);
  expect(done).toEqual([{ role: "agent", text: "Because it is.", at: 7 }]);
  expect(shown).toEqual(done);
});
