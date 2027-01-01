// @vitest-environment jsdom
// The cells of a note as they run (client/cells/run.ts): they use each other's values and the
// note's, run again when those change, and only then.

import { beforeAll, expect, test, vi } from "vitest";

let noNetwork: typeof import("../client/cells/run.js").noNetwork;
let Cells: typeof import("../client/cells/run.js").Cells;
beforeAll(async () => {
  // jsdom has no layout to watch
  globalThis.IntersectionObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
  ({ Cells, noNetwork } = await import("../client/cells/run.js"));
});

const theme = { color: "rgb(1, 2, 3)", font: "serif", size: "16px", scheme: "light" };
const cell = (id: string, code: string, mode = "js") => ({ id, mode, code });

function opened() {
  const cells = new Cells();
  const bodies = new Map<string, HTMLElement>();
  const body = (id: string) => {
    const made = bodies.get(id) ?? document.createElement("div");
    if (!bodies.has(id)) cells.show(id, made);
    bodies.set(id, made);
    return made;
  };
  const shows = (id: string, text: string | RegExp) =>
    vi.waitFor(() => expect(body(id).textContent).toMatch(text));
  return { cells, body, shows };
}

test("a cell that asks for an address says that it can't here, and what can", async () => {
  vi.stubGlobal("fetch", noNetwork);
  const { cells, shows } = opened();
  const code = [cell("a", 'display((await fetch("/now.json")).status)')];
  cells.note({ cells: code, values: {}, theme });
  await shows("a", /can't ask the network.*is built from this file can/);
  vi.unstubAllGlobals();
});

test("a cell reads the note and the other cells, and runs again when they change", async () => {
  const { cells, shows } = opened();
  const code = [
    cell("b", "display(total * 2)"),
    cell("a", "const total = d3.sum(tables.Costs, (d) => d.Cost) + properties.grant"),
  ];
  const values = (cost: number) => ({
    tables: { Costs: [{ Cost: cost }, { Cost: 1 }] },
    properties: { grant: 10 },
  });
  cells.note({ cells: code, values: values(5), theme });
  await shows("b", /^32$/);
  cells.note({ cells: code, values: values(6), theme });
  await shows("b", /^34$/);
  cells.note({
    cells: [cell("b", "display(total * 3)"), code[1] as never],
    values: values(6),
    theme,
  });
  await shows("b", /^51$/);
});

test("a cell that is the same doesn't run again; one taken out draws nothing more", async () => {
  const { cells, body, shows } = opened();
  Object.assign(globalThis, { ran: 0 });
  const values = { tables: {}, properties: {} };
  const once = cell("a", "display(++globalThis.ran)");
  cells.note({ cells: [once], values, theme });
  await shows("a", /^1$/);
  cells.note({ cells: [once, cell("b", "display('b')")], values, theme });
  await shows("b", /b/);
  expect(body("a").textContent).toBe("1");
  cells.note({ cells: [once], values, theme });
  expect(body("b").textContent).toBe("");
});

test("what is wrong with a cell stands in its place", async () => {
  const { cells, shows, body } = opened();
  cells.note({
    cells: [cell("a", "("), cell("b", "display(nothing)"), cell("c", "display(1)")],
    values: {},
    theme,
  });
  await shows("a", /Unexpected token/);
  await shows("b", /nothing is not defined/);
  await shows("c", /^1$/);
  expect(body("c").style.fontFamily).toBe("serif");
});
