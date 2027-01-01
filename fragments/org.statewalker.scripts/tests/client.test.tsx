// @vitest-environment jsdom
// The Scripts view's panel in jsdom: it draws the scripts, the runs and a run with its error; its
// buttons run the view's actions; a stale view is read again.

import { openFile } from "@statewalker/core.shell.browser";
import { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { AccessPanel } from "../client/access.js";
import { activate, ScriptsPanel } from "../client/client.js";
import { DataPanel } from "../client/data.js";
import { ACCESS_PANEL, DATA_PANEL, SCRIPTS_PANEL } from "../src/api.js";
import { TEXTS } from "../src/texts.js";

vi.mock("@statewalker/core.shell.browser", async (original) => ({
  ...(await original<typeof import("@statewalker/core.shell.browser")>()),
  openFile: vi.fn(),
}));
afterEach(() => {
  document.body.innerHTML = "";
});

// a checkbox in a form measures itself, which jsdom does not
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

const ID = "scripts-alice";
const SITE = "resource://w/tools";
const failed = {
  id: "r1",
  file: "a.ts",
  version: "v1",
  state: "failed",
  started: 1000,
  ended: 1500,
  by: "alice",
  error: { message: "TypeError: too many", path: "lib/b.ts", line: 3, column: 5 },
};
const model = {
  labels: { ...TEXTS, "script.run": "Exécuter" },
  projects: [{ uri: SITE, name: "tools" }],
  project: SITE,
  host: "on",
  scripts: [
    { file: "a.ts", uri: `${SITE}/a.ts`, last: failed },
    { file: "c.ts", uri: `${SITE}/c.ts` },
  ],
  file: "a.ts",
  runs: [failed],
  run: { ...failed, log: [{ at: 1200, level: "warn", text: "careful" }], dropped: 2 },
  error: "",
};

function draw(data: object, Panel: typeof ScriptsPanel = ScriptsPanel) {
  const client = new ClientStub("test");
  vi.spyOn(client, "model").mockImplementation(((s: string) =>
    s === ID ? data : undefined) as never);
  const run = vi.spyOn(client, "run").mockResolvedValue(undefined as never);
  const props = { client, surfaceId: ID, props: {}, node: {} } as unknown as ComponentProps;
  render(<Panel {...props} />);
  return run;
}

test("activate registers the panel and its tab", () => {
  const component = vi.fn();
  const surface = vi.fn();
  activate({ component, surface } as never);
  expect(component).toHaveBeenCalledWith(SCRIPTS_PANEL, ScriptsPanel);
  expect(component).toHaveBeenCalledWith(DATA_PANEL, DataPanel);
  expect(component).toHaveBeenCalledWith(ACCESS_PANEL, AccessPanel);
  for (const [id, title] of [
    [ID, "Scripts"],
    ["scripts-data-alice", "Scripts' data"],
    ["scripts-access-alice", "Scripts' variables and grant"],
  ])
    expect(surface.mock.calls.find(([s]) => s.match(id))?.[0].title(id, undefined)).toBe(title);
});

test("a failed run shows its error, a way to its place, and its log", () => {
  const run = draw(model);
  expect(screen.getByText("TypeError: too many")).toBeTruthy();
  expect(screen.getByText("careful")).toBeTruthy();
  expect(screen.getByText("Lines not kept: 2")).toBeTruthy();
  fireEvent.click(screen.getByText("lib/b.ts:3"));
  expect(openFile).toHaveBeenCalledWith(`${SITE}/lib/b.ts`, {
    ownTab: true,
    place: { startLine: 3 },
  });
  fireEvent.click(screen.getByLabelText("Exécuter: c.ts"));
  expect(JSON.stringify(run.mock.calls.at(-1))).toContain('"file":"c.ts"');
});

test("a project that is not built yet says so and is built from there", () => {
  const none = { ...model, scripts: [], file: "", runs: [], run: null };
  const run = draw({ ...none, build: "none" });
  expect(screen.queryByText(TEXTS["view.empty"])).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: TEXTS["view.build"] }));
  expect(JSON.stringify(run.mock.calls.at(-1))).toContain('"build"');
  draw({ ...none, build: "running" });
  expect(screen.getByText(TEXTS["view.building"])).toBeTruthy();
});

test("a view opened before its data came draws no script", () => {
  const none = Object.fromEntries(Object.keys(model).map((key) => [key, null]));
  draw(none);
  expect(screen.getByText(/^No project with scripts/)).toBeTruthy();
});

test("where scripts are off, Run is disabled and the reason is told; a stale view is read again", () => {
  const run = draw({ ...model, host: "off", run: null, runs: null, stale: 4 });
  const [note, schedule] = screen.getAllByRole("note");
  expect(note?.textContent).toContain("STATEWALKER_SCRIPTS=on");
  expect(schedule?.textContent).toContain("does not start by itself");
  expect((screen.getByLabelText("Exécuter: a.ts") as HTMLButtonElement).disabled).toBe(true);
  expect(JSON.stringify(run.mock.calls)).toContain('"show"');
});

test("the versions: the one in use, a way back, and saving that waits", () => {
  const versions = [
    { id: "v2", at: 2000, used: false },
    { id: "v1", at: 1000, used: true, commit: "0123456789" },
  ];
  const run = draw({ ...model, versions, deploy: "hand" });
  const last = () => JSON.stringify(run.mock.calls.at(-1));
  fireEvent.click(screen.getByText("Versions"));
  expect(screen.getByText("0123456")).toBeTruthy();
  fireEvent.click(screen.getByText("Use it"));
  expect(last()).toContain('"version":"v2"');
  fireEvent.click(screen.getByLabelText(/^Put each save/));
  expect(last()).toContain('"deploy":"save"');
  document.body.innerHTML = "";
  // gone back while each save is put in use: no newer version is told to wait
  draw({ ...model, versions, deploy: "save" });
  expect(screen.queryByText("Use it")).toBeNull();
  expect(screen.getByText("Versions")).toBeTruthy();
});

test("a script's schedule: started in the person's time zone, paused, removed", () => {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  let run = draw(model);
  const last = () => JSON.stringify(run.mock.calls.at(-1));
  expect(screen.getByText("It runs by hand alone.")).toBeTruthy();
  const every = screen.getByLabelText("When it runs");
  fireEvent.change(every, { target: { value: "15 minutes" } });
  expect(screen.queryByLabelText("Time zone")).toBeNull();
  fireEvent.change(every, { target: { value: "0 8 * * *" } });
  expect((screen.getByLabelText("Time zone") as HTMLInputElement).value).toBe(zone);
  fireEvent.click(screen.getByText("Start"));
  expect(last()).toContain(
    JSON.stringify({ every: "0 8 * * *", timeZone: zone, on: true }).slice(1),
  );
  document.body.innerHTML = "";

  const schedule = {
    file: "a.ts",
    every: "0 8 * * *",
    timeZone: zone,
    on: true,
    next: 9000,
    last: 1000,
  };
  run = draw({ ...model, schedules: [{ ...schedule, failing: true }] });
  expect(screen.getByText(/^Its last scheduled run failed/)).toBeTruthy();
  // the page is not the application's own tab
  expect(screen.queryByText(/runs in this tab/)).toBeNull();
  fireEvent.click(screen.getByText("Pause"));
  expect(last()).toContain('"on":false');
  expect(last()).not.toContain("every");
  fireEvent.click(screen.getByText("Remove"));
  expect(last()).toContain('"unschedule"');
  document.body.innerHTML = "";

  history.replaceState(null, "", "?host=browser");
  draw({ ...model, schedules: [schedule] });
  expect(screen.getByText(/runs in this tab/)).toBeTruthy();
});

test("the project's page: a script made it, opened, and taken away; a request names itself", () => {
  let run = draw(model);
  const last = () => JSON.stringify(run.mock.calls.at(-1));
  fireEvent.click(screen.getByLabelText(/^It answers the project's requests/));
  expect(last()).toContain('"on":true');
  expect(screen.queryByText("Open the page")).toBeNull();
  document.body.innerHTML = "";
  const request = { ...model.runs[0], id: "r9", request: "GET /notes?page=2" };
  run = draw({ ...model, page: "a.ts", opens: true, runs: [request] });
  expect(screen.getByText("GET /notes?page=2")).toBeTruthy();
  fireEvent.click(screen.getByText("Open the page"));
  expect(last()).toContain('"open"');
  fireEvent.click(screen.getByLabelText(/^It answers the project's requests/));
  expect(last()).toContain('"on":false');
  // another answers: the list marks it, and choosing this one says what it takes over
  document.body.innerHTML = "";
  const [first] = model.scripts;
  draw({ ...model, page: "b.ts", scripts: [first, { file: "b.ts", uri: `${SITE}/b.ts` }] });
  expect(screen.getByText("answers requests").closest("button")?.textContent).toContain("b.ts");
  expect(screen.getByText(/^b\.ts answers them now: it stops/)).toBeTruthy();
});

test("a script that makes a data file says which, how old it is, and that it failed since", () => {
  const its = (makes: object) => ({
    ...model,
    scripts: [{ file: "a.ts", uri: `${SITE}/a.ts`, makes: { path: "d/a.json", ...makes } }],
  });
  draw(its({ failed: false }));
  expect(screen.getByText(/What it returns is d\/a\.json/)).toBeTruthy();
  expect(screen.getByText(/^Not made yet/)).toBeTruthy();
  expect(screen.queryByText("Page")).toBeNull();
  document.body.innerHTML = "";
  draw(its({ at: 1000, bytes: 12, failed: true }));
  expect(screen.getByText(/, 12 bytes\./)).toBeTruthy();
  expect(screen.getByText(/^Its last run failed/)).toBeTruthy();
});

const kept = {
  labels: TEXTS,
  projects: model.projects,
  project: SITE,
  tables: [{ name: "notes", columns: ["id", "text"], rows: 2 }],
  blobs: [{ key: "a/one.txt", size: 1500, at: 1 }],
  answer: { columns: ["id", "text"], rows: [{ id: 1, text: null }], more: 3 },
  error: "",
};

test("the data: a table is read by a click, a query run, a blob deleted", () => {
  const run = draw(kept, DataPanel);
  const last = () => JSON.stringify(run.mock.calls.at(-1));
  expect(screen.getByText("NULL")).toBeTruthy();
  expect(screen.getByText("Rows not shown: 3")).toBeTruthy();
  expect(screen.getByText("1.5 kB")).toBeTruthy();
  fireEvent.click(screen.getByText("notes"));
  expect(last()).toContain('select * from \\"notes\\" limit 100');
  fireEvent.change(screen.getByLabelText("SQL"), { target: { value: "delete from notes" } });
  fireEvent.click(screen.getByText("Change the data"));
  expect(last()).toContain('"change"');
  expect(last()).toContain("delete from notes");
  fireEvent.click(screen.getByLabelText("Delete: a/one.txt"));
  expect(last()).toContain('"key":"a/one.txt"');
});

test("a Data view with nothing yet, and one opened before its data came", () => {
  draw({ ...kept, tables: null, blobs: null, answer: null }, DataPanel);
  expect(screen.getByText(/^No tables/)).toBeTruthy();
  expect(screen.queryByText("Erase all data…")).toBeNull();
  document.body.innerHTML = "";
  draw(Object.fromEntries(Object.keys(kept).map((key) => [key, null])), DataPanel);
  expect(screen.getByText(/^No project with scripts/)).toBeTruthy();
});

const access = {
  labels: TEXTS,
  projects: model.projects,
  project: SITE,
  variables: [
    { name: "API_KEY", secret: true },
    { name: "LANG", secret: false, value: "fr" },
  ],
  folder: "out",
  commands: ["a.b/list"],
  offered: [
    { id: "a.b/list", title: "List", access: "read" },
    { id: "a.b/add", title: "Add", access: "write" },
  ],
  grants: true,
  error: "",
};

test("the variables and the grant: a secret is typed unseen, set, and forgotten by the page", () => {
  const run = draw(access, AccessPanel);
  const last = () => JSON.stringify(run.mock.calls.at(-1));
  expect(screen.getByText("Secret")).toBeTruthy();
  fireEvent.click(screen.getByLabelText("Remove: LANG"));
  expect(last()).toContain('"name":"LANG"');
  const value = screen.getByLabelText("Value") as HTMLInputElement;
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "my-key" } });
  fireEvent.click(screen.getByLabelText(/^Secret, kept/));
  fireEvent.change(value, { target: { value: "s3cr3t" } });
  expect(value.type).toBe("password");
  fireEvent.click(screen.getByText("Set"));
  expect(last()).toContain('"name":"MY_KEY","value":"s3cr3t","secret":true');
  expect(value.value).toBe("");

  const save = screen.getByText("Save the grant") as HTMLButtonElement;
  expect(save.disabled).toBe(true);
  fireEvent.click(screen.getByLabelText(/^Add ?a\.b/));
  fireEvent.click(save);
  expect(last()).toContain('"folder":"out","commands":["a.b/list","a.b/add"]');
  expect(last()).not.toContain('"ai"');

  // the owner's model, with its limits
  fireEvent.click(screen.getByLabelText("Ask the owner's model"));
  fireEvent.change(screen.getByLabelText(/^Tokens a month/), { target: { value: "50 000" } });
  fireEvent.change(screen.getByLabelText(/^Tokens a day/), { target: { value: "2000" } });
  fireEvent.click(save);
  expect(last()).toContain('"ai":{"tokens":50000,"visitor":2000}');
});

test("who is no administrator sees the grant, and changes variables alone", () => {
  draw({ ...access, grants: false }, AccessPanel);
  expect(screen.queryByText("Save the grant")).toBeNull();
  expect(screen.queryByLabelText(/^Secret, kept/)).toBeNull();
  expect((screen.getByLabelText("Write in the folder") as HTMLInputElement).disabled).toBe(true);
  document.body.innerHTML = "";
  draw(Object.fromEntries(Object.keys(access).map((key) => [key, null])), AccessPanel);
  expect(screen.getByText(/^No project with scripts/)).toBeTruthy();
});

test("data that is empty is taken from another project, the one picked", () => {
  const projects = ["tools", "a", "b"].map((name) => ({ uri: `resource://w/${name}`, name }));
  const run = draw({ ...kept, projects, tables: [], blobs: [], answer: null }, DataPanel);
  fireEvent.change(screen.getByLabelText("Copy from"), { target: { value: "resource://w/b" } });
  fireEvent.click(screen.getByText("Copy the data"));
  expect(JSON.stringify(run.mock.calls.at(-1))).toContain('"from":"resource://w/b"');
});

test("with no project, one is made from here", () => {
  const run = draw({ ...model, project: "", projects: [], scripts: [], run: null, runs: [] });
  fireEvent.click(screen.getByText("New Scripts project…"));
  expect(JSON.stringify(run.mock.calls.at(-1))).toContain('"create"');
});

test("the data sources: an administrator connects one, its key unseen; others see the names", () => {
  const sources = [
    {
      name: "media",
      kind: "folder",
      connected: true,
      to: { kind: "folder", uri: "resource://m", writes: false },
    },
    { name: "shop", kind: "database", connected: false },
  ];
  const run = draw({ ...access, sources }, AccessPanel);
  const last = () => JSON.stringify(run.mock.calls.at(-1));
  const type = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  expect(screen.getByText("resource://m")).toBeTruthy();
  expect(screen.getByText("Not connected here")).toBeTruthy();
  fireEvent.click(screen.getByLabelText("Remove: shop"));
  expect(last()).toContain('"disconnect"');
  type("Name of the source", "weather");
  type("Address", "https://api.example.org");
  const key = () => screen.getByLabelText("Key, kept in the owner's vault") as HTMLInputElement;
  expect(key().type).toBe("password");
  type("Key, kept in the owner's vault", "k3y");
  fireEvent.click(screen.getByText("Connect"));
  expect(last()).toContain('"connect"');
  expect(last()).toContain('"key":"k3y"');
  expect(key().value).toBe("");
  // Postgres has its address in its connection string
  type("Kind", "database");
  type("Protocol", "postgres");
  expect(screen.queryByLabelText("Address")).toBeNull();
  document.body.innerHTML = "";
  draw({ ...access, sources, grants: false }, AccessPanel);
  expect(screen.queryByText("Connect")).toBeNull();
  expect(screen.getByText("media")).toBeTruthy();
});

test("each view asks for the project its member turned to elsewhere, and only then", () => {
  for (const Panel of [ScriptsPanel, DataPanel, AccessPanel]) {
    const still = draw({ ...model, current: SITE, seen: SITE }, Panel as typeof ScriptsPanel);
    expect(still.mock.calls).toEqual([]);
    document.body.innerHTML = "";
    const moved = draw({ ...model, current: "resource://w/b", seen: SITE }, Panel as never);
    expect(JSON.stringify(moved.mock.calls)).toContain('"follow":true');
    document.body.innerHTML = "";
  }
});
