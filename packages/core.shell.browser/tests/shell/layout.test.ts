// An application's initial layout (statewalker-platform#340): the page runs each view's command in
// order and places the surface it shows in the view's dock area, else the area the fragment's
// client half declares, else `main`; a view of a fragment the runtime does not run, or one that
// fails, is skipped and the page still starts.

import { expect, test, vi } from "vitest";
import { openLayout } from "../../src/shell/layout.js";
import { pageSurfaces } from "../../src/shell/surfaces.js";

test("runs the views' commands in order and places those that name an area", async () => {
  const ran: string[] = [];
  const placed: [string, string][] = [];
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
