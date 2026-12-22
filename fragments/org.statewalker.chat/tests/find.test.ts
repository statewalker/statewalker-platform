// Finding a chat by what was said: case and accents ignored, the newest passage shown, each
// member's own chats alone, and no tool call's arguments.

import { serverInstance } from "@statewalker/core.host/testing";
import { expect, test } from "vitest";
import { passageOf } from "../src/find.js";
import { server } from "../src/server.js";

test("a passage: case, accents and line breaks ignored, cut between words around what matched", () => {
  expect(passageOf("Inès starts\n on Monday", "ines  STARTS on")).toBe("Inès starts on Monday");
  expect(passageOf("Ine\u0301s", "inès")).toBe("Ine\u0301s");
  expect(passageOf("nothing here", "Dupont")).toBeUndefined();
  expect(passageOf("anything", "  ")).toBeUndefined();
  const long = `${"before ".repeat(20)}Dupont ${"after ".repeat(40)}`;
  const passage = passageOf(long, "dupont") ?? "";
  expect(passage).toMatch(/^…before .*before Dupont after .*after…$/);
  expect(passage.length).toBeLessThan(130);
  // characters of two code units, and one that lower case makes longer, do not shift the cut
  expect(passageOf(`${"👋".repeat(40)} İ Dupont`, "dupont")).toMatch(/Dupont$/);
});

const at = (id: string, title: string, updated: number) => ({ id, title, created: 1, updated });
const say = (role: string, text: string) => ({ role, text, at: 1 });

test("the member's chats that say it, the last changed first, each with its newest passage", async () => {
  const one = serverInstance(server, {
    "sessions/alice": [at("s1", "Dupont", 1), at("s2", "Plans", 3), at("s3", "Trips", 2)],
    "events/alice/s1": [say("user", "hello")],
    "events/alice/s2": [say("user", "Who is Dupont?"), say("agent", "Dupont is a client.")],
    "events/alice/s3": [say("tool", 'files/read {"name":"Dupont"}')],
    "sessions/bob": [at("s4", "Dupont too", 9)],
  });
  expect(await one.call("search", "alice", "dupont")).toEqual([
    { id: "s2", passage: "Dupont is a client." },
    { id: "s1" },
  ]);
  // the search changes nothing it read
  expect(await one.call("events", "alice", "s2")).toMatchObject([{ role: "user" }, {}]);
  expect(await one.call("search", "alice", " ")).toEqual([]);
});
