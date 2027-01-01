// @vitest-environment jsdom
// The view's panel in jsdom, its engine this process's: the file's tables, the first query run by
// itself, an error of SQL, corrected cells, and what the editor completes.

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { CompletionContext, type CompletionSource } from "@codemirror/autocomplete";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { openPicker, type PickerItem, unsavedEdits } from "@statewalker/core.shell.browser";
import { FindFiles, StatFile } from "@statewalker/system.files/api";
import { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { chartOf } from "../client/chart.js";
import { activate, start } from "../client/client.js";
import { completes } from "../client/completion.js";
import SqlPanel from "../client/panel.js";
import { ChangeDatabase, MakeDatabase, OpenSql, SQL_PANEL } from "../src/api.js";
import { TEXTS } from "../src/texts.js";

const CITIES =
  "city,country,amount\nBergen,Norway,10.5\nOslo,Norway,20\nParis,France,\nBergen,Norway,4.5\n";

const opened: object[] = [];
vi.mock("../client/engine.js", async (original) => {
  const { EngineProblem } = await original<typeof import("../client/engine.js")>();
  const { Database } = await import("../src/engine/database.js");
  // a page's build names its files by itself, so they are read from their folder here
  const get = async (name: string) =>
    WebAssembly.compile(
      await readFile(join(import.meta.dirname, "../src/generated", `${name}.wasm`)),
    );
  const parts = async () => ({
    duckdb: await get("duckdb"),
    trampolines: await get("trampolines"),
    extensions: {
      parquet: await get("parquet"),
      excel: await get("excel"),
      json: await get("json"),
    },
  });
  class PageEngine {
    #db: Awaited<ReturnType<typeof Database.open>> | undefined;
    async open(files: { name: string; bytes: Uint8Array }[]) {
      opened.push(files);
      this.#db = await Database.open(await parts(), files);
      return { tables: this.#db.tables, functions: ["sum"] };
    }
    async query(sql: string, rows: number) {
      return this.#db?.query(sql, { rows, time: 10_000 }).catch((e) => {
        throw new EngineProblem(e.code, e.message);
      });
    }
    async save(sql: string, format: "csv") {
      return this.#db?.save(sql, format, { time: 10_000, size: 1e8 });
    }
    stop() {}
    close() {}
  }
  return { EngineProblem, PageEngine };
});
vi.mock("@statewalker/core.shell.browser", async (original) => ({
  ...(await original<object>()),
  openPicker: vi.fn(),
}));
const files: Record<string, Uint8Array> = {};
const content = {
  read: vi.fn(async (uri: string) => files[uri]),
  write: vi.fn(async (uri: string, bytes: Uint8Array) => {
    files[uri] = bytes;
  }),
};
const asked: [string, unknown][] = [];
const run = async (command: string, args: { uri: string }) => {
  if (command === StatFile.id) {
    const size = files[args.uri]?.length;
    return size === undefined
      ? { uri: args.uri, exists: false }
      : { uri: args.uri, exists: true, kind: "file", size, mtime: 1 };
  }
  asked.push([command, args]);
  if (command === FindFiles.id)
    return { projects: [{ uri: "resource://notes", name: "notes", paths: ["cabin.xlsx"] }] };
  return command === MakeDatabase.id ? { uri: DB, tables: [] } : {};
};

// no panel is left with work of React's to do when the file's jsdom closes ("window is not
// defined"): Testing Library unmounts by itself only where `afterEach` is a global
afterEach(cleanup);
beforeEach(async () => {
  document.body.innerHTML = "";
  opened.length = 0;
  asked.length = 0;
  files["resource://notes/cities.csv"] = new TextEncoder().encode(CITIES);
  files["resource://notes/cabin.xlsx"] = new Uint8Array(
    await readFile(join(import.meta.dirname, "data/cabin.xlsx")),
  );
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  // the rows in sight are those of a box with a height
  vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(400);
  vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(600);
  // jsdom measures no text, which the editor asks for
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  start({ content, run } as never);
});

let last = 0;
function draw(model: { uri: string } & Record<string, unknown>) {
  const client = new ClientStub("test");
  const surfaceId = `sql-${++last}`;
  const data = {
    labels: TEXTS,
    sources: [{ uri: model.uri, name: model.uri.split("/").at(-1) }],
    rev: 1,
    ...model,
  };
  vi.spyOn(client, "model").mockImplementation(() => data as never);
  const props = { client, surfaceId, props: {}, node: {} } as unknown as ComponentProps;
  const shown = render(<SqlPanel {...props} />);
  /** The view's data as they change. */
  return (change: object) => {
    Object.assign(data, change);
    shown.rerender(<SqlPanel {...props} />);
  };
}
const editor = () => EditorView.findFromDOM(document.body) as EditorView;
const write = (text: string) => {
  const view = editor();
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
};

test("activate registers the panel", () => {
  const component = vi.fn();
  activate({ component } as never);
  expect(component).toHaveBeenCalledWith(SQL_PANEL, expect.any(Function));
});

test("a file's table, its first rows, and a query with a mistake", async () => {
  draw({ uri: "resource://notes/cities.csv" });
  await waitFor(() => expect(screen.getByRole("table")).toBeTruthy(), { timeout: 10_000 });
  expect(editor().state.doc.toString()).toBe("select * from cities limit 100");
  expect(screen.getByRole("status").textContent).toMatch(/^Rows: 4 · \d+ ms$/);
  expect(await screen.findByText("Paris")).toBeTruthy();
  expect(screen.getByText("country", { selector: "li span" })).toBeTruthy();
  write("select towns from cities;");
  fireEvent.click(screen.getByRole("button", { name: "Run" }));
  await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/"towns" not found/));
  expect(screen.queryByRole("table")).toBeNull();
  write("select max(amount) as most from cities");
  fireEvent.click(screen.getByRole("button", { name: "Run" }));
  await waitFor(() => expect(screen.getByRole("cell").textContent).toBe("20"));
});

test("the cells of a tab, corrected, are read again", async () => {
  draw({ uri: "resource://notes/cabin.xlsx" });
  const cells = await waitFor(() => screen.getByLabelText("Cells") as HTMLInputElement, {
    timeout: 10_000,
  });
  expect(cells.value).toBe("A3:B8");
  fireEvent.change(cells, { target: { value: "A3:B5" } });
  fireEvent.submit(cells.form as HTMLFormElement);
  await waitFor(() => expect(opened.at(-1)).toMatchObject([{ ranges: { Budget: "A3:B5" } }]));
  await waitFor(() => expect(screen.getByText("2", { selector: "button span" })).toBeTruthy(), {
    timeout: 10_000,
  });
});

test("a file that can't be read says so, and is tried again", async () => {
  draw({ uri: "resource://notes/none.csv" });
  await waitFor(() =>
    expect(screen.getByRole("alert").textContent).toContain(TEXTS["view.unread"]),
  );
  files["resource://notes/none.csv"] = new TextEncoder().encode("a\n1\n");
  fireEvent.click(screen.getByRole("button", { name: "Try Again" }));
  await waitFor(() => expect(screen.getByRole("table")).toBeTruthy(), { timeout: 10_000 });
});

const DB = "resource://notes/shop.database.json";
const wanted = (file: string, ...names: string[]) => ({
  uri: `resource://notes/${file}`,
  name: file,
  tables: names.map((name) => ({ name })),
});

test("the tables of a database are renamed, taken out and corrected in its file", async () => {
  const sources = [wanted("cities.csv", "towns"), wanted("gone.csv", "lost")];
  draw({ uri: DB, database: DB, sources });
  await waitFor(() => expect(screen.getByRole("table")).toBeTruthy(), { timeout: 10_000 });
  // the first that can be read; the other says what is wrong
  expect(editor().state.doc.toString()).toBe("select * from towns limit 100");
  fireEvent.click(screen.getByRole("button", { name: /^lost/ }));
  expect(screen.getByText(/gone\.csv/, { selector: "p:not([title])" })).toBeTruthy();
  const menu = async (item: string) => {
    fireEvent.keyDown(screen.getByRole("button", { name: "More for towns" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: item }));
  };
  await menu("Rename");
  const name = (await screen.findByLabelText("Name")) as HTMLInputElement;
  fireEvent.change(name, { target: { value: "cities" } });
  fireEvent.submit(name.form as HTMLFormElement);
  await waitFor(() =>
    expect(asked.at(-1)).toEqual([
      ChangeDatabase.id,
      { database: DB, rename: { towns: "cities" } },
    ]),
  );
  await menu("Remove from the Database");
  await waitFor(() =>
    expect(asked.at(-1)).toEqual([ChangeDatabase.id, { database: DB, remove: ["towns"] }]),
  );
});

test("a file added to another makes a database, which goes on with the question and is told", async () => {
  draw({ uri: "resource://notes/cities.csv" });
  await waitFor(() => expect(screen.getByRole("table")).toBeTruthy(), { timeout: 10_000 });
  write("select count(*) from cities");
  fireEvent.click(screen.getByRole("button", { name: "Add a File…" }));
  const items = await vi.mocked(openPicker).mock.lastCall?.[0].items();
  const item = (items as PickerItem[]).find((i) => i.label === "cabin.xlsx");
  (item?.choose as () => void)();
  await waitFor(() => expect(asked.at(-1)).toEqual([OpenSql.id, { file: DB }]));
  expect(asked.at(-2)).toEqual([
    MakeDatabase.id,
    { files: ["resource://notes/cities.csv", "resource://notes/cabin.xlsx"] },
  ]);
  cleanup();
  draw({ uri: DB, database: DB, sources: [wanted("cities.csv", "cities")] });
  await waitFor(() => expect(screen.getByText(/^shop.* is a new file/)).toBeTruthy(), {
    timeout: 10_000,
  });
  expect(editor().state.doc.toString()).toBe("select count(*) from cities");
  fireEvent.click(screen.getByRole("button", { name: "Got It" }));
  expect(screen.queryByText(/is a new file/)).toBeNull();
});

test("a query's file is written when saved, and a change elsewhere asks whose stays", async () => {
  const query = "resource://notes/top.sql";
  const encoded = (text: string) => new TextEncoder().encode(text);
  files[query] = encoded("select city from cities");
  const change = draw({
    uri: query,
    query,
    sources: [{ ...wanted("cities.csv"), tables: undefined }],
  });
  await waitFor(() => expect(screen.getByRole("table")).toBeTruthy(), { timeout: 10_000 });
  expect(editor().state.doc.toString()).toBe("select city from cities");
  const save = () => screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
  expect(save().disabled).toBe(true);
  write("select max(amount) from cities");
  await waitFor(() => expect(save().disabled).toBe(false));
  fireEvent.click(save());
  await waitFor(() => expect(save().disabled).toBe(true));
  expect(new TextDecoder().decode(files[query])).toBe("select max(amount) from cities");
  // changed elsewhere: taken, unless something is written here
  files[query] = encoded("select 1");
  change({ rev: 2 });
  await waitFor(() => expect(editor().state.doc.toString()).toBe("select 1"));
  write("select 2");
  files[query] = encoded("select 3");
  change({ rev: 3 });
  fireEvent.click(await screen.findByRole("button", { name: "Take Theirs" }));
  await waitFor(() => expect(editor().state.doc.toString()).toBe("select 3"));
  // the data file was read once
  expect(opened.length).toBe(1);
});

test("a save over a change not heard of yet asks first; the file keeps its line endings", async () => {
  const query = "resource://notes/win.sql";
  const held = () => new TextDecoder().decode(files[query]);
  const hold = (text: string) => {
    files[query] = new TextEncoder().encode(text);
  };
  hold("select city\r\nfrom cities\r\n");
  draw({ uri: query, query, sources: [{ ...wanted("cities.csv"), tables: undefined }] });
  await waitFor(() => expect(screen.getByRole("table")).toBeTruthy(), { timeout: 10_000 });
  const save = () => screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
  expect(save().disabled).toBe(true);
  write("select 1\nas one");
  await waitFor(() => expect(save().disabled).toBe(false));
  hold("select 2\r\n");
  fireEvent.click(save());
  await screen.findByRole("button", { name: "Keep Mine" });
  // what works on the file is told that it does not hold the text
  expect(await unsavedEdits.save(query)).toBe(false);
  expect(held()).toBe("select 2\r\n");
  fireEvent.click(screen.getByRole("button", { name: "Keep Mine" }));
  await waitFor(() => expect(held()).toBe("select 1\r\nas one"));
  await waitFor(() => expect(save().disabled).toBe(true));
});

test("a file changed and changed back while it is read leaves the tables ready", async () => {
  const uri = "resource://notes/cities.csv";
  const change = draw({ uri });
  await waitFor(() => expect(screen.getByRole("table")).toBeTruthy(), { timeout: 10_000 });
  const before = files[uri] as Uint8Array;
  content.read.mockImplementationOnce(async (at: string) => {
    const bytes = files[at];
    await new Promise((next) => setTimeout(next, 300));
    return bytes;
  });
  files[uri] = new TextEncoder().encode("city\nRome\n");
  change({ rev: 2 });
  await screen.findByText(TEXTS["view.reading"]);
  files[uri] = before;
  change({ rev: 3 });
  await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/^Rows: 4/));
  await new Promise((next) => setTimeout(next, 400));
  fireEvent.click(screen.getByRole("button", { name: "Run" }));
  await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/^Rows: 4/));
});

test("an answer is saved beside its file, and shown as a chart", async () => {
  draw({ uri: "resource://notes/cities.csv" });
  await waitFor(() => expect(screen.getByRole("table")).toBeTruthy(), { timeout: 10_000 });
  write("select city, amount from cities where amount > 5 order by all");
  fireEvent.click(screen.getByRole("button", { name: "Save As…" }));
  const name = screen.getByLabelText("File Name") as HTMLInputElement;
  expect(name.value).toBe("cities answer.csv");
  fireEvent.change(name, { target: { value: "cities" } });
  fireEvent.submit(name.form as HTMLFormElement);
  await screen.findByText("There is a file cities.csv already.");
  fireEvent.change(name, { target: { value: "large" } });
  fireEvent.submit(name.form as HTMLFormElement);
  await screen.findByRole("button", { name: "large.csv" });
  expect(new TextDecoder().decode(files["resource://notes/large.csv"])).toBe(
    "city,amount\nBergen,10.5\nOslo,20.0\n",
  );
  fireEvent.click(screen.getByRole("button", { name: "Chart" }));
  expect(await screen.findByRole("figure")).toBeTruthy();
});

test("a chart is along the first column", () => {
  const column = (name: string, type: string) => ({ name, type });
  const of = (columns: ReturnType<typeof column>[], ...rows: unknown[][]) => {
    const { rows: _, ...spec } = chartOf({ columns, rows, more: false, took: 1 }, "auto");
    return spec;
  };
  const [month, a, b, room] = [
    column("month", "date"),
    column("a", "number"),
    column("b", "number"),
    column("room", "text"),
  ] as const;
  expect(of([month, a, b])).toEqual({ x: "month", y: ["a", "b"] });
  expect(of([month, room, a], ["2026-01-01", "hall", 1])).toEqual({
    x: "month",
    y: ["a"],
    by: "room",
  });
});

test("the editor completes tables, columns and functions, quoted where they need it", async () => {
  const { sql, PostgreSQL } = await import("@codemirror/lang-sql");
  const column = (name: string) => ({ name, type: "VARCHAR" });
  const tables = [
    { name: "Budget 2026", columns: [column("Item"), column("Left over")], rows: 1 },
    { name: "Payments", columns: [column("Paid")], rows: 1 },
  ];
  const offered = async (doc: string) => {
    const state = EditorState.create({
      doc,
      extensions: [sql({ dialect: PostgreSQL }), completes(tables, ["sum"])],
    });
    const sources = state.languageDataAt<CompletionSource>("autocomplete", doc.length);
    const context = new CompletionContext(state, doc.length, false);
    const results = await Promise.all(sources.map((source) => source(context)));
    return results.flatMap((r) => r?.options.map((o) => o.apply ?? o.label) ?? []);
  };
  expect(await offered("select It")).toEqual(
    expect.arrayContaining(["Item", '"Left over"', "Paid", "sum"]),
  );
  expect(await offered("select * from Pay")).toEqual(expect.arrayContaining(["Payments"]));
  const own = await offered('select "Budget 2026".I');
  expect(own).toContain("Item");
  expect(own).not.toContain("Paid");
});
