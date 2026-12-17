// The runtime's view hub on shared-views: objects published once, one surface per object on
// every connection, writes and actions coming back from any of them, the app's values read-only.

import { commandToken } from "@statewalker/core.kernel";
import { bind, button, column, field, text } from "@statewalker/core.kernel/a2ui";
import type { ViewType } from "@statewalker/core.kernel/views";
import { expect, test } from "vitest";
import { RuntimeViews } from "../src/index.js";
import { Subscriber } from "../src/testing.js";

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
  expect(woken.hub.get("n1")?.fields.name?.value).toBe("draft");
  expect(woken.hub.get("n1")?.fields.title?.value).toBe("Note 1");
});

test("waking does not write a saved editor's old text over a write made while asleep", async () => {
  // An editor's `load` reads its text from the file; the snapshot must not bring the old text
  // back and autosave it (the merge gate on statewalker/statewalker-platform#213).
  const disk = { text: "v1" };
  const Editor: ViewType = {
    type: "editor",
    fields: ["text"],
    data: [],
    async load(view) {
      view.fields.text = disk.text;
    },
    components: () => [text("root", "editor")],
    actions: {
      save: async ({ object }) => {
        disk.text = String(object.fields.text);
      },
    },
    autosave: "save",
  };
  const make = () => new RuntimeViews((t) => (t === "editor" ? Editor : undefined), {} as never);
  const views = make();
  await views.open({ id: "e1", type: "editor" });
  const snapshot = JSON.parse(JSON.stringify(views.snapshot()));
  disk.text = "v2 written while asleep";
  const woken = make();
  await woken.restore(snapshot);
  await new Promise((r) => setTimeout(r, 800));
  expect(disk.text).toBe("v2 written while asleep");
  expect(woken.get("e1")?.fields.text).toBe("v2 written while asleep");
});
