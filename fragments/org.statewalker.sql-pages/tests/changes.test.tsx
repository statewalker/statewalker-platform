// @vitest-environment jsdom
// A page whose files change while they are read or asked, over an engine that answers when it is told.

import { RunScript } from "@statewalker/fragment.scripts/api";
import { StatFile } from "@statewalker/system.files/api";
import { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import { start } from "../client/client.js";
import SqlPage from "../client/page.js";
import { TEXTS } from "../src/texts.js";

/** What waits until it is opened; nothing when undefined. */
interface Gate {
  /** The queries that wait: those that contain it, all of them without it. */
  of?: string;
  passed: Promise<void>;
  open(): void;
}
const gate = (): Gate => {
  let open = () => {};
  const passed = new Promise<void>((done) => {
    open = done;
  });
  return { passed, open };
};
const gates: { open?: Gate | undefined; query?: Gate | undefined; read?: Gate | undefined } = {};

vi.mock("../../org.statewalker.sql-tables/client/engine.js", () => {
  class EngineProblem extends Error {
    constructor(
      readonly code: string,
      message: string,
    ) {
      super(message);
    }
  }
  /** Answers a query with its text and that of the file it opened. */
  class PageEngine {
    #data = "";
    #closed = false;
    #ends: (() => void)[] = [];
    async open(files: { bytes: Uint8Array }[]) {
      this.#data = new TextDecoder().decode(files[0]?.bytes);
      await gates.open?.passed;
      return { tables: [], functions: [] };
    }
    async query(sql: string, _rows: number, values: object) {
      if (sql.includes("big")) throw new EngineProblem("memory", "Out of Memory");
      const waits = sql.includes(gates.query?.of ?? "");
      await Promise.race([
        waits && gates.query?.passed,
        new Promise<void>((done) => waits && gates.query && this.#ends.push(done)),
      ]);
      if (this.#closed) throw new EngineProblem("stopped", "");
      const [component, name = ""] = sql.split(" ");
      const of = (row: Record<string, unknown>) => ({
        columns: Object.keys(row).map((name) => ({ name, type: "text" })),
        rows: [Object.values(row)],
        more: false,
      });
      if (component === "input") return of({ component, name });
      if (component === "pages") return of({ component, name, rows: 30, size: 10 });
      if (component === "form") return of({ component, action: name });
      if (component === "field") return of({ name });
      const given = Object.keys(values).length ? ` ${JSON.stringify(values)}` : "";
      return of({ v: `${sql} of ${this.#data}${given}` });
    }
    async stop() {}
    close() {
      this.#closed = true;
      for (const end of this.#ends) end();
    }
  }
  return { EngineProblem, PageEngine };
});

const FILE = "resource://notes/p.sql";
const DATA = "resource://notes/d.csv";
const files: Record<string, { bytes: Uint8Array; mtime: number }> = {};
let times = 0;
const put = (uri: string, text: string) => {
  files[uri] = { bytes: new TextEncoder().encode(text), mtime: ++times };
};

beforeEach(() => {
  document.body.innerHTML = "";
  gates.open = gates.query = gates.read = undefined;
  runs.asked.length = 0;
  put(FILE, "select a");
  put(DATA, "v1");
  const read = async (uri: string) => {
    if (uri === FILE) await gates.read?.passed;
    return files[uri]?.bytes;
  };
  const run = async (command: string, args: { uri: string }) => {
    const file = files[args.uri];
    if (command === RunScript.id) return runs.asked.push(args) && runs.answer;
    if (command !== StatFile.id) return undefined;
    const { uri } = args;
    return { uri, exists: !!file, kind: "file", size: file?.bytes.length, mtime: file?.mtime };
  };
  start({ content: { read }, run } as never);
});

const runs: { asked: unknown[]; answer: object } = { asked: [], answer: {} };
let last = 0;
function draw(more: object = {}) {
  const client = new ClientStub("test");
  const sources = [{ uri: DATA, name: "d.csv" }];
  const data = { labels: TEXTS, uri: FILE, sources, rev: 1, ...more };
  vi.spyOn(client, "model").mockImplementation(() => data as never);
  const surfaceId = `changes-${++last}`;
  const props = { client, surfaceId, props: {}, node: {} } as unknown as ComponentProps;
  const shown = render(<SqlPage {...props} />);
  return () => {
    data.rev++;
    shown.rerender(<SqlPage {...props} />);
  };
}
/** Lets all that can go on do so. */
const settled = () => act(() => new Promise((done) => setTimeout(done, 50)));
const status = () => screen.getByRole("status").textContent;
const cells = () => [...document.querySelectorAll("td")].map((c) => c.textContent);

test("a file changed while a query runs: it is asked again, with no error between", async () => {
  gates.query = gate();
  const change = draw();
  await settled();
  expect(status()).toBe(TEXTS["view.running"]);
  gates.open = gate();
  put(DATA, "v2");
  change();
  await settled();
  expect(status()).toBe(TEXTS["view.reading"]);
  expect(screen.queryByRole("alert")).toBeNull();
  gates.open.open();
  gates.query.open();
  await settled();
  expect(cells()).toEqual(["select a of v2"]);
  expect(status()).toBe("");
});

test("a change overtaken by another while the engine opens is shown all the same", async () => {
  const change = draw();
  await settled();
  expect(cells()).toEqual(["select a of v1"]);
  gates.open = gate();
  put(DATA, "v2");
  change();
  await settled();
  gates.read = gate();
  change();
  await settled();
  gates.open.open();
  await settled();
  gates.read.open();
  await settled();
  expect(cells()).toEqual(["select a of v2"]);
  expect(status()).toBe("");
});

test("a change that is none leaves the page, and nothing is awaited", async () => {
  const change = draw();
  await settled();
  change();
  await settled();
  expect(cells()).toEqual(["select a of v1"]);
  expect(status()).toBe("");
});

test("a query that needs too much memory says so in its place", async () => {
  put(FILE, "select a; select big; select c");
  draw();
  await settled();
  expect(cells()).toEqual(["select a of v1", "select c of v1"]);
  expect(screen.getByRole("alert").textContent).toContain(TEXTS["view.memory"]);
});

test("a small number keeps what it says", async () => {
  const { Blocks } = await import("../client/blocks.js");
  const numbers = [{ value: 0.004 }, { value: 0.0149 }, { value: 1700.456 }, { value: 0 }];
  const blocks = [{ type: "number" as const, line: 1, numbers }];
  const props = { uri: FILE, blocks, say: () => "", choose() {}, writes: true };
  render(<Blocks {...(props as unknown as Parameters<typeof Blocks>[0])} />);
  for (const text of ["0.004", "0.0149", "1,700.46", "0"])
    expect(screen.getByText(text)).toBeTruthy();
});

test("a search is asked once it rests; its field keeps what is typed, and the pages start again", async () => {
  put(FILE, "input q; pages page; rows $q $page");
  draw();
  await settled();
  fireEvent.click(screen.getByRole("button", { name: TEXTS["view.next"] }));
  await settled();
  expect(screen.getByText("Page 2 of 3")).toBeTruthy();
  const field = screen.getByLabelText("q") as HTMLInputElement;
  for (const value of ["n", "na", "nai"]) fireEvent.change(field, { target: { value } });
  expect(cells().join()).not.toContain("nai");
  await act(() => new Promise((done) => setTimeout(done, 400)));
  expect(cells()).toEqual(['rows $q $page of v1 {"q":"nai","page":1}']);
  expect(screen.getByText("Page 1 of 3")).toBeTruthy();
  expect(screen.getByLabelText("q")).toBe(field);
  expect(field.value).toBe("nai");
});

test("a form gives its action what is entered; an error keeps it, and a success does not", async () => {
  put(FILE, "select b; form add.action.ts; field item; select a");
  const change = draw({ project: "resource://notes", writes: true });
  await settled();
  const item = () => screen.getByLabelText("item") as HTMLInputElement;
  fireEvent.change(item(), { target: { value: "Nails" } });
  runs.answer = { state: "failed", error: { message: "No such room" } };
  fireEvent.click(screen.getByRole("button", { name: TEXTS["view.send"] }));
  await settled();
  expect(runs.asked).toEqual([
    { project: "resource://notes", file: "add.action.ts", input: { item: "Nails" } },
  ]);
  expect(screen.getByRole("alert").textContent).toBe("No such room");
  expect(item().value).toBe("Nails");
  runs.answer = { state: "ok", answer: '"Kept Nails"' };
  fireEvent.click(screen.getByRole("button", { name: TEXTS["view.send"] }));
  await settled();
  expect(item().value).toBe("");
  // the data that it changed come while what it said stays
  put(DATA, "v2");
  gates.query = { ...gate(), of: "form" };
  change();
  await settled();
  // what is typed meanwhile, too
  fireEvent.change(item(), { target: { value: "Glue" } });
  gates.query.open();
  await settled();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByText("Kept Nails")).toBeTruthy();
  expect(item().value).toBe("Glue");
  expect(cells()).toEqual(["select b of v2", "select a of v2"]);
});

test("who may not write in the project can't send a form", async () => {
  put(FILE, "form add.action.ts; field item");
  draw({ project: "resource://notes", writes: false });
  await settled();
  expect(screen.getByText(TEXTS["view.reader"])).toBeTruthy();
  expect(
    screen.getByRole("button", { name: TEXTS["view.send"] }).closest("fieldset")?.disabled,
  ).toBe(true);
});
