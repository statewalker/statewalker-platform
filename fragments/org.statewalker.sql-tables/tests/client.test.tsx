// @vitest-environment jsdom
// The view's panel in jsdom, its engine this process's: the file's tables, the first query run by
// itself, an error of SQL, corrected cells, and what the editor completes.

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { CompletionContext, type CompletionSource } from "@codemirror/autocomplete";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import { activate, start } from "../client/client.js";
import { completes } from "../client/completion.js";
import SqlPanel from "../client/panel.js";
import { SQL_PANEL } from "../src/api.js";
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
    async open(file: { name: string; bytes: Uint8Array }) {
      opened.push(file);
      this.#db = await Database.open(await parts(), [file]);
      return { tables: this.#db.tables, functions: ["sum"] };
    }
    async query(sql: string, rows: number) {
      return this.#db?.query(sql, { rows, time: 10_000 }).catch((e) => {
        throw new EngineProblem(e.code, e.message);
      });
    }
    stop() {}
    close() {}
  }
  return { EngineProblem, PageEngine };
});
const files: Record<string, Uint8Array> = {};
const content = { read: vi.fn(async (uri: string) => files[uri]) };

beforeEach(async () => {
  document.body.innerHTML = "";
  opened.length = 0;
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
  start({ content } as never);
});

let last = 0;
function draw(model: object) {
  const client = new ClientStub("test");
  const surfaceId = `sql-${++last}`;
  vi.spyOn(client, "model").mockReturnValue({
    labels: TEXTS,
    size: 10,
    rev: "1",
    ...model,
  } as never);
  const props = { client, surfaceId, props: {}, node: {} } as unknown as ComponentProps;
  render(<SqlPanel {...props} />);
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
  await waitFor(() => expect(opened.at(-1)).toMatchObject({ ranges: { Budget: "A3:B5" } }));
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
