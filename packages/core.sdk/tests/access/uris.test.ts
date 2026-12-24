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

test.each(["\t", "\n", "\r", "\0", "\u001f"])("a URI with %j in it opens nothing", (blank) => {
  for (const uri of [
    `resource://notes/pri${blank}vate/plan.md`,
    `resource://notes/private/plan.md${blank}`,
    `${blank}resource://notes/private/plan.md`,
    `res${blank}ource://notes/private/plan.md`,
  ])
    expect(() => parseUri(uri)).toThrow("Not a resource URI");
});

test.each([
  "resource+://notes/private/plan.md",
  "resource++://notes/private/plan.md",
  "Resource+://notes/private/plan.md",
  "resource+html+x://notes/private/plan.md",
])("%s opens nothing", (uri) => {
  expect(() => parseUri(uri)).toThrow("Unknown URI scheme");
});

test.each([
  " resource://notes/private/plan.md",
  "resource://notes/private/plan.md ",
  "resource://notes/private/plan.md #part",
  "resource+html://notes/private/plan.md ?w=1",
])("%j opens nothing: the parser drops the space, another reader may not", (uri) => {
  expect(() => parseUri(uri)).toThrow("Not a resource URI");
});

test("an address with a space before it is held to the rules of what it names", () => {
  expect(resourceOf(" resource://notes/private/plan.md")).toBe("resource://notes/private/plan.md");
});

test("an id names its URI, spaces and all; a text names none", () => {
  expect(urisIn("editor:resource://notes/a.md#2")).toEqual(["resource://notes/a.md"]);
  expect(urisIn("editor:resource://notes/my plan.md#2")).toEqual(["resource://notes/my plan.md"]);
  expect(urisIn('["resource://notes/a.md"]')).toEqual(["resource://notes/a.md"]);
  expect(urisIn("Read resource://notes/a.md")).toEqual([]);
  expect(urisIn("resource://notes/a.md\nresource://notes/b.md")).toEqual([]);
});
