// A table and a query as layers of a map: put with one command, the query's values set in the map, and
// every open page follows the data.

import { Subscriber } from "@statewalker/core.host/testing";
import { withServer } from "@statewalker/core.sdk";
import sqlTables from "@statewalker/fragment.sql-tables";
import { useDuckDb } from "@statewalker/fragment.sql-tables/engine";
import { nodeDuckDb } from "@statewalker/fragment.sql-tables/node";
import { server as sqlServer } from "@statewalker/fragment.sql-tables/server";
import { OpenResource, WriteFile } from "@statewalker/system.files/api";
import { expect, test, vi } from "vitest";
import type { MapModel } from "../src/views.js";
import { application } from "./application.js";

const at = (path: string) => `resource://notes/${path}`;
const TRIP = at("trip.map.json");
/** The engine starts first. */
const until = (check: () => void) => vi.waitFor(check, 15_000);
const ROWS = "name,kind,lon,lat\nNord,cafe,2,48\nSud,bar,12,41\n";

test("a table is a layer after one command, a query one with values of the map", async () => {
  useDuckDb(async () => nodeDuckDb());
  const { app, run } = await application([withServer(sqlTables, sqlServer)]);
  const write = (path: string, text: string) => app.run(WriteFile, { uri: at(path), text });
  await write("data/cafes.csv", ROWS);
  await write("maps/data.database.json", '{"tables":{"places":{"file":"notes/data/cafes.csv"}}}');
  await write("maps/some.sql", "select * from places where kind = $kind");
  await run.newMap({
    file: TRIP,
    layers: [
      { file: at("data/cafes.csv") },
      { file: at("maps/some.sql"), params: { kind: "cafe" } },
    ],
  });
  const layers = async () => (await run.readMap({ file: TRIP })).map.layers;
  const [, query] = await layers();
  expect(query).toMatchObject({ file: "maps/some.sql", params: { kind: "cafe" } });

  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = (await app.run(OpenResource, { uri: TRIP })) as { surfaceId: string };
  const shown = () => (tab.model(surfaceId) as MapModel | undefined)?.layers ?? [];
  await until(() => expect(shown().filter(({ tiles }) => tiles)).toHaveLength(2));
  expect(shown()).toMatchObject([{ names: [] }, { names: ["kind"] }]);
  // whoever sees the map isn't told which files the query reads
  expect(JSON.stringify(shown()[1])).not.toContain("cafes");

  const revs = () => shown().map(({ rev }) => rev);
  const [table = 0, asked = 0] = revs();
  await write("data/cafes.csv", `${ROWS}Ost,cafe,24,60\n`);
  await until(() => {
    expect(revs()[0]).toBeGreaterThan(table);
    expect(revs()[1]).toBeGreaterThan(asked);
  });

  const { tiles } = shown()[1] ?? {};
  const { undo } = await run.changeMap({
    file: TRIP,
    layers: [{ id: query?.id as string, params: { kind: "bar" } }],
  });
  await until(() => expect(shown()[1]?.tiles).not.toBe(tiles));
  await run.changeMap({ file: TRIP, ...undo });
  expect((await layers())[1]?.params).toEqual({ kind: "cafe" });
  await run.changeMap({ file: TRIP, layers: [{ id: query?.id as string, params: {} }] });
  expect((await layers())[1]?.params).toBeUndefined();

  // what the engine says of it may hold values of the files: each asks as they may
  await write("maps/some.sql", "select *, name::int from places");
  await until(() => expect(shown()[1]).toMatchObject({ asks: true }));
  expect(shown()[1]?.problem).not.toContain("Nord");
}, 60_000);

test("an application without SQL says so", async () => {
  const { app, run } = await application();
  await app.run(WriteFile, { uri: at("cafes.csv"), text: ROWS });
  await expect(
    run.newMap({ file: TRIP, layers: [{ file: at("cafes.csv") }] }),
  ).rejects.toMatchObject({
    code: "bad-layer",
    data: { reason: expect.stringContaining("no SQL engine") },
  });
});
