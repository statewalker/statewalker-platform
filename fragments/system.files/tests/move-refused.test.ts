// A folder moved to another project is refused before anything is written when it holds an
// entry the caller may not write, hidden or read-only (#249, ADR access-in-the-porcelain 4).

import { expect, test } from "vitest";
import { ListFiles, MoveTo, WriteFile } from "../src/api.js";
import { testRuntime } from "./app.js";

for (const mode of ["hidden", "read"] as const) {
  test(`a folder holding a ${mode} entry is not moved to another project, nor copied there`, async () => {
    const { h, run, request, api } = await testRuntime({ mounts: ["notes", "other"] });
    await api("share", "bob", "editor");
    await run(WriteFile, { uri: "resource://notes/docs/a.md", text: "a" });
    await run(WriteFile, { uri: "resource://notes/docs/b.md", text: "b" });
    await run(WriteFile, { uri: "resource://other/keep.md", text: "k" });
    await api("setRules", [{ path: "resource://notes/docs/b.md", mode, user: "bob" }]);
    const bob = await h.login("bob");
    const moved = await request(
      MoveTo,
      { from: ["resource://notes/docs"], to: "resource://other" },
      bob,
    );
    expect(moved.status).toBe(403);
    // the target project is unchanged, the source keeps everything
    const other = await run(ListFiles, { uri: "resource://other" });
    expect(other.entries.map((e) => e.uri)).toEqual(["resource://other/keep.md"]);
    const notes = await run(ListFiles, { uri: "resource://notes/docs" });
    expect(notes.entries.map((e) => e.uri).sort()).toEqual([
      "resource://notes/docs/a.md",
      "resource://notes/docs/b.md",
    ]);
  });
}

test("a folder bob may write throughout still moves to another project", async () => {
  const { h, run, request, api } = await testRuntime({ mounts: ["notes", "other"] });
  await api("share", "bob", "editor");
  await run(WriteFile, { uri: "resource://notes/docs/a.md", text: "a" });
  const bob = await h.login("bob");
  const moved = await request(
    MoveTo,
    { from: ["resource://notes/docs"], to: "resource://other" },
    bob,
  );
  expect(moved).toEqual({ status: 200, value: { done: ["resource://other/docs"] } });
  const other = await run(ListFiles, { uri: "resource://other/docs" });
  expect(other.entries.map((e) => e.uri)).toEqual(["resource://other/docs/a.md"]);
});
