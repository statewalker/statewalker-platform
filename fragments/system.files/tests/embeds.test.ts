import { expect, test } from "vitest";
import { callsIn, slotsIn } from "../src/embedded-calls.js";
import { callIn, fileIn, SHOW_FILE, slotOf } from "../src/embeds.js";

const HERE = "resource://notes/Rooms/a.md";
const file = (uri: string, section?: string) => ({
  command: SHOW_FILE,
  args: { uri, ...(section ? { section } : {}) },
});

test("a block names a command and its arguments", () => {
  expect(callIn('command: x/search\nargs: { query: "roof", limit: 5 }')).toEqual({
    command: "x/search",
    args: { query: "roof", limit: 5 },
  });
  expect(callIn('{"command": "x/list"}')).toEqual({ command: "x/list", args: {} });
  for (const none of [
    "",
    "command:",
    "command: [a]",
    "command: x\nargs: 5",
    "a: [",
    "x".repeat(5000),
  ])
    expect(callIn(none)).toBeUndefined();
  // what repeats itself is not unfolded
  expect(callIn("command: x\nargs: { a: &a [1], b: *a }")).toBeUndefined();
});

test("the same call has the same slot, however it is written", () => {
  const a = callIn("command: x/y\nargs: { b: 1, a: { d: 1, c: 2 } }");
  const b = callIn('{"args": {"a": {"c": 2, "d": 1}, "b": 1}, "command": "x/y"}');
  expect(a && slotOf(a)).toBe(b && slotOf(b));
  expect(slotOf({ command: "x/y", args: {} })).not.toBe(slotOf({ command: "x/z", args: {} }));
});

test("a picture's address that is a file names it, read from where the text is", () => {
  expect(fileIn("plan.pdf", HERE)).toEqual(file("resource://notes/Rooms/plan.pdf"));
  expect(fileIn("/Lamp room.md#the-costs", HERE)).toEqual(
    file("resource://notes/Lamp%20room.md", "the-costs"),
  );
  expect(fileIn("../Lamp%20room.md", HERE)).toEqual(file("resource://notes/Lamp%20room.md"));
  for (const none of [
    "a.png",
    "A.JPG?x",
    "https://x.org/a.pdf",
    "../../a.pdf",
    "",
    "#part",
    "folder",
  ])
    expect(fileIn(none, HERE)).toBeUndefined();
});

test("the calls of a text: its blocks, in quotes and lists too, and its files", () => {
  const text = [
    "# A",
    "```view",
    "command: x/one",
    "```",
    "> ~~~ view",
    "> command: x/two",
    "> args:",
    ">   a: 1",
    "> ~~~",
    "- item",
    "",
    "  ````view",
    "  command: x/three",
    "  ````",
    "```js",
    "command: x/none",
    "```",
    'See ![Costs](costs.md#sum) and ![b](<my plan.pdf> "The plan"), ![](a.png), ![c](a\\(1\\).pdf).',
    "```view",
    "command: x/open",
  ].join("\r\n");
  expect(callsIn(text, HERE)).toEqual([
    { command: "x/one", args: {} },
    { command: "x/two", args: { a: 1 } },
    { command: "x/three", args: {} },
    file("resource://notes/Rooms/costs.md", "sum"),
    file("resource://notes/Rooms/my%20plan.pdf"),
    file("resource://notes/Rooms/a%281%29.pdf"),
  ]);
  // as the page draws them: by reference, with brackets, past code that only looks like a block
  expect(
    callsIn(
      "    ```\n\n![The plan][p] ![Plan [v2]](b.pdf)\n\n> ```js\n\n```view\ncommand: x/one\n```\n\n[p]: a.pdf\n",
      HERE,
    ),
  ).toEqual([
    file("resource://notes/Rooms/a.pdf"),
    file("resource://notes/Rooms/b.pdf"),
    { command: "x/one", args: {} },
  ]);
  expect(callsIn("![](resource://notes/a.pdf)")).toEqual([file("resource://notes/a.pdf")]);
  // with no file to read them from, addresses name nothing
  expect(callsIn("![](a.pdf)")).toEqual([]);
  expect(Object.values(slotsIn("```view\ncommand: x/one\n```\n".repeat(3)))).toEqual([
    { call: { command: "x/one", args: {} } },
  ]);
});

test("a long text is read in no time", () => {
  const start = performance.now();
  for (const part of [
    "![",
    "![a](",
    "![a](((",
    "> - ",
    "```view\n",
    "- ![a\n",
    "`a``![a]",
    "*a_ ![",
    "[a]: b\n![",
  ])
    callsIn(`${part.repeat(100_000)}![`.slice(0, 32 * 1024), HERE);
  expect(performance.now() - start).toBeLessThan(4000);
});
