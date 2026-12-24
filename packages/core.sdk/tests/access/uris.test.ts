// The URIs a call names, which its caller's path rules are asked about: whatever the workspace opens
// (`parseUri`) is found, in the spelling the rules compare (`resourceOf`).

import { expect, test } from "vitest";
import { resourceOf, urisIn } from "../../src/access/paths.js";
import { parseUri } from "../../src/workspace.js";

test.each([
  "resource://notes/private/plan.md",
  "resource://notes/private/my plan.md",
  "resource://notes/private/plan.md%20",
  "resource://notes/private /plan.md",
  "resource://notes/private/plan.md ",
  "resource://notes/private/plan.md #part",
  "resource+html://notes/private/plan.md  ?w=1",
  "resource://notes/pri\tvate/pl\nan.md",
  "resource://notes/private/plan.md\r",
  "resource://notes/private\0/plan.md",
  "Resource://notes/private/plan.md",
  "RESOURCE+html://notes/private/plan.md?w=1",
  "resource://notes/pri%76ate/plan.md",
  "resource://notes/a/../private//./plan.md#part",
  "resource://user@notes/private/plan.md",
  'resource://notes/private/"plan".md',
  "resource://notes/private/pl\u00a0an.md",
])("%j opens a file, and the rules are asked about that file", (uri) => {
  const opened = parseUri(uri);
  if (opened.kind !== "resource" && opened.kind !== "view") throw new Error("no resource");
  const asked = urisIn({ uri: [uri] }).map(resourceOf);
  expect(asked).toEqual([`resource://${opened.host}/${opened.path}`]);
});

test.each([
  "resource+://notes/private/plan.md",
  "resource++://notes/private/plan.md",
  "Resource+://notes/private/plan.md",
  "resource+html+x://notes/private/plan.md",
])("%s opens nothing", (uri) => {
  expect(() => parseUri(uri)).toThrow("Unknown URI scheme");
});

test("an address that begins with a space opens nothing", () => {
  for (const uri of [
    " resource://notes/a.md",
    "\tresource://notes/a.md",
    "res\tource://notes/a.md",
  ])
    expect(() => parseUri(uri), uri).toThrow();
});

test("a name keeps the characters the URL parser drops", () => {
  for (const name of ["Meeting ", "a\tb.md", "\u001fa\n", " a"])
    expect(parseUri(`resource://notes/${name}`)).toMatchObject({ path: name });
});

test("an id names its URI, spaces and all; a text names none", () => {
  expect(urisIn("editor:resource://notes/a.md#2")).toEqual(["resource://notes/a.md"]);
  expect(urisIn("editor:resource://notes/my plan.md#2")).toEqual(["resource://notes/my plan.md"]);
  expect(urisIn('["resource://notes/a.md"]')).toEqual(["resource://notes/a.md"]);
  expect(urisIn("Read resource://notes/a.md")).toEqual([]);
  expect(urisIn("Read\nresource://notes/a.md")).toEqual([]);
});
