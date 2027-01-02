// An application's initial layout (statewalker-platform#340): the page runs each view's command in
// order and places the surface it shows in the view's dock area, else the area the fragment's
// client half declares, else `main`; a view of a fragment the runtime does not run, or one that
// fails, is skipped and the page still starts.

import { expect, test, vi } from "vitest";
import { openLayout } from "../../src/shell/layout.js";
import { pageSurfaces } from "../../src/shell/surfaces.js";

test("runs the views' commands in order and places those that name an area", async () => {
  const ran: string[] = [];
  const placed: [string, unknown][] = [];
  const opened = await openLayout(
    [
      { command: "org.example.chat/show" },
      { command: "org.example.todos/show", zone: "aside" },
      { command: "org.example.tally/show", args: { n: 1 }, zone: "side" },
    ],
    ["org.example.chat", "org.example.todos", "org.example.tally"],
    async (command, args) => {
      ran.push(`${command} ${JSON.stringify(args)}`);
      return { surfaceId: command.split("/")[0]?.split(".").pop() };
    },
    (id, zone) => placed.push([id, zone]),
  );
  expect(ran).toEqual([
    "org.example.chat/show {}",
    "org.example.todos/show {}",
    'org.example.tally/show {"n":1}',
  ]);
  expect(opened).toEqual(["chat", "todos", "tally"]);
  expect(placed).toEqual([
    ["todos", "aside"],
    ["tally", "side"],
  ]);
});

test("a view placed beside another, before what its own type wishes", async () => {
  await openLayout(
    [
      { command: "org.example.chat/show", place: { beside: "t/note", side: "end", width: 300 } },
      { command: "org.example.todos/show", place: [{ zone: "floating" }] },
    ],
    ["org.example.chat", "org.example.todos"],
    async (command) => ({ surfaceId: `layout-${command.split("/")[0]?.split(".").pop()}` }),
    (id, at) => at !== "column" && pageSurfaces.place(id, at),
  );
  const model = { surface: { type: "t/any", place: [{ zone: "aside" }] } };
  expect(pageSurfaces.wishes("layout-chat", model)).toEqual([
    { beside: "t/note", side: "end", width: 300 },
    { zone: "aside" },
  ]);
  expect(pageSurfaces.wishes("layout-todos", model)[0]).toEqual({ zone: "floating" });
  pageSurfaces.place("layout-area", "side");
  expect(pageSurfaces.wishes("layout-area", model)).toEqual([]);
});

test("skips a view whose fragment the runtime does not run, and one that fails", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const ran: string[] = [];
  const opened = await openLayout(
    [
      { command: "org.example.wiki/show" }, // excluded by an overlay: not in the runtime
      { command: "org.example.broken/show" },
      { command: "org.example.chat/show" },
    ],
    ["org.example.broken", "org.example.chat"],
    async (command) => {
      ran.push(command);
      if (command.startsWith("org.example.broken")) throw new Error("no such view");
      return { surfaceId: "chat" };
    },
    () => {},
  );
  expect(ran).toEqual(["org.example.broken/show", "org.example.chat/show"]);
  expect(opened).toEqual(["chat"]);
  expect(error).toHaveBeenCalledOnce();
  error.mockRestore();
});

test("a surface's area: the layout's, else its client half's, else main", () => {
  pageSurfaces.add({ match: "layout-test-side", zone: "side" });
  pageSurfaces.add({ match: "layout-test-placed", zone: "side" });
  pageSurfaces.place("layout-test-placed", "aside");
  expect(pageSurfaces.zone("layout-test-side")).toBe("side");
  expect(pageSurfaces.zone("layout-test-placed")).toBe("aside");
  expect(pageSurfaces.zone("layout-test-none")).toBe("main");
});

test("starts without a view that hangs, and places it once it is there", async () => {
  vi.useFakeTimers();
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    const placed: string[] = [];
    let unlock = (_: unknown) => {};
    const opening = openLayout(
      [
        { command: "org.example.git/show", zone: "side" },
        { command: "org.example.chat/show", zone: "aside" },
      ],
      ["org.example.git", "org.example.chat"],
      async (command) =>
        command === "org.example.git/show"
          ? new Promise((done) => {
              unlock = done;
            })
          : { surfaceId: "chat" },
      (id, at) => placed.push(`${id} ${at}`),
    );
    await vi.advanceTimersByTimeAsync(3000);
    expect(await opening).toEqual(["chat"]);
    expect(warn).toHaveBeenCalledOnce();
    unlock({ surfaceId: "git" });
    await vi.advanceTimersByTimeAsync(0);
    expect(placed).toEqual(["chat aside", "git side"]);
  } finally {
    warn.mockRestore();
    vi.useRealTimers();
  }
});
