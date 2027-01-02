// A running turn's progress reaches only its own member's view (gate of
// statewalker-platform#474): a key another member names, however they learn it, takes nothing
// of theirs and shows them nothing; and no answer of `has` tells them a turn is running.

import type { CommandScope } from "@statewalker/core.sdk";
import { expect, it } from "vitest";
import { type SessionEvent, turnStreams } from "../src/api.js";
import { progressOf } from "../src/session.js";

const said = (text: string): SessionEvent[] => [{ role: "user", text, at: 0 }];

/** A command's scope as `user` (the runtime's own with none). */
const scopeOf = (streams: ReturnType<typeof turnStreams>, user?: string) =>
  ({
    workspace: { registry: { has: () => true, commands: () => [] }, getFor: () => streams },
    ...(user ? { caller: `token-of-${user}` } : {}),
    runtime: { principal: () => ({ user }) },
  }) as unknown as CommandScope;

it("publishes only to the listeners of the same member", () => {
  const streams = turnStreams();
  const alice: SessionEvent[][] = [];
  streams.listen("k", "alice", (events) => alice.push(events));
  streams.publish("k", "bob", said("INJECTED BY BOB"));
  expect(alice).toEqual([]);
  expect(streams.has("k", "bob")).toBe(false);
  streams.publish("k", "alice", said("mine"));
  expect(alice).toEqual([said("mine")]);
  expect(streams.has("k", "alice")).toBe(true);
});

it("gives a member's turn no progress on another member's key", async () => {
  const streams = turnStreams();
  const shown: SessionEvent[][] = [];
  streams.listen("k", "alice", (events) => shown.push(events));
  expect(await progressOf(scopeOf(streams, "bob"), "k")).toBeUndefined();
  const own = await progressOf(scopeOf(streams, "alice"), "k");
  own?.(said("hello"));
  expect(shown).toEqual([said("hello")]);
});
