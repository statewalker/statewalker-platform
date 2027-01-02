// The runtime's view hub on shared-views: objects published once, one surface per object on
// every connection, writes and actions coming back from any of them, the app's values read-only.

import { commandToken } from "@statewalker/core.sdk";
import { bind, button, column, field, text } from "@statewalker/core.sdk/a2ui";
import { draftText, type WriteAnswer } from "@statewalker/core.sdk/client";
import { s } from "@statewalker/core.sdk/schema";
import type { ViewType } from "@statewalker/core.sdk/views";
import { connectionViewId } from "@statewalker/webrun-views/declarative";
import { expect, test } from "vitest";
import { RuntimeViews } from "../src/index.js";
import { Subscriber } from "../src/testing.js";

const Rename = commandToken("rename", {
  title: "Command",
  input: s.json<Record<string, never>>({ type: "object" }),
});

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

/** A hub whose connections are members, each served as `as` (admit's answer). The note type's
 * `who` action records the caller it ran with. */
function members() {
  const callers: (string | undefined)[] = [];
  const pages: (string | undefined)[] = [];
  const Who: ViewType = {
    ...Note,
    type: "who",
    readerActions: ["look"],
    actions: {
      look: async ({ scope }) => {
        callers.push(scope.caller);
      },
      who: async ({ scope }) => {
        callers.push(scope.caller);
        pages.push(scope.page);
      },
    },
  };
  const views = new RuntimeViews((t) => (t === "who" ? Who : t === "note" ? Note : undefined), {
    runtime: {},
  } as never);
  const ports: MessagePort[] = [];
  const connect = (clientId: string, as?: { user: string; readOnly: boolean; token?: string }) => {
    const { port1, port2 } = new MessageChannel();
    ports.push(port1, port2);
    const stop = views.serve(port1, as);
    return { client: new Subscriber(clientId, port2), stop };
  };
  const close = () => {
    for (const p of ports) p.close();
  };
  return { views, connect, close, callers, pages };
}

test("a member who only reads runs what their own view lets readers run, and nothing else", async () => {
  const { views, connect, close, callers } = members();
  const alice = connect("tab", { user: "alice", readOnly: false, token: "t-alice" });
  const bob = connect("tab", { user: "bob", readOnly: true, token: "t-bob" });
  await views.open({ id: "his", type: "who", params: { user: "bob" } });
  await views.open({ id: "hers", type: "who", params: { user: "alice" } });
  await views.open({ id: "shared", type: "who" });
  await bob.client.until(() => bob.client.surfaces().length === 2);
  await alice.client.until(() => alice.client.surfaces().length === 2);
  expect(await bob.client.act("his", "look")).toMatchObject({ ok: true });
  expect(callers).toEqual(["t-bob"]); // as himself: a command he runs checks his access
  for (const [id, action] of [
    ["his", "who"], // not named
    ["shared", "look"], // a view others see too
    ["hers", "look"],
  ] as const)
    expect(await bob.client.act(id, action)).toMatchObject({ ok: false });
  expect(await bob.client.write("his", "/name", "x")).toMatchObject({ ok: false });
  expect(callers).toEqual(["t-bob"]);
  expect(await alice.client.act("shared", "look")).toMatchObject({ ok: true });
  close();
});

test("a member's view reaches only that member's connections (#324)", async () => {
  const { views, connect, close } = members();
  const alice = connect("tab", { user: "alice", readOnly: false, token: "t-alice" });
  const bob = connect("tab", { user: "bob", readOnly: true, token: "t-bob" });
  const local = connect("host"); // the runtime's own (in process, unauthenticated)
  await views.open({ id: "mine", type: "note", params: { n: 1, user: "alice" } });
  await views.open({ id: "shared", type: "note", params: { n: 2 } });
  await alice.client.until(() => alice.client.surfaces().length === 2);
  await bob.client.until(() => bob.client.surfaces().includes("shared"));
  await local.client.until(() => local.client.surfaces().length === 2);
  views.update("mine", { renamed: "derived text for alice" });
  await alice.client.until(() => alice.client.model("mine")?.renamed);
  // a later connection of bob's, and the update, do not bring alice's view either
  const bob2 = connect("tab2", { user: "bob", readOnly: false, token: "t-bob" });
  await bob2.client.until(() => bob2.client.surfaces().includes("shared"));
  expect(bob.client.surfaces()).toEqual(["shared"]);
  expect(bob2.client.surfaces()).toEqual(["shared"]);
  // nor can bob act on it or write it by its id
  expect(await bob2.client.act("mine", "rename")).toMatchObject({ ok: false });
  expect(await bob2.client.write("mine", "/name", "x")).toMatchObject({ ok: false });
  expect(views.get("mine")?.fields.name).toBe("untitled");
  close();
});

test("an action names the page it came from, by the id it claimed, and knows which are connected", async () => {
  const { views, connect, close, pages } = members();
  await views.open({ id: "w", type: "who", params: { n: 1 } });
  const alice = connect("page-1", { user: "alice", readOnly: false, token: "t-alice" });
  const local = connect("host");
  for (const { client } of [alice, local]) {
    await client.until(() => client.model("w"));
    expect(await client.act("w", "who")).toEqual({ ok: true });
  }
  expect(pages).toEqual(["page-1", "host"]);
  expect(views.serves("page-1", "alice")).toBe(true);
  expect(views.serves("page-1", "bob")).toBe(false);
  alice.stop();
  expect(views.serves("page-1", "alice")).toBe(false);
  close();
});

test("a view action from a client id whose connections hold different tokens is refused (#325)", async () => {
  const { views, connect, close, callers } = members();
  await views.open({ id: "w", type: "who", params: { n: 1, user: "alice" } });
  const old = connect("tab", { user: "alice", readOnly: false, token: "t-old" });
  await old.client.until(() => old.client.model("w"));
  expect(await old.client.act("w", "who")).toEqual({ ok: true });
  expect(callers).toEqual(["t-old"]);
  // the page reconnects with a refreshed token before its old socket is seen closed
  const fresh = connect("tab", { user: "alice", readOnly: false, token: "t-new" });
  await fresh.client.until(() => fresh.client.model("w"));
  const refused = await fresh.client.act("w", "who");
  expect(refused).toMatchObject({ ok: false });
  expect(callers).toEqual(["t-old"]); // it never ran, with no caller or another's
  // once the old socket closes, the id is the fresh one's alone
  old.stop();
  expect(await fresh.client.act("w", "who")).toEqual({ ok: true });
  expect(callers).toEqual(["t-old", "t-new"]);
  // an in-process connection is the runtime's own work: no caller
  await views.open({ id: "w2", type: "who", params: { n: 2 } });
  const local = connect("host");
  await local.client.until(() => local.client.model("w2"));
  expect(await local.client.act("w2", "who")).toEqual({ ok: true });
  expect(callers).toEqual(["t-old", "t-new", undefined]);
  // closing a view asks for no caller: a page that holds two sign-ins for a moment still can
  const stale = connect("tab", { user: "alice", readOnly: false, token: "t-old" });
  await stale.client.until(() => stale.client.surfaces().includes("w"));
  const last = connect("tab", { user: "alice", readOnly: false, token: "t-new" });
  await last.client.until(() => last.client.surfaces().includes("w"));
  expect(await last.client.act("w", "who")).toMatchObject({ ok: false });
  expect(await last.client.act("w", "close")).toMatchObject({ ok: true });
  expect(views.get("w")).toBeUndefined();
  close();
});

test("a connection's own view reaches only it, and goes when its last connection ends (#909)", async () => {
  const { views, connect, close } = members();
  await views.open({ id: "shared", type: "note", params: { n: 1 } });
  const alice = connect("tab", { user: "alice", readOnly: false, token: "t-alice" });
  const again = connect("tab", { user: "alice", readOnly: false, token: "t-alice" }); // a reconnect
  const other = connect("tab2", { user: "alice", readOnly: false, token: "t-alice" });
  const local = connect("host"); // the runtime's own (in process, unauthenticated)
  await alice.client.until(() => alice.client.model("shared"));
  await other.client.until(() => other.client.model("shared"));
  await local.client.until(() => local.client.model("shared"));
  const mine = connectionViewId("shared", "alice/tab");
  await views.open({ id: mine, type: "note", params: { n: 2 }, of: "shared", client: "alice/tab" });
  const hosts = connectionViewId("shared", "host");
  await views.open({ id: hosts, type: "note", params: { n: 3 }, of: "shared", client: "host" });
  await alice.client.until(() => alice.client.model(mine)?.title);
  await again.client.until(() => again.client.model(mine)?.title);
  await local.client.until(() => local.client.model(hosts)?.title);
  // another tab of the same member, and the runtime's own connection, see none of it
  expect(other.client.surfaces()).toEqual(["shared"]);
  expect(local.client.surfaces()).toEqual(["shared", hosts]);
  // one of the two connections under the id ends: the view stays; the last one: it goes
  alice.stop();
  await new Promise((r) => setTimeout(r, 20));
  expect(views.get(mine)).toBeDefined();
  again.stop();
  expect(views.get(mine)).toBeUndefined();
  // an unauthenticated connection's views go with it too
  local.stop();
  expect(views.get(hosts)).toBeUndefined();
  expect(views.get("shared")).toBeDefined();
  close();
});

test("an action that waited is refused once the page that asked for it is gone", async () => {
  const callers: (string | undefined)[] = [];
  let hold: Promise<void> | undefined;
  const Slow: ViewType = {
    type: "slow",
    data: [],
    async load() {
      await hold;
    },
    components: () => [text("root", "slow")],
    actions: {
      who: async ({ scope }) => {
        callers.push(scope.caller);
      },
    },
  };
  const views = new RuntimeViews((t) => (t === "slow" ? Slow : undefined), {
    runtime: {},
  } as never);
  await views.open({ id: "s", type: "slow", params: { user: "bob" } });
  const connect = (token = "t-bob") => {
    const { port1, port2 } = new MessageChannel();
    const stop = views.serve(port1, { user: "bob", readOnly: false, token });
    return { client: new Subscriber("tab", port2), stop, port: port1 };
  };
  /** Holds the view's reload, asks for `who` behind it, ends the page's hold on its id, goes on. */
  const askThen = async (leave: (page: ReturnType<typeof connect>) => void) => {
    const page = connect();
    await page.client.until(() => page.client.surfaces().includes("s"));
    let release = () => {};
    hold = new Promise((r) => {
      release = r;
    });
    void views.reload("s");
    const asked = page.client.act("s", "who").catch(() => undefined);
    await new Promise((r) => setTimeout(r, 30));
    leave(page);
    await new Promise((r) => setTimeout(r, 30));
    release();
    await Promise.race([asked, new Promise((r) => setTimeout(r, 100))]);
    page.port.close();
  };
  await askThen(({ stop }) => stop());
  expect(callers).toEqual([]);
  // nor does it run with the token of another connection that took the page's id meanwhile
  let other: ReturnType<typeof connect> | undefined;
  await askThen(({ stop }) => {
    stop();
    other = connect("t-other");
  });
  expect(callers).toEqual([]);
  other?.stop();
  other?.port.close();
  // still there: it runs, as its member
  await askThen(() => {});
  expect(callers).toEqual(["t-bob"]);
});

test("a text several people write in place: what each types stays, an app's change too", async () => {
  const Diary: ViewType = {
    ...Note,
    type: "diary",
    fields: ["text"],
    texts: ["text"],
    async load(view) {
      view.fields.text ??= "Roof: slate.\n\nThe end.\n";
    },
  };
  const views = new RuntimeViews((t) => (t === "diary" ? Diary : undefined), {} as never);
  await views.open({ id: "d", type: "diary" });
  const ports: MessagePort[] = [];
  /** A person's page: the editor's text and what is typed in it. */
  const page = async (name: string) => {
    const { port1, port2 } = new MessageChannel();
    ports.push(port1, port2);
    views.serve(port1);
    const client = new Subscriber(name, port2);
    await client.until(() => client.model("d")?.text);
    const { stub } = client;
    const at = { text: client.model("d").text as string };
    const draft = draftText(
      {
        write: (_prop, value) => stub.write("d", "/text", value) as Promise<WriteAnswer>,
        server: () => stub.serverModel("d").text,
      },
      "text",
      at.text,
      (text) => {
        at.text = text;
      },
    );
    stub.onChange(() => draft.remote(client.model("d")?.text ?? ""));
    const type = (change: (text: string) => string) => {
      at.text = change(at.text);
      draft.local(at.text);
      draft.flush();
    };
    return { at, type };
  };
  const [alice, bob] = [await page("alice"), await page("bob")];
  const [a, b] = ["Alice: on Monday.", " (Bob: out of stock)"];
  for (let i = 0; i < b.length; i++) {
    alice.type((t) => t + (a[i] ?? ""));
    bob.type((t) => t.replace(/slate(.*)\.\n/, (_, said) => `slate${said}${b[i]}.\n`));
    if (i % 5 === 0) await new Promise((r) => setTimeout(r, 1));
    // an agent's edit of the first line, in between
    if (i === 9)
      views.update("d", { text: views.get("d")?.fields.text.replace("Roof", "The roof") });
  }
  const whole = `The roof: slate${b}.\n\nThe end.\n${a}`;
  await expect.poll(() => views.get("d")?.fields.text).toBe(whole);
  await expect.poll(() => [alice.at.text, bob.at.text]).toEqual([whole, whole]);
  for (const p of ports) p.close();
});

/** An editor of `params.uri`, which saves by itself; `stored` is what its storage holds. */
const editor = (type: string, fields: string[], stored: () => string): ViewType => ({
  type,
  fields,
  data: [],
  async load(view) {
    for (const name of fields) view.fields[name] = stored();
  },
  autosave: "save",
  components: () => [column("root", [])],
  actions: { save: async () => {} },
});

test("unsaved typing whose editor was removed goes to the one that opens the file now", async () => {
  const entry = {
    ...{ id: "editor:a", type: "gone", params: { uri: "a" }, unsaved: true },
    ...{ fields: { text: "typed" }, base: { text: "saved" } },
  };
  const types = [editor("other", ["text"], () => "saved"), editor("cells", ["rows"], () => "")];
  const hub = async () => {
    const views = new RuntimeViews((t) => types.find(({ type }) => type === t), {} as never);
    await views.restore([entry]);
    expect(views.snapshot()).toEqual([entry]);
    return views;
  };
  const same = await hub();
  await same.open({ id: "editor:a", type: "other", params: { uri: "a" } });
  expect(same.get("editor:a")).toMatchObject({ type: "other", fields: { text: "typed" } });
  // one of other fields can't hold it, and opens all the same
  const another = await hub();
  await another.open({ id: "editor:a", type: "cells", params: { uri: "a" } });
  expect(another.get("editor:a")).toMatchObject({ type: "cells", fields: { rows: "" } });
});

test("kept typing that is moved or dropped is stored so, and a restore under way leaves it there", async () => {
  const entry = (uri: string, unsaved: boolean) => ({
    ...{ id: `editor:${uri}`, type: "text", params: { uri }, unsaved },
    ...{ fields: { text: "typed" }, base: { text: "" } },
  });
  let answer = () => {};
  const slow = new Promise<void>((done) => {
    answer = done;
  });
  let away = false;
  const type = editor("text", ["text"], () => "");
  const { load } = type;
  type.load = async (view, ctx) => {
    if (view.params.uri === "x/slow") await slow;
    if (away) throw new Error("away");
    await load?.(view, ctx);
  };
  const hub = () => new RuntimeViews((t) => (t === "text" ? type : undefined), {} as never);
  const kept = [entry("x/slow", false), entry("x/a", true), entry("x/b", true)];

  const waiting = hub();
  waiting.expect(kept);
  waiting.moveUnsaved("x/b", "x/c"); // before the restore
  const restored = waiting.restore(kept);
  waiting.moveUnsaved("x/a"); // during it
  answer();
  await restored;
  expect(waiting.list()).toEqual(["editor:x/slow"]);
  expect(waiting.snapshot().map(({ id }) => id)).toEqual(["editor:x/slow", "editor:x/c"]);

  away = true;
  const asleep = hub();
  await asleep.restore(kept);
  const stored: string[][] = [];
  asleep.subscribeSnapshot(() => stored.push(asleep.snapshot().map(({ id }) => id)));
  asleep.moveUnsaved("x/a", "y/a");
  asleep.moveUnsaved("x");
  asleep.moveUnsaved("x");
  expect(stored).toEqual([["editor:x/b", "editor:y/a"], ["editor:y/a"]]);
});

test("the snapshot holds what is still to open again; what was opened or moved meanwhile stays so", async () => {
  const entry = (uri: string) => ({
    ...{ id: `editor:${uri}`, type: "text", params: { uri }, fields: {} },
  });
  const answers = new Map<string, () => void>();
  const type = editor("text", ["text"], () => "stored");
  const { load } = type;
  type.load = async (view, ctx) => {
    if (view.params.uri.startsWith("slow/"))
      await new Promise<void>((done) => answers.set(view.params.uri, done));
    await load?.(view, ctx);
  };
  const views = new RuntimeViews((t) => (t === "text" ? type : undefined), {} as never);
  const ids = () => views.snapshot().map(({ id }) => id.slice("editor:".length));
  const kept = ["slow/a", "gone", "from", "seen", "last"].map(entry);
  views.expect(kept);
  expect(ids()).toEqual(["slow/a", "gone", "from", "seen", "last"]);
  const restored = views.restore(kept);

  await views.open({ id: "editor:new", type: "text", params: { uri: "new" } });
  await views.open({ id: "editor:seen", type: "text", params: { uri: "seen" } });
  views.remove("editor:seen"); // closed before its turn
  views.moveUnsaved("gone");
  views.moveUnsaved("from", "to");
  views.moveUnsaved("slow/a"); // while it loads
  expect(ids()).toEqual(["new", "last", "to"]);
  answers.get("slow/a")?.();
  await restored;
  expect(ids()).toEqual(["new", "last", "to"]);
  expect(views.list()).toEqual(["editor:new", "editor:last", "editor:to"]);
});
