// A file hidden from a member is not read by them, however its address is written.

import { expect, test } from "vitest";
import { ListFiles, ReadDocument, ReadFile, SaveFile, WriteFile } from "../src/api.js";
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
    const document = await s.request(ReadDocument, { uri }, bob);
    expect(document.status, uri).not.toBe(200);
    expect(document.value, uri).toBeUndefined();
  }
  expect((await read("resource://notes/open.md")).value?.text).toBe("TEXT");
  expect(
    (await s.request(ReadDocument, { uri: "resource://notes/open.md" }, bob)).value?.markdown,
  ).toContain("TEXT");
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

test("a read-only file is not written under any spelling of its address", async () => {
  const s = await testRuntime();
  await s.run(WriteFile, { uri: "resource://notes/locked/a.md", text: "TEXT" });
  await s.api("share", "bob", "editor");
  await s.api("setRules", [{ path: "resource://notes/locked", mode: "read", user: "bob" }]);
  const bob = await s.h.login("bob");
  for (const uri of [
    "resource://notes/locked/a.md",
    " resource://notes/locked/a.md",
    "resource://notes/locked/a.md ",
    "Resource://notes/locked/a.md",
  ]) {
    expect((await s.request(WriteFile, { uri, text: "NEW" }, bob)).status, uri).not.toBe(200);
    expect((await s.request(SaveFile, { uri, text: "NEW" }, bob)).status, uri).not.toBe(200);
  }
  expect(
    (await s.request(ReadFile, { uri: "resource://notes/locked/a.md" }, bob)).value?.text,
  ).toBe("TEXT");
});

test("a name with a space or a line end where an address drops it is listed and read", async () => {
  const s = await testRuntime();
  const names = ["Meeting ", "a\tb.md", "end\n"];
  for (const name of names)
    await s.run(WriteFile, { uri: `resource://notes/${encodeURIComponent(name)}`, text: name });
  await s.api("share", "bob", "editor");
  const bob = await s.h.login("bob");
  const { value } = await s.request(ListFiles, { uri: "resource://notes" }, bob);
  expect(value?.entries.map((e) => e.name).sort()).toEqual([...names].sort());
  for (const { uri, name } of value?.entries ?? [])
    expect((await s.request(ReadFile, { uri }, bob)).value?.text).toBe(name);
});

test("a rule on a name with signs an address reads otherwise is about that name", async () => {
  const s = await testRuntime();
  const names = ["a#b.md", "a", "100%25.md", "end "];
  const uri = (name: string) => `resource://notes/${encodeURIComponent(name)}`;
  for (const name of names) await s.run(WriteFile, { uri: uri(name), text: "TEXT" });
  await s.api("share", "bob", "editor");
  await s.api(
    "setRules",
    names
      .filter((name) => name !== "a")
      .map((name) => ({ path: uri(name), mode: "hidden", user: "bob" })),
  );
  const bob = await s.h.login("bob");
  expect(await s.request(ListFiles, { uri: "resource://notes" }, bob)).toMatchObject({
    value: { entries: [{ name: "a" }] },
  });
  for (const name of names)
    expect((await s.request(ReadFile, { uri: uri(name) }, bob)).value?.text, name).toBe(
      name === "a" ? "TEXT" : undefined,
    );
});
