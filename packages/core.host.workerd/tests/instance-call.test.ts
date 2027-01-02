// What a fragment's instance is called with, from code that is not trusted with other runtimes.

import { expect, test } from "vitest";
import { pinnedArgs } from "../src/instance-call.js";

const ID = "org.example.x";
const ENVELOPE = { appRuntime: "ann/a" };

test("a call names the runtime, the fragment and the key of its instance, whatever it says", () => {
  const forged = ["bob/b", "org.example.y", "write", [1], ENVELOPE, "theirs"];
  expect(pinnedArgs(`ann/a/${ID}`, "invoke", forged)).toEqual([
    ...["ann/a", ID, "write", [1]],
    ENVELOPE,
  ]);
  expect(pinnedArgs(`ann/a/${ID}:k`, "invoke", forged)).toEqual([
    ...["ann/a", ID, "write", [1]],
    ...[ENVELOPE, "k"],
  ]);
});

test("the room that the application's owner has left reaches the instance", () => {
  for (const room of [
    { left: 0, at: 1 },
    { left: null, at: 2 },
  ]) {
    const args = ["ann/a", ID, "write", [1], ENVELOPE];
    expect(pinnedArgs(`ann/a/${ID}`, "invoke", [...args, undefined, room])).toEqual([
      ...args,
      undefined,
      room,
    ]);
    expect(pinnedArgs(`ann/a/${ID}:k`, "invoke", [...args, "k", room])).toEqual([
      ...args,
      "k",
      room,
    ]);
  }
});
