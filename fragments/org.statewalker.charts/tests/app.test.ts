// The charts fragment on its own test application: a file read from the page that names it, each
// refusal, who may read, and the chart in the slot of a page.

import { Subscriber } from "@statewalker/core.host/testing";
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import markdownRuntime from "@statewalker/fragment.markdown";
import { server as markdownServer } from "@statewalker/fragment.markdown/server";
import filesRuntime from "@statewalker/system.files";
import { FileActionsFor, OpenResource, ReadFile, WriteFile } from "@statewalker/system.files/api";
import { slotsIn } from "@statewalker/system.files/embedded-calls";
import { server } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { dialogsView, ShowWorkbench, WORKBENCH_VIEW } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import { DrawChart, MAX_COLUMNS, MAX_ROWS, MakeChart } from "../src/api.js";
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
    source: { uri: "resource://notes/data/costs.csv", at: expect.any(Number) },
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
  // where it was looked for, and the file of that name
  await refused(
    { file: "data/costs.csv", page: PAGE },
    {
      code: "found-elsewhere",
      message:
        "There is no file data/costs.csv in the folder notes/plans/data. Did you mean ../data/costs.csv?",
    },
  );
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
  // the file changes: the chart says that it is of before, until it is asked for again
  expect(shown()?.outdated ?? null).toBeNull();
  await write("data/costs.csv", "month,cost\n2027-03,90\n");
  await tab.until(() => shown()?.outdated);
  await tab.act(dialogsView("alice"), "fill", { view: page, slot, go: true });
  await tab.until(() => shown()?.result?.rows?.length === 1 && !shown()?.outdated);
  expect(shown()?.result.rows).toEqual([{ month: "2027-03", cost: "90" }]);
}, 60_000);

test("a chart is made of a table by choosing its columns, and put into a page", async () => {
  const { app, write } = await chartsApp();
  await write("plans/house plan.md", "# House\n");
  await app.run(ShowWorkbench);
  const file = "resource://notes/data/costs.csv";
  const { actions } = await app.run(FileActionsFor, { uris: [file] });
  expect(actions).toContainEqual(
    expect.objectContaining({ title: "Show as a Chart…", command: MakeChart.id, args: { file } }),
  );
  const { surfaceId } = await app.run(MakeChart, { file });
  const tab = new Subscriber("alice", await app.connect("alice"));
  const view = surfaceId as string;
  // seen at once, with what it chooses itself
  await tab.until(() => tab.model(view)?.chart);
  expect(tab.model(view)).toMatchObject({
    title: "Chart of costs.csv",
    columns: ["month", "room", "cost", "note"],
    numbers: ["cost"],
    chart: { x: "month", y: "cost" },
  });
  await tab.write(view, "/by", ["room"]);
  await tab.write(view, "/kind", ["bar"]);
  await tab.write(view, "/caption", "Costs: by room");
  await tab.act(view, "draw");
  await tab.until(() => tab.model(view).chart?.by === "room");
  // it follows its table, as it was chosen
  await write("data/costs.csv", COSTS.replace("Kitchen,40", "Kitchen,48"));
  await tab.until(() => tab.model(view).chart?.rows[0].cost === "48");
  expect(tab.model(view).chart).toMatchObject({ by: "room", kind: "bar" });

  const putting = tab.act(view, "put");
  const dialogs = dialogsView("alice");
  await tab.until(() => tab.model(dialogs)?.dialog);
  const { id, inputs } = tab.model(dialogs).dialog;
  expect(inputs[0].options).toEqual([{ value: PAGE, label: "notes/plans/house plan.md" }]);
  await tab.act(dialogs, "answer", { id, choice: "ok", values: { page: PAGE } });
  await putting;
  const { text = "" } = await app.run(ReadFile, { uri: PAGE });
  expect(text).toMatch(/^# House\n\n```view\n/);
  const [slot] = Object.values(slotsIn(text, PAGE));
  expect(slot?.call).toMatchObject({
    command: DrawChart.id,
    args: { file: "../data/costs.csv", kind: "bar", by: "room", title: "Costs: by room" },
  });
}, 60_000);

test("the tables to choose from are one's own, without what a build made", async () => {
  const { app, write } = await chartsApp();
  for (const path of ["build/_search.json", "a/.project/x.json", "package.json", "b.csv"])
    await write(path, "[]");
  await write("budget.xlsx", "");
  await app.run(ShowWorkbench);
  const tab = new Subscriber("alice", await app.connect("alice"));
  const dialogs = dialogsView("alice");
  const asked = async () => {
    const made = app.run(MakeChart, {});
    await tab.until(() => tab.model(dialogs)?.dialog);
    const { id, inputs } = tab.model(dialogs).dialog;
    await tab.act(dialogs, "answer", { id, choice: "cancel" });
    await made;
    await tab.until(() => !tab.model(dialogs)?.dialog);
    return inputs[0];
  };
  const { options, help } = await asked();
  expect(options.map((o: { label: string }) => o.label)).toEqual([
    "notes/b.csv",
    "notes/data/costs.csv",
  ]);
  expect(help ?? null).toBeNull();
  // the open workbook can't be chosen, and it says why
  await tab.act(WORKBENCH_VIEW, "activate", { id: "editor:resource://notes/budget.xlsx" });
  expect((await asked()).help).toContain("budget.xlsx is a workbook");
}, 60_000);
