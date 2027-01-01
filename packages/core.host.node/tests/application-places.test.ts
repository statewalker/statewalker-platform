// An application's places (`Application.places`): `describe()` gives them with the views this
// runtime can show, and a view tells its page the command that opened it when a place names it.

import { Subscriber } from "@statewalker/core.host/testing";
import {
  type Application,
  type Ctx,
  command,
  commandToken,
  defineFragment,
  newCatalog,
  Views,
  viewType,
} from "@statewalker/core.sdk";
import { text } from "@statewalker/core.sdk/a2ui";
import { s } from "@statewalker/core.sdk/schema";
import { expect, test, vi } from "vitest";
import { localHost } from "../src/index.js";

const ID = "com.acme.lists";
const Opened = s.object({ surfaceId: s.string() });
const show = (name: string) =>
  commandToken(`${ID}/${name}`, { title: name, access: "read", output: Opened });
const [ShowList, FindInList, ShowLog] = [show("show-list"), show("find"), show("show-log")];
/** Answers with a view that it had another command open. */
const ShowAll = show("show-all");

const lists = defineFragment({
  id: ID,
  contributes: [
    ...(["list", "log"] as const).map((name) =>
      viewType({
        type: `${ID}/${name}`,
        title: name,
        data: [],
        components: () => [text("root", name)],
      }),
    ),
    command(ShowList, (ctx) => open(ctx, "list")),
    command(FindInList, (ctx) => open(ctx, "list")),
    command(ShowLog, (ctx) => open(ctx, "log")),
    command(ShowAll, (ctx) => ctx.runtime.run(ShowLog, {})),
  ],
});
const open = async (ctx: Pick<Ctx, "get">, name: string) => ({
  surfaceId: await ctx.get(Views).open({ id: name, type: `${ID}/${name}` }),
});

const RT = "alice/places";
const app: Application = {
  id: "com.acme.app",
  version: "1.0.0",
  fragments: [ID],
  places: [
    { id: "lists", title: { en: "Lists", fr: "Listes" }, icon: "list-todo", views: [ShowList.id] },
    { id: "mixed", title: "Mixed", icon: "folder", views: ["com.acme.gone/show", ShowList.id] },
    {
      id: "all",
      title: "All",
      icon: "folder",
      views: [{ command: ShowAll.id, place: { zone: "side" } }],
    },
    { id: "gone", title: "Gone", icon: "folder", views: ["com.acme.gone/show"] },
  ],
};

test("the places come with the views that can be shown; a view tells the command a place names", async () => {
  const h = localHost(newCatalog([app], [lists]));
  await h.api("runtime", RT, "create", { id: RT, owner: "alice", application: app.id });
  expect(await h.api("runtime", RT, "describe")).toMatchObject({
    places: [app.places?.[0], { id: "mixed", views: [ShowList.id] }, app.places?.[2]],
  });
  const tab = new Subscriber("tab", h.connect(RT));
  const surface = (id: string) => (tab.model(id) as { surface?: { by?: string } })?.surface;
  // a command that no place names says nothing of itself
  await h.api("runtime", RT, "run", FindInList.id, {});
  await h.api("runtime", RT, "run", ShowLog.id, {});
  await vi.waitFor(() => expect(surface("log")).toBeDefined());
  expect(surface("list")).not.toHaveProperty("by");
  expect(surface("log")).not.toHaveProperty("by");
  // open already, it is the place's from now on, and after a sleep
  await h.api("runtime", RT, "run", ShowList.id, {});
  await vi.waitFor(() => expect(surface("list")).toHaveProperty("by", ShowList.id));
  await h.api("runtime", RT, "run", FindInList.id, {});
  expect(surface("list")).toHaveProperty("by", ShowList.id);
  // whoever opened it
  await h.api("runtime", RT, "run", ShowAll.id, {});
  await vi.waitFor(() => expect(surface("log")).toHaveProperty("by", ShowAll.id));
  h.sleep();
  const again = new Subscriber("again", h.connect(RT));
  await vi.waitFor(() =>
    expect((again.model("list") as { surface?: object })?.surface).toHaveProperty(
      "by",
      ShowList.id,
    ),
  );
  h.sleep();
});

test("two places of one name are refused", () => {
  const places = [app.places?.[0], app.places?.[0]] as Application["places"];
  expect(() => newCatalog([{ ...app, ...(places ? { places } : {}) }], [lists])).toThrow(
    'two places are called "lists"',
  );
});
