// Which turn a call back of the harness is for, when a member has two at once: the one whose session
// asks, not the one that began last (statewalker/statewalker-root#1236: each has a checkpoint of its
// own before its first tool call).

import { afterEach, expect, test } from "vitest";
import { answers, registry, sessionKey, workspaceOf } from "../src/host.js";

const at = workspaceOf("alice/turns", "alice");
afterEach(() => {
  registry().grants.delete(at);
  registry().turns.clear();
});

test("the hooks before a turn's tools are those of the session that asks", async () => {
  const asked: string[] = [];
  const turn = (name: string) => ({ beforeTools: async () => void asked.push(name) });
  registry().grants.set(at, { turn: turn("second") } as never);
  registry().turns.set(sessionKey(at, "s1"), turn("first"));
  await answers("beforeTools", [at, "s1"]);
  // one that is not followed here: the latest
  await answers("beforeTools", [at, "s0"]);
  expect(asked).toEqual(["first", "second"]);
});
