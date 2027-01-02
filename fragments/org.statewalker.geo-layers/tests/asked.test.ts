// Layers that are answers: a table of places, and a query kept in a file, asked with the real engine.

import { withServer } from "@statewalker/core.sdk";
import sqlTables from "@statewalker/fragment.sql-tables";
import { useDuckDb } from "@statewalker/fragment.sql-tables/engine";
import { nodeDuckDb } from "@statewalker/fragment.sql-tables/node";
import { server as sqlServer } from "@statewalker/fragment.sql-tables/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { application } from "./application.js";

const at = (path: string) => `resource://notes/${path}`;
const [CAFES, QUERY] = [at("town/cafes.csv"), at("town/open.sql")];
const ROWS = `name,kind,seats,Longitude,Latitude
Nord,cafe,12,2.35,48.85
Sud,bar,30,12.5,41.9
Ost,cafe,8,24.9,60.2
Nowhere,cafe,4,,
`;
const SQL = `-- those of a kind
select name, seats, longitude as lon, latitude as lat
from cafes where ($kind is null or kind = $kind);`;
const WORLD = "0/0/0";

beforeAll(() => useDuckDb(async () => nodeDuckDb()));
async function town() {
  const its = await application([withServer(sqlTables, sqlServer)]);
  await its.write(ROWS, CAFES);
  return its;
}
const names = async (run: Awaited<ReturnType<typeof town>>["run"], args: object) => {
  const { shapes } = (await run.findShapes(args as { file: string })) as {
    shapes: { name?: string }[];
  };
  return shapes.map(({ name }) => name);
};

describe("a table of places", () => {
  it("is a layer, its columns the properties", async () => {
    const { run, seen, question } = await town();
    expect(await run.describeLayer({ file: CAFES, property: "kind" })).toMatchObject({
      ...{ count: 3, points: 3 },
      fields: [
        { name: "name", type: "text" },
        { name: "kind", type: "text" },
        { name: "seats", type: "number", min: 8, max: 30 },
      ],
      values: { most: [{ value: "cafe", count: 2 }, { value: "bar" }] },
    });
    expect(await seen(WORLD, CAFES)).toHaveLength(3);
    expect(await question(CAFES)).toEqual({ names: [], reads: [CAFES] });
  });

  it("is asked anew when the file changed, by whomever", async () => {
    const { run, write, behind, open } = await town();
    const { tiles } = await open(CAFES);
    await write(`${ROWS}West,bar,5,-9.1,38.7\n`, CAFES);
    expect(await names(run, { file: CAFES })).toEqual(["Nord", "Sud", "Ost", "West"]);
    expect((await open(CAFES)).tiles).toBe(tiles);
    await behind("name,lng,lat\nAlone,1,2\n", CAFES);
    expect(await names(run, { file: CAFES })).toEqual(["Alone"]);
  });

  it("is not changed as a file of shapes is", async () => {
    const { run } = await town();
    for (const edit of [
      run.changeShapes({ file: CAFES, remove: ["1"] }),
      run.undoShapes({ file: CAFES }),
    ])
      await expect(edit).rejects.toMatchObject({ code: "an-answer" });
  });

  it("may have columns that are called as a shape and are none", async () => {
    const { run, write } = await town();
    await write("name,shape,latitude,longitude\na,circle,48,2\n", at("signs.csv"));
    expect(await run.findShapes({ file: at("signs.csv") })).toMatchObject({
      shapes: [{ kind: "point", properties: { shape: "circle" } }],
    });
  });

  it("says why there are no shapes", async () => {
    const { run, write } = await town();
    await write("name,x,y\nA house,653000,6862000\n", at("meters.csv"));
    await write("name,city\nA,B\n", at("cities.csv"));
    for (const file of ["meters.csv", "cities.csv"])
      await expect(run.describeLayer({ file: at(file) })).rejects.toMatchObject({
        code: "no-places",
      });
    await expect(run.describeLayer({ file: at("none.csv") })).rejects.toMatchObject({
      code: "not-found",
    });
    await write("select nothing from cafes", at("town/wrong.sql"));
    await expect(run.describeLayer({ file: at("town/wrong.sql") })).rejects.toMatchObject({
      code: "no-answer",
      message: expect.stringContaining("nothing"),
    });
    await write("select 2 as lon, 48 as lat from range(100001)", at("town/many.sql"));
    await expect(run.describeLayer({ file: at("town/many.sql") })).rejects.toMatchObject({
      code: "too-many-rows",
    });
  });
});

describe("a query", () => {
  it("never shows a hidden file's rows while its files change", async () => {
    const { app, run, ask, open, write } = await town();
    await write("name,lon,lat\nSecret,1,2\n", at("town/hush.csv"));
    await app.call("share", "bob", "viewer");
    await app.call("setRules", [{ path: at("town/hush.csv"), mode: "hidden", role: "viewer" }]);
    await write("select * from cafes", QUERY);
    const { tiles } = await open(QUERY);
    for (let i = 0; i < 4; i++) {
      const [now, next] = i % 2 ? ["hush", "cafes"] : ["cafes", "hush"];
      await write(`select *, ${i} as n from ${now}`, QUERY);
      const first = run.describeLayer({ file: QUERY });
      await write(`select *, ${i} as m from ${next}`, QUERY);
      await Promise.all([first, run.describeLayer({ file: QUERY })]);
      expect((await ask("bob", `${tiles}/${WORLD}`)).status).toBe(i % 2 ? 200 : 404);
    }
  });

  it("is a layer, whose open names are given", async () => {
    const { run, write, seen, question } = await town();
    await write(SQL, QUERY);
    expect(await question(QUERY)).toEqual({ names: ["kind"], reads: [QUERY, CAFES] });
    expect(await names(run, { file: QUERY })).toEqual(["Nord", "Sud", "Ost"]);
    expect(await names(run, { file: QUERY, params: { kind: "bar" } })).toEqual(["Sud"]);
    expect(await seen(WORLD, QUERY, "alice", { kind: "cafe" })).toHaveLength(2);
    expect(await seen(WORLD, QUERY)).toHaveLength(3);
    // another table, the same query
    await write(`${ROWS}West,bar,5,-9.1,38.7\n`, CAFES);
    expect(await names(run, { file: QUERY, params: { kind: "bar" } })).toEqual(["Sud", "West"]);
    await write(SQL.replace("where", "where seats > 5 and"), QUERY);
    expect(await names(run, { file: QUERY, params: { kind: "bar" } })).toEqual(["Sud"]);
  });

  it("gives lines and areas as GeoJSON", async () => {
    const { run, write } = await town();
    await write(
      `select 'Way' as name, '{"type":"LineString","coordinates":[[1,2],[3,4]]}' as geojson
       union all select 'Nothing', null
       union all select 'Here', '{"type":"Feature","properties":{"a":1},"geometry":{"type":"Point","coordinates":[1,2]}}'`,
      at("town/ways.sql"),
    );
    const said = await run.findShapes({ file: at("town/ways.sql") });
    expect(said).toMatchObject({
      shapes: [
        { kind: "line", name: "Way" },
        { kind: "point", name: "Here", properties: { a: 1, name: "Here" } },
      ],
    });
  });

  it("is hidden from who may not read all it asks", async () => {
    const { app, as, ask, open, write } = await town();
    await write(SQL, QUERY);
    await write("name\nx\n", at("town/other.csv"));
    const { tiles } = await open(QUERY);
    await app.call("share", "bob", "viewer");
    expect((await ask("bob", `${tiles}/${WORLD}`)).status).toBe(200);
    await app.call("setRules", [{ path: at("town/other.csv"), mode: "hidden", role: "viewer" }]);
    expect((await ask("bob", `${tiles}/${WORLD}`)).status).toBe(200);
    await app.call("setRules", [{ path: CAFES, mode: "hidden", role: "viewer" }]);
    expect((await ask("bob", `${tiles}/${WORLD}`)).status).toBe(404);
    await expect(as("bob").describeLayer({ file: QUERY })).rejects.toMatchObject({
      code: "not-yours",
    });
    expect((await ask("alice", `${tiles}/${WORLD}`)).status).toBe(200);
  });

  it("is asked anew where it was moved to, and keeps the answers asked for last", async () => {
    const { run, write, move, open, ask } = await town();
    await write(SQL, QUERY);
    // a map may have many of them, and each stays
    const all = [];
    for (let i = 0; i < 45; i++) all.push((await open(QUERY, { kind: `k${i}` })).tiles);
    for (const tiles of [all[0], all[44]])
      expect((await ask("alice", `${tiles}/${WORLD}`)).status).toBe(200);
    vi.setSystemTime(Date.now() + 3_600_000);
    await open(QUERY, { kind: "another" });
    vi.useRealTimers();
    expect((await ask("alice", `${all[0]}/${WORLD}`)).status).toBe(404);
    expect((await ask("alice", `${all[44]}/${WORLD}`)).status).toBe(200);
    await move(at("town"), at("city"));
    expect(await names(run, { file: at("city/open.sql"), params: { kind: "bar" } })).toEqual([
      "Sud",
    ]);
  });
});
