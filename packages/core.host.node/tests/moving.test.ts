// A whole application moved, running, between two hosts (statewalker/statewalker-root#1222): the
// source's `departures` and the target's `/moves/` routes, over CellB's `runtime.moves`.

import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { PEOPLE } from "@statewalker/core.host";
import {
  arrivals,
  decodeMove,
  departures,
  encodeMove,
  memoryLog,
  objectId,
} from "@statewalker/core.host/moving";
import { flowsFragment, flowsTokens } from "@statewalker/core.host/testing";
import { type Application, newCatalog } from "@statewalker/core.sdk";
import { asAgent, forRuntime } from "@statewalker/core.sdk/access/tokens";
import { afterEach, expect, test, vi } from "vitest";
import { localHost } from "../src/index.js";

const FLOWS = "org.example.flows";
const app: Application = { id: "org.example.app.moving", version: "1.0.0", fragments: [FLOWS] };
const catalog = newCatalog([app], [{ ...flowsFragment(FLOWS), version: "1.0.0" }]);
const { Start, Status, Send, Counts } = flowsTokens(FLOWS);
const ID = "alice/one";
const THERE = "http://there.test";

type Host = ReturnType<typeof localHost>;
const hosts: Host[] = [];
const host = (env: Record<string, string> = {}, arrive: { claimMs?: number } = {}) => {
  const data = mkdtempSync(join(tmpdir(), "sw-moving-"));
  const h = localHost(catalog, { data, env, arrive });
  hosts.push(h);
  return h;
};
afterEach(async () => {
  await Promise.all(hosts.splice(0).map((h) => h.close()));
});

const create = (h: Host, id = ID) =>
  h.api("runtime", id, "create", { id, owner: id.split("/")[0], application: app.id });
const run = (h: Host, command: { id: string }, input: unknown, id = ID) =>
  h.api("runtime", id, "run", command.id, input);
const listed = async (h: Host, user = "alice") =>
  (await h.api("profile", user, "runtimes")) as string[];

/** The source's end towards `to`, over `wire` (what a request meets on its way). */
async function between(
  from: Host,
  to: Host,
  wire: (request: Request, send: () => Promise<Response>) => Promise<Response> = (_r, send) =>
    send(),
) {
  const log = memoryLog();
  const ends = departures(await from.moving(), log, (request) =>
    wire(request, () => to.fetch(request)),
  );
  const tokens = { token: await from.login("alice"), theirToken: await to.login("alice") };
  return { ...ends, log, request: { runtime: ID, to: THERE, ...tokens }, ...tokens };
}
const stepOf = (r: Request) => new URL(r.url).pathname.split("/").at(-1);

test("on an open host, owners with no name there, or whom nobody trusts, edit what was moved", async () => {
  const [from, to] = [host(), host({ AUTH_OPEN: "1" })];
  await create(from);
  for (const [name, h] of [
    ["bob", from],
    ["cleo", from],
    ["cleo", to],
    ["dan", from],
  ] as const) {
    const invite = { id: `invite-${name}`, expires: Date.now() + 60_000, recover: false };
    await h.api("profile", name, "enroll", `key-of-${name}`, invite);
    await h.api("profile", `key:key-of-${name}`, "keepKeyOf", name);
  }
  await from.api("runtime", ID, "share", "bob", "owner");
  await from.api("runtime", ID, "share", "cleo", "owner");
  await from.api("runtime", ID, "share", "dan", "owner");
  // dan came there first, as a visitor
  const visitor = (await to.api(
    "profile",
    PEOPLE,
    "hostEnter",
    "key-of-dan",
    "dan-here",
  )) as string;
  await to.api("profile", "key:key-of-dan", "keepKeyOf", visitor);
  const ends = await between(from, to);
  expect(await ends.move(ends.request)).toMatchObject({ ok: true });
  const { access } = (await to.api("runtime", ID, "describe")) as { access: object };
  expect(access).toMatchObject({
    "key:key-of-bob": "write",
    "key:key-of-cleo": "admin",
    "key:key-of-dan": "write",
  });
});

test("a running application moves with its job, which goes on where it slept", async () => {
  const [from, to] = [host(), host()];
  await create(from);
  await run(from, Start, { id: "j", nap: "3 seconds" });
  await vi.waitFor(async () =>
    expect(await run(from, Counts, { id: "j" })).toEqual({ one: 1, two: 0 }),
  );
  const ends = await between(from, to);
  const answer = await ends.move(ends.request);
  expect(answer).toMatchObject({ ok: true, note: { state: "gone", to: THERE } });

  await vi.waitFor(
    async () => expect(await run(to, Counts, { id: "j" })).toEqual({ one: 1, two: 1 }),
    { timeout: 8000 },
  );
  await run(to, Send, { id: "j", value: "done" });
  await vi.waitFor(async () =>
    expect(await run(to, Status, { id: "j" })).toMatchObject({
      status: "complete",
      output: { one: 1, two: 1, go: "done", runtime: ID },
    }),
  );
  await expect(run(from, Counts, { id: "j" })).rejects.toThrow();
  expect(await listed(to)).toEqual([ID]);
  expect(await listed(from)).toEqual([]);
  expect(await ends.state(ID)).toMatchObject({ state: "gone" });
}, 20_000);

test("a host that takes nobody's applications refuses, and the application goes on", async () => {
  const [from, to] = [host(), host({ AUTH_ARRIVALS: "bob, carol" })];
  await create(from);
  const ends = await between(from, to);
  expect(await ends.move(ends.request)).toMatchObject({
    ok: false,
    reasons: [{ kind: "permission" }],
  });
  await run(from, Start, { id: "j", nap: "1 hour" });
  expect(await listed(from)).toEqual([ID]);
});

test("an application at the address already refuses it", async () => {
  const [from, to] = [host(), host()];
  await create(from);
  await create(to);
  const ends = await between(from, to);
  expect(await ends.move(ends.request)).toMatchObject({ ok: false });
  expect(await run(from, Counts, { id: "j" })).toEqual({ one: 0, two: 0 });
  expect(await run(to, Counts, { id: "j" })).toEqual({ one: 0, two: 0 });
});

test("a move the other host never received is undone, and can be made again", async () => {
  const [from, to] = [host(), host()];
  await create(from);
  let down = true;
  const ends = await between(from, to, async (r, send) => {
    if (down && stepOf(r) === "receive") throw new TypeError("fetch failed");
    return send();
  });
  await expect(ends.move(ends.request)).rejects.toThrow("fetch failed");
  expect(await run(from, Counts, { id: "j" })).toEqual({ one: 0, two: 0 });
  expect(await ends.state(ID)).toBeUndefined();
  down = false;
  expect(await ends.move(ends.request)).toMatchObject({ ok: true });
  expect(await run(to, Counts, { id: "j" })).toEqual({ one: 0, two: 0 });
});

test("a received move whose answer was lost, and its undoing too, can be made again", async () => {
  const [from, to] = [host(), host()];
  await create(from);
  let lost = true;
  const ends = await between(from, to, async (r, send) => {
    const res = await send();
    if (lost && stepOf(r) !== "canTake") throw new TypeError("connection lost");
    return res;
  });
  await expect(ends.move(ends.request)).rejects.toThrow("connection lost");
  expect(await run(from, Counts, { id: "j" })).toEqual({ one: 0, two: 0 });
  lost = false;
  expect(await ends.move(ends.request)).toMatchObject({ ok: true });
});

test("after the hand-over the application is the other host's: the last step is finished later", async () => {
  const [from, to] = [host(), host()];
  await create(from);
  let down = true;
  const ends = await between(from, to, async (r, send) => {
    if (down && stepOf(r) === "open") throw new TypeError("fetch failed");
    return send();
  });
  await expect(ends.move(ends.request)).rejects.toThrow("fetch failed");
  await expect(run(from, Counts, { id: "j" })).rejects.toThrow();
  expect(await ends.state(ID)).toMatchObject({ state: "opening" });
  down = false;
  expect(await ends.resume(ID, ends.theirToken)).toMatchObject({ state: "gone" });
  expect(await ends.resume(ID, ends.theirToken)).toMatchObject({ state: "gone" });
  expect(await run(to, Counts, { id: "j" })).toEqual({ one: 0, two: 0 });
  expect(await listed(to)).toEqual([ID]);
});

test("the last step whose answer was lost is asked again", async () => {
  const [from, to] = [host(), host()];
  await create(from);
  let lost = true;
  const ends = await between(from, to, async (r, send) => {
    const res = await send();
    if (lost && stepOf(r) === "open") throw new TypeError("connection lost");
    return res;
  });
  await expect(ends.move(ends.request)).rejects.toThrow("connection lost");
  await run(to, Start, { id: "j", nap: "1 hour" });
  lost = false;
  expect(await ends.resume(ID, ends.theirToken)).toMatchObject({ state: "gone" });
  expect(await run(to, Status, { id: "j" })).toMatchObject({ status: expect.any(String) });
  // cancelled after it opened: it stays
  await to.fetch(
    new Request(
      `${THERE}/moves/${encodeURIComponent(ID)}/${(await ends.log.get(ID))?.moveId}/cancel`,
      {
        method: "POST",
        headers: { authorization: `Bearer ${ends.theirToken}` },
      },
    ),
  );
  expect(await run(to, Counts, { id: "j" })).toMatchObject({ two: 0 });
});

test("a database made to change after its check is refused", async () => {
  const [from, to] = [host(), host()];
  await create(from);
  for (const sql of [
    "CREATE TRIGGER t AFTER INSERT ON kv BEGIN UPDATE kv SET v = '{}' WHERE k = 'config'; END",
    "ALTER TABLE kv RENAME TO real; CREATE VIEW kv AS SELECT * FROM real",
    "ALTER TABLE kv RENAME TO real; CREATE TABLE kv (k TEXT COLLATE NOCASE, v TEXT); INSERT INTO kv SELECT * FROM real",
  ]) {
    const ends = await between(from, to, async (r, send) => {
      if (stepOf(r) !== "receive") return send();
      const sent = decodeMove(new Uint8Array(await r.arrayBuffer()));
      const f = sent.moved.objects.find((o) => o.cellKey.startsWith("AppRuntimeDO/"))?.files[0];
      if (!f) throw new Error("no database");
      const file = join(mkdtempSync(join(tmpdir(), "sw-forge-")), "db.sqlite");
      writeFileSync(file, f.bytes);
      const db = new DatabaseSync(file);
      db.exec(sql);
      db.close();
      f.bytes = new Uint8Array(readFileSync(file));
      f.sha256 = createHash("sha256").update(f.bytes).digest("hex");
      return to.fetch(
        new Request(r.url, { method: "POST", headers: r.headers, body: encodeMove(sent) }),
      );
    });
    await expect(ends.move(ends.request)).rejects.toThrow("not one of ours");
  }
  expect(await listed(from)).toEqual([ID]);
});

test("objects of another application, or naming one, are refused", async () => {
  const [from, to] = [host(), host()];
  await create(from);
  await create(from, "bob/two");
  await create(to, "bob/two");
  await run(from, Start, { id: "j", nap: "1 hour" });
  /** Sends alice's move with what `forge` makes of it. */
  const forged = async (forge: (sent: ReturnType<typeof decodeMove>) => unknown) => {
    let said: { status: number; message: string } | undefined;
    const ends = await between(from, to, async (r, send) => {
      if (stepOf(r) !== "receive") return send();
      const sent = decodeMove(new Uint8Array(await r.arrayBuffer()));
      await forge(sent);
      const res = await to.fetch(
        new Request(r.url, { method: "POST", headers: r.headers, body: encodeMove(sent) }),
      );
      said = {
        status: res.status,
        message: ((await res.clone().json()) as { error: { message: string } }).error?.message,
      };
      return res;
    });
    await expect(ends.move(ends.request)).rejects.toThrow();
    return said;
  };
  const bobs = await objectId("local-AppRuntimeDO", "bob/two");
  // its objects under the address of bob's application
  expect(
    await forged(({ moved }) => {
      const o = moved.objects.find((x) => x.cellKey.startsWith("AppRuntimeDO/"));
      if (o) o.cellKey = `AppRuntimeDO/${bobs}`;
    }),
  ).toMatchObject({ status: 400 });
  // a database that says it is bob's
  const theirs = await (await from.moving()).moves.stop("steal", [
    { binding: "RUNTIME", name: "bob/two" },
  ]);
  const files = theirs.objects[0]?.files ?? [];
  await (await from.moving()).moves.cancel("steal");
  const said = await forged(({ moved }) => {
    const o = moved.objects.find((x) => x.cellKey.startsWith("AppRuntimeDO/"));
    if (o) o.files = files;
  });
  expect(said).toMatchObject({ status: 400, message: expect.stringContaining("bob/two") });
  // one left out
  expect(await forged(({ moved }) => moved.objects.pop())).toMatchObject({ status: 400 });
  // another person's token
  const id = crypto.randomUUID();
  const res = await to.fetch(
    new Request(`${THERE}/moves/${encodeURIComponent(ID)}/${id}/open`, {
      method: "POST",
      headers: { authorization: `Bearer ${await to.login("bob")}` },
    }),
  );
  expect(res.status).toBe(403);
  expect(await run(from, Status, { id: "j" })).toMatchObject({ status: "waiting" });
  expect(await listed(to)).toEqual([]);
});

/** Whether alice's application answers on `h`. */
const lives = (h: Host) =>
  run(h, Counts, { id: "j" }).then(
    () => true,
    () => false,
  );
/** What the server says of the last move of alice's application. */
const said = async (server: Host, step: "state" | "take-back", user = "alice") => {
  const res = await server.fetch(
    new Request(`${THERE}/moves/${encodeURIComponent(ID)}/last/${step}`, {
      method: "POST",
      headers: { authorization: `Bearer ${await server.login(user)}` },
    }),
  );
  return { status: res.status, value: ((await res.json()) as { value?: unknown }).value };
};

test("an application is taken from its server, worked on, and brought back", async () => {
  // the server lets nobody bring applications: one on loan comes back all the same
  const [tab, server] = [host(), host({ AUTH_ARRIVALS: "" })];
  await create(server);
  await run(server, Start, { id: "j", nap: "2 seconds" });
  const ends = await between(tab, server);
  expect(await ends.askHere(ends.request)).toEqual({ ok: true, reasons: [] });
  expect(await ends.take({ ...ends.request, place: "Firefox" })).toMatchObject({
    ok: true,
    note: { state: "here", from: { place: THERE } },
  });
  expect(await lives(server)).toBe(false);
  expect(await listed(server)).toEqual([]);
  expect(await listed(tab)).toEqual([ID]);
  expect(await said(server, "state")).toEqual({
    status: 200,
    value: expect.objectContaining({ state: "gone", to: "Firefox", by: "alice" }),
  });
  expect(await said(server, "state", "bob")).toEqual({ status: 200, value: null });

  // offline: the job goes on in the tab
  await vi.waitFor(
    async () => expect(await run(tab, Counts, { id: "j" })).toEqual({ one: 1, two: 1 }),
    { timeout: 8000 },
  );
  await run(tab, Send, { id: "j", value: "in the plane" });
  await vi.waitFor(async () =>
    expect(await run(tab, Status, { id: "j" })).toMatchObject({ status: "complete" }),
  );

  expect(await ends.move(ends.request)).toMatchObject({ ok: true, note: { state: "gone" } });
  expect(await run(server, Status, { id: "j" })).toMatchObject({
    output: { go: "in the plane" },
  });
  expect(await lives(tab)).toBe(false);
  expect(await listed(server)).toEqual([ID]);
  // and again
  expect(await ends.take(ends.request)).toMatchObject({ ok: true });
  expect(await ends.move(ends.request)).toMatchObject({ ok: true });
  expect(await lives(server)).toBe(true);
}, 20_000);

test("the server takes its copy back: the borrower's changes stay with the borrower", async () => {
  const [tab, server] = [host(), host()];
  await create(server);
  const ends = await between(tab, server);
  await ends.take(ends.request);
  await run(tab, Start, { id: "j", nap: "1 hour" });
  expect(await said(server, "take-back", "bob")).toMatchObject({ status: 404 });
  expect(await said(server, "take-back")).toMatchObject({ status: 200 });
  expect(await said(server, "state")).toMatchObject({ value: { state: "here" } });
  expect(await run(server, Counts, { id: "j" })).toEqual({ one: 0, two: 0 });
  expect(await listed(server)).toEqual([ID]);
  // late: refused, and nothing is lost on either side
  expect(await ends.move(ends.request)).toMatchObject({
    ok: false,
    reasons: [{ kind: "address" }],
  });
  await vi.waitFor(async () =>
    expect(await run(tab, Counts, { id: "j" })).toEqual({ one: 1, two: 0 }),
  );
  expect(await run(server, Counts, { id: "j" })).toEqual({ one: 0, two: 0 });
});

test("an application that was sent and never claimed goes on where it was", async () => {
  const [tab, server] = [host(), host({}, { claimMs: 300 })];
  await create(server);
  const ends = await between(tab, server, async (r, send) => {
    const res = await send();
    if (stepOf(r) === "send") await new Promise((next) => setTimeout(next, 600));
    return res;
  });
  await expect(ends.take(ends.request)).rejects.toThrow();
  expect(await lives(server)).toBe(true);
  expect(await listed(server)).toEqual([ID]);
  expect(await ends.state(ID)).toBeUndefined();
  expect(await listed(tab)).toEqual([]);
});

test("the answer to the hand-over was lost: the next try finishes the move", async () => {
  const [tab, server] = [host(), host()];
  await create(server);
  let lost = true;
  const ends = await between(tab, server, async (r, send) => {
    const res = await send();
    if (lost && stepOf(r) === "hand-over") throw new TypeError("connection lost");
    return res;
  });
  await expect(ends.take(ends.request)).rejects.toThrow("connection lost");
  expect(await lives(server)).toBe(false);
  expect(await ends.state(ID)).toMatchObject({ state: "taking" });
  await expect(ends.resume(ID, ends.theirToken)).rejects.toThrow("connection lost");
  lost = false;
  expect(await ends.resume(ID, ends.theirToken)).toMatchObject({ state: "here" });
  expect(await lives(tab)).toBe(true);
});

test("a server stopped in the middle of a move goes on with its application", async () => {
  const data = mkdtempSync(join(tmpdir(), "sw-moving-"));
  const first = localHost(catalog, { data });
  await create(first);
  const res = await first.fetch(
    new Request(`${THERE}/moves/${encodeURIComponent(ID)}/${crypto.randomUUID()}/send`, {
      method: "POST",
      body: JSON.stringify({ to: "Firefox" }),
      headers: { authorization: `Bearer ${await first.login("alice")}` },
    }),
  );
  expect(res.status).toBe(200);
  expect(await lives(first)).toBe(false);
  await first.close();
  const again = localHost(catalog, { data });
  hosts.push(again);
  await again.fetch(new Request(`${THERE}/.well-known/host.json`));
  expect(await lives(again)).toBe(true);
  expect(await listed(again)).toEqual([ID]);
});

test("a tab closed in the middle of a move goes on with its application", async () => {
  const [from, to] = [host(), host()];
  await create(from);
  const log = memoryLog();
  const its = await from.moving();
  // what `move` leaves when the tab ends right after the objects stopped
  const real = its.moves;
  let noted: unknown;
  const moves = {
    handOver: real.handOver.bind(real),
    takeBack: real.takeBack.bind(real),
    receive: real.receive.bind(real),
    open: real.open.bind(real),
    cancel: real.cancel.bind(real),
    get: real.get.bind(real),
    stop: async (...args: Parameters<typeof real.stop>) => {
      noted = await log.get(ID);
      await real.stop(...args);
      return new Promise<never>(() => {});
    },
  };
  const tokens = { token: await from.login("alice"), theirToken: await to.login("alice") };
  void departures({ ...its, moves }, log, (r) => to.fetch(r)).move({
    runtime: ID,
    to: THERE,
    ...tokens,
  });
  await vi.waitFor(async () => expect(await lives(from)).toBe(false));
  expect(noted).toMatchObject({ state: "leaving" });
  await departures(its, log, (r) => to.fetch(r)).recover();
  expect(await lives(from)).toBe(true);
});

test("what was deleted while the application was away does not come back", async () => {
  const [tab, server] = [host(), host()];
  await create(server);
  await run(server, Start, { id: "j", nap: "1 hour" });
  const ends = await between(tab, server);
  await ends.take(ends.request);
  await tab.api("runtime", ID, "remove", FLOWS, { deleteData: true });
  expect(await ends.move(ends.request)).toMatchObject({ ok: true });
  await server.api("runtime", ID, "install", FLOWS);
  expect(await run(server, Counts, { id: "j" })).toEqual({ one: 0, two: 0 });
});

/** Asks `server` for a step of a move of alice's application, by hand. */
const ask = async (server: Host, token: string, step: string, moveId = "last", body?: BodyInit) => {
  const res = await server.fetch(
    new Request(`${THERE}/moves/${encodeURIComponent(ID)}/${moveId}/${step}`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      ...(body ? { body } : {}),
    }),
  );
  return { status: res.status, bytes: new Uint8Array(await res.arrayBuffer()) };
};
/** What a host's objects are asked through, with `changed` steps of CellB's. */
async function withMoves(h: Host, changed: Record<string, unknown>) {
  const its = await h.moving();
  const moves = new Proxy(its.moves, {
    get(real, name) {
      const f = changed[String(name)] ?? Reflect.get(real, name);
      return typeof f === "function" ? f.bind(real) : f;
    },
  });
  return { ...its, moves };
}

test("an agent, and a token good for another application, move nothing", async () => {
  const [tab, server] = [host(), host()];
  await create(server);
  const alice = await server.login("alice");
  const others = [asAgent(alice, "bot"), await forRuntime(alice, "alice/two")];
  const send = JSON.stringify({ to: "Firefox" });
  for (const token of others)
    expect((await ask(server, token, "send", "m1", send)).status).toBe(403);
  const ends = await between(tab, server);
  await ends.take(ends.request);
  const { moveId } = (await ends.log.get(ID)) ?? {};
  for (const token of others) {
    expect((await ask(server, token, "take-back")).status).toBe(404);
    expect((await ask(server, token, "hand-over", moveId)).status).toBe(404);
    expect((await ask(server, token, "cancel", moveId)).status).toBe(403);
    expect((await ask(server, token, "open", moveId)).status).toBe(403);
    expect(new TextDecoder().decode((await ask(server, token, "state")).bytes)).toBe(
      '{"value":null}',
    );
    // nor bring it back
    expect(await ends.move({ ...ends.request, theirToken: token })).toMatchObject({
      ok: false,
      reasons: [{ kind: "permission" }],
    });
  }
  expect(await lives(server)).toBe(false);
  expect(await lives(tab)).toBe(true);
  expect((await ask(server, alice, "take-back")).status).toBe(200);
});

test("a token revoked on the application moves nothing while it is away", async () => {
  const [tab, server] = [host(), host()];
  await create(server);
  const lost = await server.login("alice");
  await server.api("runtime", ID, "revoke", lost);
  const ends = await between(tab, server);
  expect(await ends.take(ends.request)).toMatchObject({ ok: true });
  expect((await ask(server, lost, "take-back")).status).toBe(401);
  expect((await ask(server, ends.theirToken, "take-back")).status).toBe(200);
});

test("a database whose index says otherwise than its table is refused", async () => {
  const [from, to] = [host(), host()];
  await create(from);
  const ends = await between(from, to, async (r, send) => {
    if (stepOf(r) !== "receive") return send();
    const sent = decodeMove(new Uint8Array(await r.arrayBuffer()));
    const f = sent.moved.objects.find((o) => o.cellKey.startsWith("AppRuntimeDO/"))?.files[0];
    if (!f) throw new Error("no database");
    const file = join(mkdtempSync(join(tmpdir(), "sw-forge-")), "db.sqlite");
    writeFileSync(file, f.bytes);
    const db = new DatabaseSync(file, { defensive: false } as object);
    // the key's index is hidden while a row is written, then shown again
    db.exec(`PRAGMA writable_schema = ON;
      CREATE TABLE was AS SELECT * FROM sqlite_master WHERE name = 'sqlite_autoindex_kv_1';
      UPDATE sqlite_master SET type = 'table', name = 'x', tbl_name = 'x', sql = 'CREATE TABLE x (k PRIMARY KEY, rid) WITHOUT ROWID' WHERE name = 'sqlite_autoindex_kv_1'`);
    db.close();
    const more = new DatabaseSync(file, { defensive: false } as object);
    more.exec("DELETE FROM x WHERE k = 'config'");
    more.exec(`PRAGMA writable_schema = ON;
      UPDATE sqlite_master SET type = 'index', name = 'sqlite_autoindex_kv_1', tbl_name = 'kv', sql = NULL WHERE name = 'x';
      DROP TABLE was`);
    more.close();
    const seen = new DatabaseSync(file);
    // a scan sees what the key does not
    expect(seen.prepare("SELECT v FROM kv WHERE k = 'config'").all()).toEqual([]);
    expect(seen.prepare("SELECT v FROM kv WHERE +k = 'config'").all()).toHaveLength(1);
    seen.close();
    f.bytes = new Uint8Array(readFileSync(file));
    f.sha256 = createHash("sha256").update(f.bytes).digest("hex");
    return to.fetch(
      new Request(r.url, { method: "POST", headers: r.headers, body: encodeMove(sent) }),
    );
  });
  await expect(ends.move(ends.request)).rejects.toThrow("damaged");
  expect(await lives(from)).toBe(true);
});

test("a move cancelled while the server still stops its application is undone", async () => {
  const [tab, server] = [host(), host()];
  await create(server);
  const token = await server.login("alice");
  const send = JSON.stringify({ to: "Firefox" });
  const [sent, cancel] = await Promise.all([
    ask(server, token, "send", "m1", send),
    new Promise((next) => setTimeout(next, 5)).then(() => ask(server, token, "cancel", "m1")),
  ]);
  expect([sent.status, cancel.status]).toEqual([200, 200]);
  expect(await lives(server)).toBe(true);
  expect(await listed(server)).toEqual([ID]);
  // and one that comes after its cancel
  expect((await ask(server, token, "send", "m1", send)).status).toBe(409);
  expect(await lives(server)).toBe(true);
  const ends = await between(tab, server);
  expect(await ends.take(ends.request)).toMatchObject({ ok: true });
});

test("a move received after it was cancelled comes to nothing", async () => {
  const [from, to] = [host(), host()];
  await create(from);
  let late: (() => Promise<Response>) | undefined;
  const ends = await between(from, to, async (r, send) => {
    if (stepOf(r) !== "receive" || late) return send();
    const kept = r.clone();
    late = () => to.fetch(kept);
    throw new TypeError("connection lost");
  });
  await expect(ends.move(ends.request)).rejects.toThrow("connection lost");
  expect((await late?.())?.status).toBe(409);
  expect(await ends.move(ends.request)).toMatchObject({ ok: true });
});

test("the server takes its application back while it is on its way home: the tab keeps its own", async () => {
  const [tab, server] = [host(), host()];
  await create(server);
  let down = false;
  const ends = await between(tab, server, async (r, send) => {
    if (down && stepOf(r) === "open") throw new TypeError("connection lost");
    return send();
  });
  await ends.take(ends.request);
  await run(tab, Start, { id: "j", nap: "1 hour" });
  down = true;
  await expect(ends.move(ends.request)).rejects.toThrow("connection lost");
  expect(await said(server, "take-back")).toMatchObject({ status: 200 });
  expect(await run(server, Counts, { id: "j" })).toEqual({ one: 0, two: 0 });
  down = false;
  await expect(ends.resume(ID, ends.theirToken)).rejects.toThrow("given up");
  expect(await ends.state(ID)).toMatchObject({ state: "here" });
  expect(await lives(tab)).toBe(true);
  expect(await listed(tab)).toEqual([ID]);
  await vi.waitFor(async () =>
    expect(await run(tab, Counts, { id: "j" })).toEqual({ one: 1, two: 0 }),
  );
});

test("an application on loan is home though the answer was lost, whoever may bring others", async () => {
  const [tab, server] = [host(), host({ AUTH_ARRIVALS: "" })];
  await create(server);
  let lost = false;
  const ends = await between(tab, server, async (r, send) => {
    const res = await send();
    if (lost && stepOf(r) === "open") throw new TypeError("connection lost");
    return res;
  });
  await ends.take(ends.request);
  lost = true;
  await expect(ends.move(ends.request)).rejects.toThrow("connection lost");
  lost = false;
  expect(await ends.resume(ID, ends.theirToken)).toMatchObject({ state: "gone" });
  expect(await lives(server)).toBe(true);
});

test("a repeated last step changes nothing once the application left again", async () => {
  const [one, two, server] = [host(), host(), host()];
  await create(one);
  let lost = true;
  const first = await between(one, server, async (r, send) => {
    const res = await send();
    if (lost && stepOf(r) === "open") throw new TypeError("connection lost");
    return res;
  });
  await expect(first.move(first.request)).rejects.toThrow("connection lost");
  const second = await between(two, server);
  expect(await second.take(second.request)).toMatchObject({ ok: true });
  lost = false;
  expect(await first.resume(ID, first.theirToken)).toMatchObject({ state: "gone" });
  expect(await said(server, "state")).toMatchObject({ value: { state: "gone" } });
  expect(await lives(two)).toBe(true);
});

test("asking where the application is while it moves does not undo the move", async () => {
  const [from, to] = [host(), host()];
  await create(from);
  const seen: unknown[] = [];
  const ends = await between(from, to, async (_r, send) => {
    seen.push(await ends.state(ID));
    await expect(ends.move(ends.request)).rejects.toThrow("moving already");
    return send();
  });
  expect(await ends.move(ends.request)).toMatchObject({ ok: true, note: { state: "gone" } });
  expect(new Set(seen)).toEqual(new Set([undefined]));
  expect(await lives(to)).toBe(true);
  expect(await lives(from)).toBe(false);
});

test("an application that can't go on after a failed send is put right later", async () => {
  const server = host();
  await create(server);
  const token = await server.login("alice");
  let broken = true;
  const its = await withMoves(server, {
    async stop(this: { stop(...a: unknown[]): Promise<unknown> }, ...args: unknown[]) {
      await this.stop(...args);
      throw new Error("disk full");
    },
    async cancel(this: { cancel(id: string): Promise<unknown> }, id: string) {
      if (broken) throw new Error("disk full");
      return this.cancel(id);
    },
  });
  const log = memoryLog();
  const ends = arrivals(its, log, { claimMs: 50 });
  const asked = new Request(`${THERE}/moves/${encodeURIComponent(ID)}/m1/send`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
    body: JSON.stringify({ to: "Firefox" }),
  });
  expect((await ends.answer(asked))?.status).toBe(500);
  expect(await log.get(ID)).toMatchObject({ state: "leaving" });
  broken = false;
  await vi.waitFor(async () => expect(await lives(server)).toBe(true));
  expect(await log.get(ID)).toBeUndefined();
});

test("a request whose body never ends holds up no other step", async () => {
  const [tab, server] = [host(), host()];
  await create(server);
  const ends = await between(tab, server);
  const hold = (token: string) =>
    server.fetch(
      new Request(`${THERE}/moves/${encodeURIComponent(ID)}/x/send`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: new ReadableStream(),
        duplex: "half",
      } as RequestInit),
    );
  void hold(ends.theirToken);
  // a stranger's is refused unread
  expect((await hold(await server.login("bob"))).status).toBe(403);
  expect(await ends.take(ends.request)).toMatchObject({ ok: true });
});

test("a public address answers no step of a move: its paths are the site's own", async () => {
  const server = host({ PUBLIC_ORIGIN: "https://{name}.sites.test" });
  await create(server);
  const path = `/moves/${encodeURIComponent(ID)}/last/state`;
  const headers = { authorization: `Bearer ${await server.login("alice")}` };
  const at = (origin: string) =>
    server.fetch(new Request(origin + path, { method: "POST", headers }));
  expect((await at(THERE)).status).toBe(200);
  expect((await at("https://shop.sites.test")).status).toBe(404);
});

test("what a project's own Durable Objects keep is not read as the platform's", async () => {
  const [from, to] = [host(), host()];
  await create(from);
  await run(from, Start, { id: "j", nap: "1 hour" });
  const file = join(mkdtempSync(join(tmpdir(), "sw-forge-")), "db.sqlite");
  const db = new DatabaseSync(file);
  db.exec("CREATE TABLE kv (k ANY COLLATE NOCASE, v); INSERT INTO kv VALUES ('_self', 'mine')");
  db.close();
  const own = new Uint8Array(readFileSync(file));
  /** The index of an object with one facet. */
  const index = (name: string) => {
    const magic = [0x57, 0xef, 0xb0, 0xc5, 0x5b, 0xce, 0xcd, 0xc4];
    return Uint8Array.from([...magic, 0, 0, name.length, 0, ...new TextEncoder().encode(name)]);
  };
  const withFacet = async (name: string) =>
    between(from, to, async (r, send) => {
      if (stepOf(r) !== "receive") return send();
      const sent = decodeMove(new Uint8Array(await r.arrayBuffer()));
      const o = sent.moved.objects.find((x) => x.cellKey.startsWith("FragmentDO/"));
      const added = { ".facets": index(name), ".1.sqlite": own };
      for (const [file, bytes] of Object.entries(added))
        o?.files.push({
          name: file,
          bytes,
          sha256: createHash("sha256").update(bytes).digest("hex"),
        });
      return to.fetch(
        new Request(r.url, { method: "POST", headers: r.headers, body: encodeMove(sent) }),
      );
    });
  const platforms = await withFacet("server");
  await expect(platforms.move(platforms.request)).rejects.toThrow("not one of ours");
  const projects = await withFacet("Counter/1f");
  expect(await projects.move(projects.request)).toMatchObject({ ok: true });
});
