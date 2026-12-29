// The charts fragment on its own test application: a file read from the page that names it, each
// refusal, who may read, and the chart in the slot of a page.

import { Subscriber } from "@statewalker/core.host/testing";
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import markdownRuntime from "@statewalker/fragment.markdown";
import { server as markdownServer } from "@statewalker/fragment.markdown/server";
import filesRuntime from "@statewalker/system.files";
import { OpenResource, WriteFile } from "@statewalker/system.files/api";
import { slotsIn } from "@statewalker/system.files/embedded-calls";
import { server } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { dialogsView } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import { DrawChart, MAX_COLUMNS, MAX_ROWS } from "../src/api.js";
import charts from "../src/index.js";

const files = withServer(filesRuntime, server);
const markdown = withServer(markdownRuntime, markdownServer);
const PAGE = "resource://notes/plans/house%20plan.md";
const COSTS =
  "month,room,cost,note\n2027-01,Kitchen,40,a\n2027-01,Bath,25,b\n2027-02,Kitchen,60,\n\n";

async function chartsApp() {
  const app = await testApplication([l10n, workbench, files, markdown, charts], { owner: "alice" });
  const write = (path: string, text: string) =>
    app.run(WriteFile, { uri: `resource://notes/${path}`, text });
  await write("data/costs.csv", COSTS);
  return { app, write };
}

test("a file is read from the page that names it, or by its whole address", async () => {
  const { app } = await chartsApp();
  const how = { x: "month", y: "cost", by: "room", title: "Costs" };
  const drawn = await app.run(DrawChart, { file: "../data/costs.csv", page: PAGE, ...how });
  // what is not drawn is not answered
  expect(drawn).toEqual({
    ...how,
    rows: [
      { month: "2027-01", room: "Kitchen", cost: "40" },
      { month: "2027-01", room: "Bath", cost: "25" },
      { month: "2027-02", room: "Kitchen", cost: "60" },
    ],
  });
  const whole = { file: "resource://notes/data/costs.csv" };
  expect(await app.run(DrawChart, { ...whole, ...how })).toEqual(drawn);
  // the columns it chooses itself
  expect(await app.run(DrawChart, whole)).toMatchObject({
    x: "month",
    rows: [{ cost: "40" }, {}, {}],
  });
}, 60_000);

test("rows given, and those of a JSON file", async () => {
  const { app, write } = await chartsApp();
  const rows = [
    { room: "Kitchen", cost: 40 },
    { room: "Bath", cost: 25 },
  ];
  expect(await app.run(DrawChart, { rows, kind: "bar" })).toEqual({ rows, kind: "bar", x: "room" });
  await write("data/costs.json", JSON.stringify(rows));
  const file = "resource://notes/data/costs.json";
  expect((await app.run(DrawChart, { file })).rows).toEqual(rows);
}, 60_000);

test("what can't be drawn says why", async () => {
  const { app, write } = await chartsApp();
  const refused = async (args: object, error: object) =>
    await expect(app.run(DrawChart, args as never)).rejects.toMatchObject(error);
  const file = "resource://notes/data/costs.csv";
  await refused({}, { code: "nothing-given" });
  await refused({ file: "costs.csv" }, { code: "bad-address" });
  await refused({ file: "../../../costs.csv", page: PAGE }, { code: "bad-address" });
  await refused({ file: "https://example.org/costs.csv", page: PAGE }, { code: "bad-address" });
  await refused({ file: "resource://notes/data/none.csv" }, { code: "not-found" });
  await refused(
    { file, y: "price" },
    { code: "no-column", data: { column: "price", columns: "month, room, cost, note" } },
  );
  await refused({ file, y: "room" }, { code: "no-numbers", data: { column: "room" } });
  await write("data/page.json", '{ "a": 1 }');
  await refused({ file: "resource://notes/data/page.json" }, { code: "not-rows" });
  const many = (n: number) => Array.from({ length: n }, (_, i) => ({ at: i, of: `s${i}`, n: 1 }));
  await refused({ rows: many(9), by: "of" }, { code: "too-many-series", data: { most: 8 } });
  await refused({ rows: many(MAX_ROWS + 1) }, { code: "too-large" });
  const wide = many(MAX_ROWS).map((row) => ({
    ...row,
    at: `a name that is long enough to pass what is drawn ${row.at}`,
  }));
  await refused({ rows: wide, y: "n" }, { code: "too-large" });
  await write("data/wide.csv", `${",".repeat(MAX_COLUMNS)}\n1\n`);
  await refused({ file: "resource://notes/data/wide.csv" }, { code: "too-large" });
  const own = Array.from({ length: MAX_COLUMNS + 1 }, (_, i) => ({ [`c${i}`]: 1 }));
  await refused({ rows: own }, { code: "too-large" });
  // the refusals of the file's own commands
  await refused({ file: "resource://nots/costs.csv" }, { code: "bad-uri" });
}, 60_000);

test("a stranger reads no file through it", async () => {
  const { app } = await chartsApp();
  const file = "resource://notes/data/costs.csv";
  await expect(app.runAs("mallory", DrawChart, { file })).rejects.toThrow();
}, 60_000);

test("a page shows it in the slot of its block, as each reader sees the file", async () => {
  const { app, write } = await chartsApp();
  const block =
    "```view\ncommand: org.statewalker.charts/chart\nargs: { file: ../data/costs.csv, title: Costs }\n```\n";
  await write("plans/house plan.md", `# House\n\n${block}`);
  const { surfaceId: page } = await app.run(OpenResource, { uri: PAGE });
  const tab = new Subscriber("alice", await app.connect("alice"));
  await tab.until(() => tab.model(page));
  const [slot] = Object.keys(slotsIn(block, PAGE));
  await tab.act(dialogsView("alice"), "fill", { view: page, slot });
  const shown = () =>
    tab
      .surfaces()
      .map((id) => tab.model(id))
      .find((m) => m?.surface?.in?.view === page);
  await tab.until(() => shown()?.result);
  expect(shown()).toMatchObject({ title: "Costs", result: { x: "month", title: "Costs" } });
}, 60_000);
