// A note's YAML properties as lines (client/properties.ts): what each line is, and that an edit
// writes its own line and no other.
import { expect, it } from "vitest";
import {
  type Entry,
  itemOf,
  newProperty,
  readProperties,
  type Value,
  withValue,
  writeProperties,
} from "../client/properties.js";

const NOTE = `---
# about this note
title: The roof   
"due date": 2026-01-05
done: false
quoted: 'it''s'
url: https://example.org/a#b

tags: [plan, "a, b"]
aliases:
  - Roof
  - "The: roof"
people:
- ada
- bob
map:
  a: 1
long: |
  one
  two
said: "a \\u0041" # why
empty:
---`;

const read = (markdown = NOTE) => readProperties(markdown) as Entry[];
const kinds = (entries: Entry[]) =>
  Object.fromEntries(entries.flatMap((e) => (e.key ? [[e.key, e.value]] : [])));
const edit = (key: string, value: (was: Value) => Value, markdown = NOTE) =>
  writeProperties(
    read(markdown).map((e) => (e.key === key ? withValue(e, value(e.value as Value)) : e)),
  );
const text = (to: string) => (was: Value) => ({ ...was, text: to }) as Value;

it("reads each line as a text, a check box, a list or YAML", () => {
  const items = (...texts: string[]) =>
    expect.objectContaining({
      kind: "list",
      items: texts.map((t) => expect.objectContaining({ text: t })),
    });
  expect(kinds(read())).toEqual({
    title: { kind: "text", text: "The roof", quote: "" },
    "due date": { kind: "text", text: "2026-01-05", quote: "" },
    done: { kind: "check", on: false },
    quoted: { kind: "text", text: "it's", quote: "'" },
    url: { kind: "text", text: "https://example.org/a#b", quote: "" },
    tags: items("plan", "a, b"),
    aliases: items("Roof", "The: roof"),
    people: items("ada", "bob"),
    map: { kind: "yaml", yaml: "\n  a: 1" },
    long: { kind: "yaml", yaml: "|\n  one\n  two" },
    said: { kind: "yaml", yaml: '"a \\u0041" # why' },
    empty: { kind: "text", text: "", quote: "" },
  });
});

it("writes what nobody edited as it was", () => {
  expect(writeProperties(read())).toBe(NOTE);
});

it("writes an edited line anew, and only it", () => {
  expect(edit("title", text("The wall"))).toBe(NOTE.replace("The roof   ", "The wall"));
  expect(edit("quoted", text("isn't"))).toBe(NOTE.replace("it''s", "isn''t"));
  expect(edit("done", () => ({ kind: "check", on: true }))).toBe(
    NOTE.replace("done: false", "done: true"),
  );
  expect(edit("empty", text("full"))).toBe(NOTE.replace("empty:", "empty: full"));
  expect(edit("map", () => ({ kind: "yaml", yaml: "\n  a: 2" }))).toBe(
    NOTE.replace("map:\n  a: 1", "map:\n  a: 2"),
  );
});

it("keeps a list in the shape it has, its other items as they were spelled", () => {
  const add = (item: string) => (was: Value) =>
    was.kind === "list" ? { ...was, items: [...was.items, itemOf(item)] } : was;
  expect(edit("tags", add("x"))).toBe(NOTE.replace('"a, b"]', '"a, b", x]'));
  expect(edit("tags", add("x, y"))).toBe(NOTE.replace('"a, b"]', '"a, b", "x, y"]'));
  expect(edit("aliases", add("Top"))).toBe(NOTE.replace('roof"\n', 'roof"\n  - Top\n'));
  expect(edit("people", (was) => ({ ...was, items: [] }) as Value)).toBe(
    NOTE.replace("people:\n- ada\n- bob", "people: []"),
  );
});

it("quotes a text that YAML would read as something else", () => {
  for (const [typed, line] of [
    ["a: b", 'k: "a: b"'],
    ["a #b", 'k: "a #b"'],
    ["- a", 'k: "- a"'],
    ["-5", "k: -5"],
    ["[a", 'k: "[a"'],
    ["@ada", 'k: "@ada"'],
    ["true", 'k: "true"'],
    ["ends:", 'k: "ends:"'],
    ['say "hi"', 'k: say "hi"'],
    ["", "k:"],
  ] as const) {
    const written = edit("k", text(typed), "---\nk: x\n---");
    expect(written).toBe(`---\n${line}\n---`);
    expect(read(written)[0]?.value).toMatchObject({ kind: "text", text: typed });
  }
});

it("adds a property, a list for tags, and none leaves no front matter", () => {
  const added = [newProperty("tags"), newProperty("a: b"), newProperty("status")];
  expect(writeProperties(added)).toBe('---\ntags: []\n"a: b":\nstatus:\n---');
  expect(read(writeProperties(added)).map((e) => e.key)).toEqual(["tags", "a: b", "status"]);
  expect(writeProperties([])).toBe("");
});

it("is no list of properties when its lines are no keys, or say one twice", () => {
  for (const yaml of ["just words", "- a\n- b", "a: 1\na: 2", "{a: 1}", "? a\n: b"])
    expect(readProperties(`---\n${yaml}\n---`), yaml).toBeUndefined();
});

it("keeps the empty lines inside a value with it", () => {
  const yaml = "---\ntitle: T\nlong: |\n  one\n\n  two\nlist:\n  - a\n\n  - b\n\nlast: 1\n---";
  const entries = read(yaml);
  expect(entries.map((e) => e.key)).toEqual(["title", "long", "list", undefined, "last"]);
  expect(writeProperties(entries)).toBe(yaml);
  expect(edit("title", text("U"), yaml)).toBe(yaml.replace("title: T", "title: U"));
});
