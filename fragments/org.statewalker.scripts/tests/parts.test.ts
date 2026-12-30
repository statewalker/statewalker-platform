// The parts of a build and a run, each alone: what a script is, where scripts run, and the place of
// an error.

import { expect, test } from "vitest";
import { notesIn } from "../src/grant.js";
import { located } from "../src/harness.js";
import { scriptsHost } from "../src/host.js";
import { hasDefault, maybeScript } from "../src/pipeline.js";
import { traced } from "../src/trace.js";

test("a script is a source with a default export", () => {
  expect(["a.ts", "lib/b.tsx", "c.mjs"].every(maybeScript)).toBe(true);
  expect(["a.d.ts", "a.test.ts", "vite.config.ts", "a.json", "a.md"].some(maybeScript)).toBe(false);
  expect(hasDefault("export default () => 1")).toBe(true);
  expect(hasDefault("const a = 1;\nexport { a as default };")).toBe(true);
  expect(hasDefault('export { default } from "./b.ts";')).toBe(true);
  expect(hasDefault("// export default 1\n/* export default 2 */\nexport const a = 1;")).toBe(
    false,
  );
  expect(hasDefault('const url = "http://x"; export default url;')).toBe(true);
});

test("a server's process runs none until its operator says so", () => {
  const loader = { get: () => ({}) as never };
  expect(scriptsHost(undefined, {})).toBe("none");
  expect(scriptsHost(loader, { WorkerGlobalScope: class {} })).toBe("on");
  expect(scriptsHost(loader, { process: { env: {} } })).toBe("off");
  expect(scriptsHost(loader, {})).toBe("off");
  expect(scriptsHost(loader, { process: { env: { STATEWALKER_SCRIPTS: "on" } } })).toBe("on");
});

test("an error with no frame in the bundle keeps its message alone", () => {
  const map = JSON.stringify({ version: 3, sources: [], names: [], mappings: "" });
  expect(traced({ name: "RangeError", message: "no" }, "scripts.js", map)).toEqual({
    message: "RangeError: no",
  });
  const stack = "Error: no\n    at run (harness.js:3:4)\n    at x (file:///my-scripts.js:1:1)";
  expect(traced({ name: "Error", message: "no", stack }, "scripts.js", map)).toEqual({
    message: "no",
  });
});

test("an error too long is shortened", () => {
  const map = JSON.stringify({ version: 3, sources: [], names: [], mappings: "" });
  const message = "x".repeat(1_000_000);
  expect(traced({ message, stack: message }, "scripts.js", map).message.length).toBeLessThan(5000);
});

test("the lines a host puts before the bundle are not counted", () => {
  expect(located("a;\nb;")).toContain("line: 3 }");
  // the bundle's first line is the source's first
  const map = JSON.stringify({ version: 3, sources: ["~/a.ts"], names: [], mappings: "AAAA" });
  const stack = "Error: no\n    at run (scripts.js:3:1)";
  const placed = { stack: "Error\n    at scripts.js:5:23", line: 3 };
  expect(traced({ message: "no", stack, placed }, "scripts.js", map)).toMatchObject({
    path: "a.ts",
    line: 1,
    column: 1,
  });
});

test("what is noted of a version: by the builds of before too", () => {
  const words = { "a.ts": ["API_KEY"] };
  const notes = { words, codes: { "a.ts": "0a1b" } };
  expect(notesIn(JSON.stringify(notes))).toEqual(notes);
  // its words alone
  expect(notesIn(JSON.stringify(words))).toEqual({ words, codes: {} });
  // nothing
  expect(notesIn(undefined)).toEqual({ words: {}, codes: {} });
});
