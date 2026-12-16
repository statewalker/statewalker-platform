// Seam 2 on CellB on Node for the notes app's other server halves (statewalker/statewalker-root#736,
// spec #732): notes-export and the core fragment system.tasks, each on `serveFragment`, added to an
// app runtime by its overlay. A client exports its notes (notes-export reads them through the notes
// fragment's command) and runs the queue, the objects sleep and the process restarts, and the
// client reads both back. Neither instance is reachable except through the app runtime.
//
// `pnpm test:seam2` runs it (CI's job `seam 2 (cellb-node)`); `pnpm test` leaves it out: it needs
// kernel-legacy.core built (the Workers import its dist).

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createFragmentHost, type FragmentHost } from "@statewalker/cellb-ingress/node";
import { afterEach, describe, expect, it } from "vitest";
import { APPLICATION, NOTES, NOTES_EXPORT, TASKS } from "../runtime/catalog.js";

const APP = resolve(import.meta.dirname, "..");
const INGRESS = "org.statewalker.app-notes";
const RUNTIME = "/runtimes/john-smith/notes";
const TASKS_DIR = resolve(APP, "..", "..", "fragments", "system.tasks");

const hosts: FragmentHost[] = [];
const dirs: string[] = [];

afterEach(async () => {
  for (const host of hosts.splice(0)) await host.close().catch(() => {});
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function dataDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "seam2-notes-"));
  dirs.push(dir);
  return dir;
}

async function start(data: string): Promise<FragmentHost> {
  const host = createFragmentHost({ data, ingress: INGRESS, hibernateAfterMs: false });
  hosts.push(host);
  await host.add(NOTES, join(APP, "fragments", "notes"));
  await host.add(NOTES_EXPORT, join(APP, "fragments", "notes-export"));
  await host.add(TASKS, TASKS_DIR);
  await host.add(INGRESS, join(APP, "runtime"));
  return host;
}

async function request(host: FragmentHost, method: string, path: string, body?: unknown) {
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

async function command(host: FragmentHost, id: string, input?: unknown) {
  const res = await request(host, "POST", `${RUNTIME}/commands/${id}`, { input });
  if (res.status !== 200) throw new Error(`${id}: ${res.status} ${JSON.stringify(res.body)}`);
  return (res.body as { result: unknown }).result;
}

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

/** Create the app runtime: the notes application, notes-export and system.tasks added. */
async function create(host: FragmentHost) {
  return request(host, "PUT", `${RUNTIME}/`, {
    application: { id: APPLICATION },
    overlay: { fragments: { add: [{ id: NOTES_EXPORT }, { id: TASKS }] } },
  });
}

const queue = (host: FragmentHost, method: string, ...args: unknown[]) =>
  command(host, `${TASKS}/queue`, { kind: "queue", method, args });

describe("seam 2 on CellB Node: notes-export and system.tasks as fragment instances", () => {
  it("exports the notes, sleeps through idle eviction and a restart, and lists the exports", async () => {
    const data = dataDir();
    let host = await start(data);
    expect(await create(host)).toEqual({ status: 201, body: { id: "john-smith/notes" } });
    const attached = await request(host, "GET", `${RUNTIME}/attach`);
    expect(
      (attached.body as { fragments: { id: string }[] }).fragments.map((f) => f.id).sort(),
    ).toEqual([NOTES, NOTES_EXPORT, TASKS].sort());

    await command(host, `${NOTES}/add`, { text: "buy milk" });
    await command(host, `${NOTES}/add`, { text: "call\nmum" });
    const made = await command(host, `${NOTES_EXPORT}/export`, { call: "task-1" });
    expect(made).toMatchObject({ count: 2, text: "- buy milk\n- call mum", version: "0.1.0" });
    // A task runs at least once: the same call is answered with the same export.
    expect(await command(host, `${NOTES_EXPORT}/export`, { call: "task-1" })).toEqual(made);

    expect(await evictIdle(host)).toMatchObject({ [NOTES]: 1, [NOTES_EXPORT]: 1, [INGRESS]: 1 });
    hosts.splice(hosts.indexOf(host), 1);
    await host.close();
    host = await start(data);
    expect(await command(host, `${NOTES_EXPORT}/list`)).toEqual({
      version: "0.1.0",
      exports: [made],
    });
  });

  it("refuses an export whose call is not a task's id", async () => {
    const host = await start(dataDir());
    await create(host);
    const refused = await request(host, "POST", `${RUNTIME}/commands/${NOTES_EXPORT}/export`, {
      input: { call: "not a call id!" },
    });
    expect(refused.status).toBe(500);
    expect(JSON.stringify(refused.body)).toContain("call must be a task's call id");
    expect(await command(host, `${NOTES_EXPORT}/list`)).toEqual({ version: "0.1.0", exports: [] });
  });

  it("keeps the queue in the app runtime's system.tasks instance, through a restart", async () => {
    const data = dataDir();
    let host = await start(data);
    await create(host);
    expect(await queue(host, "changeSeq", "notes")).toBe(0);
    const task = (await queue(
      host,
      "publish",
      "notes",
      { subject: "notes.export", payload: { n: 1 } },
      "john",
    )) as {
      id: string;
    };
    expect(typeof task.id).toBe("string");
    const seq = await queue(host, "changeSeq", "notes");
    expect(seq).toBeGreaterThan(0);

    hosts.splice(hosts.indexOf(host), 1);
    await host.close();
    host = await start(data);
    expect(await queue(host, "changeSeq", "notes")).toBe(seq);

    // Another app runtime has its own queue.
    const other = "/runtimes/jane-doe/notes";
    await request(host, "PUT", `${other}/`, {
      application: { id: APPLICATION },
      overlay: { fragments: { add: [{ id: TASKS }] } },
    });
    const res = await request(host, "POST", `${other}/commands/${TASKS}/queue`, {
      input: { kind: "queue", method: "changeSeq", args: ["notes"] },
    });
    expect(res).toEqual({ status: 200, body: { result: 0 } });
  });

  it("answers a refused queue operation with the queue's error", async () => {
    const host = await start(dataDir());
    await create(host);
    const res = await request(host, "POST", `${RUNTIME}/commands/${TASKS}/queue`, {
      input: { kind: "queue", method: "dropEverything", args: [] },
    });
    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).toContain("operation");
  });

  it("reaches neither instance by its old route", async () => {
    const host = await start(dataDir());
    await create(host);
    for (const path of [
      `/fragments/${NOTES_EXPORT}/exports`,
      `/fragments/${TASKS}/queue`,
      `/${TASKS}/queue`,
      `/runtimes/john-smith/notes/${TASKS}/queue`,
    ]) {
      const res = await request(host, "POST", path, { kind: "queue", method: "changeSeq" });
      expect([path, res.status]).toEqual([path, 404]);
    }
  });
});
