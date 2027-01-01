// @vitest-environment jsdom
// A page whose files change while they are read or asked, over an engine that answers when it is told.

import { StatFile } from "@statewalker/system.files/api";
import { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { start } from "../client/client.js";
import SqlPage from "../client/page.js";
import { TEXTS } from "../src/texts.js";

/** What waits until it is opened; nothing when undefined. */
interface Gate {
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
    async query(sql: string) {
      if (sql.includes("big")) throw new EngineProblem("memory", "Out of Memory");
      await Promise.race([
        gates.query?.passed,
        new Promise<void>((done) => gates.query && this.#ends.push(done)),
      ]);
      if (this.#closed) throw new EngineProblem("stopped", "");
      const rows = [[`${sql} of ${this.#data}`]];
      return { columns: [{ name: "v", type: "text" }], rows, more: false };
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

// no page is left with work of React's to do when the file's jsdom closes: Testing Library unmounts by
// itself only where `afterEach` is a global
afterEach(cleanup);
beforeEach(() => {
  document.body.innerHTML = "";
  gates.open = gates.query = gates.read = undefined;
  put(FILE, "select a");
  put(DATA, "v1");
  const read = async (uri: string) => {
    if (uri === FILE) await gates.read?.passed;
    return files[uri]?.bytes;
  };
  const run = async (command: string, { uri }: { uri: string }) => {
    const file = files[uri];
    if (command !== StatFile.id) return undefined;
    return { uri, exists: !!file, kind: "file", size: file?.bytes.length, mtime: file?.mtime };
  };
  start({ content: { read }, run } as never);
});

let last = 0;
function draw() {
  const client = new ClientStub("test");
  const sources = [{ uri: DATA, name: "d.csv" }];
  const data = { labels: TEXTS, uri: FILE, sources, rev: 1 };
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
  const props = { uri: FILE, blocks, say: () => "", choose() {} };
  render(<Blocks {...(props as unknown as Parameters<typeof Blocks>[0])} />);
  for (const text of ["0.004", "0.0149", "1,700.46", "0"])
    expect(screen.getByText(text)).toBeTruthy();
});
