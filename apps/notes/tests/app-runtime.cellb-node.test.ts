// Seam 2 on CellB on Node (statewalker/statewalker-root#735, spec #732): the notes app's ingress
// Worker (runtime/) and the notes fragment's server half on CellB's fragment host, the ingress
// taking every request with its URL unchanged (statewalker/cellb.dev#447). A client attaches at
// `/runtimes/<user>/<name>/`, writes a note through the notes instance, the objects are evicted
// as idle and the process restarts, and the client reads the note back. Fragment instances are
// reachable only through the app runtime.
//
// `pnpm test:seam2` runs it (CI's job `seam 2 (cellb-node)`); `pnpm test` leaves it out: it needs
// kernel.core built (the Workers import its dist).

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createFragmentHost, type FragmentHost } from "@statewalker/cellb/node";
import { afterEach, describe, expect, it } from "vitest";

const APP = resolve(import.meta.dirname, "..");
const INGRESS = "org.statewalker.app-notes";
const NOTES = "org.statewalker.notes";
const APPLICATION = "org.statewalker.app-notes";
const RUNTIME = "/runtimes/john-smith/notes";

const hosts: FragmentHost[] = [];
const dirs: string[] = [];

afterEach(async () => {
  for (const host of hosts.splice(0)) await host.close().catch(() => {});
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function dataDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "seam2-"));
  dirs.push(dir);
  return dir;
}

/** A process: CellB's fragment host over `data`, the notes app's ingress taking every request. */
async function start(data: string): Promise<FragmentHost> {
  // `ingress` and `hibernateAfterMs` are options of the CellB with statewalker/cellb.dev#447: typed
  // here until this repository moves to that release.
  const options: Parameters<typeof createFragmentHost>[0] & {
    ingress: string;
    hibernateAfterMs: false;
  } = {
    data,
    ingress: INGRESS,
    hibernateAfterMs: false,
  };
  const host = createFragmentHost(options);
  hosts.push(host);
  await host.add(NOTES, join(APP, "fragments", "notes"));
  await host.add(INGRESS, join(APP, "runtime"));
  return host;
}

/** A process ends: its objects and its host stop, the data directory stays. */
async function stop(host: FragmentHost): Promise<void> {
  hosts.splice(hosts.indexOf(host), 1);
  await host.close();
}

async function request(
  host: FragmentHost,
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; body: unknown }> {
  const res = await host.fetch(
    new Request(`http://localhost${path}`, {
      method,
      ...(body === undefined
        ? {}
        : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
    }),
  );
  const text = await res.text();
  let parsed: unknown = text;
  try {
    parsed = JSON.parse(text);
  } catch {
    // not JSON
  }
  return { status: res.status, body: parsed };
}

async function command(host: FragmentHost, runtime: string, id: string, input?: unknown) {
  const res = await request(host, "POST", `${runtime}/commands/${id}`, { input });
  if (res.status !== 200) throw new Error(`${id}: ${res.status} ${JSON.stringify(res.body)}`);
  return (res.body as { result: unknown }).result;
}

const texts = (notes: unknown) => (notes as { text: string }[]).map((n) => n.text);

/**
 * The runtime evicts every object of every fragment as idle: memory goes, storage stays. An object
 * counts as idle a moment after its last response is read, so this tries for up to two seconds.
 * Returns how many objects each fragment evicted.
 */
async function evictIdle(host: FragmentHost): Promise<Record<string, number>> {
  const evicted: Record<string, number> = Object.fromEntries(host.ids().map((id) => [id, 0]));
  for (let i = 0; i < 40 && Object.values(evicted).some((n) => n === 0); i++) {
    for (const id of host.ids()) {
      evicted[id] = (evicted[id] ?? 0) + (host.project(id)?.runtime.hibernateIdle(0) ?? 0);
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  return evicted;
}

describe("seam 2 on CellB Node: an app runtime and its fragment instances", () => {
  it("attaches, writes a note, sleeps through idle eviction and a restart, and reads it back", async () => {
    const data = dataDir();
    let host = await start(data);

    const created = await request(host, "PUT", `${RUNTIME}/`, {
      application: { id: APPLICATION },
    });
    expect(created).toEqual({ status: 201, body: { id: "john-smith/notes" } });

    const attached = await request(host, "GET", `${RUNTIME}/attach`);
    expect(attached.status).toBe(200);
    expect(attached.body).toMatchObject({
      id: "john-smith/notes",
      fragments: [{ id: NOTES, version: "0.1.0" }],
    });

    const added = await command(host, RUNTIME, `${NOTES}/add`, { text: "buy milk" });
    expect(added).toMatchObject({ text: "buy milk", count: 1 });

    // Idle: the runtime evicts the app runtime and the notes instance.
    expect(await evictIdle(host)).toEqual({ [NOTES]: 1, [INGRESS]: 1 });
    expect(texts(await command(host, RUNTIME, `${NOTES}/list`))).toEqual(["buy milk"]);

    // The process restarts: a new host over the same data.
    await stop(host);
    host = await start(data);
    expect((await request(host, "GET", `${RUNTIME}/attach`)).status).toBe(200);
    expect(texts(await command(host, RUNTIME, `${NOTES}/list`))).toEqual(["buy milk"]);
  });

  it("keeps each app runtime's notes in its own instance", async () => {
    const host = await start(dataDir());
    const other = "/runtimes/jane-doe/notes";
    for (const runtime of [RUNTIME, other]) {
      expect(
        (await request(host, "PUT", `${runtime}/`, { application: { id: APPLICATION } })).status,
      ).toBe(201);
    }
    await command(host, RUNTIME, `${NOTES}/add`, { text: "john's" });
    await command(host, other, `${NOTES}/add`, { text: "jane's" });
    expect(texts(await command(host, RUNTIME, `${NOTES}/list`))).toEqual(["john's"]);
    expect(texts(await command(host, other, `${NOTES}/list`))).toEqual(["jane's"]);
  });

  it("refuses to create an app runtime twice, and answers 404 for one never created", async () => {
    const host = await start(dataDir());
    expect(
      (await request(host, "PUT", `${RUNTIME}/`, { application: { id: APPLICATION } })).status,
    ).toBe(201);
    expect((await request(host, "PUT", `${RUNTIME}/`, {})).status).toBe(409);
    expect((await request(host, "GET", "/runtimes/nobody/nothing/attach")).status).toBe(404);
    expect((await request(host, "POST", `${RUNTIME}/commands/no.such/command`, {})).status).toBe(
      404,
    );
  });

  it("reaches a fragment instance only through the app runtime", async () => {
    const host = await start(dataDir());
    await request(host, "PUT", `${RUNTIME}/`, { application: { id: APPLICATION } });
    await command(host, RUNTIME, `${NOTES}/add`, { text: "private" });

    // The routes that reached a fragment's object before (statewalker/cellb.dev#447) are refused.
    for (const path of [
      `/fragments/${NOTES}/notes`,
      `/fragments/${NOTES}/john-smith/notes/notes`,
      `/${NOTES}/notes`,
      "/runtimes/john-smith",
      `/runtimes/john-smith/notes/${NOTES}/notes`,
      "/runtimes/john-smith/%2E%2E/attach",
    ]) {
      const res = await request(host, "GET", path);
      expect([path, res.status]).toEqual([path, 404]);
      expect(JSON.stringify(res.body)).not.toContain("private");
    }
  });

  it("rebuilds a link the instance's eviction broke, on the next call", async () => {
    const host = await start(dataDir());
    await request(host, "PUT", `${RUNTIME}/`, { application: { id: APPLICATION } });
    await command(host, RUNTIME, `${NOTES}/add`, { text: "first" });

    // The notes instance is killed between two calls; the app runtime stays awake.
    host.project(NOTES)?.runtime.evictAll();
    expect(texts(await command(host, RUNTIME, `${NOTES}/list`))).toEqual(["first"]);
    await command(host, RUNTIME, `${NOTES}/add`, { text: "second" });
    host.project(NOTES)?.runtime.evictAll();
    expect(texts(await command(host, RUNTIME, `${NOTES}/list`))).toEqual(["first", "second"]);
  });

  it("pushes the fragments' events to a client's WebSocket", async () => {
    const host = await start(dataDir());
    await request(host, "PUT", `${RUNTIME}/`, { application: { id: APPLICATION } });
    const res = await host.fetch(
      new Request(`http://localhost${RUNTIME}/events`, { headers: { Upgrade: "websocket" } }),
    );
    expect(res.status).toBe(101);
    const ws = (res as Response & { webSocket: ClientSocket | null }).webSocket;
    if (!ws) throw new Error("no webSocket on the 101");
    ws.accept();
    const received = new Promise<string>((done) =>
      ws.addEventListener("message", (e) => done(String(e.data))),
    );
    const note = (await command(host, RUNTIME, `${NOTES}/add`, { text: "hello" })) as {
      id: number;
    };
    expect(JSON.parse(await received)).toEqual({
      type: `${NOTES}/changed`,
      payload: { added: note.id },
    });
    ws.close();
  });
});

type ClientSocket = {
  accept(): void;
  close(): void;
  addEventListener(t: "message", f: (e: { data: unknown }) => void): void;
};
