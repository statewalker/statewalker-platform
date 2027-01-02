// @vitest-environment jsdom
// The page in jsdom, its engine this process's: what it draws, a choice that runs its queries again,
// a mistake in its place, and data that is never more than text.

import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { StatFile } from "@statewalker/system.files/api";
import { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { activate, start } from "../client/client.js";
import SqlPage from "../client/page.js";
import { OpenPage, SQL_PAGE } from "../src/api.js";
import { TEXTS } from "../src/texts.js";
import { COSTS, PAGE } from "./costs.js";

const asked: string[] = [];
/** Somebody stops the queries. */
const halt = vi.hoisted(() => ({ on: false }));
vi.mock("../../org.statewalker.sql-tables/client/engine.js", async (original) => {
  // its type by the package's name: by its path, a build writes that package's types into it
  const { EngineProblem } =
    await original<typeof import("@statewalker/fragment.sql-tables/page-engine")>();
  const { Database } = await import("@statewalker/fragment.sql-tables/engine");
  // a page's build names its files by itself, so they are read from their folder here
  const wasm = createRequire(import.meta.url).resolve(
    "@statewalker/fragment.sql-tables/duckdb.wasm",
  );
  const get = async (name: string) =>
    WebAssembly.compile(await readFile(wasm.replace("duckdb.wasm", `${name}.wasm`)));
  class PageEngine {
    #db: Awaited<ReturnType<typeof Database.open>> | undefined;
    async open(files: { name: string; bytes: Uint8Array }[]) {
      const extensions = {
        parquet: await get("parquet"),
        excel: await get("excel"),
        json: await get("json"),
      };
      const parts = {
        duckdb: await get("duckdb"),
        trampolines: await get("trampolines"),
        extensions,
      };
      this.#db = await Database.open(parts, files);
      return { tables: this.#db.tables, functions: [] };
    }
    async query(sql: string, rows: number, params: Record<string, string>) {
      asked.push(sql);
      if (halt.on) throw new EngineProblem("stopped", "");
      return this.#db?.query(sql, { rows, time: 10_000 }, params).catch((e) => {
        throw new EngineProblem(e.code, e.message);
      });
    }
    async stop() {}
    close() {}
  }
  return { EngineProblem, PageEngine };
});

const FILE = "resource://notes/costs.sql";
const DATA = "resource://notes/costs.csv";
const files: Record<string, Uint8Array> = {};
const put = (uri: string, text: string) => {
  files[uri] = new TextEncoder().encode(text);
};
const ran: [string, unknown][] = [];
const run = async (command: string, args: { uri: string }) => {
  if (command !== StatFile.id) return void ran.push([command, args]);
  const size = files[args.uri]?.length;
  return { uri: args.uri, exists: size !== undefined, kind: "file", size, mtime: 1 };
};

// no page is left with work of React's to do when the file's jsdom closes: Testing Library unmounts by
// itself only where `afterEach` is a global
afterEach(cleanup);
beforeEach(() => {
  document.body.innerHTML = "";
  asked.length = 0;
  halt.on = false;
  ran.length = 0;
  put(FILE, PAGE);
  put(DATA, COSTS);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  start({ content: { read: async (uri: string) => files[uri] }, run } as never);
});

let last = 0;
function draw() {
  const client = new ClientStub("test");
  const surfaceId = `page-${++last}`;
  const data = { labels: TEXTS, uri: FILE, sources: [{ uri: DATA, name: "costs.csv" }], rev: 1 };
  vi.spyOn(client, "model").mockImplementation(() => data as never);
  const props = { client, surfaceId, props: {}, node: {} } as unknown as ComponentProps;
  const shown = render(<SqlPage {...props} />);
  return (change: object) => {
    Object.assign(data, change);
    shown.rerender(<SqlPage {...props} />);
  };
}
const SOON = { timeout: 15_000 };
const done = () => waitFor(() => expect(screen.getByRole("status").textContent).toBe(""), SOON);

test("activate registers the page", () => {
  const component = vi.fn();
  activate({ component } as never);
  expect(component).toHaveBeenCalledWith(SQL_PAGE, expect.any(Function));
});

test("a page over the data of a script whose project is not built offers to build it", async () => {
  let built = false;
  const answered = (status: number, headers: [string, string][], text: string) =>
    new Response(`${JSON.stringify({ status, headers })}\n${text}`);
  const request = async () =>
    built
      ? answered(200, [["x-made", "1"]], COSTS)
      : answered(503, [["x-why", "not-built"]], "Not built");
  const builds = async (command: string, args: { uri: string }) => {
    if (command === "org.statewalker.build/build") built = true;
    return run(command, args);
  };
  const read = async (uri: string) => files[uri];
  start({ content: { read }, run: builds, request } as never);
  const project = "resource://house/tools";
  const made = { project, file: "costs.csv.ts" };
  draw()({ project, sources: [{ uri: `${project}/costs.csv.ts`, name: "costs.csv", made }] });
  await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/“tools” is not/));
  expect(screen.queryByRole("button", { name: "Try Again" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Build Project" }));
  await waitFor(() => expect(screen.getByText("The items")).toBeTruthy(), SOON);
  await done();
  expect(ran).toContainEqual(["org.statewalker.build/build", { project }]);
  // what fails later has nothing to do with the build
  halt.on = true;
  fireEvent.change(screen.getByLabelText("Room"), { target: { value: "Kitchen" } });
  await waitFor(() => expect(screen.getAllByRole("alert")[0]?.textContent).toMatch(/stopped/));
  expect(screen.queryByRole("button", { name: "Build Project" })).toBeNull();
  expect(screen.getByRole("button", { name: "Try Again" })).toBeTruthy();
});

test("a file that can't be read is named: the data, or the page itself (statewalker-platform#1160)", async () => {
  delete files[DATA];
  draw();
  await waitFor(
    () => expect(screen.getByRole("alert").textContent).toMatch(/“costs.csv” could not be read/),
    SOON,
  );
  cleanup();
  delete files[FILE];
  draw();
  await waitFor(() =>
    expect(screen.getByRole("alert").textContent).toMatch(/“costs.sql” could not be read/),
  );
});

test("a page, its choice, and a mistake at its line", async () => {
  const change = draw();
  await waitFor(() => expect(screen.getByText("The items")).toBeTruthy(), SOON);
  await done();
  expect(screen.getByRole("heading", { name: "Cabin" })).toBeTruthy();
  expect(screen.getByText("1,700.5")).toBeTruthy();
  expect(screen.getByText("By month")).toBeTruthy();
  expect(screen.getByRole("alert").textContent).toMatch(/^Line 15: .*amont/);
  const queries = asked.length;

  // the queries that use the choice run again, and no other
  fireEvent.change(screen.getByLabelText("Room"), { target: { value: "Kitchen" } });
  await waitFor(() => expect(screen.getByText("720.5")).toBeTruthy(), SOON);
  await done();
  expect(asked.slice(queries).every((sql) => sql.includes("$room"))).toBe(true);
  expect(asked.length).toBe(queries + 3);

  // the file is written again: the page follows, and the choice stays
  put(FILE, PAGE.replace("amont", "amount"));
  change({ rev: 2 });
  await waitFor(() => expect(screen.getByRole("table", { name: "Items" })).toBeTruthy(), SOON);
  await done();
  expect(within(screen.getByRole("table", { name: "Items" })).getAllByRole("row")).toHaveLength(3);
  expect((screen.getByLabelText("Room") as HTMLSelectElement).value).toBe("Kitchen");

  fireEvent.click(screen.getByRole("button", { name: "The items" }));
  expect(ran).toEqual([[OpenPage.id, { file: "resource://notes/items.sql" }]]);
});

test("what comes from data is text, and leads nowhere it may not", async () => {
  put(
    FILE,
    `select 'title' as component, '<img src=x onerror=alert(1)>' as contents;
     select 'link' as component;
     select 'Bad' as title, 'javascript:alert(1)' as link
     union all select 'Good', 'https://example.org/';
     select '<b>bold</b>' as cell;`,
  );
  draw();
  await waitFor(() => expect(screen.getByText("<b>bold</b>")).toBeTruthy(), SOON);
  expect(document.querySelector("img, b")).toBeNull();
  expect(screen.getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual([
    "https://example.org/",
  ]);
  expect(screen.queryByRole("button", { name: "Bad" })).toBeNull();
});

test("a page whose files can't be asked says why, and tries again", async () => {
  delete files[DATA];
  draw();
  await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy(), SOON);
  expect(screen.getByRole("alert").textContent).toContain("“costs.csv” could not be read.");
  put(DATA, COSTS);
  fireEvent.click(screen.getByRole("button", { name: "Try Again" }));
  await waitFor(() => expect(screen.getByText("Cabin")).toBeTruthy(), SOON);
});
