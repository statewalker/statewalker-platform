// The sources of a wiki of code name the commit and the lines they were read from, and another
// commit writes only the pages whose sources changed again.

import { withServer } from "@statewalker/core.sdk";
import gitRuntime from "@statewalker/fragment.git";
import { Commit, Init } from "@statewalker/fragment.git/api";
import { server as gitServer } from "@statewalker/fragment.git/server";
import { beforeEach, expect, test } from "vitest";
import { webAddress } from "../src/addresses.js";
import { placeOf, webOf } from "../src/commits.js";
import { emptyPage, readState } from "../src/state.js";
import { ROOT, setup } from "./app.js";
import { model, reset } from "./model.js";

beforeEach(reset);

const CONTENTS =
  "---\nsources:\n  - src/**\n---\n# Code\n\n- [Values](values.md)\n- [Printing](printing.md)\n";
const SUM =
  "// Adds up.\nconst zero = 0;\n\nexport function sum() {\n  // the values are added\n  return zero;\n}\n";

test("a source names its lines and its commit; another commit leaves the other pages", async () => {
  const a = await setup(
    CONTENTS,
    {
      "src/sum.ts": SUM,
      "src/print.ts": "// printing goes to the screen\nexport const print = 1;\n",
    },
    [withServer(gitRuntime, gitServer)],
  );
  const commit = async (message: string) =>
    (await a.run(Commit, { project: ROOT, message })).id as string;
  await a.run(Init, { project: ROOT });
  const first = (await commit("One")).slice(0, 7);
  await a.site();
  const values = (await a.read("about/values.md")) ?? "";
  expect(values).toContain(`1. [src/sum.ts, line 5](../src/sum.ts#L5) (${first}): “`);
  const printing = await a.read("about/printing.md");
  expect(printing).toContain(`(../src/print.ts#L1) (${first})`);

  // its words are two lines below, and say one thing more
  await a.write("src/sum.ts", `// New.\n\n${SUM.replace("are added", "are added at once")}`);
  model.asked = [];
  await a.site();
  // not committed: no commit has these words
  expect(await a.read("about/values.md")).toContain("line 7](../src/sum.ts#L7): “");
  expect(await a.read("about/printing.md")).toBe(printing);
  expect(model.asked.some((x) => /^section Printing/.test(x))).toBe(false);

  const second = (await commit("Two")).slice(0, 7);
  await a.site();
  expect(await a.read("about/printing.md")).toBe(printing);
  // asked for by itself, it names the commit that has them
  await a.site({ uri: `${ROOT}/about/values.md`, page: true });
  expect(await a.read("about/values.md")).toContain(`(../src/sum.ts#L7) (${second})`);
}, 60_000);

test("a file in a new folder, or an ignored one, is in no commit", async () => {
  const a = await setup(
    CONTENTS.replace("src/**", "src/**\n  - gen/**"),
    { ".gitignore": "gen/\n", "gen/print.ts": "// printing goes to the screen\nexport {};\n" },
    [withServer(gitRuntime, gitServer)],
  );
  await a.run(Init, { project: ROOT });
  await a.run(Commit, { project: ROOT, message: "One" });
  await a.write("src/sum.ts", SUM);
  await a.site();
  expect(await a.read("about/values.md")).toContain("(../src/sum.ts#L5): “");
  expect(await a.read("about/printing.md")).toContain("(../gen/print.ts#L1): “");
}, 60_000);

test("what others wrote in the state of a site is no address", () => {
  const fact = { id: "a", statement: "", quote: "", path: "a.ts", section: "f" };
  const page = (place: object, at?: object) => ({
    version: 1,
    pages: { "a.md": { ...emptyPage(), facts: { a: { ...fact, place, ...(at && { at }) } } } },
  });
  const read = (state: object) => Object.keys(readState(JSON.stringify(state)).pages).length;
  const commit = "a".repeat(40);
  expect(
    read(page({ startLine: 1 }, { commit, web: `https://github.com/o/r/blob/${commit}` })),
  ).toBe(1);
  expect(read(page({ sheet: "A", startRow: 1 }))).toBe(1);
  expect(read(page({ startLine: "1)![x](https://evil.example)" }))).toBe(0);
  expect(read(page({}, { commit: "`x`" }))).toBe(0);
  expect(read(page({}, { commit, web: "https://x/`y`" }))).toBe(0);
});

test("a commit's files on the web, from the address of a remote, without its keys", () => {
  const id = "a".repeat(40);
  const github = `https://github.com/o/r.js/blob/${id}`;
  for (const remote of [
    "https://github.com/o/r.js.git",
    "https://me:secret@github.com/o/r.js/",
    "git@github.com:o/r.js.git",
    "ssh://git@github.com/o/r.js",
  ])
    expect(webOf(remote, id)).toBe(github);
  expect(webOf("https://gitlab.com/a/b/c.git", id)).toBe(`https://gitlab.com/a/b/c/-/blob/${id}`);
  for (const remote of ["https://git.example.com/o/r", "https://github.com/../r", "httpeers://x/y"])
    expect(webOf(remote, id)).toBeUndefined();
  const place = { startLine: 4, endLine: 7 };
  const at = { commit: id, web: github };
  expect(webAddress({ path: "src/a b.ts", place, at })).toBe(`${github}/src/a%20b.ts#L4-L7`);
  expect(webAddress({ path: "README.md", place, at })).toBe(`${github}/README.md?plain=1#L4-L7`);
  expect(webAddress({ path: "a.ts", place, at: { ...at, web: "javascript:x" } })).toBeUndefined();
});

test("a quote's own lines, or those of its section", () => {
  const piece = {
    section: "f",
    title: "f",
    part: 0,
    code: true,
    place: { startLine: 10, endLine: 14 },
    text: "```ts\nfunction f() {\n  a();\n\n  b();\n}\n```",
  };
  const passages = [{ path: "a.ts", hash: "", piece }];
  const at = (quote: string) => placeOf({ passages }, { path: "a.ts", section: "f", quote });
  expect(at("a();")).toEqual({ startLine: 11, endLine: 11 });
  expect(at("a();\n\nb();")).toEqual({ startLine: 11, endLine: 13 });
  expect(at("a(); b();")).toEqual({ startLine: 10, endLine: 14 });
  expect(at("a();\n}")).toEqual({ startLine: 10, endLine: 14 });
});
