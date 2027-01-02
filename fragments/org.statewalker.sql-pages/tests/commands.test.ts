// `read`, which agents and MCP clients have: what a page shows, on Node and inside workerd; the view
// of a page and the action that opens it.

import { Subscriber } from "@statewalker/core.host/testing";
import { testHost } from "@statewalker/core.host.node/testing";
import { OpenSql } from "@statewalker/fragment.sql-tables/api";
import { FileActionsFor, Move } from "@statewalker/system.files/api";
import { beforeAll, expect, test } from "vitest";
import { type Block, type BlockOf, OpenPage, ReadPage } from "../src/api.js";
import { start, uri, withEngine } from "./app.js";
import { COSTS } from "./costs.js";

const file = uri("cabin/costs.sql");
// a fragment installed from its archive runs in a Worker of its own, which no host gives an engine
const inHost = test.skipIf(testHost === "archive");
beforeAll(withEngine);

const of = <T extends Block["type"]>(content: Block[], type: T) =>
  content.filter((b): b is Extract<Block, { type: T }> => b.type === type);

inHost("a page's content, a query with a mistake in its place, and another choice", async () => {
  const { app } = await start();
  const all = await app.run(ReadPage, { file });
  expect(all.title).toBe("costs");
  expect(all.content.map((b: Block) => b.type)).toEqual([
    "title",
    "choice",
    "number",
    "chart",
    "problem",
    "link",
  ]);
  expect(of(all.content, "choice")[0]).toMatchObject({ name: "room", value: "All" });
  expect(
    of(all.content, "choice")[0]
      ?.options.map((o) => o.value)
      .sort(),
  ).toEqual(["All", "Bath", "Kitchen", "Roof"]);
  expect(of(all.content, "number")[0]?.numbers).toEqual([
    { title: "Spent", value: 1700.5, unit: "€" },
  ]);
  expect(of(all.content, "chart")[0]).toMatchObject({
    x: "month",
    y: ["spent"],
    rows: [
      ["2026-01", 200.5],
      ["2026-02", 1500],
    ],
  });
  expect(of(all.content, "problem")).toEqual([
    { type: "problem", line: 15, message: expect.stringContaining("amont") },
  ]);
  const kitchen = await app.run(ReadPage, { file, choices: { room: "Kitchen" }, rows: 1 });
  expect(of(kitchen.content, "number")[0]?.numbers[0]?.value).toBe(720.5);
  expect(of(kitchen.content, "chart")[0]).toMatchObject({ rows: [["2026-01", 120.5]], more: true });
  // the options are whole all the same
  expect(of(kitchen.content, "choice")[0]?.options).toHaveLength(4);
});

inHost("a choice that is not there is refused, whatever it holds", async () => {
  const { app } = await start();
  for (const choices of [{ room: "' or true --" }, { rom: "Kitchen" }])
    await expect(app.run(ReadPage, { file, choices })).rejects.toMatchObject({
      code: "not-a-choice",
    });
});

inHost("a page only reads", async () => {
  const { app, write } = await start();
  await write("cabin/drop.sql", "drop table costs; copy costs to 'x.csv'; select 1 as one;");
  const { content } = await app.run(ReadPage, { file: uri("cabin/drop.sql") });
  expect(content.map((b: Block) => b.type)).toEqual(["problem", "problem", "table"]);
  expect(content[0]).toMatchObject({ message: expect.stringContaining("Only a query") });
});

test("what is no page, is not there, or is a stranger's", async () => {
  const { app } = await start();
  await expect(app.run(ReadPage, { file: uri("cabin/costs.csv") })).rejects.toMatchObject({
    code: "not-a-page",
  });
  await expect(app.run(ReadPage, { file: uri("none.sql") })).rejects.toMatchObject({
    code: "not-found",
  });
  await expect(app.run(OpenPage, { file: uri("none.sql") })).rejects.toMatchObject({
    code: "not-found",
  });
  for (const command of [ReadPage, OpenPage])
    await expect(app.runAs("mallory", command, { file })).rejects.toThrow();
});

test("a .sql file offers it; its view names the page's files and follows them", async () => {
  const { app, write } = await start();
  const offers = async (...uris: string[]) =>
    (await app.run(FileActionsFor, { uris })).actions.some(
      (a: { command: string }) => a.command === OpenPage.id,
    );
  expect(await offers(file)).toBe(true);
  expect(await offers(uri("cabin/costs.csv"))).toBe(false);
  expect(await offers(file, uri("b.sql"))).toBe(false);
  const { surfaceId } = await app.run(OpenPage, { file });
  const tab = new Subscriber("alice", await app.connect("alice"));
  await tab.until(() => tab.model(surfaceId)?.uri);
  expect(tab.model(surfaceId)).toMatchObject({
    title: "costs",
    uri: file,
    sources: [{ uri: uri("cabin/costs.csv"), name: "costs.csv" }],
    problem: "",
  });
  const { rev } = tab.model(surfaceId);
  await write("cabin/costs.csv", `${COSTS}2026-03-01,Roof,Nails,5\n`);
  await tab.until(() => tab.model(surfaceId).rev !== rev);
  // a file that comes beside it is asked too
  await write("cabin/rooms.csv", "room,size\nRoof,40\n");
  await tab.until(() => tab.model(surfaceId).sources.length === 2);
  // a database beside it is asked instead, and one that is none is said
  await write("cabin/all.database.json", "no JSON");
  await tab.until(() => tab.model(surfaceId).problem);
});

test("an empty number or date is a null of its kind, and a date compares with dates", async () => {
  const { app, write } = await start();
  await write(
    "cabin/some.sql",
    `select 'input' as component, 'least' as name, 'number' as kind union all by name
select 'input' as component, 'since' as name, 'date' as kind;
select count(*) as n from costs
where ($least is null or amount >= $least) and amount > coalesce($LEAST, 0) - 1
and make_date(coalesce($least, 2000), 1, 1) is not null
and ($since is null or date '2026-01-05' > $since) and $since::date is not distinct from $since;`,
  );
  const count = async (choices?: Record<string, string>) => {
    const { content } = await app.run(ReadPage, {
      file: uri("cabin/some.sql"),
      ...(choices && { choices }),
    });
    return (content.at(-1) as BlockOf<"table">).rows;
  };
  const [[all]] = (await count()) as [[number]];
  expect(all).toBeGreaterThan(0);
  expect(await count({ least: "1000000", since: "2026-01-02" })).toEqual([[0]]);
  expect(await count({ since: "2026-01-02" })).toEqual([[all]]);
  expect(await count({ since: "2026-01-09" })).toEqual([[0]]);
});

inHost(
  "a page that is open follows its file when it is moved, and a query's tables do too",
  async () => {
    const { app } = await start();
    const { surfaceId } = await app.run(OpenPage, { file });
    const { surfaceId: query } = await app.run(OpenSql, { file });
    const page = new Subscriber("alice", await app.connect("alice"));
    await page.until(() => page.model(surfaceId)?.title);
    await app.run(Move, { from: uri("cabin"), to: uri("home") });
    const to = (id: string) => id.replace("cabin", "home");
    await page.until(() => page.model(to(surfaceId))?.uri === uri("home/costs.sql"));
    await page.until(() => page.model(to(query))?.uri === uri("home/costs.sql"));
    await page.until(() => !page.model(surfaceId) && !page.model(query));
  },
  60_000,
);
