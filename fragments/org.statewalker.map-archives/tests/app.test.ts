// The base maps in an application: a region planned, downloaded with its fonts and icons, drawn from
// this server alone, shared with every application of the host, and deleted by its keeper.

import { Subscriber } from "@statewalker/core.host/testing";
import { testApplication } from "@statewalker/core.host.node/testing";
import { commandsOf, withServer } from "@statewalker/core.sdk";
import jobs from "@statewalker/system.jobs";
import { GetJob } from "@statewalker/system.jobs/api";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { SetSetting } from "@statewalker/system.workbench/api";
import { PMTiles } from "pmtiles";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import * as api from "../src/api.js";
import maps from "../src/index.js";
import texts from "../src/l10n/index.js";
import { server } from "../src/server.js";
import { served, worldFile } from "./world.js";

const WORLD = "http://world.example";
const settings = {
  [`${api.ID}/${api.SOURCE}`]: `${WORLD}/world.pmtiles`,
  [`${api.ID}/${api.ASSETS}`]: `${WORLD}/assets`,
  [`${api.ID}/${api.HEIGHTS}`]: `${WORLD}/heights.pmtiles`,
};
let world: Uint8Array;
let heights: Uint8Array;
/** What was asked of the world's server; and that it is out of reach. */
let asked: string[] = [];
let away = false;
beforeAll(async () => {
  world = await worldFile();
  heights = await worldFile(7, "", true);
});
beforeEach(() => {
  asked = [];
  away = false;
  const real = globalThis.fetch;
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!url.startsWith(WORLD)) return real(input, init);
    asked.push(url);
    if (away) throw new TypeError("fetch failed");
    return served(() => world, new Request(input, init), heights);
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

async function application(more: object = {}) {
  const app = await testApplication([l10n, workbench, jobs, withServer(maps, server), texts], {
    owner: "alice",
    settings,
    ...more,
  });
  const run = commandsOf(app, api);
  // inside workerd, the tests of a file share one store
  for (const { id } of (await run.listRegions()).regions)
    await run.removeRegion({ id, confirm: false });
  const get = async (path: string, user = "alice") =>
    app.host.fetch(
      new Request(`http://local/runtimes/${app.runtime}/fragments/${api.ID}/${path}`, {
        headers: { authorization: `Bearer ${await app.host.login(user)}` },
      }),
    );
  const ended = async (job: string) => {
    await vi.waitFor(
      async () => {
        const { status, error } = (await app.run(GetJob, { job })) as {
          status: string;
          error?: string;
        };
        if (status === "failed") throw new Error(error);
        expect(status).toBe("complete");
      },
      { timeout: 30_000, interval: 50 },
    );
  };
  return { app, run, get, ended };
}

test("a region is planned, downloaded, and drawn with the world out of reach", async () => {
  const { run, get, ended, app } = await application();
  expect(await run.listRegions()).toEqual({ regions: [], add: true, remove: true });

  const plan = await run.planRegion({ area: "Germany", detail: 7 });
  expect(plan).toMatchObject({
    name: "Germany",
    detail: 7,
    made: "2026-12-30",
    from: "world.example",
  });
  const { job, region } = await run.downloadRegion({ area: "Germany", detail: 7 });
  expect(region).toMatchObject({ name: "Germany", state: "loading", bytes: plan.bytes });
  await ended(job);
  const { regions } = await run.listRegions();
  const { job: _job, ...its } = region;
  expect(regions).toEqual([{ ...its, state: "ready" }]);

  // its tiles are the world's own, and nothing more is asked of it
  away = true;
  asked = [];
  app.sleep();
  const rev = "a1";
  const whole = new PMTiles({
    getKey: () => "world",
    getBytes: async (offset, length) => ({
      data: world.slice(offset, offset + length).buffer as ArrayBuffer,
    }),
  });
  for (const at of ["5/16/10", "7/67/42", "0/0/0"]) {
    const [z, x, y] = at.split("/").map(Number) as [number, number, number];
    const response = await get(`tiles/${rev}/${at}`);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toMatch(/immutable/);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(
      new Uint8Array((await whole.getZxy(z, x, y))?.data as ArrayBuffer),
    );
  }
  expect((await get(`tiles/${rev}/7/0/0`)).status).toBe(404);
  expect((await get(`tiles/${rev}/15/99999/0`)).status).toBe(404);

  const style = (await (await get(`styles/${rev}/dark/fr.json`)).json()) as {
    sources: { base: { tiles: string[]; maxzoom: number; attribution: string } };
  };
  expect(style.sources.base).toMatchObject({ maxzoom: 7 });
  expect(style.sources.base.attribution).toMatch(/© OpenStreetMap contributors/);
  // every address in it is the fragment's own
  expect(JSON.stringify(style)).not.toMatch(/https?:/);
  expect(await (await get("fonts/Noto%20Sans%20Regular/256-511.pbf")).text()).toMatch(/256-511/);
  const none = await get("fonts/Noto%20Sans%20Regular/512-767.pbf");
  expect([none.status, (await none.arrayBuffer()).byteLength]).toEqual([200, 0]);
  expect((await get("fonts/Comic%20Sans/0-255.pbf")).status).toBe(404);
  expect((await get("sprites/light@2x.png")).headers.get("content-type")).toBe("image/png");
  expect(await (await get("licenses/fonts.txt")).text()).toMatch(/SIL OPEN FONT/);
  expect(await (await get("licenses/data.txt")).text()).toMatch(/Open\s+Database License/);
  expect(asked).toEqual([]);
  expect((await get(`tiles/${rev}/0/0/0`, "mallory")).status).toBeGreaterThanOrEqual(403);

  expect(await run.removeRegion({ id: region.id, confirm: false })).toEqual({ removed: true });
  expect((await run.listRegions()).regions).toEqual([]);
  expect((await get("tiles/new/0/0/0")).status).toBe(404);
  await expect(run.removeRegion({ id: region.id, confirm: false })).rejects.toMatchObject({
    code: "not-found",
  });
}, 60_000);

test("the heights of a region are downloaded beside its streets, with who measured them", async () => {
  const { app, run, get, ended } = await application();
  const streets = await run.downloadRegion({ area: "Germany", detail: 7 });
  await ended(streets.job);
  const wanted = { area: "Germany", heights: true };
  const plan = await run.planRegion(wanted);
  // as near as they are measured
  expect(plan).toMatchObject({ ...{ heights: true, detail: 7, made: "2026-09-11" } });
  expect(plan).not.toHaveProperty("here");
  asked = [];
  const { job, region } = await run.downloadRegion(wanted);
  expect(region).toMatchObject({ heights: true, bytes: plan.bytes });
  await ended(job);
  expect(asked.filter((url) => url.includes("/assets/"))).toEqual([]);
  const { regions } = await run.listRegions();
  expect(regions.map((r) => [r.name, r.heights ?? false, r.state])).toEqual([
    ["Germany", false, "ready"],
    ["Germany", true, "ready"],
  ]);
  await expect(run.downloadRegion(wanted)).rejects.toMatchObject({ code: "exists" });

  away = true;
  app.sleep();
  const { surfaceId } = await run.showBaseMaps({});
  const page = new Subscriber("page", await app.connect());
  await page.until(() => page.model(surfaceId)?.drawn);
  const { relief, deepest } = page.model(surfaceId).drawn as api.Drawn;
  expect(relief).toMatchObject({
    deepest: 7,
    credits: "© Heights",
    link: "https://heights.example/who",
  });
  expect(deepest).toBe(7);
  const picture = await get(`heights/${relief?.rev}/7/67/42`);
  expect([picture.status, picture.headers.get("content-type")]).toEqual([200, "image/webp"]);
  expect(await picture.text()).toMatch(/^7\/67\/42 land/);
  expect((await get(`heights/${relief?.rev}/7/0/0`)).status).toBe(404);
  expect(await (await get(api.HEIGHTS_SOURCES)).json()).toEqual([{ source: "a", license: "CC0" }]);

  // another file has its own list, and both are named
  away = false;
  const own = { key: `${api.ID}/${api.HEIGHTS}`, value: `${WORLD}/more/heights.pmtiles` };
  await app.run(SetSetting, { ...own, scope: "user" });
  await ended((await run.downloadRegion({ area: "Kenya", heights: true, detail: 5 })).job);
  const both = await get(api.HEIGHTS_SOURCES);
  expect(both.headers.get("cache-control")).toBe("no-cache");
  expect(((await both.json()) as { source: string }[]).map((s) => s.source).sort()).toEqual([
    ...["a", "b"],
  ]);
  for (const { id, name } of (await run.listRegions()).regions)
    if (name === "Kenya") await run.removeRegion({ id, confirm: false });

  // each goes without the other
  await run.removeRegion({ id: region.id, confirm: false });
  expect((await run.listRegions()).regions).toMatchObject([{ id: streets.region.id }]);
  expect((await get(`heights/${relief?.rev}/0/0/0`)).status).toBe(404);
}, 60_000);

test("a file of something else is no source of heights, nor of streets", async () => {
  const { app, run } = await application();
  const from = (key: string, file: string) =>
    app.run(SetSetting, { key: `${api.ID}/${key}`, value: `${WORLD}/${file}`, scope: "user" });
  await from(api.HEIGHTS, "world.pmtiles");
  await from(api.SOURCE, "heights.pmtiles");
  for (const heights of [true, false])
    await expect(run.planRegion({ area: "Kenya", detail: 5, heights })).rejects.toMatchObject({
      code: "no-source",
    });
}, 60_000);

test("what can't be downloaded says why", async () => {
  const { run, ended } = await application();
  const refused = (wanted: object) => run.planRegion(wanted as never);
  await expect(refused({ area: "Nowhereville" })).rejects.toMatchObject({ code: "no-area" });
  await expect(refused({})).rejects.toMatchObject({ code: "no-box" });
  await expect(refused({ area: "Russia", detail: 15 })).rejects.toMatchObject({
    code: "too-large",
  });
  expect(asked).toEqual([]);
  await expect(refused({ box: [100, -60, 120, -50], detail: 7 })).resolves.toMatchObject({
    tiles: 1,
  });
  // the fonts are here from the first on: they are not asked for again
  const { job } = await run.downloadRegion({ area: "Germany", detail: 7 });
  await expect(run.downloadRegion({ area: "Germany", detail: 7 })).rejects.toMatchObject({
    code: "exists",
  });
  await ended(job);
  await expect(run.downloadRegion({ area: "Berlin, Germany", detail: 6 })).rejects.toMatchObject({
    code: "exists",
    data: { name: "Germany" },
  });
  asked = [];
  await ended((await run.downloadRegion({ area: "Kenya", detail: 7 })).job);
  expect(asked.filter((url) => url.includes("/assets/"))).toEqual([]);
  away = true;
  await expect(refused({ area: "Spain" })).rejects.toMatchObject({
    code: "no-source",
    data: { host: "world.example" },
  });
}, 60_000);

test("two applications of one host share a base map", async () => {
  const { app, run, ended } = await application();
  await ended((await run.downloadRegion({ area: "Germany", detail: 7 })).job);
  await app.host.api("runtime", "bob/maps", "create", {
    id: "bob/maps",
    owner: "bob",
    application: app.application.id,
  });
  const list = await app.host.api("runtime", "bob/maps", "run", api.ListRegions.id, {});
  expect(list).toMatchObject({ regions: [{ name: "Germany", state: "ready" }] });
}, 60_000);

test("newer data is another region, drawn as soon as it is here", async () => {
  const { run, ended } = await application();
  await ended((await run.downloadRegion({ area: "Germany", detail: 7 })).job);
  const before = world;
  try {
    world = await worldFile(7, "2027-01-01");
    const plan = await run.planRegion({ area: "Germany", detail: 7 });
    expect([plan.made, plan.here]).toEqual(["2027-01-01", undefined]);
    await ended((await run.downloadRegion({ area: "Germany", detail: 7 })).job);
    const { regions } = await run.listRegions();
    expect(regions.map((r) => r.made)).toEqual(["2027-01-01", "2026-12-30"]);
    expect(await run.planRegion({ area: "Germany", detail: 7 })).toMatchObject({ here: "Germany" });
  } finally {
    world = before;
  }
}, 60_000);

test("an address in the workspace's settings, which every editor may write, is not asked", async () => {
  const { app, run, ended } = await application();
  for (const key of [api.SOURCE, api.ASSETS])
    await app.run(SetSetting, {
      key: `${api.ID}/${key}`,
      value: `${WORLD}/evil`,
      scope: "workspace",
    });
  await ended((await run.downloadRegion({ area: "Germany", detail: 7 })).job);
  expect(asked.length).toBeGreaterThan(0);
  expect(asked.filter((url) => url.includes("evil"))).toEqual([]);
  // the owner's own is
  await app.run(SetSetting, {
    key: `${api.ID}/${api.SOURCE}`,
    value: `${WORLD}/mine`,
    scope: "user",
  });
  await expect(run.planRegion({ area: "Kenya" })).rejects.toMatchObject({ code: "no-source" });
  expect(asked.at(-1)).toBe(`${WORLD}/mine`);
}, 60_000);

test("agents may plan and download, and every command is under the fragment's id", async () => {
  const { app } = await application();
  const tools = ((await app.call("tools")) as { name: string }[]).map((t) => t.name);
  for (const name of ["list", "find-area", "plan", "download", "remove"])
    expect(tools).toContain(`org_statewalker_map-archives__${name}`);
});
