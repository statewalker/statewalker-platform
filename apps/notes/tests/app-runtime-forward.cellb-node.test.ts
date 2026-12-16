// Seam 2 on CellB on Node for the forwarded fetch (statewalker/statewalker-root#736, #813): the app
// runtime forwards `/runtimes/<user>/<name>/fragments/<id>/<path>` to the fragment instance's own
// `fetch`, at `/<path>`, through the fragment's entrypoint. lunora-todos runs Lunora's RPC and
// WebSocket that way, its shards kept apart per app runtime; a fragment not in the app runtime, or
// not a fragment, answers 404.
//
// `pnpm test:seam2` runs it (CI's job `seam 2 (cellb-node)`); `pnpm test` leaves it out: it needs
// kernel-legacy.core built (the Workers import its dist).

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createFragmentHost, type FragmentHost } from "@statewalker/cellb-ingress/node";
import { afterEach, describe, expect, it } from "vitest";
import { APPLICATION, LUNORA, NOTES, NOTES_EXPORT, TASKS } from "../runtime/catalog.js";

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
  const dir = mkdtempSync(join(tmpdir(), "seam2-forward-"));
  dirs.push(dir);
  return dir;
}

async function start(data: string): Promise<FragmentHost> {
  const host = createFragmentHost({ data, ingress: INGRESS, hibernateAfterMs: false });
  hosts.push(host);
  await host.add(NOTES, join(APP, "fragments", "notes"));
  await host.add(NOTES_EXPORT, join(APP, "fragments", "notes-export"));
  await host.add(TASKS, TASKS_DIR);
  await host.add(LUNORA, join(APP, "fragments", "lunora-todos"));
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

/** Create an app runtime: the notes application, lunora-todos added. */
async function create(host: FragmentHost, runtime = RUNTIME) {
  return request(host, "PUT", `${runtime}/`, {
    application: { id: APPLICATION },
    overlay: { fragments: { add: [{ id: LUNORA }] } },
  });
}

/** One Lunora call through the app runtime's forwarded route. */
async function lunora(host: FragmentHost, functionPath: string, args = {}, runtime = RUNTIME) {
  const res = await request(host, "POST", `${runtime}/fragments/${LUNORA}/_lunora/rpc`, {
    functionPath,
    args,
  });
  if (res.status !== 200)
    throw new Error(`${functionPath}: ${res.status} ${JSON.stringify(res.body)}`);
  return (res.body as { result: unknown }).result;
}

const todos = async (host: FragmentHost, runtime = RUNTIME) =>
  ((await lunora(host, "todos:list", {}, runtime)) as { text: string }[]).map((t) => t.text);

describe("seam 2 on CellB Node: requests forwarded to a fragment instance", () => {
  it("forwards a request to the instance's fetch at its own path, the query kept", async () => {
    const host = await start(dataDir());
    await create(host);
    await command(host, `${NOTES}/add`, { text: "by command" });
    const posted = await request(host, "POST", `${RUNTIME}/fragments/${NOTES}/notes?x=1`, {
      text: "by fetch",
    });
    expect(posted).toMatchObject({ status: 201, body: { text: "by fetch", count: 2 } });
    const listed = await request(host, "GET", `${RUNTIME}/fragments/${NOTES}/notes`);
    expect(listed.status).toBe(200);
    expect((listed.body as { notes: { text: string }[] }).notes.map((n) => n.text)).toEqual([
      "by command",
      "by fetch",
    ]);
  });

  it("answers 404 for a fragment the app runtime does not hold, or not a fragment", async () => {
    const host = await start(dataDir());
    await request(host, "PUT", `${RUNTIME}/`, { application: { id: APPLICATION } });
    for (const path of [
      `${RUNTIME}/fragments/${LUNORA}/_lunora/rpc`,
      `${RUNTIME}/fragments/${NOTES_EXPORT}/exports`,
      `${RUNTIME}/fragments/org.statewalker.nothing/x`,
      `${RUNTIME}/fragments/%2E%2E/x`,
      `${RUNTIME}/fragments/`,
      `/runtimes/nobody/nothing/fragments/${NOTES}/notes`,
      `/fragments/${NOTES}/notes`,
    ]) {
      const res = await request(host, "GET", path);
      expect([path, res.status]).toEqual([path, 404]);
    }
  });

  it("runs Lunora's RPC in the app runtime's instance, through a restart, apart from another's", async () => {
    const data = dataDir();
    let host = await start(data);
    await create(host);
    await lunora(host, "todos:add", { text: "buy milk" });
    expect(await todos(host)).toEqual(["buy milk"]);

    const other = "/runtimes/jane-doe/notes";
    await create(host, other);
    expect(await todos(host, other)).toEqual([]);
    await lunora(host, "todos:add", { text: "jane's" }, other);

    // A client's own envelope header names no other app runtime's shards.
    const forged = await host.fetch(
      new Request(`http://localhost${other}/fragments/${LUNORA}/_lunora/rpc`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-statewalker-envelope": JSON.stringify({ appRuntime: "john-smith/notes" }),
          "x-statewalker-instance": `john-smith/notes/${LUNORA}`,
        },
        body: JSON.stringify({ functionPath: "todos:list", args: {} }),
      }),
    );
    expect(
      ((await forged.json()) as { result: { text: string }[] }).result.map((t) => t.text),
    ).toEqual(["jane's"]);

    hosts.splice(hosts.indexOf(host), 1);
    await host.close();
    host = await start(data);
    expect(await todos(host)).toEqual(["buy milk"]);
    expect(await todos(host, other)).toEqual(["jane's"]);
  });

  it("passes Lunora's WebSocket upgrade through", async () => {
    const host = await start(dataDir());
    await create(host);
    const res = await host.fetch(
      new Request(`http://localhost${RUNTIME}/fragments/${LUNORA}/_lunora/ws`, {
        headers: { Upgrade: "websocket" },
      }),
    );
    expect(res.status).toBe(101);
    const ws = (res as Response & { webSocket: { accept(): void; close(): void } | null })
      .webSocket;
    expect(ws).toBeTruthy();
    ws?.accept();
    ws?.close();
  });
});
