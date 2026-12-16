// Seam 2 on workerd (statewalker/statewalker-root#737, spec #732): the notes app's ingress Worker
// (runtime/) and the notes fragment's Worker in one `workerd serve`, from the `.capnp` that
// @statewalker/app-shell.node/workerd generates from the catalog: the ingress takes every request,
// and reaches the notes instances through a service binding to `NotesEntrypoint`. A client
// attaches at `/runtimes/<user>/<name>/`, writes a note through the notes instance, workerd evicts
// the idle objects (after 10 s) and the process restarts, and the client reads the note back.
//
// The Workers run unchanged, through entries (tests/workerd/) that log each object's start: the
// log shows an eviction as a second start.
//
// `pnpm test:seam2` runs it (CI's job `seam 2 (workerd)`, `SEAM2_RUNTIMES=workerd`); `pnpm test`
// leaves it out: it needs kernel-legacy.core built (the Workers import its dist).

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { type WorkerdHost, workerdHost } from "@statewalker/app-shell.node/workerd";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { catalog, LUNORA, NOTES_EXPORT, TASKS } from "../runtime/catalog.js";

const APP = resolve(import.meta.dirname, "..");
const NOTES = "org.statewalker.notes";
const TASKS_DIR = resolve(APP, "..", "..", "fragments", "system.tasks");
const APPLICATION = "org.statewalker.app-notes";
/** workerd evicts an object 10 s after its last request; this waits a little longer. */
const IDLE_MS = 13_000;

let host: WorkerdHost;
let dir: string;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "seam2-workerd-"));
  host = await workerdHost({
    catalog,
    ingress: { dir: join(APP, "runtime"), main: join(APP, "tests", "workerd", "ingress.js") },
    fragments: {
      [NOTES]: {
        dir: join(APP, "fragments", "notes"),
        main: join(APP, "tests", "workerd", "notes.js"),
      },
      // The catalog's other fragments with a server half (statewalker-root#736): each its Worker.
      [NOTES_EXPORT]: join(APP, "fragments", "notes-export"),
      [TASKS]: TASKS_DIR,
      [LUNORA]: join(APP, "fragments", "lunora-todos"),
    },
    data: join(dir, "data"),
    out: join(dir, "out"),
  });
  await host.start();
});

afterAll(async () => {
  await host?.stop();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

async function request(
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; body: unknown }> {
  const res = await fetch(`${host.url}${path}`, {
    method,
    ...(body === undefined
      ? {}
      : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
  });
  const text = await res.text();
  let parsed: unknown = text;
  try {
    parsed = JSON.parse(text);
  } catch {
    // not JSON
  }
  return { status: res.status, body: parsed };
}

async function create(runtime: string) {
  const res = await request("PUT", `${runtime}/`, { application: { id: APPLICATION } });
  expect(res).toEqual({ status: 201, body: { id: runtime.slice("/runtimes/".length) } });
}

async function command(runtime: string, id: string, input?: unknown) {
  const res = await request("POST", `${runtime}/commands/${id}`, { input });
  if (res.status !== 200) throw new Error(`${id}: ${res.status} ${JSON.stringify(res.body)}`);
  return (res.body as { result: unknown }).result;
}

const texts = (notes: unknown) => (notes as { text: string }[]).map((n) => n.text);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** How many times the object `name` of `className` has started, as workerd's log tells. */
function starts(className: string, name: string): number {
  const line = `[seam2] start ${className} ${name}`;
  return host
    .output()
    .split("\n")
    .filter((l) => l.trim() === line).length;
}

describe("seam 2 on workerd: an app runtime and its fragment instances", () => {
  it("attaches, writes a note, sleeps through idle eviction and a restart, and reads it back", async () => {
    const runtime = "/runtimes/john-smith/notes";
    const instance = `john-smith/notes/${NOTES}`;
    await create(runtime);

    const attached = await request("GET", `${runtime}/attach`);
    expect(attached.status).toBe(200);
    expect(attached.body).toMatchObject({
      id: "john-smith/notes",
      fragments: [{ id: NOTES, version: "0.1.0" }],
    });
    expect(await command(runtime, `${NOTES}/add`, { text: "buy milk" })).toMatchObject({
      text: "buy milk",
      count: 1,
    });
    expect(starts("AppRuntime", "john-smith/notes")).toBe(1);
    expect(starts("NotesFragment", instance)).toBe(1);

    // Idle: workerd evicts the app runtime and the notes instance; the next call starts both again.
    await sleep(IDLE_MS);
    expect(texts(await command(runtime, `${NOTES}/list`))).toEqual(["buy milk"]);
    expect(starts("AppRuntime", "john-smith/notes")).toBe(2);
    expect(starts("NotesFragment", instance)).toBe(2);

    // The process restarts over the same data.
    await host.stop();
    await host.start();
    expect((await request("GET", `${runtime}/attach`)).status).toBe(200);
    expect(texts(await command(runtime, `${NOTES}/list`))).toEqual(["buy milk"]);
  }, 60_000);

  it("keeps each app runtime's notes in its own instance", async () => {
    const john = "/runtimes/john-smith/journal";
    const jane = "/runtimes/jane-doe/journal";
    await create(john);
    await create(jane);
    await command(john, `${NOTES}/add`, { text: "john's" });
    await command(jane, `${NOTES}/add`, { text: "jane's" });
    expect(texts(await command(john, `${NOTES}/list`))).toEqual(["john's"]);
    expect(texts(await command(jane, `${NOTES}/list`))).toEqual(["jane's"]);
  });

  it("refuses to create an app runtime twice, and answers 404 for one never created", async () => {
    const runtime = "/runtimes/john-smith/twice";
    await create(runtime);
    expect((await request("PUT", `${runtime}/`, {})).status).toBe(409);
    expect((await request("GET", "/runtimes/nobody/nothing/attach")).status).toBe(404);
    expect((await request("POST", `${runtime}/commands/no.such/command`, {})).status).toBe(404);
  });

  it("reaches a fragment instance only through the app runtime", async () => {
    const runtime = "/runtimes/john-smith/private";
    await create(runtime);
    await command(runtime, `${NOTES}/add`, { text: "private" });
    for (const path of [
      `/fragments/${NOTES}/notes`,
      `/fragments/${NOTES}/john-smith/private/notes`,
      `/${NOTES}/notes`,
      "/runtimes/john-smith",
      `/runtimes/john-smith/private/${NOTES}/notes`,
      "/runtimes/john-smith/%2E%2E/attach",
    ]) {
      const res = await request("GET", path);
      expect([path, res.status]).toEqual([path, 404]);
      expect(JSON.stringify(res.body)).not.toContain("private");
    }
  });

  it("rebuilds the link to an instance workerd evicted while the app runtime stayed awake", async () => {
    const runtime = "/runtimes/john-smith/links";
    const instance = `john-smith/links/${NOTES}`;
    await create(runtime);
    await command(runtime, `${NOTES}/add`, { text: "first" });
    expect(starts("NotesFragment", instance)).toBe(1);

    // The app runtime answers `attach` itself, so it stays awake while the instance idles.
    const until = Date.now() + IDLE_MS;
    while (Date.now() < until) {
      expect((await request("GET", `${runtime}/attach`)).status).toBe(200);
      await sleep(2_000);
    }
    expect(texts(await command(runtime, `${NOTES}/list`))).toEqual(["first"]);
    expect(starts("AppRuntime", "john-smith/links")).toBe(1);
    expect(starts("NotesFragment", instance)).toBe(2);
  }, 60_000);

  it("pushes the fragments' events to a client's WebSocket", async () => {
    const runtime = "/runtimes/john-smith/events";
    await create(runtime);
    const ws = new WebSocket(`${host.url.replace("http:", "ws:")}${runtime}/events`);
    await new Promise((done, fail) => {
      ws.addEventListener("open", done);
      ws.addEventListener("error", () => fail(new Error("no WebSocket")));
    });
    const received = new Promise<string>((done) =>
      ws.addEventListener("message", (e) => done(String(e.data))),
    );
    const note = (await command(runtime, `${NOTES}/add`, { text: "hello" })) as { id: number };
    expect(JSON.parse(await received)).toEqual({
      type: `${NOTES}/changed`,
      payload: { added: note.id },
    });
    ws.close();
  });
});
