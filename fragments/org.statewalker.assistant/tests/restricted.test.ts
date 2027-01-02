// What makes a conversation one that has read restricted data: a call that names a restricted folder,
// what holds it, or whose answer tells of a file there.

import { childUri } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import { folderOf, foldersIn } from "../src/restricted.js";

const folders = ["notes/salaries", "hr/my files"];
const read = { tags: ["files.read"], access: "read" } as const;
const other = { tags: ["data.read"], access: "read" } as const;

test("the folders as a person writes them: paths or addresses, one or more", () => {
  expect(foldersIn(" notes/salaries/, /hr/my files ,,\nresource://a/b%20c/ ")).toEqual([
    "notes/salaries",
    "hr/my files",
    "a/b c",
  ]);
  for (const none of [undefined, null, "", " , ", "/"]) expect(foldersIn(none)).toEqual([]);
});

test("a call that names a file of the folder, and not one beside it", () => {
  const of = (uri: string, command = read) => folderOf(folders, command, { uri });
  expect(of("resource://notes/salaries/2026.md")).toBe("notes/salaries");
  expect(of("resource://hr/my%20files/a.md")).toBe("hr/my files");
  expect(of("resource://notes/salaries")).toBe("notes/salaries");
  expect(of("resource://notes/salaries-old/a.md")).toBeUndefined();
  expect(of("resource://notes/readme.md")).toBeUndefined();
});

test("an answer tells of the folder however its names stand in an address or in a text", () => {
  for (const folder of [
    "doc/pay",
    "doc/pay roll",
    "doc/pay #2",
    "doc/Gehälter 50%",
    'doc/a"b',
    "d?/x y",
  ])
    for (const uri of [
      childUri("resource://", `/${folder}/a.md`).replace(":///", "://"),
      `resource://${folder.split("/").map(encodeURIComponent).join("/")}/a.md`,
    ]) {
      expect(folderOf([folder], read, {}, { found: [{ uri }] }), uri).toBe(folder);
      expect(folderOf([folder], read, {}, { text: `in ${uri}:` }), uri).toBe(folder);
      expect(
        folderOf([folder], read, {}, { found: [{ uri: `${uri}`.replace("/a.md", "s/a.md") }] }),
      ).toBeUndefined();
    }
});

test("what holds the folder is enough, unless the command names the files it tells of", () => {
  expect(folderOf(folders, other, { project: "notes" })).toBe("notes/salaries");
  expect(folderOf(folders, other, { uri: "resource://notes" })).toBe("notes/salaries");
  expect(folderOf(folders, other, { project: "shop" })).toBeUndefined();
  expect(folderOf(folders, read, { uri: "resource://notes" })).toBeUndefined();
  const found = (uri: string) => folderOf(folders, read, { query: "pay" }, { found: [{ uri }] });
  expect(found("resource://notes/salaries/2026.md")).toBe("notes/salaries");
  expect(found("resource://hr/my%20files/2026.md")).toBe("hr/my files");
  expect(found("resource://notes/plan.md")).toBeUndefined();
});

test("a command that moves, copies or renames what holds the folder takes its files along", () => {
  const organize = { tags: ["files.write.organize"], access: "write" } as const;
  for (const args of [
    { from: "resource://notes", to: "resource://x" },
    { uris: ["resource://notes"], folder: "resource://x" },
    { uri: "resource://notes", name: "x" },
  ])
    expect(folderOf(folders, organize, args, { uri: "resource://x" })).toBe("notes/salaries");
  const beside = { from: "resource://notes/plans", to: "resource://x" };
  expect(folderOf(folders, organize, beside)).toBeUndefined();
});

test("nothing is restricted where no folder is named", () => {
  expect(folderOf([], other, { project: "notes" }, "notes/salaries/a.md")).toBeUndefined();
});
