// @vitest-environment jsdom
// The grid in jsdom: what a cell shows for a value, for what is missing and for what was not read; a
// column added, changed, moved and removed; a trial; and a value opened in its document.

import { openFile } from "@statewalker/core.shell.browser";
import { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cellOf, linesOf, nameFrom, newColumns } from "../client/cells.js";
import { activate, start } from "../client/client.js";
import GridPanel from "../client/panel.js";
import {
  ChangeColumn,
  type Field,
  GRID_PANEL,
  Grid,
  type GridFile,
  Locate,
  Try,
} from "../src/api.js";
import fragment from "../src/index.js";

vi.mock("@statewalker/core.shell.browser", async (original) => ({
  ...(await original<object>()),
  openFile: vi.fn(),
}));

const D = "resource://notes/bills.extraction.json";
const FIELDS: Field[] = [
  { name: "supplier", type: "text", description: "Who sent it" },
  { name: "total", type: "decimal", unit: "EUR" },
  { name: "paid", type: "boolean" },
  { name: "tags", type: "text", list: true },
];
const file = (name: string, more: Partial<GridFile> = {}): GridFile => ({
  uri: `resource://notes/in/${name}`,
  path: `notes/in/${name}`,
  state: "done",
  rows: [],
  evidence: [],
  problems: [],
  open: {},
  ...more,
});
const A = file("a.md", {
  state: "partly",
  rows: [{ supplier: "Acme", total: null, paid: null, tags: ["x", "y"] }],
  evidence: [
    { row: 0, field: "supplier", quote: "supplier: Acme" },
    { row: 0, field: "tags", quote: "a tag x" },
    { row: 0, field: "tags", quote: "a tag y" },
  ],
  problems: [{ row: 0, field: "total", message: "is no number: many" }],
});
const B = file("b.md", {
  state: "not opened",
  rows: [{ supplier: "Bolt", total: "20.00", paid: false, tags: [] }],
  open: { tags: "not opened" },
});
const C = file("c.md", { state: "waiting", open: { supplier: "waiting" } });

let tables = { bills: { fields: FIELDS } };
let files: GridFile[];
let write: boolean;
const asked: [string, unknown][] = [];
const answers: Record<string, (args: never) => unknown> = {};
const run = async (command: string, args: unknown) => {
  asked.push([command, args]);
  if (answers[command]) return answers[command](args as never);
  if (command !== Grid.id) return {};
  const from = (args as { from: number }).from;
  return {
    tables,
    table: "bills",
    files: files.slice(from, from + 2),
    count: files.length,
    chosen: ["notes/in"],
    write,
    unreachable: [],
  };
};

afterEach(cleanup);
beforeEach(() => {
  asked.length = 0;
  for (const key of Object.keys(answers)) delete answers[key];
  tables = { bills: { fields: FIELDS } };
  files = [A, B, C];
  write = true;
  vi.mocked(openFile).mockClear();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(400);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(400);
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(600);
  start({ run } as never);
});

let last = 0;
function draw(model: object = {}) {
  const client = new ClientStub("test");
  const data = { uri: D, usable: true, rev: 1, files: "Files · read: 1", cost: "1 000", ...model };
  vi.spyOn(client, "model").mockImplementation(() => data as never);
  const act = vi.spyOn(client, "run").mockResolvedValue(undefined as never);
  const props = {
    client,
    surfaceId: `definition-${++last}`,
    props: {},
    node: {},
  } as unknown as ComponentProps;
  const shown = render(<GridPanel {...props} />);
  const again = (change: object) => {
    Object.assign(data, change);
    shown.rerender(<GridPanel {...props} />);
  };
  return { act, again };
}
const rows = async (count: number) => {
  await waitFor(() => expect(screen.getAllByRole("row")).toHaveLength(count));
  return screen.getAllByRole("row").slice(1);
};
const cells = (row: HTMLElement | undefined) =>
  within(row as HTMLElement)
    .getAllByRole("cell")
    .map((c) => c.textContent);
const commands = () => asked.filter(([c]) => c !== Grid.id);

test("the fragment declares its panel, and registers it", () => {
  expect(fragment.client?.components).toEqual([GRID_PANEL]);
  const component = vi.fn();
  activate({ component } as never);
  expect(component).toHaveBeenCalledWith(GRID_PANEL, expect.any(Function));
});

test("what is not said, not usable, not opened and not read look different", async () => {
  draw();
  const [a, b, c] = await rows(4);
  expect(cells(a)).toEqual([
    "a.mdWith problems",
    "Acme",
    "is no number: many",
    "—Not said",
    "x; y",
  ]);
  expect(cells(b)).toEqual(["b.md", "Bolt", "20.00", "no", "Not opened"]);
  expect(cells(c)).toEqual(["c.mdNot read yet", "Not read yet", "", "", ""]);
  // the files come in parts
  expect(asked.map(([, args]) => (args as { from: number }).from)).toEqual([0, 2]);
});

test("a value opens its document at its words, a list each of its values", async () => {
  const place = { section: "p1", found: { pattern: "y", near: "a tag y" } };
  answers[Locate.id] = ({ quote }: { quote: string }) => (quote === "a tag y" ? { place } : {});
  draw();
  const [a] = await rows(4);
  fireEvent.click(within(a as HTMLElement).getByRole("button", { name: "y" }));
  await waitFor(() => expect(openFile).toHaveBeenCalledWith(A.uri, { ownTab: true, place }));
  expect(commands()).toEqual([[Locate.id, { uri: A.uri, quote: "a tag y" }]]);
  // the words are there no more: the document opens, and it is said
  fireEvent.click(within(a as HTMLElement).getByRole("button", { name: "Acme" }));
  await waitFor(() => expect(openFile).toHaveBeenCalledWith(A.uri, { ownTab: true }));
  expect(screen.getByRole("alert").textContent).toContain("not in a.md any more");
});

const menu = async (name: string, item: string) => {
  fireEvent.keyDown(screen.getByRole("button", { name: `Column ${name}` }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: item }));
};

test("a column is moved, removed and reworded by its menu", async () => {
  draw();
  await rows(4);
  await menu("total", "Move Left");
  await menu("total", "Move Right");
  await menu("total", "Remove…");
  const base = { definition: D, table: "bills" };
  await waitFor(() =>
    expect(commands()).toEqual([
      [ChangeColumn.id, { ...base, column: "total", at: 0 }],
      [ChangeColumn.id, { ...base, column: "total", at: 2 }],
      [ChangeColumn.id, { ...base, column: "total" }],
    ]),
  );
  asked.length = 0;
  await menu("supplier", "Change…");
  const dialog = await screen.findByRole("dialog");
  const prompt = within(dialog).getByLabelText("What to find");
  expect((prompt as HTMLTextAreaElement).value).toBe("Who sent it");
  fireEvent.change(prompt, { target: { value: "The company that sent it" } });
  answers[ChangeColumn.id] = () => {
    throw new Error("The column can't be so: no");
  };
  fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
  // what is refused stays in the form
  expect((await within(dialog).findByRole("alert")).textContent).toContain("can't be so");
  delete answers[ChangeColumn.id];
  fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(commands().at(-1)).toEqual([
    ChangeColumn.id,
    {
      ...base,
      column: "supplier",
      put: { name: "supplier", type: "text", description: "The company that sent it" },
    },
  ]);
});

test("a trial shows its files in place of the others, until it is closed or a column changes", async () => {
  const { act, again } = draw();
  await rows(4);
  answers[Try.id] = () => ({
    files: [
      {
        uri: "resource://notes/in/new%20one.md",
        tables: { bills: [{ supplier: "Trial", total: null, paid: true, tags: null }] },
        evidence: [{ table: "bills", row: 0, field: "supplier", quote: "Trial" }],
        problems: [{ kind: "wrong", table: "bills", row: 0, field: "total", message: "no" }],
      },
    ],
    tokens: 1234,
  });
  fireEvent.click(screen.getByRole("button", { name: "Try on Three Files" }));
  const [tried] = await rows(2);
  expect(cells(tried)).toEqual(["new one.mdWith problems", "Trial", "no", "yes", "—Not said"]);
  expect(screen.getByText(/A trial on 1 files/).textContent).toContain("1,234");
  fireEvent.click(screen.getByRole("button", { name: "Close the Trial" }));
  await rows(4);
  // somebody else changes the columns while a trial is shown
  fireEvent.click(screen.getByRole("button", { name: "Try on Three Files" }));
  await rows(2);
  tables = { bills: { fields: FIELDS.slice(0, 2) } };
  again({ rev: 2 });
  await rows(4);
  fireEvent.click(screen.getByRole("button", { name: "Fill…" }));
  expect(act).toHaveBeenCalled();
});

test("a trial that ends after a column changed is not shown", async () => {
  draw();
  await rows(4);
  let end: (answer: object) => void = () => {};
  answers[Try.id] = () => new Promise((resolve) => (end = resolve));
  fireEvent.click(screen.getByRole("button", { name: "Try on Three Files" }));
  await menu("total", "Move Left");
  await waitFor(() => expect(commands().at(-1)?.[0]).toBe(ChangeColumn.id));
  end({ files: [], tokens: 1 });
  await screen.findByRole("button", { name: "Try on Three Files" });
  expect(screen.queryByText(/A trial on/)).toBeNull();
});

test("rows that can't be read are not asked for again and again", async () => {
  let fails = true;
  answers[Grid.id] = async ({ from }: { from: number }) => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    if (from && fails) throw new Error("the connection is lost");
    return {
      tables,
      table: "bills",
      files: files.slice(from, from + 2),
      count: files.length,
      chosen: [],
      write,
      unreachable: [],
    };
  };
  draw();
  expect((await screen.findByRole("alert")).textContent).toContain("the connection is lost");
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(asked).toHaveLength(2);
  fails = false;
  fireEvent.click(screen.getByRole("button", { name: "Read the Rows Again" }));
  await rows(4);
  expect(screen.queryByRole("alert")).toBeNull();
});

test("that no model answers is said, with the button that leads to one", async () => {
  const { act, again } = draw({ missing: { why: "None is chosen.", choose: "Choose a model" } });
  expect(await screen.findByText("None is chosen.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Choose a model" }));
  expect(act.mock.calls.at(-1)?.[1]).toMatchObject({ name: "choose" });
  again({ missing: { why: "An owner chooses it.", choose: "" } });
  expect(screen.queryByRole("button", { name: "Choose a model" })).toBeNull();
});

test("who only reads gets the rows, and nothing to change", async () => {
  write = false;
  draw();
  await rows(4);
  expect(screen.queryByRole("button", { name: /Column|Fill|Try/ })).toBeNull();
  expect(screen.getByText("total")).toBeTruthy();
});

test("the name of a column, what is proposed, and the cells of several rows", () => {
  expect(nameFrom("Contract value (EUR)")).toBe("contract_value_eur");
  expect(nameFrom("Größe")).toBe("grosse");
  expect(nameFrom("BillNo")).toBe("BillNo");
  expect(nameFrom("2nd name")).toBe("nd_name");
  expect(nameFrom("Сумма")).toBe("");
  const text = (name: string): Field => ({ name, type: "text" });
  const proposed = {
    a: { fields: [text("Supplier"), text("city")] },
    b: { each: "a line", fields: [text("item")] },
  };
  expect(newColumns(proposed, tables, "bills").map((f) => f.name)).toEqual(["city"]);
  const two = file("d.md", {
    rows: [{ supplier: "one" }, { supplier: null }],
    evidence: [{ row: 0, field: "supplier", quote: "one" }],
    problems: [{ row: 1, field: "supplier", message: "why" }],
  });
  const lines = linesOf([two]);
  expect(lines.map((l) => cellOf(l, FIELDS[0] as Field))).toEqual([
    { is: "value", values: [{ value: "one", quote: "one" }] },
    { is: "problem", why: "why" },
  ]);
});
