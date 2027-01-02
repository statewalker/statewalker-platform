// What a person does with the places of their perspective: the commands the page runs for it.

import {
  DeletePerspective,
  PlaceViews,
  SavePerspective,
  SharePerspective,
} from "@statewalker/system.workbench/api";
import type { ClientStub } from "@statewalker/webrun-views";
import { beforeEach, expect, it, vi } from "vitest";
import { appPlaces } from "../../src/shell/app-places.js";
import { arrangeViews, ownEntries, placeEntries, resetViews } from "../../src/shell/own-places.js";
import type { Picker, PickerItem } from "../../src/shell/picker.js";

const shown = vi.hoisted(() => ({ picker: undefined as unknown }));
vi.mock("../../src/shell/picker.js", () => ({
  openPicker: (picker: unknown) => {
    shown.picker = picker;
  },
}));

const PLACES = [
  { id: "files", title: "Files", icon: "files", views: ["x/explorer"] },
  { id: "build", title: { en: "Build", fr: "Construire" }, icon: "hammer", views: ["x/git"] },
];
const item = (name: string) => ({ command: `x/${name}`, title: name });
const OWN = "workbench-dialogs-cleo";

function page(level = "write") {
  const sent: unknown[] = [];
  const models: Record<string, object> = {
    workbench: {
      menus: { bar: [{ id: "view", items: [item("explorer"), item("git"), item("theme")] }] },
    },
    [OWN]: { level, placeable: ["x/explorer", "x/git"] },
    "git:1": { surface: { by: "x/git" } },
  };
  const client = {
    surfaceIds: () => Object.keys(models),
    model: (id: string) => models[id],
    run: vi.fn(async (id: string, { name, context }: { name: string; context?: object }) => {
      const { command, args } = (context ?? {}) as { command?: string; args?: object };
      sent.push(command ? [command, args] : [id, name]);
    }),
  } as unknown as ClientStub;
  return { client, sent };
}
const texts = {
  t: (_: string, english: string, params: Record<string, unknown> = {}) =>
    english.replace(/\{(\w+)\}/g, (_, name) => String(params[name])),
  locale: "fr",
};
const perspective = { id: "app", title: "App", icon: "code", places: PLACES };
const mine = { ...perspective, id: "own:1", title: "Mine", mine: true, shared: false, without: [] };

beforeEach(() => {
  localStorage.clear();
  appPlaces.start({ places: PLACES, perspectives: [perspective] }, "alice/own");
});

it("a view goes to another place, and is shown in none when it is taken out of the last", () => {
  const { client, sent } = page();
  // no view: nothing to place
  expect(placeEntries(client, "x/theme", texts)).toEqual([]);
  expect(placeEntries(client, undefined, texts)).toEqual([]);
  const [files, build] = placeEntries(client, "x/git", texts);
  expect([files, build]).toMatchObject([
    { label: "Files" },
    { label: "Construire", icon: "check" },
  ]);
  files?.onSelect();
  expect(sent.splice(0)).toEqual([
    [PlaceViews.id, { perspective: "app", views: { "x/git": ["files", "build"] } }],
  ]);
  build?.onSelect();
  expect(sent.splice(0)).toEqual([[PlaceViews.id, { perspective: "app", views: { "x/git": [] } }]]);
  // open still, as others may look at it, and in no place here
  expect(appPlaces.of("git:1", "x/git")).toEqual(["build"]);
  appPlaces.own({ perspectives: [], placed: { app: { "x/git": [] } } });
  appPlaces.settle([{ id: "git:1", by: "x/git" }]);
  expect(appPlaces.of("git:1", "x/git")).toEqual([]);
  appPlaces.own({ perspectives: [], placed: {} });
  // as the application has them: nothing to put back
  resetViews(client);
  expect(sent).toEqual([]);
  appPlaces.own({ perspectives: [], placed: { app: { "x/git": ["files"] } } });
  resetViews(client);
  expect(sent).toEqual([[PlaceViews.id, { perspective: "app", views: {} }]]);
});

it("the places are saved under a name; one's own alone is shared and deleted", () => {
  const { client, sent } = page();
  const choose = (at: Parameters<typeof ownEntries>[0], label: string) =>
    ownEntries(at, texts)
      .find((entry) => entry.label === label)
      ?.onSelect();
  const labels = (at: ClientStub) => ownEntries(at, texts).map(({ label }) => label);
  appPlaces.own({ perspectives: [mine], placed: { app: { "x/git": ["files"] } } });
  const all = ["Arrange Views in Places…", "Save as a Perspective…"];
  expect(labels(client)).toEqual(all);
  choose(client, "Save as a Perspective…");
  expect(sent.splice(0)).toEqual([
    [
      SavePerspective.id,
      {
        icon: "code",
        places: [{ ...PLACES[0], views: ["x/explorer", "x/git"] }],
        without: ["x/git"],
      },
    ],
  ]);
  appPlaces.choose("own:1", []);
  expect(labels(client)).toEqual([...all, "Share “Mine” with the Workspace", "Delete “Mine”…"]);
  choose(client, "Share “Mine” with the Workspace");
  choose(client, "Delete “Mine”…");
  expect(sent).toEqual([
    [SharePerspective.id, { perspective: "own:1", shared: true }],
    [DeletePerspective.id, { perspective: "own:1" }],
  ]);
  // who only reads here shares nothing
  expect(labels(page("read").client)).toEqual([...all, "Delete “Mine”…"]);
  appPlaces.own({ perspectives: [{ ...mine, mine: false, shared: true }], placed: {} });
  expect(labels(client)).toEqual(all);
});

it("the views to arrange come by name, each with its place and the view it is a tab of", async () => {
  const { client } = page();
  const about = { title: "About This File", icon: "info", tabs: ["x/git"] };
  const places = [{ ...PLACES[1], title: "Files", views: [about, "x/explorer"] }] as typeof PLACES;
  appPlaces.start({ places, perspectives: [{ ...perspective, places }] }, "alice/arrange");
  const model = client.model("workbench") as { menus: { bar: { items: object[] }[] } };
  model.menus.bar[0]?.items.reverse();
  arrangeViews(client, texts);
  const items = (await (shown.picker as Picker).items()) as PickerItem[];
  expect(items.map(({ label, detail }) => [label, detail])).toEqual([
    ["explorer", "Files"],
    ["git", "Files › About This File"],
  ]);
});
