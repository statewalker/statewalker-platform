// The runtime's view hub on shared-views: objects published once, one surface per object on
// every connection, writes and actions coming back from any of them, the app's values read-only.

import { commandToken } from "@statewalker/core.kernel";
import { expect, test } from "vitest";
import { bind, button, column, field, text } from "../src/a2ui/messages.ts";
import { RuntimeViews, type ViewType } from "../src/views/runtime-views.ts";
import { Subscriber } from "../src/views/subscriber.ts";

const Rename = commandToken<Record<string, never>, void>("rename");

const Note: ViewType = {
  type: "note",
  fields: ["name"],
  data: ["title", "renamed"],
  async load(view) {
    view.data.title = `Note ${view.params.n}`;
    view.fields.name ??= "untitled";
  },
  components: () => [
    column("root", ["title", "name", "rename"]),
    text("title", bind("/title")),
    field("name", "Name", bind("/name")),
    button("rename", "Rename", Rename, {}),
  ],
  actions: {
    rename: async ({ object, by }) => {
      object.data.renamed = `${object.fields.name} (renamed by ${by})`;
    },
    fail: async () => {
      throw new Error("nope");
    },
  },
};

function setup() {
  const views = new RuntimeViews((t) => (t === "note" ? Note : undefined), {} as never);
  const ports: MessagePort[] = [];
  const connect = (clientId: string) => {
    const { port1, port2 } = new MessageChannel();
    ports.push(port1, port2);
    const stop = views.serve(port1);
    return { client: new Subscriber(clientId, port2), stop };
  };
  const close = () => {
    for (const p of ports) p.close();
  };
  return { views, connect, close };
}

test("one object, one surface on every connection, published and removed", async () => {
  const { views, connect, close } = setup();
  const a = connect("tab-a");
  await views.open({ id: "n1", type: "note", params: { n: 1 } });
  const b = connect("tab-b"); // connects later: gets the surface on hello
  for (const { client } of [a, b]) {
    await client.until(() => client.model("n1")?.title);
    expect(client.model("n1")).toMatchObject({ title: "Note 1", name: "untitled" });
    expect(client.components("n1").map((c) => c.id)).toContain("rename");
  }
  views.remove("n1");
  await a.client.until(() => !a.client.surfaces().length);
  await b.client.until(() => !b.client.surfaces().length);
  close();
});

test("a write from one connection reaches the other; an action's result reaches all", async () => {
  const { views, connect, close } = setup();
  await views.open({ id: "n1", type: "note", params: { n: 1 } });
  const a = connect("tab-a");
  const b = connect("agent");
  await a.client.until(() => a.client.model("n1"));
  expect(await a.client.write("n1", "/name", "Zurich")).toEqual({ ok: true });
  await b.client.until(() => b.client.model("n1")?.name === "Zurich");
  expect(await b.client.act("n1", "rename")).toEqual({ ok: true });
  await a.client.until(() => a.client.model("n1").renamed === "Zurich (renamed by agent)");
  close();
});

test("the app's values are read-only to subscribers; refusals go to the one who asked", async () => {
  const { views, connect, close } = setup();
  await views.open({ id: "n1", type: "note", params: { n: 1 } });
  const a = connect("tab-a");
  await a.client.until(() => a.client.model("n1"));
  expect(await a.client.write("n1", "/title", "x")).toEqual({ ok: false, error: "title" });
  expect(await a.client.act("n1", "fail")).toEqual({
    ok: false,
    error: "the handler failed: nope",
  });
  close();
});

test("close is every object's action; a reconnect resumes known surfaces and drops gone ones", async () => {
  const { views, connect, close } = setup();
  await views.open({ id: "n1", type: "note", params: { n: 1 } });
  await views.open({ id: "n2", type: "note", params: { n: 2 } });
  const a = connect("tab-a");
  await a.client.until(() => a.client.surfaces().length === 2);
  a.stop();
  views.remove("n2"); // while a is away
  const { port1, port2 } = new MessageChannel();
  views.serve(port1);
  a.client.reconnect(port2);
  await a.client.until(() => a.client.surfaces().length === 1);
  expect(a.client.created).toEqual([]); // n1 resumed: no createSurface again
  expect(await a.client.act("n1", "close")).toEqual({ ok: true });
  await a.client.until(() => !a.client.surfaces().length);
  port1.close();
  port2.close();
  close();
});

test("snapshot and restore keep the objects and their subscriber fields", async () => {
  const { views } = setup();
  await views.open({ id: "n1", type: "note", params: { n: 1 } });
  views.hub.write({ id: "n1", field: "name", value: "draft", by: "x" });
  const snapshot = JSON.parse(JSON.stringify(views.snapshot()));
  const { views: woken } = setup();
  await woken.restore(snapshot);
  expect(woken.hub.get("n1")?.fields.name.value).toBe("draft");
  expect(woken.hub.get("n1")?.fields.title.value).toBe("Note 1");
});
