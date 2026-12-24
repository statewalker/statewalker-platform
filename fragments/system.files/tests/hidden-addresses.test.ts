// A file hidden from a member is not read by them, however its address is written.

import { expect, test } from "vitest";
import { ListFiles, ReadFile, WriteFile } from "../src/api.js";
import { testRuntime } from "./app.js";

test("a hidden file is missing under every spelling of its address", async () => {
  const s = await testRuntime();
  for (const name of ["plan.md", "my plan.md", "open.md"])
    await s.run(WriteFile, {
      uri: `resource://notes/${name === "open.md" ? "" : "private/"}${name}`,
      text: "TEXT",
    });
  await s.api("share", "bob", "editor");
  await s.api("setRules", [{ path: "resource://notes/private", mode: "hidden", user: "bob" }]);
  const bob = await s.h.login("bob");
  const read = (uri: string) => s.request(ReadFile, { uri }, bob);
  for (const uri of [
    "resource://notes/private/plan.md",
    "resource://notes/private/my plan.md",
    "resource://notes/pri\tvate/plan.md",
    "resource://notes/private/plan.md\n",
    "Resource://notes/private/plan.md",
    " resource://notes/private/plan.md",
    "resource+://notes/private/plan.md",
    "resource+html+x://notes/private/plan.md",
  ]) {
    const { status, value } = await read(uri);
    expect(status, uri).not.toBe(200);
    expect(value, uri).toBeUndefined();
  }
  expect((await read("resource://notes/open.md")).value?.text).toBe("TEXT");
  for (const uri of [
    "resource://notes",
    "resource://notes/",
    "resource://notes?",
    "resource://notes#",
  ])
    expect(await s.request(ListFiles, { uri }, bob), uri).toMatchObject({
      status: 200,
      value: { entries: [{ uri: "resource://notes/open.md", name: "open.md" }] },
    });
});
