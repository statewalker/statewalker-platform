// The file of a kept page: its heading, its properties, and texts made to be slow to read.

import { expect, test } from "vitest";
import { fileOf, headingAt, isEdited, keptOf } from "../src/kept.js";
import { readPage } from "../src/read.js";

const MANY = " ".repeat(1_000_000);

test("the heading a text begins with", () => {
  expect(headingAt("# Plan ##\nGo.")).toEqual({ title: "Plan", rest: "Go." });
  expect(headingAt("# Plan")).toEqual({ title: "Plan", rest: "" });
  expect(headingAt("#\tC# and F\n")).toEqual({ title: "C# and F", rest: "" });
  for (const none of ["Plan", "#Plan", "## Plan", "# ", "# ##\nGo."])
    expect(headingAt(none), none).toBeUndefined();
});

test("a file is edited when its text or a property is", () => {
  const file = fileOf({ title: "T", address: "https://a.example/" }, "Text.");
  const edited = (text: string) => isEdited(keptOf(text) as NonNullable<ReturnType<typeof keptOf>>);
  expect(edited(file)).toBe(false);
  expect(edited(file.replaceAll("\n", "\r\n"))).toBe(false);
  expect(edited(file.replace("Text.", "Text!"))).toBe(true);
  expect(edited(file.replace("mark:", "notes: mine\nmark:"))).toBe(true);
  expect(edited(file.replace('title: "T"', 'title: "U"'))).toBe(true);
  expect(edited(file.replace(/mark: .*\n/, ""))).toBe(true);
});

test("spaces without end are read in time", async () => {
  const from = performance.now();
  headingAt(`# ${MANY}\u2028x`);
  headingAt(`# a${"# ".repeat(500_000)}x`);
  keptOf(`---\na:${MANY}\u2028x\naddress: https://a.example/\n---\n`);
  const body = () => new Response(`# ${MANY}\u2028x\nText.`).body;
  const page = await readPage(
    { read: async () => ({ status: 200, type: "text/plain", body: body() }) },
    "https://a.example/",
  );
  expect(page.title).toBe("x");
  expect(performance.now() - from).toBeLessThan(3000);
});
