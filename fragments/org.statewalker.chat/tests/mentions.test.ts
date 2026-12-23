// Naming a file in a message: which `@` is one, what is found, and what the message then says.

import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { expect, test } from "vitest";
import { entriesOf, matching, mentionAt, written } from "../src/mentions.js";

const at = (text: string) => mentionAt(text, text.length);

test("an @ that starts a word is a mention, up to the next space; an address is none", () => {
  expect(at("@")).toEqual({ start: 0, query: "" });
  expect(at("check @off")).toEqual({ start: 6, query: "off" });
  expect(at("(@off")).toEqual({ start: 1, query: "off" });
  expect(at("ines@example")).toBeUndefined();
  expect(at("@off now")).toBeUndefined();
  // only what is before the caret
  expect(mentionAt("@off now", 3)).toEqual({ start: 0, query: "of" });
});

test("a name is found whatever its case and accents: those starting with it first, the topmost first", () => {
  const files = ["/n/a/old plan.md", "/n/a/b/Plan.md", "/n/plan.md", "/n/plané.md", "/n/x.md"].map(
    (path) => ({ path }),
  );
  expect(matching(files, "PLAN").map((f) => f.path)).toEqual([
    "/n/plan.md",
    "/n/plané.md",
    "/n/a/b/Plan.md",
    "/n/a/old plan.md",
  ]);
  expect(matching(files, "plane").map((f) => f.path)).toEqual(["/n/plané.md"]);
});

test("a project's files and folders, no dot files, as the agent's tools name them", async () => {
  const files = new MemFilesApi({
    initialFiles: { "/Clients/offer 1.md": "x", "/.git/HEAD": "x", "/todo.md": "x" },
  });
  const found = await entriesOf("notes", files);
  expect(found.map(written).sort()).toEqual([
    '"/notes/Clients/offer 1.md"',
    "/notes/",
    "/notes/Clients/",
    "/notes/todo.md",
  ]);
});

test("a large dot folder, listed first, does not hide the project's files", async () => {
  const git = Object.fromEntries(
    Array.from({ length: 5100 }, (_, i) => [`/.git/objects/${i}`, "x"] as const),
  );
  const files = new MemFilesApi({ initialFiles: { ...git, "/plan.md": "x" } });
  expect(matching(await entriesOf("notes", files), "plan")).toEqual([{ path: "/notes/plan.md" }]);
});
