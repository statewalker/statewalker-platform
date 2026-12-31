// What a member cut or copied is theirs: another's Copy, a reader's too, never replaces it
// (statewalker-platform#979, gate pass 1).

import { expect, test } from "vitest";
import { Copy, Cut, Paste, WriteFile } from "../src/api.js";
import { testRuntime } from "./app.js";

test("a reader's Copy leaves alone what the owner cut", async () => {
  const { h, run, request, api } = await testRuntime({ mounts: ["notes"] });
  await api("share", "bob", "viewer");
  await run(WriteFile, { uri: "resource://notes/a.md", text: "a" });
  await run(WriteFile, { uri: "resource://notes/b.md", text: "b" });
  await run(WriteFile, { uri: "resource://notes/d/keep.md", text: "k" });
  const bob = await h.login("bob");
  await run(Cut, { uri: "resource://notes/a.md" });
  const copied = await request(Copy, { uri: "resource://notes/b.md" }, bob);
  expect(copied).toEqual({ status: 200, value: { clipboard: ["resource://notes/b.md"] } });
  const paste = { uri: "resource://notes/d" };
  expect(await run(Paste, paste)).toEqual({ done: ["resource://notes/d/a.md"] });
  // moved: nothing is left to paste
  await expect(run(Paste, paste)).rejects.toThrow();
});
