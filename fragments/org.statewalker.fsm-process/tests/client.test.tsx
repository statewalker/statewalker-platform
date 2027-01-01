// @vitest-environment jsdom
// The FSM process fragment's client half (statewalker-root#792): the explorer's three projected
// surfaces as components of webrun-views-react's tree, drawn with the shadcn kit. ProcessLibrary
// chooses a process to start, RunList opens a run, RunView answers or declines its requests,
// cancels and terminates; each shows only what its member may do (`can`).

import { existsSync } from "node:fs";
import { join } from "node:path";
import { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
  activate,
  ProcessLibrary,
  RequestView,
  RunList,
  RunView,
  start,
} from "../client/client.js";
import {
  BreakpointsPanel,
  DataPanel,
  HeldEventsPanel,
  RunToolbar,
  RunTree,
  WatchesPanel,
} from "../client/debugger.js";
import {
  DEBUG_COMPONENT,
  DEBUGGER_PANELS,
  EXPLORER_COMPONENTS,
  REQUEST_COMPONENT,
  TARGETS_COMPONENT,
  viewPrefixes,
} from "../src/api.js";
import fragment from "../src/index.js";

afterEach(() => {
  document.body.innerHTML = "";
});

/** A client whose surface `id` holds `model`; `run` records the actions. */
function clientWith(model: object, id = "s") {
  const client = new ClientStub("test");
  vi.spyOn(client, "model").mockImplementation(((s: string) =>
    s === id ? model : undefined) as never);
  const run = vi.spyOn(client, "run").mockResolvedValue(undefined as never);
  const props = { client, surfaceId: id, props: {}, node: {} } as unknown as ComponentProps;
  return { props, run };
}
const action = (run: ReturnType<typeof clientWith>["run"], i = 0) => {
  const [, a] = run.mock.calls[i] as unknown as [string, { name: string; context: object }];
  return a;
};

const labels = {
  title: "Runs",
  start: "Start",
  empty: "Nothing here",
  process: "Process",
  status: "Status",
  requests: "Requests",
  owner: "Started by",
  open: "Open run",
  states: "Active states",
  approve: "Approve",
  reject: "Reject",
  submit: "Submit",
  reason: "Reason",
  decline: "Decline",
  cancel: "Cancel the run",
  terminate: "Terminate the run",
  confirm: "Terminate this run? It ends at once.",
  keep: "Keep it",
  request: "Open the request",
  closed: "This request is no longer open.",
};

const review = {
  run: "r0001",
  process: "review",
  hash: "review@1",
  owner: { kind: "person", id: "alice" },
  status: "running",
  live: true,
};
const request = {
  instance: "root",
  state: "approve",
  visit: 1,
  key: "approved",
  kind: "approval",
  message: "Approve this?",
  surface: "r0001/root/approve",
};

it("is the client half the fragment declares, and in the package", () => {
  const source = fragment.client?.source ?? "";
  expect(source).toBe("../client/client.tsx");
  expect(existsSync(join(import.meta.dirname, "../src", source))).toBe(true);
  expect(fragment.client?.components).toEqual([
    ...Object.values(EXPLORER_COMPONENTS),
    REQUEST_COMPONENT,
    TARGETS_COMPONENT,
    ...Object.values(DEBUGGER_PANELS).map((p) => p.component),
    DEBUG_COMPONENT,
  ]);
});

it("registers the explorer's components and places its surfaces", () => {
  const component = vi.fn();
  const surface = vi.fn();
  activate({ define: vi.fn(), component, surface } as never);
  expect(component).toHaveBeenCalledWith(EXPLORER_COMPONENTS.library, ProcessLibrary);
  expect(component).toHaveBeenCalledWith(EXPLORER_COMPONENTS.runs, RunList);
  expect(component).toHaveBeenCalledWith(EXPLORER_COMPONENTS.run, RunView);
  expect(component).toHaveBeenCalledWith(REQUEST_COMPONENT, RequestView);
  const infos = surface.mock.calls.map((c) => c[0]);
  const of = (id: string) => infos.filter((i) => i.match(id));
  expect(of(`${viewPrefixes.library}alice`)).toEqual([
    expect.objectContaining({ zone: "side", icon: "workflow" }),
  ]);
  expect(of(`${viewPrefixes.runs}alice`)).toEqual([expect.objectContaining({ icon: "list" })]);
  const run = of(`${viewPrefixes.run}alice-r0001`);
  expect(run).toHaveLength(1);
  expect(run[0].title("x", { title: "review r0001" })).toBe("review r0001");
  expect(of(`${viewPrefixes.start}alice-review`)).toHaveLength(1);
  const asked = of(`${viewPrefixes.request}alice-r0001-root-approved`);
  expect(asked).toEqual([expect.objectContaining({ icon: "messages-square", zone: "aside" })]);
  expect(asked[0].title("x", { title: "review r0001: approved" })).toBe("review r0001: approved");
  // a run's debugger (#483): its own surface, not the panels'
  const debug = of(`${viewPrefixes.debugger}alice-r0001`);
  expect(debug).toEqual([expect.objectContaining({ icon: "eye" })]);
});

it("ProcessLibrary: a Start button per process chooses it; a refusal is an alert", () => {
  const { props, run } = clientWith({
    labels,
    processes: [
      { name: "greet", description: "Greets someone" },
      { name: "review", description: "Asks for an approval" },
    ],
    status: "review: title is required",
  });
  render(<ProcessLibrary {...props} />);
  expect(screen.getByText("Asks for an approval")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Start review" }));
  expect(action(run)).toEqual({ name: "choose", context: { process: "review" } });
  expect(screen.getByRole("alert").textContent).toContain("title is required");
});

it("ProcessLibrary: none to start says so", () => {
  const { props } = clientWith({ labels, processes: [], status: "" });
  render(<ProcessLibrary {...props} />);
  expect(screen.getByText("Nothing here")).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("RunList: a row per run with its status and open requests; Open opens it", () => {
  const { props, run } = clientWith({
    labels,
    runs: [
      { ...review, requests: [request] },
      { ...review, run: "r0000", process: "greet", status: "completed", live: false, requests: [] },
    ],
    page: { total: 2 },
    status: "",
  });
  const { container } = render(<RunList {...props} />);
  const rows = container.querySelectorAll("tr[data-run]");
  expect(rows).toHaveLength(2);
  expect(rows[0]?.textContent).toContain("running");
  expect(rows[0]?.textContent).toContain("Approve this?");
  expect(rows[0]?.textContent).toContain("alice");
  expect(rows[1]?.textContent).toContain("completed");
  fireEvent.click(
    within(rows[1] as HTMLElement).getByRole("button", { name: "Open run greet r0000" }),
  );
  expect(action(run)).toEqual({ name: "open", context: { run: "r0000" } });
});

it("RunView: lists its open requests, each opened in its own view; cancels", () => {
  const { props, run } = clientWith({
    labels,
    run: review,
    instances: [{ instance: "root", path: ["review", "approve"], status: "running" }],
    requests: [request],
    can: { answer: true, cancel: true, terminate: false },
    status: "",
  });
  render(<RunView {...props} />);
  expect(screen.getByTestId("run-status").textContent).toBe("running");
  expect(screen.getByLabelText("Active states").textContent).toContain("approve");
  const requests = screen.getByRole("region", { name: "Requests" });
  expect(within(requests).getByText("Approve this?")).toBeTruthy();
  // it is answered in one place
  expect(within(requests).queryByRole("button", { name: "Approve" })).toBeNull();
  fireEvent.click(within(requests).getByRole("button", { name: "Open the request" }));
  expect(action(run)).toMatchObject({
    name: "request",
    context: { key: "approved", instance: "root" },
  });
  // it asks first
  fireEvent.click(screen.getByRole("button", { name: "Cancel the run" }));
  expect(run).toHaveBeenCalledTimes(1);
  fireEvent.click(
    within(screen.getByRole("alertdialog")).getByRole("button", { name: "Cancel the run" }),
  );
  expect(action(run, 1)).toEqual({ name: "cancel", context: { run: "r0001" } });
  // this member may not terminate: no button
  expect(screen.queryByRole("button", { name: "Terminate the run" })).toBeNull();
});

it("RequestView: approves, rejects, declines with a reason", () => {
  const { props, run } = clientWith({ labels, run: review, request, can: { answer: true } });
  render(<RequestView {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "Approve" }));
  expect(action(run, 0)).toEqual({
    name: "answer",
    context: { key: "approved", instance: "root", value: true },
  });
  fireEvent.click(screen.getByRole("button", { name: "Reject" }));
  expect(action(run, 1)).toEqual({
    name: "answer",
    context: { key: "approved", instance: "root", value: false },
  });
  // Decline needs a reason before it is offered
  const decline = screen.getByRole("button", { name: "Decline" });
  expect((decline as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Not mine" } });
  fireEvent.click(decline);
  expect(action(run, 2)).toEqual({
    name: "decline",
    context: { key: "approved", instance: "root", reason: "Not mine" },
  });
});

it("RequestView: a request of another kind is answered with what is typed", () => {
  const { props, run } = clientWith({
    labels,
    run: review,
    request: { ...request, kind: "text", key: "note", message: "Any note?" },
    can: { answer: true },
  });
  render(<RequestView {...props} />);
  fireEvent.change(screen.getByLabelText("Any note?"), { target: { value: "ok" } });
  fireEvent.click(screen.getByRole("button", { name: "Submit" }));
  expect(action(run)).toEqual({
    name: "answer",
    context: { key: "note", instance: "root", value: "ok" },
  });
});

it("RunView: Terminate asks first, in an AlertDialog", async () => {
  const { props, run } = clientWith({
    labels,
    run: review,
    instances: [],
    requests: [],
    can: { answer: true, cancel: true, terminate: true },
    status: "",
  });
  render(<RunView {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "Terminate the run" }));
  const dialog = await screen.findByRole("alertdialog");
  expect(dialog.textContent).toContain("It ends at once");
  expect(run).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole("button", { name: "Terminate the run" }));
  expect(action(run)).toEqual({ name: "terminate", context: { run: "r0001" } });
});

it("RunView: a reader, or an ended run, offers no act; a refusal is an alert", () => {
  const { props } = clientWith({
    labels,
    run: { ...review, status: "cancelled", live: false },
    instances: [],
    requests: [request],
    can: { answer: false, cancel: false, terminate: false },
    status: "bob may not run.cancel on r0001",
  });
  render(<RunView {...props} />);
  expect(screen.getByTestId("run-status").textContent).toBe("cancelled");
  expect(screen.queryAllByRole("button")).toEqual([]);
  expect(screen.queryByRole("region", { name: "Requests" })).toBeNull();
  expect(screen.getByRole("alert").textContent).toContain("run.cancel");
});

it("opens nothing by itself once the page runs: the application's layout does (#340)", async () => {
  const { start } = await import("../client/client.js");
  const ran: unknown[] = [];
  await start?.({
    run: async (command: string, args: unknown) => ran.push([command, args]),
  } as never);
  expect(ran).toEqual([]);
});

it("RunView: an ended instance shows its status where its active states were", () => {
  const { props } = clientWith({
    labels,
    run: { ...review, status: "terminated", live: false },
    instances: [{ instance: "root", path: [], status: "terminated" }],
    requests: [],
    can: { answer: true, cancel: true, terminate: true },
    status: "",
  });
  render(<RunView {...props} />);
  expect(screen.getByLabelText("Active states").textContent).toBe("root: terminated");
});

// ---- the debugger's panels (#786) --------------------------------------------------------------

const live = { mode: "live", process: "Steps", run: "r1", live: true };

it("registers a component per debugger panel, and places the debugger's views", () => {
  const component = vi.fn();
  const surface = vi.fn();
  activate({ define: vi.fn(), component, surface } as never);
  for (const { component: name } of Object.values(DEBUGGER_PANELS))
    expect(component).toHaveBeenCalledWith(name, expect.any(Function));
  const infos = surface.mock.calls.map((c) => c[0]);
  expect(infos.filter((i) => i.match(`${viewPrefixes.debug}alice-run-r1-toolbar`))).toHaveLength(1);
  // the ten panels in four groups of the main area, never one tab strip (#356): the run's control
  // beside the editors, the timeline below it, the run tree and chart below the editors, the
  // data beside them
  const groupOf = (panel: string) =>
    infos.find((i) => i.match(`${viewPrefixes.debug}alice-run-r1-${panel}`))?.group;
  const groups = Object.keys(DEBUGGER_PANELS).map((p) => groupOf(p)?.id);
  expect(groups.every(Boolean)).toBe(true);
  expect(new Set(groups).size).toBe(4);
  for (const id of new Set(groups)) expect(groups.filter((g) => g === id).length).toBeLessThan(4);
  expect(groupOf("toolbar")).toMatchObject({ direction: "end" });
  expect(groupOf("timeline")).toMatchObject({ from: groupOf("toolbar")?.id, direction: "below" });
  expect(groupOf("tree")).toMatchObject({ direction: "below" });
  expect(groupOf("data")).toMatchObject({ from: groupOf("tree")?.id, direction: "end" });
  // a definition's debugger too
  expect(infos.find((i) => i.match(`${viewPrefixes.debug}alice-def-greet-chart`))?.group).toEqual(
    groupOf("chart"),
  );
});

it("RunToolbar: live and paused, its acts run the contract's actions", () => {
  const { props, run } = clientWith({
    context: live,
    control: { status: "paused", held: [{ event: "go" }] },
    status: "",
  });
  render(<RunToolbar {...props} />);
  const region = screen.getByRole("region", { name: "Run control" });
  expect(region.textContent).toContain("live, paused");
  fireEvent.click(within(region).getByRole("button", { name: "Step into" }));
  expect(action(run)).toEqual({ name: "step", context: { kind: "into" } });
  fireEvent.click(within(region).getByRole("button", { name: "Continue" }));
  expect(action(run, 1)).toEqual({ name: "continue", context: {} });
});

it("RunToolbar: Cancel and Terminate ask first", async () => {
  const { props, run } = clientWith({ context: live, control: { status: "running", held: [] } });
  render(<RunToolbar {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "Terminate" }));
  const dialog = await screen.findByRole("alertdialog");
  expect(dialog.textContent).toContain("It ends at once");
  fireEvent.click(within(dialog).getByRole("button", { name: "Keep Running" }));
  await vi.waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(run).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  fireEvent.click(
    within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Cancel Run" }),
  );
  expect(action(run)).toEqual({ name: "cancel", context: {} });
});

it("RunToolbar: a definition starts, paused or not; a finished run is read-only", () => {
  const def = clientWith({ context: { mode: "definition", process: "Steps", live: false } });
  render(<RunToolbar {...def.props} />);
  expect(screen.getByText("no run yet")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Start paused" }));
  expect(action(def.run)).toEqual({ name: "start", context: { paused: true } });
  document.body.innerHTML = "";
  const ended = clientWith({ context: { ...live, mode: "recorded", live: false }, control: null });
  render(<RunToolbar {...ended.props} />);
  expect(screen.getByText("finished: read-only")).toBeTruthy();
  expect((screen.getByRole("button", { name: "Pause" }) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole("button", { name: "Terminate" }) as HTMLButtonElement).disabled).toBe(
    true,
  );
});

it("BreakpointsPanel: a breakpoint added by kind and target; none on a finished run", () => {
  const { props, run } = clientWith({ context: live, breakpoints: [] });
  render(<BreakpointsPanel {...props} />);
  fireEvent.change(screen.getByLabelText("Target"), { target: { value: "B" } });
  fireEvent.click(screen.getByRole("button", { name: "Add" }));
  expect(action(run)).toEqual({
    name: "set",
    context: { breakpoints: [{ kind: "state", state: "B" }] },
  });
  document.body.innerHTML = "";
  const ended = clientWith({ context: { ...live, live: false }, breakpoints: [] });
  render(<BreakpointsPanel {...ended.props} />);
  fireEvent.change(screen.getByLabelText("Target"), { target: { value: "B" } });
  expect((screen.getByRole("button", { name: "Add" }) as HTMLButtonElement).disabled).toBe(true);
});

it("WatchesPanel: Enter or Add submits, and the emptied Expression keeps the focus (webrun-views#25)", () => {
  const { props, run } = clientWith({ context: live, watches: [] });
  render(<WatchesPanel {...props} />);
  const input = screen.getByLabelText("Expression") as HTMLInputElement;
  input.focus();
  fireEvent.change(input, { target: { value: "1 + 1" } });
  fireEvent.submit(input);
  expect(action(run)).toEqual({ name: "set", context: { watches: ["1 + 1"] } });
  expect(input.value).toBe("");
  expect(document.activeElement).toBe(input);
  fireEvent.change(input, { target: { value: "2 + 2" } });
  const add = screen.getByRole("button", { name: "Add" });
  add.focus();
  fireEvent.click(add);
  expect(action(run, 1)).toEqual({ name: "set", context: { watches: ["2 + 2"] } });
  expect(screen.getByLabelText("Expression")).toBe(input);
  expect(document.activeElement).toBe(input);
  // an empty field submits nothing
  fireEvent.submit(input);
  expect(run).toHaveBeenCalledTimes(2);
});

it("HeldEventsPanel and DataPanel: the held proposals, released; the picked instance's place", () => {
  const held = clientWith({ context: live, held: [{ id: 1, event: "go", instance: "root" }] });
  render(<HeldEventsPanel {...held.props} />);
  expect(screen.getByRole("region", { name: "Held events" }).textContent).toContain("go");
  fireEvent.click(screen.getByRole("button", { name: "Release" }));
  expect(action(held.run)).toEqual({ name: "release", context: { instance: "root" } });
  document.body.innerHTML = "";
  const data = clientWith({
    context: live,
    instance: { instance: "root", path: ["Steps", "Main", "Prep"], variables: { n: 1 } },
  });
  render(<DataPanel {...data.props} />);
  expect(screen.getByRole("region", { name: "Data" }).textContent).toContain("Steps / Main / Prep");
});

// ---- the explorer's request forms and previews (#786) ------------------------------------------

const expense = { ...review, process: "Expense" };

it("RequestView: questions fill a form drawn from the answer's schema; Submit answers with it", () => {
  const { props, run } = clientWith({
    labels,
    run: expense,
    can: { answer: true, cancel: true, terminate: false, debug: false },
    request: {
      ...request,
      key: "details",
      kind: "questions",
      message: "Describe the expense",
      schema: {
        properties: {
          title: { type: "string", title: "Title" },
          amount: { type: "number", title: "Amount" },
          category: { type: "string", title: "Category", enum: ["travel", "meals"] },
        },
      },
    },
    status: "",
  });
  render(<RequestView {...props} />);
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Train" } });
  fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "42.5" } });
  fireEvent.click(screen.getByRole("radio", { name: "travel" }));
  fireEvent.click(screen.getByRole("button", { name: "Submit" }));
  expect(action(run)).toEqual({
    name: "answer",
    context: {
      key: "details",
      instance: "root",
      value: { title: "Train", amount: 42.5, category: "travel" },
    },
  });
});

it("RequestView: a field that must be filled in says so, and is asked for before anything is sent", () => {
  const { props, run } = clientWith({
    labels: { ...labels, required: "{name} (required)", missing: "Fill this in first." },
    run: expense,
    can: { answer: true, cancel: true, terminate: false, debug: false },
    request: {
      ...request,
      key: "trip",
      kind: "questions",
      message: "Describe the expense",
      schema: {
        properties: {
          title: { type: "string", title: "Title" },
          urgent: { type: "boolean", title: "Urgent" },
          note: { type: "string", title: "Note" },
        },
        required: ["title", "urgent"],
      },
    },
    status: "",
  });
  render(<RequestView {...props} />);
  screen.getByLabelText("Note");
  expect(screen.queryByRole("alert")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Submit" }));
  expect(run).not.toHaveBeenCalled();
  expect(screen.getByRole("alert").textContent).toBe("Fill this in first.");
  const title = screen.getByLabelText("Title (required)");
  expect(title.getAttribute("aria-invalid")).toBe("true");
  fireEvent.change(title, { target: { value: "Train" } });
  expect(screen.queryByRole("alert")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Submit" }));
  expect(action(run)).toMatchObject({ context: { value: { title: "Train", urgent: false } } });
});

it("RequestView: a files request shows what it staged and submits it", () => {
  const { props, run } = clientWith({
    labels: { ...labels, upload: "Upload", done: "done" },
    run: expense,
    can: { answer: true },
    request: { ...request, instance: "root.2", key: "doc", kind: "files", message: "The doc" },
    // another instance's files, of a request of the same key, are not its own
    uploads: { "root.1/doc": [{ name: "first.txt" }], "root.2/doc": [{ name: "second.txt" }] },
  });
  render(<RequestView {...props} />);
  expect(screen.getByRole("status").textContent).toBe("second.txt: done");
  fireEvent.click(screen.getByRole("button", { name: "Submit" }));
  expect(action(run)).toEqual({ name: "answer", context: { key: "doc", instance: "root.2" } });
});

it("RunView: a shown file opens", () => {
  const { props, run } = clientWith({
    labels: { ...labels, shown: "Files", open: "Open" },
    run: expense,
    can: {},
    instances: [],
    requests: [],
    shown: [{ instance: "root", key: "summary", path: "summary.md", label: "Summary" }],
    status: "",
  });
  render(<RunView {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "Open" }));
  expect(action(run)).toEqual({
    name: "read",
    context: { instance: "root", path: "summary.md" },
  });
});

it("RunView: each instance's files download as a zip or a tar.gz archive, through the page's command", async () => {
  const runCommand = vi.fn().mockResolvedValue({
    name: "r0001-root.zip",
    type: "application/zip",
    data: btoa("PK"),
  });
  await start({ run: runCommand } as never);
  runCommand.mockClear();
  URL.createObjectURL = vi.fn(() => "blob:x");
  URL.revokeObjectURL = vi.fn();
  const { props } = clientWith({
    labels: { ...labels, download: "Download files" },
    run: review,
    can: { answer: true, cancel: true, terminate: false, debug: false },
    instances: [{ instance: "root", process: "review", hash: "h", status: "running", path: [] }],
    requests: [],
    status: "",
  });
  render(<RunView {...props} />);
  const files = screen.getByTestId("instance-download");
  fireEvent.click(within(files).getByRole("button", { name: "Download files (tar.gz)" }));
  await vi.waitFor(() => expect(URL.createObjectURL).toHaveBeenCalled());
  expect(runCommand).toHaveBeenCalledWith("org.statewalker.fsm-process/download-files", {
    run: "r0001",
    instance: "root",
    format: "tar.gz",
  });
});

it("RunToolbar: its acts in the kit's Toolbar, one tab stop and the arrow keys between them", async () => {
  const { props } = clientWith({ context: live, control: { status: "paused" }, status: "" });
  render(<RunToolbar {...props} />);
  const bar = screen.getByRole("toolbar", { name: "Run control" });
  expect(bar.getAttribute("data-slot")).toBe("toolbar");
  const buttons = within(bar).getAllByRole("button");
  expect(buttons.map((b) => b.getAttribute("data-slot"))).toEqual(
    buttons.map(() => "toolbar-button"),
  );
  act(() => bar.focus());
  expect(document.activeElement).toBe(within(bar).getByRole("button", { name: "Continue" }));
  fireEvent.keyDown(document.activeElement as Element, { key: "ArrowRight" });
  await act(() => new Promise((done) => setTimeout(done, 0)));
  expect(document.activeElement).toBe(within(bar).getByRole("button", { name: "Pause" }));
});

const runTree = (expanded: string[]) =>
  clientWith({
    context: live,
    status: "",
    expanded,
    tree: {
      process: "Order",
      instance: "i1",
      status: "running",
      groups: [
        {
          key: "g1",
          label: "Item ×2: 1 done",
          members: [
            { process: "Item", instance: "i2", status: "done" },
            { process: "Item", instance: "i3", status: "running" },
          ],
        },
      ],
    },
  });

it("RunTree: the run's instances in the kit's Tree, a group expanded by the runtime", () => {
  const closed = runTree([]);
  render(<RunTree {...closed.props} />);
  const tree = screen.getByRole("tree", { name: "Run tree" });
  expect(tree.getAttribute("data-slot")).toBe("tree");
  const items = () => within(tree).getAllByRole("treeitem");
  const [root, group] = items() as [HTMLElement, HTMLElement];
  expect(items()).toHaveLength(2);
  expect(root.getAttribute("data-instance")).toBe("i1");
  expect(root.getAttribute("aria-level")).toBe("1");
  expect(root.getAttribute("aria-expanded")).toBe("true");
  expect(group.getAttribute("data-group")).toBe("g1");
  expect(group.getAttribute("aria-level")).toBe("2");
  expect(group.getAttribute("aria-expanded")).toBe("false");
  expect(root.textContent).toContain("Order i1");
  // a click on the group asks the runtime to expand it; it stays closed until it does
  fireEvent.click(group.querySelector("[data-slot=tree-item-content]") as Element);
  expect(action(closed.run)).toEqual({ name: "expand", context: { group: "g1" } });
  expect(group.getAttribute("aria-expanded")).toBe("false");
  // Right on the group asks too; Enter on the root picks it
  act(() => group.focus());
  fireEvent.keyDown(group, { key: "ArrowRight" });
  expect(action(closed.run, 1)).toEqual({ name: "expand", context: { group: "g1" } });
  fireEvent.keyDown(group, { key: "ArrowUp" });
  expect(document.activeElement).toBe(root);
  fireEvent.keyDown(root, { key: "Enter" });
  expect(action(closed.run, 2)).toEqual({ name: "pick", context: { instance: "i1" } });
});

it("RunTree: an expanded group's members, picked by a click; Left collapses the group", () => {
  const open = runTree(["g1"]);
  render(<RunTree {...open.props} />);
  const items = screen.getAllByRole("treeitem");
  expect(items.map((i) => i.getAttribute("data-instance") ?? i.getAttribute("data-group"))).toEqual(
    ["i1", "g1", "i2", "i3"],
  );
  const [, group, member] = items as [HTMLElement, HTMLElement, HTMLElement];
  expect(group.getAttribute("aria-expanded")).toBe("true");
  expect(member.getAttribute("aria-level")).toBe("3");
  expect(member.getAttribute("data-status")).toBe("done");
  fireEvent.click(member.querySelector("[data-slot=tree-item-content]") as Element);
  expect(action(open.run)).toEqual({ name: "pick", context: { instance: "i2" } });
  act(() => group.focus());
  fireEvent.keyDown(group, { key: "ArrowLeft" });
  expect(action(open.run, 1)).toEqual({ name: "collapse", context: { group: "g1" } });
});

it("RunList and RunView: a request opens as a view of its own (#788)", () => {
  const list = clientWith({ labels, runs: [{ ...review, requests: [request] }] });
  render(<RunList {...list.props} />);
  fireEvent.click(screen.getByRole("button", { name: "Approve this?" }));
  expect(action(list.run)).toMatchObject({
    name: "request",
    context: { run: "r0001", key: "approved", instance: "root" },
  });
  document.body.innerHTML = "";
  const one = clientWith({
    labels,
    run: review,
    instances: [],
    requests: [request],
    can: { answer: true },
  });
  render(<RunView {...one.props} />);
  const item = document.querySelector('[data-request="approved"]') as HTMLElement;
  fireEvent.click(within(item).getByRole("button", { name: "Open the request" }));
  expect(action(one.run)).toMatchObject({
    name: "request",
    context: { key: "approved", instance: "root" },
  });
});

it("RequestView: the request's form answers or declines it; its run opens; a closed one says so", () => {
  const { props, run } = clientWith({
    labels,
    run: review,
    request,
    can: { answer: true },
    uploads: {},
  });
  render(<RequestView {...props} />);
  expect(screen.getByText("Approve this?")).toBeTruthy();
  expect(screen.getByTestId("request-run-status").textContent).toBe("running");
  fireEvent.click(screen.getByRole("button", { name: "Approve" }));
  expect(action(run)).toMatchObject({
    name: "answer",
    context: { key: "approved", instance: "root", value: true },
  });
  fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Later" } });
  fireEvent.click(screen.getByRole("button", { name: "Decline" }));
  expect(action(run, 1)).toMatchObject({ name: "decline", context: { reason: "Later" } });
  fireEvent.click(screen.getByRole("button", { name: "Open run" }));
  expect(action(run, 2)).toMatchObject({ name: "open" });

  document.body.innerHTML = "";
  const closed = clientWith({
    labels,
    run: { ...review, status: "completed", live: false },
    request: null,
    can: { answer: false },
  });
  render(<RequestView {...closed.props} />);
  expect(screen.getByText(labels.closed)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();

  document.body.innerHTML = "";
  // a member who may not answer it (a rule leaves them read-only) sees no form
  const readOnly = clientWith({ labels, run: review, request, can: { answer: false } });
  render(<RequestView {...readOnly.props} />);
  expect(screen.getByText("Approve this?")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
});

it("RunView: whom a question waits for, and a finished run's outcome and answers (#952)", () => {
  const words = {
    ...labels,
    waiting: "Waiting for {user}",
    history: "Questions and answers",
    outcome: "Outcome",
    approved: "Approved",
    inPlace: "{by} in place of {user}",
    by: "by {user}",
  };
  const ok = { instance: "root", key: "ok", kind: "approval", message: "Approve it?", titles: {} };
  const waits = clientWith({
    labels: words,
    run: expense,
    instances: [],
    requests: [],
    history: { asked: [{ ...ok, to: "bob" }] },
    can: {},
  });
  const { unmount } = render(<RunView {...waits.props} />);
  expect(screen.getByRole("region", { name: "Questions and answers" }).textContent).toBe(
    "Questions and answersApprove it?Waiting for bob",
  );
  unmount();
  const ended = clientWith({
    labels: words,
    run: { ...expense, live: false, status: "completed" },
    instances: [],
    requests: [],
    history: {
      status: "completed",
      outcome: "Approved.",
      by: "bob",
      results: { expense: { title: "Taxi", amount: 850 } },
      asked: [
        {
          ...ok,
          to: "bob",
          answer: { by: "bob", inPlaceBy: "alice", at: 0, value: { decision: "approve" } },
        },
      ],
    },
    can: {},
  });
  render(<RunView {...ended.props} />);
  const outcome = screen.getByRole("region", { name: "Outcome" }).textContent;
  expect(outcome).toContain("Approved by bob");
  expect(outcome).toContain("Title: Taxi · Amount: 850");
  expect(screen.getByRole("region", { name: "Questions and answers" }).textContent).toContain(
    "Approvedalice in place of bob",
  );
});

it("RequestView: a field for people offers the members", () => {
  const { props, run } = clientWith({
    labels,
    run: expense,
    can: { answer: true },
    people: ["alice", "bob", "carol"],
    request: {
      ...request,
      key: "setup",
      kind: "questions",
      message: "Whom?",
      schema: { properties: { voters: { type: "string", title: "Voters" } } },
    },
  });
  render(<RequestView {...props} />);
  fireEvent.click(screen.getByRole("checkbox", { name: "carol" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "alice" }));
  fireEvent.click(screen.getByRole("button", { name: "Submit" }));
  expect(action(run)).toMatchObject({ context: { value: { voters: "alice, carol" } } });
});
