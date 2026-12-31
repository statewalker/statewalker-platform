// A page that goes away while the runtime still serves it (its reload, a lost network): the first
// frame its closed socket refuses ends that connection, and the command whose change it was told of
// goes on, for every other page (statewalker-platform#898: one reload, and no file opened any more).

import { DatabaseSync } from "node:sqlite";
import {
  command,
  commandToken,
  defineFragment,
  newCatalog,
  Views,
  viewType,
} from "@statewalker/core.sdk";
import { issueToken } from "@statewalker/core.sdk/access/tokens";
import { s } from "@statewalker/core.sdk/schema";
import { generateKeypair } from "@statewalker/webrun-biscuit";
import { expect, test } from "vitest";
import { RuntimeCell } from "../src/index.js";
import { Subscriber } from "../src/testing.js";

const keys = generateKeypair();
const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");
const alice = issueToken(hex(keys.secretKey), "alice");
const RT = "alice/app";
const ID = "org.example.page";

const Show = commandToken(`${ID}/show`, {
  title: "Show",
  access: "read",
  input: s.json<{ id: string }>({ type: "object" }),
  output: s.json<unknown>({}),
});
const page = defineFragment({
  id: ID,
  requires: [Views],
  contributes: [
    command(Show, async (ctx, { id }) => ({
      surfaceId: await ctx.get(Views).open({ id, type: `${ID}/page` }),
    })),
    viewType({
      type: `${ID}/page`,
      data: [],
      components: () => [{ id: "root", component: "Text" }],
    }),
  ],
});

function storage() {
  const db = new DatabaseSync(":memory:");
  const exec = (query: string, ...bindings: unknown[]) => {
    const rows = db.prepare(query).all(...(bindings as never[]));
    return { toArray: () => rows as Record<string, unknown>[] };
  };
  return { sql: { exec }, transactionSync: <T>(f: () => T) => f() } as never;
}

/** A page's connection as a Worker has it: `send` throws once the page's socket is closed. */
function connection(id: string) {
  const { port1, port2 } = new MessageChannel();
  const page = {
    closed: false,
    refused: 0,
    tab: new Subscriber(id, port2 as never),
    port: {
      postMessage(data: string) {
        if (page.closed) {
          page.refused++;
          throw new TypeError("Can't call WebSocket send() after close().");
        }
        port1.postMessage(data);
      },
      addEventListener: (type: "message", l: (e: MessageEvent) => void) =>
        port1.addEventListener(type, l),
      removeEventListener: (type: "message", l: (e: MessageEvent) => void) =>
        port1.removeEventListener(type, l),
      start: () => port1.start(),
      close: () => port1.close(),
    },
  };
  return page;
}

async function runtime() {
  const stub = () => ({ getByName: () => ({ call: async () => undefined }) });
  const cell = new RuntimeCell(
    storage(),
    { AUTH_PUBLIC_KEY: hex(keys.publicKey), PROFILE: stub(), FRAGMENT: stub() } as never,
    newCatalog([{ id: "org.example.app", version: "1.0.0", fragments: [ID] }], [page]),
  );
  await cell.create({ id: RT, owner: "alice", application: "org.example.app" });
  return cell;
}

test("code that gives way closes every connection still open, once", async () => {
  const cell = await runtime();
  const [one, two, gone] = [connection("one"), connection("two"), connection("gone")];
  const closed: string[] = [];
  const as = { user: "alice", readOnly: false, token: alice };
  cell.connect("runtime", one.port as never, as, () => closed.push("one"));
  cell.connect("events", two.port as never, as, () => closed.push("two"));
  cell.connect("runtime", gone.port as never, as, () => closed.push("gone"))();
  cell.leave();
  cell.leave();
  expect(closed).toEqual(["one", "two"]);
  for (const { port } of [one, two, gone]) port.close();
});

test("a page that went away stops no command, and is told nothing more", async () => {
  const cell = await runtime();
  const show = async (id: string) => {
    const reply = await cell.entry(alice, RT, "run", [Show.id, { id }]);
    return (reply as { value: { surfaceId: string } }).value.surfaceId;
  };

  const [left, stays] = [connection("left"), connection("stays")];
  cell.serve(left.port as never);
  const stop = cell.serve(stays.port as never);
  const one = await show("one");
  await left.tab.until(() => !!left.tab.model(one));

  left.closed = true;
  for (const id of ["two", "three", "four"]) {
    const surface = await show(id);
    await stays.tab.until(() => !!stays.tab.model(surface));
  }
  expect(left.refused).toBe(1);
  stop();
  for (const { port } of [left, stays]) port.close();
});
