// The view hub and its wire: objects published once, one surface per object on every connection,
// writes and actions coming back from any of them.

import { expect, test } from "vitest";
import { bind, button, column, field, text } from "../src/a2ui/messages.ts";
import { commandToken } from "../src/model/tokens.ts";
import { ViewClient } from "../src/views/client.ts";
import { serve } from "../src/views/serve.ts";
import { ViewHub, type ViewType } from "../src/views/view-hub.ts";

const Rename = commandToken<Record<string, never>, void>("rename");

const Note: ViewType = {
  type: "note",
  fields: ["name"],
  async load(object) {
    object.data.title = `Note ${object.params.n}`;
    object.fields.name ??= "untitled";
  },
  components: () => [
    column("root", ["title", "name", "rename"]),
    text("title", bind("/title")),
    field("name", "Name", bind("/name")),
    button("rename", "Rename", Rename, {}),
  ],
  actions: {
    rename: async ({ object, by }) => {
      object.data.renamed = `${object.fields.name} (renamed by ${by})`; // load keeps it
    },
    fail: async () => {
      throw new Error("nope");
    },
  },
};

function setup() {
  const hub = new ViewHub({ type: (t) => (t === "note" ? Note : undefined), scope: {} as never });
  const connect = (clientId: string, known: string[] = []) => {
    const { port1, port2 } = new MessageChannel();
    const stop = serve(hub, port1);
    const client = new ViewClient(clientId, port2);
    client.hello(known);
    return {
      client,
      stop,
      close: () => {
        port1.close();
        port2.close();
      },
    };
  };
  return { hub, connect };
}

const tick = () => new Promise((r) => setTimeout(r, 20));

test("one object, one surface on every connection, published and removed", async () => {
  const { hub, connect } = setup();
  const a = connect("tab-a");
  await hub.open({ id: "n1", type: "note", params: { n: 1 } });
  const b = connect("tab-b"); // connects later: gets the surface on hello
  await tick();
  for (const { client } of [a, b]) {
    expect(client.model("n1")).toMatchObject({ title: "Note 1", name: "untitled" });
    expect(client.components("n1").map((c) => c.id)).toContain("rename");
  }
  hub.remove("n1");
  await tick();
  expect(a.client.surfaces()).toEqual([]);
  expect(b.client.surfaces()).toEqual([]);
});

test("a write from one connection reaches the other; an action changes data for all", async () => {
  const { hub, connect } = setup();
  await hub.open({ id: "n1", type: "note", params: { n: 1 } });
  const a = connect("tab-a");
  const b = connect("agent");
  await tick();
  expect(await a.client.write("n1", "/name", "Zurich")).toEqual({ ok: true });
  await tick();
  expect(b.client.model("n1").name).toBe("Zurich");
  expect(await b.client.act("n1", "rename")).toEqual({ ok: true });
  await tick();
  expect(a.client.model("n1").renamed).toBe("Zurich (renamed by agent)");
});

test("refusals go to the one who asked", async () => {
  const { hub, connect } = setup();
  await hub.open({ id: "n1", type: "note", params: { n: 1 } });
  const a = connect("tab-a");
  await tick();
  expect(await a.client.write("n1", "/title", "x")).toMatchObject({ ok: false });
  expect(await a.client.write("nope", "/name", "x")).toMatchObject({ ok: false });
  expect(await a.client.act("n1", "fail")).toEqual({ ok: false, error: "nope" });
});

test("close is every object's action; a reconnect resumes known surfaces and drops gone ones", async () => {
  const { hub, connect } = setup();
  await hub.open({ id: "n1", type: "note", params: { n: 1 } });
  await hub.open({ id: "n2", type: "note", params: { n: 2 } });
  const a = connect("tab-a");
  await tick();
  expect(await a.client.act("n2", "close")).toEqual({ ok: true });
  a.stop();
  a.close();
  const again = connect("tab-a", ["n1", "n2"]);
  await tick();
  expect(again.client.deleted).toEqual(["n2"]);
  expect(again.client.created).toEqual([]); // n1 resumed: components and data, no createSurface
  expect(again.client.model("n1").title).toBe("Note 1");
});

test("snapshot and restore keep the objects and their field values", async () => {
  const { hub } = setup();
  await hub.open({ id: "n1", type: "note", params: { n: 1 } });
  hub.write({ id: "n1", field: "name", value: "draft", by: "x" });
  const snapshot = JSON.parse(JSON.stringify(hub.snapshot()));
  const { hub: woken } = setup();
  await woken.restore(snapshot);
  expect(woken.get("n1")?.fields.name).toBe("draft");
  expect(woken.get("n1")?.data.title).toBe("Note 1");
});
