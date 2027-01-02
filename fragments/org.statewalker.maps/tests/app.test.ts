// Maps in an application: made, read and changed as whoever asks, opened in their editor and shown in a
// note, each page told of every change.

import "@statewalker/core.host.node/backends";
import { Subscriber } from "@statewalker/core.host/testing";
import { testApplication } from "@statewalker/core.host.node/testing";
import { commandsOf, withServer } from "@statewalker/core.sdk";
import geoLayers from "@statewalker/fragment.geo-layers";
import { ChangeShapes } from "@statewalker/fragment.geo-layers/api";
import { server as geoLayersServer } from "@statewalker/fragment.geo-layers/server";
import baseMaps from "@statewalker/fragment.map-archives";
import { server as baseMapsServer } from "@statewalker/fragment.map-archives/server";
import filesRuntime from "@statewalker/system.files";
import { EditorsFor, OpenResource, ReadFile, WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import jobs from "@statewalker/system.jobs";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { expect, test, vi } from "vitest";
import * as api from "../src/api.js";
import maps from "../src/index.js";
import texts from "../src/l10n/index.js";
import type { MapModel } from "../src/views.js";

const TRIP = "resource://notes/trip.map.json";

async function application() {
  const app = await testApplication(
    [
      l10n,
      workbench,
      jobs,
      withServer(filesRuntime, filesServer),
      withServer(baseMaps, baseMapsServer),
      withServer(geoLayers, geoLayersServer),
      maps,
      texts,
    ],
    { owner: "alice" },
  );
  return {
    app,
    run: commandsOf(app, api),
    as: (user: string) =>
      commandsOf({ run: (token, args) => app.runAs(user, token, args) } as typeof app, api),
  };
}

test("an agent makes a map of a town, puts places on it, and takes a change back", async () => {
  const { app, run } = await application();
  const made = await run.newMap({
    file: TRIP,
    title: "Our trip",
    area: "Paris",
    places: [{ id: "tower", at: [2.2945, 48.8584], name: "Eiffel Tower" }],
  });
  expect(made).toEqual({ file: TRIP, ids: ["tower"], layers: [] });
  const { map } = await run.readMap({ file: TRIP });
  expect(map).toMatchObject({ title: "Our trip", look: "auto" });
  expect(map.center[0]).toBeCloseTo(2.33, 1);
  expect(map.zoom).toBeGreaterThan(8);

  const { ids, undo } = await run.changeMap({
    file: TRIP,
    put: [{ at: [2.3376, 48.8606], name: "Louvre" }],
    look: "dark",
  });
  expect(ids).toHaveLength(1);
  expect((await run.readMap({ file: TRIP })).map.places).toHaveLength(2);
  await run.changeMap({ file: TRIP, ...undo });
  expect((await run.readMap({ file: TRIP })).map).toEqual(map);

  const refused = (work: Promise<unknown>, code: string) =>
    expect(work).rejects.toMatchObject({ code });
  await refused(run.newMap({ file: TRIP }), "exists");
  await refused(run.newMap({ file: "resource://notes/a.json" }), "not-a-map");
  await refused(
    run.newMap({ file: "resource://notes/b.map.json", area: "Nowhereville" }),
    "no-area",
  );
  await refused(run.newMap({}), "no-name");
  await refused(run.readMap({ file: "resource://notes/b.map.json" }), "not-found");
  await refused(run.changeMap({ file: TRIP, put: [{ name: "Where?" }] }), "no-at");
  await app.run(WriteFile, { uri: TRIP, text: "nothing" });
  await refused(run.changeMap({ file: TRIP, zoom: 3 }), "unreadable");
  expect(await app.run(ReadFile, { uri: TRIP })).toMatchObject({ text: "nothing" });
});

test("many changes at once are all in the file, and who may not write changes nothing", async () => {
  const { run, as, app } = await application();
  await run.newMap({ file: TRIP });
  await Promise.all(
    Array.from({ length: 20 }, (_, i) =>
      run.changeMap({ file: TRIP, put: [{ id: `p${i}`, at: [i, i] }] }),
    ),
  );
  expect((await run.readMap({ file: TRIP })).map.places).toHaveLength(20);
  await app.call("share", "bob", "viewer");
  expect((await as("bob").readMap({ file: TRIP })).map.places).toHaveLength(20);
  await expect(as("bob").changeMap({ file: TRIP, zoom: 2 })).rejects.toThrow();
  await expect(as("eve").readMap({ file: TRIP })).rejects.toThrow();
});

test("its file opens in the map's editor, which shows each change and says what is wrong", async () => {
  const { app, run } = await application();
  await run.newMap({ file: TRIP, center: [2, 48], zoom: 9 });
  const { editors } = (await app.run(EditorsFor, { uri: TRIP })) as {
    editors: { id: string; default?: boolean }[];
  };
  expect(editors[0]).toMatchObject({ id: api.EDITOR, default: true });
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = (await app.run(OpenResource, { uri: TRIP })) as { surfaceId: string };
  await tab.until(() => tab.model(surfaceId)?.map);
  const model = () => tab.model(surfaceId) as unknown as MapModel;
  expect(model()).toMatchObject({
    title: "trip.map.json",
    problem: "",
    locked: false,
    map: { center: [2, 48], zoom: 9, places: [] },
    drawn: { credits: expect.stringContaining("OpenStreetMap") },
  });
  await run.changeMap({ file: TRIP, put: [{ id: "a", at: [2, 48] }] });
  await tab.until(() => model().map?.places.length === 1);
  await app.run(WriteFile, { uri: TRIP, text: "{" });
  await tab.until(() => model().problem && !model().map);
  await app.run(WriteFile, { uri: TRIP, text: "" });
  await tab.until(() => !model().problem && model().map);
});

test("a GeoJSON file is a layer: put, colored, taken back, and every page follows its shapes", async () => {
  const { app, run } = await application();
  const point = (x: number, use: string) => ({
    type: "Feature",
    properties: { use },
    geometry: { type: "Point", coordinates: [x, 48] },
  });
  const file = "resource://notes/data/shops.geojson";
  const shops = (...features: object[]) =>
    app.run(WriteFile, {
      uri: file,
      text: JSON.stringify({ type: "FeatureCollection", features }),
    });
  await shops(point(2, "books"), point(3, "bread"));
  const made = await run.newMap({ file: TRIP, layers: [{ file, by: "use" }] });
  const [id = ""] = "layers" in made ? made.layers : [];
  // told as a path: the map may go elsewhere with its folder
  const layer = { id, file: "data/shops.geojson", by: "use" };
  expect((await run.readMap({ file: TRIP })).map.layers).toEqual([layer]);

  const { undo } = await run.changeMap({
    file: TRIP,
    layers: [
      { id, by: "", color: "#ff0000" },
      { file: "data/shops.geojson", index: 0 },
    ],
  });
  const { layers } = (await run.readMap({ file: TRIP })).map;
  expect(layers.map(({ id }) => id).indexOf(id)).toBe(1);
  expect(layers[1]).toEqual({ id, file: layer.file, color: "#ff0000" });
  await run.changeMap({ file: TRIP, ...undo });
  expect((await run.readMap({ file: TRIP })).map.layers).toEqual([layer]);
  const gone = await run.changeMap({ file: TRIP, removeLayers: [id] });
  expect((await run.readMap({ file: TRIP })).map.layers).toEqual([]);
  await run.changeMap({ file: TRIP, ...gone.undo });
  expect((await run.readMap({ file: TRIP })).map.layers).toEqual([layer]);

  const bad = (its: object) => run.changeMap({ file: TRIP, layers: [its] });
  await expect(bad({ by: "use" })).rejects.toMatchObject({ code: "no-file" });
  await expect(bad({ file: "data/none.geojson" })).rejects.toMatchObject({
    code: "bad-layer",
    data: { reason: 'No file "none.geojson"' },
  });
  await expect(bad({ file: "https://example.com/a.geojson" })).rejects.toMatchObject({
    code: "bad-layer",
  });

  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = (await app.run(OpenResource, { uri: TRIP })) as { surfaceId: string };
  const shown = () => (tab.model(surfaceId) as MapModel | undefined)?.layers?.[0];
  await vi.waitFor(() => expect(shown()?.tiles).toMatch(/^fragment:.*tiles/));
  const { tiles, rev = 0 } = shown() ?? {};
  await app.run(ChangeShapes, { file, put: [{ id: "1", properties: { use: "toys" } }] });
  await vi.waitFor(() => expect(shown()?.rev).toBe(rev + 1));
  await shops(point(2, "books"));
  await vi.waitFor(() => expect(shown()?.rev).toBeGreaterThan(rev + 1));
  expect(shown()?.tiles).toBe(tiles);
  await app.run(WriteFile, { uri: file, text: "{" });
  await vi.waitFor(() => expect(shown()?.problem).toContain("can't be read"));
});
