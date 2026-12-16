// Seam 2 on CellB on Node for the template app (statewalker/statewalker-root#736, spec #732): the
// app's ingress Worker (runtime/) and the hello fragment's server half on CellB's fragment host. A
// client creates an app runtime, greets through the hello instance (`serveFragment`), the objects
// are evicted as idle and the process restarts, and the client reads the greetings back. The
// instance is reachable only through the app runtime.
//
// `pnpm test:seam2` runs it (CI's job `seam 2 (cellb-node)`); `pnpm test` leaves it out: it needs
// kernel-legacy.core built (the Workers import its dist).

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createFragmentHost, type FragmentHost } from "@statewalker/cellb-ingress/node";
import { parseJsonc } from "@statewalker/kernel-legacy.core";
import { afterEach, describe, expect, it } from "vitest";
import { APPLICATION, catalog, HELLO } from "../runtime/catalog.js";

const APP = resolve(import.meta.dirname, "..");
const INGRESS = "org.statewalker.app-template";
const RUNTIME = "/runtimes/john-smith/template";

const hosts: FragmentHost[] = [];
const dirs: string[] = [];

afterEach(async () => {
  for (const host of hosts.splice(0)) await host.close().catch(() => {});
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function dataDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "seam2-template-"));
  dirs.push(dir);
  return dir;
}

async function start(data: string): Promise<FragmentHost> {
  const host = createFragmentHost({ data, ingress: INGRESS, hibernateAfterMs: false });
  hosts.push(host);
  await host.add(HELLO, join(APP, "fragments", "hello"));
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

describe("seam 2 on CellB Node: the template app's hello fragment", () => {
  it("names the hello fragment by the manifest its fragment.jsonc holds", () => {
    const { value } = parseJsonc(
      readFileSync(join(APP, "fragments", "hello", "fragment.jsonc"), "utf8"),
    );
    expect(catalog.fragments.map((f) => f.manifest)).toEqual([value]);
  });

  it("greets, sleeps through idle eviction and a restart, and reads the greetings back", async () => {
    const data = dataDir();
    let host = await start(data);
    expect(await request(host, "PUT", `${RUNTIME}/`, { application: { id: APPLICATION } })).toEqual(
      { status: 201, body: { id: "john-smith/template" } },
    );

    expect(await command(host, `${HELLO}/greet`, { name: " Ada " })).toEqual({
      message: "Hello, Ada!",
      count: 1,
    });
    expect(await evictIdle(host)).toEqual({ [HELLO]: 1, [INGRESS]: 1 });
    expect(await command(host, `${HELLO}/greetings`)).toMatchObject({
      count: 1,
      last: { name: "Ada" },
    });

    hosts.splice(hosts.indexOf(host), 1);
    await host.close();
    host = await start(data);
    expect(await command(host, `${HELLO}/greet`, { name: "Grace" })).toMatchObject({ count: 2 });
  });

  it("refuses an empty name, and is not reachable by its old route", async () => {
    const host = await start(dataDir());
    await request(host, "PUT", `${RUNTIME}/`, { application: { id: APPLICATION } });
    const refused = await request(host, "POST", `${RUNTIME}/commands/${HELLO}/greet`, {
      input: { name: "  " },
    });
    expect(refused.status).toBe(500);
    expect(JSON.stringify(refused.body)).toContain("non-empty string");
    expect(await command(host, `${HELLO}/greetings`)).toEqual({ count: 0, last: null });
    for (const path of [`/fragments/${HELLO}/greetings`, `/${HELLO}/greetings`]) {
      expect([path, (await request(host, "GET", path)).status]).toEqual([path, 404]);
    }
  });
});
