// @vitest-environment jsdom
// A run's debugger in the page (statewalker/statewalker-platform#483): the process debugger
// prototype's variant F drawn on the debugger view's model. It reads the session the server
// holds and sends every command as the view's action. The model here is a run's, built from its
// history as the server half builds it.

import type { EditorTool } from "@statewalker/core.sdk/client";
import { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { ProcessDebugger } from "../client/debug/debugger.js";
import { runOf } from "../src/debug-model.js";

// the page draws the debugger's tools and runs their keys: what it is given
const page = vi.hoisted(() => ({ tools: [] as EditorTool[] }));
vi.mock("@statewalker/core.shell.browser", async (actual) => ({
  ...(await actual<object>()),
  useDocument: (_: string, { tools }: { tools: EditorTool[] }) => {
    page.tools = tools;
  },
}));
const tool = (id: string) => page.tools.find((t) => t.id === id) as EditorTool;

beforeAll(() => {
  // jsdom has no layout: the tracks and the panels only need these to exist
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
});

// unmounts every tree drawn: React's scheduled work never outlives jsdom (the CI's
// "window is not defined")
afterEach(cleanup);

const stamp = (ms: number, n = 0) =>
  `20261219T1658${String(49 + Math.floor(ms / 1000)).padStart(2, "0")}${String(ms % 1000).padStart(3, "0")}Z-${String(n).padStart(6, "0")}`;
const person = { kind: "person", id: "alice" } as const;

/** Trio's run: the root spawns three items in Spread; each works, then is done. */
const trio = runOf(
  "r0001",
  "Trio r0001",
  [
    {
      stamp: stamp(0),
      type: "start",
      instance: "root",
      process: "Trio",
      hash: "t",
      variables: {},
      actor: person,
    },
    {
      stamp: stamp(5),
      type: "step",
      instance: "root",
      step: 0,
      event: "",
      visits: { Trio: 1, Spread: 1 },
      source: "start",
      from: [],
      to: ["Trio", "Spread"],
    },
    ...[1, 2, 3].flatMap((i) => [
      {
        stamp: stamp(10 + i),
        type: "start",
        instance: `root.${i}`,
        process: "Item",
        hash: "i",
        variables: {},
        actor: person,
        parent: { instance: "root", state: "Spread", visit: 1 },
      },
    ]),
    ...[1, 2, 3].flatMap((i) => [
      {
        stamp: stamp(20 + i),
        type: "step",
        instance: `root.${i}`,
        step: i,
        event: "",
        visits: { Item: 1, Work: 1 },
        source: "start",
        from: [],
        to: ["Item", "Work"],
      },
      {
        stamp: stamp(30 + i),
        type: "step",
        instance: `root.${i}`,
        step: 3 + i,
        event: "done",
        visits: {},
        source: "trigger",
        from: ["Item", "Work"],
        to: [],
      },
      {
        stamp: stamp(30 + i, 1),
        type: "end",
        instance: `root.${i}`,
        status: "completed",
        event: "done",
      },
    ]),
  ] as never,
  {
    Trio: {
      chart: {
        key: "Trio",
        description: "Spawn the items.",
        transitions: [["", "*", "Spread"]],
        states: [
          { key: "Spread", description: "Spawn three items.", spawns: [{ process: "Item" }] },
        ],
      },
    },
    Item: {
      chart: {
        key: "Item",
        transitions: [["", "*", "Work"]],
        states: [
          { key: "Work", description: "Work.", events: { done: { description: "Worked." } } },
        ],
      },
    },
  },
);

function draw(model: object) {
  const client = new ClientStub("test");
  vi.spyOn(client, "model").mockImplementation(((s: string) =>
    s === "d" ? model : undefined) as never);
  const run = vi.spyOn(client, "run").mockResolvedValue(undefined as never);
  render(
    <ProcessDebugger
      {...({ client, surfaceId: "d", props: {}, node: {} } as unknown as ComponentProps)}
    />,
  );
  const sent = () =>
    run.mock.calls.map((c) => {
      const a = c[1] as unknown as { name: string; context: object };
      return [a.name, a.context];
    });
  return { sent };
}

const base = {
  run: trio,
  live: false,
  cursor: 0,
  running: false,
  stopReason: "jump",
  breakpoints: [],
  watches: [],
  watchValues: [],
};

it("draws variant F: the header, a track per process, the States view and the debug panel", () => {
  draw(base);
  expect(screen.getByText("Trio r0001")).toBeTruthy();
  expect(screen.getByText(/4 \/ 4 processes/)).toBeTruthy();
  expect(tool("scale").value).toMatchObject({ type: "choice", is: "time" });
  expect(tool("ghost").pressed).toBe(false);
  expect(screen.getByText(/processes and states · \d+ tracks/)).toBeTruthy();
  expect(screen.getByText("Paused")).toBeTruthy();
  expect(screen.getByText("Watch")).toBeTruthy();
  expect(screen.getByText("Scope")).toBeTruthy();
  // the picked state: Trio's deepest active one, Spread, with the chart of the process it spawns
  expect(screen.getByText(/Spread spawns Item: its states/)).toBeTruthy();
  expect(screen.getByRole("img", { name: /^chart of / })).toBeTruthy();
});

it("sends the commands as the view's actions: steps, a pick, a breakpoint, a watch", () => {
  const { sent } = draw(base);
  for (const id of ["step-into", "step-over", "step-back", "continue"]) tool(id).run?.();
  // the tree's state Spread picks it
  fireEvent.click(screen.getAllByRole("button", { name: /Spread/ })[0] as HTMLElement);
  fireEvent.click(screen.getAllByRole("button", { name: "toggle breakpoint" })[0] as HTMLElement);
  const add = screen.getByPlaceholderText("add expression");
  fireEvent.change(add, { target: { value: "spawned" } });
  fireEvent.submit(add.closest("form") as HTMLFormElement);
  expect(sent()).toEqual([
    ["stepInto", {}],
    ["stepOver", {}],
    ["stepBack", {}],
    ["continue", {}],
    ["select", expect.objectContaining({ instance: "root" })],
    ["toggleBreakpoint", { kind: "state", def: "Trio", target: "Spread" }],
    ["addWatch", { expression: "spawned" }],
  ]);
});

it("its run control is one group of tools, to keep in the bar or let float", () => {
  const draws = (more: object) => {
    cleanup();
    draw({ ...base, ...more });
    return page.tools
      .filter((t) => t.group === "run")
      .map((t) => `${t.label}${t.key ? ` ${t.key}` : ""}${t.enabled ? "" : " (off)"}`);
  };
  expect(draws({})).toEqual([
    "Continue F5",
    "Step Over F10",
    "Step Into F11",
    "Step Out Shift+F11",
    "Step Back F9",
    "Restart",
  ]);
  const end = trio.steps.length - 1;
  // a recorded run at its end has nothing to step to, before its start nothing to go back to
  expect(draws({ cursor: end })).toContain("Step Into F11 (off)");
  expect(draws({ cursor: -1 })).toContain("Step Back F9 (off)");
  // a live one waits at its edge, and runs on until it is paused
  expect(draws({ live: true, cursor: end })).toContain("Step Into F11");
  expect(draws({ live: true, cursor: end, running: true })[0]).toBe("Pause F5");
});

it("keeps its keys from the browser, with nothing to do too, in the debugger alone", () => {
  draw({ ...base, cursor: trio.steps.length - 1 });
  const inside = screen.getByText("Paused");
  // false: prevented
  expect(fireEvent.keyDown(inside, { key: "F5" })).toBe(false);
  expect(fireEvent.keyDown(inside, { key: "F6" })).toBe(true);
  expect(fireEvent.keyDown(document.body, { key: "F5" })).toBe(true);
});

it("a live run: its held events are released one by one, and Process UI opens the run's view", () => {
  const { sent } = draw({
    ...base,
    live: true,
    cursor: trio.steps.length - 1,
    held: [{ id: 1, instance: "root", event: "next", source: "trigger" }],
  });
  expect(screen.getByText("live")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "release" }));
  fireEvent.click(screen.getByRole("button", { name: /Process UI/ }));
  expect(sent()).toEqual([
    ["release", { instance: "root" }],
    ["processUi", {}],
  ]);
});

it("shows the view's refusal instead of a debugger it may not read", () => {
  draw({ status: "bob may not debug: run.debug is an owner's" });
  expect(screen.getByText(/may not debug/)).toBeTruthy();
});

it("commits a state breakpoint's condition once typed, never a keystroke at a time", () => {
  const { sent } = draw({
    ...base,
    breakpoints: [
      { id: "b1", kind: "state", def: "Trio", target: "Spread", condition: "", enabled: true },
    ],
  });
  const input = screen.getAllByPlaceholderText("condition, e.g. passages < 10")[0] as HTMLElement;
  fireEvent.change(input, { target: { value: "x" } });
  fireEvent.change(input, { target: { value: "x > 1" } });
  expect(sent()).toEqual([]);
  fireEvent.blur(input);
  expect(sent()).toEqual([["updateBreakpoint", { id: "b1", condition: "x > 1" }]]);
});
