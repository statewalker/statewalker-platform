// What makes a conversation one that has read restricted data: a call that names a restricted folder,
// or what holds it.

import { expect, test } from "vitest";
import { foldersIn, foldersNamed } from "../src/restricted.js";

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
  const of = (uri: string, command = read) => foldersNamed(folders, command, { uri });
  expect(of("resource://notes/salaries/2026.md")).toEqual(["notes/salaries"]);
  expect(of("resource://hr/my%20files/a.md")).toEqual(["hr/my files"]);
  expect(of("resource://notes/salaries")).toEqual(["notes/salaries"]);
  expect(of("resource://notes/salaries-old/a.md")).toEqual([]);
  expect(of("resource://notes/readme.md")).toEqual([]);
});

test("what holds the folder is enough, unless the command just looks around", () => {
  expect(foldersNamed(folders, other, { project: "notes" })).toEqual(["notes/salaries"]);
  expect(foldersNamed(folders, other, { uri: "resource://notes" })).toEqual(["notes/salaries"]);
  expect(foldersNamed(folders, other, { project: "shop" })).toEqual([]);
  expect(foldersNamed(folders, read, { uri: "resource://notes" })).toEqual([]);
});

test("a command that moves, copies or renames what holds the folder takes its files along", () => {
  const organize = { tags: ["files.write.organize"], access: "write" } as const;
  for (const args of [
    { from: "resource://notes", to: "resource://x" },
    { uris: ["resource://notes"], folder: "resource://x" },
    { uri: "resource://notes", name: "x" },
  ])
    expect(foldersNamed(folders, organize, args)).toEqual(["notes/salaries"]);
  const beside = { from: "resource://notes/plans", to: "resource://x" };
  expect(foldersNamed(folders, organize, beside)).toEqual([]);
});

test("a call that names several folders opens each", () => {
  const uris = ["resource://hr/my%20files/a.md", "resource://notes/salaries/b.md"];
  expect(foldersNamed(folders, read, { uris })).toEqual(folders);
});

test("nothing is restricted where no folder is named", () => {
  expect(foldersNamed([], other, { project: "notes" })).toEqual([]);
});
