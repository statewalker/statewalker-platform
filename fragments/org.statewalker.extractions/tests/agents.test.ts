// Extraction for agents and scripts: what an agent may run, what one held to some files reaches, a
// definition proposed from samples, and the typed rows that a script's `ai.extract` gets.

import { command, defineFragment } from "@statewalker/core.sdk";
import { asAgent, withinFiles } from "@statewalker/core.sdk/access/tokens";
import { declare, s } from "@statewalker/core.sdk/schema";
import { RowsFromFiles } from "@statewalker/fragment.scripts/api";
import { Model } from "@statewalker/system.agents/api";
import { Delete } from "@statewalker/system.files/api";
import { beforeAll, beforeEach, expect, test } from "vitest";
import * as api from "../src/api.js";
import { readDefinition } from "../src/extract.js";
import { LIMITS } from "../src/fill.js";
import { EXAMPLE, GUIDE } from "../src/guide.js";
import { BILLS, D, model, N, reset, start, withEngine } from "./app.js";

beforeAll(withEngine);
beforeEach(() => {
  reset();
  Object.assign(LIMITS, { listedMs: 0 });
});

test("agents run, try, suggest and ask how it stands; the permission is never theirs", () => {
  const open = Object.values(api)
    .filter((t) => typeof t === "object" && "expose" in t && t.expose?.length)
    .map((t) => (t as { id: string }).id.split("/")[1]);
  expect(open.sort()).toEqual(["run", "status", "suggest", "try"]);
  for (const t of [api.Allow, api.AskAllow, api.Forbid]) expect(t.access).toBe("admin");
  expect(readDefinition(JSON.stringify(EXAMPLE)).problems).toBeUndefined();
  for (const t of [api.Suggest, api.Try, api.Status, api.Run]) expect(GUIDE).toContain(t.id);
});

test("an agent held to a part neither reads nor extracts from the rest", async () => {
  const { app, c, define, ended, fill, sql } = await start();
  await fill();
  const asked = model.asked.length;
  const alice = asAgent(await app.host.login("alice"), "assistant");
  const held = withinFiles(alice, ["notes/in/a.md", "notes/bills.extraction.json"]);
  const as = async (token: string, command: { id: string }, input: object) => {
    const res = await app.host.fetch(
      new Request("http://local/api/runtime/run", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: app.runtime, args: [command.id, input] }),
      }),
    );
    const said = (await res.json()) as { value?: unknown };
    if (!res.ok) throw new Error(JSON.stringify(said));
    return said.value;
  };
  const status = await as(held, api.Status, { definition: D });
  expect(JSON.stringify(status)).not.toContain("b.md");
  expect(status).toMatchObject({ states: { done: 1 } });
  await expect(as(held, api.Run, { definition: D })).rejects.toThrow("only a part");
  const tried = await as(held, api.Try, { definition: D });
  expect(JSON.stringify(tried)).not.toContain("Bolt");
  await expect(as(held, api.Try, { definition: D, files: [`${N}/in/b.md`] })).rejects.toThrow();
  await expect(as(held, api.Suggest, { files: ["notes/in/b.md"] })).rejects.toThrow();
  for (const token of [held, alice])
    await expect(as(token, api.Allow, { definition: D, tokens: 9 })).rejects.toThrow();
  // the tables are as they were
  expect(await sql("select count(*) from bills")).toEqual([[2]]);
  expect(model.asked.length).toBe(asked + 1);
  // one that holds all that is read, and the place of the tables, fills them
  await define({ ...BILLS, files: ["notes/in/*.md"] });
  const whole = withinFiles(alice, ["notes/in", "notes/bills", "notes/bills.extraction.json"]);
  // a database of the project is for an agent that holds all of it
  await define({ ...BILLS, files: ["notes/in/*.md"], to: "shop" });
  await expect(as(whole, api.Run, { definition: D })).rejects.toThrow("only a part");
  await define({ ...BILLS, files: ["notes/in/*.md"] });
  const { job } = (await as(whole, api.Run, { definition: D })) as { job: string };
  expect((await ended(job)).error).toBeUndefined();
  expect((await c.status({ definition: D })).states).toEqual({ done: 2 });
});

test("a definition is proposed from samples, checked, and asked for once more when it is wrong", async () => {
  const { c } = await start();
  const good = { title: "Bills", tables: BILLS.tables };
  model.proposes = [{ title: "Bills", tables: { "no name": { fields: [] } } }, good];
  const files = ["notes/in", "!notes/in/old"];
  const got = await c.suggest({ files, wish: "supplier and total" });
  expect(got.definition).toEqual({ ...good, files });
  expect(got.read).toEqual([`${N}/in/a.md`, `${N}/in/b.md`]);
  expect(got.tokens).toBe(220);
  expect(model.asked).toHaveLength(2);
  expect(model.asked[0]?.user).toContain("supplier: Acme");
  expect(model.asked[0]?.user).toContain("What is wanted: supplier and total");
  expect(model.asked[0]?.options).toMatchObject({ use: "strong", caller: "alice" });
  expect(model.asked[1]?.user).toContain("could not be used");
  model.proposes = [{}, {}];
  await expect(c.suggest({ files })).rejects.toThrow("nothing usable");
  await expect(c.suggest({ files: ["notes/none"] })).rejects.toThrow("no file with text");
  model.ready = false;
  await expect(c.suggest({ files })).rejects.toThrow();
});

test("what an agent's shell makes of paths: addresses of files, and a path in place of one", async () => {
  const { c } = await start();
  model.proposes = [{ title: "Bills", tables: BILLS.tables }];
  const got = await c.suggest({ files: ["resource://notes/in/*.md", "!/notes/in/b.md"] });
  expect(got.definition.files).toEqual(["notes/in/*.md", "!notes/in/b.md"]);
  expect(got.read).toEqual([`${N}/in/a.md`]);
  // what can't be understood is told, never dropped: here it leaves files out
  model.proposes = [{ tables: BILLS.tables }, { tables: BILLS.tables }];
  await expect(c.suggest({ files: ["notes/in", "!**/b.md"] })).rejects.toThrow("no path");
  for (const definition of ["./bills.extraction.json", "/notes/bills.extraction.json"])
    await expect(c.status({ definition })).rejects.toMatchObject({ code: "not-found" });
});

const TESTS = `${api.ID}.tests`;
const Ask = declare(TESTS).command("rows", {
  title: "Rows",
  input: { asked: s.json<object>({ type: "object" }), left: s.number(), hidden: s.string() },
  output: s.json<object>({ type: "object" }),
});
const probe = defineFragment({
  id: TESTS,
  contributes: [
    command(Ask, async ({ workspace }, { asked, left, hidden }) =>
      workspace
        .requireFor(RowsFromFiles, undefined)
        .from(asked as never, {
          taken: (uri) => !uri.endsWith(hidden),
          model: (step, options) => workspace.requireFor(Model, undefined).step(step, options),
          left,
        })
        // told to the script as it is
        .catch((e) => ({ error: e.message })),
    ),
  ],
});
const FIELDS = [
  { name: "supplier", type: "text" },
  { name: "total", type: "decimal" },
];
/** As the harness does: until nothing is left to read. */
async function rowsOf(files: Record<string, string> = {}) {
  const its = await start(BILLS, undefined, { more: [probe] });
  for (const [path, text] of Object.entries(files)) await its.write(path, text);
  const rows = async (
    {
      files = ["notes/in/*.md"],
      fields = FIELDS,
      options = {},
      ...more
    }: Record<string, unknown> = {},
    { left = 100_000, hidden = "-" } = {},
  ) => {
    for (let going = false; ; going = true) {
      const asked = { project: N, files, fields, options, going, ...more };
      const got = (await its.app.run(Ask, { asked, left, hidden })) as {
        more?: number;
        error?: string;
        rows: { uri: string; row: object }[];
        problems: { uri: string; field?: string; message: string }[];
        leftOut: number;
      };
      if (got.error) throw new Error(got.error);
      if (!got.more) return got;
    }
  };
  return { ...its, rows };
}

test("a script's rows: typed, kept, and read again only where something changed", async () => {
  const { app, rows, write, fill } = await rowsOf();
  const first = await rows();
  expect(first).toEqual({
    rows: [
      { uri: `${N}/in/a.md`, row: { supplier: "Acme", total: "90071992547409.93" } },
      { uri: `${N}/in/b.md`, row: { supplier: "Bolt", total: "20.00" } },
    ],
    problems: [],
    leftOut: 0,
  });
  expect(model.asked).toHaveLength(2);
  await rows();
  expect(model.asked).toHaveLength(2);
  // a definition's job drops what nobody uses: these are used
  await fill();
  const after = model.asked.length;
  await rows();
  expect(model.asked).toHaveLength(after);
  // six more files take more than one request of the script
  for (let i = 0; i < 6; i++) await write(`in/n${i}.md`, `supplier: N${i}\ntotal: ${i}\n`);
  expect((await rows()).rows).toHaveLength(8);
  expect(model.asked).toHaveLength(after + 6);
  await app.run(Delete, { uri: `${N}/in/n0.md`, confirm: false });
  expect((await rows()).rows).toHaveLength(7);
  // a row for each thing
  const fields = [
    { name: "item", type: "text" },
    { name: "amount", type: "decimal" },
  ];
  const lines = await rows({ files: ["notes/in/a.md"], fields, options: { each: "a line" } });
  expect(lines.rows.map((r) => r.row)).toEqual([
    { item: "nails", amount: "3.50" },
    { item: "rope", amount: "12.00" },
  ]);
});

test("a script's rows: what may not be told, a limit, fields that can't be, a text that fails", async () => {
  const { rows } = await rowsOf({ "in/c.md": "supplier: Cord\n" });
  await expect(rows({}, { left: 400 })).rejects.toThrow("too little for the next document");
  await expect(rows({ fields: [{ name: "a b", type: "text" }] })).rejects.toThrow("is no name");
  await expect(rows({ fields: "total" })).rejects.toThrow("can't be asked for");
  expect(model.asked).toEqual([]);
  const some = await rows({}, { hidden: "b.md" });
  expect(some.leftOut).toBe(1);
  expect(JSON.stringify(some)).not.toContain("Bolt");
  model.refused = "Bolt";
  const got = await rows();
  expect(got.rows.map((r) => r.uri)).not.toContain(`${N}/in/b.md`);
  expect(got.problems).toEqual([
    expect.objectContaining({ uri: `${N}/in/b.md`, message: expect.stringContaining("refused") }),
  ]);
  // asked again by the next run
  model.refused = "";
  expect((await rows()).problems).toEqual([]);
  model.broken = "No tokens are left";
  await expect(rows({ options: { about: "Another" } })).rejects.toThrow("No tokens are left");
});
