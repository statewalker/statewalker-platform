// Seam 2 on CellB on Node for the assistant app (statewalker/statewalker-root#736, spec #732): the
// app's ingress Worker (runtime/) and the tally fragment's server half on CellB's fragment host. A
// client creates an app runtime, counts through the tally instance (`serveFragment`), the objects
// are evicted as idle and the process restarts, and the client reads the tally back. The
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
import { APPLICATION, catalog, MODEL_PROXY, TALLY } from "../runtime/catalog.js";

const APP = resolve(import.meta.dirname, "..");
const INGRESS = "org.statewalker.app-assistant";
const RUNTIME = "/runtimes/john-smith/assistant";

const hosts: FragmentHost[] = [];
const dirs: string[] = [];

afterEach(async () => {
  for (const host of hosts.splice(0)) await host.close().catch(() => {});
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function dataDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "seam2-assistant-"));
  dirs.push(dir);
  return dir;
}

async function start(data: string): Promise<FragmentHost> {
  const host = createFragmentHost({ data, ingress: INGRESS, hibernateAfterMs: false });
  hosts.push(host);
  await host.add(TALLY, join(APP, "fragments", "tally"));
  await host.add(MODEL_PROXY, join(APP, "fragments", "model-proxy"));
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

describe("seam 2 on CellB Node: the assistant app's tally fragment", () => {
  it("names each fragment by the manifest its fragment.jsonc holds", () => {
    const dirs: Record<string, string> = { [TALLY]: "tally", [MODEL_PROXY]: "model-proxy" };
    expect(catalog.fragments.map((f) => f.manifest.id).sort()).toEqual(Object.keys(dirs).sort());
    for (const { manifest } of catalog.fragments) {
      const { value } = parseJsonc(
        readFileSync(join(APP, "fragments", dirs[manifest.id] ?? "", "fragment.jsonc"), "utf8"),
      );
      expect(manifest).toEqual(value);
    }
  });

  it("counts, sleeps through idle eviction and a restart, and keeps the tally", async () => {
    const data = dataDir();
    let host = await start(data);
    expect(await request(host, "PUT", `${RUNTIME}/`, { application: { id: APPLICATION } })).toEqual(
      { status: 201, body: { id: "john-smith/assistant" } },
    );

    const surface = (await command(host, `${TALLY}/surface`)) as {
      messages: { createSurface: { surfaceId: string; dataModel: unknown } }[];
    };
    expect(surface.messages[0]?.createSurface).toMatchObject({
      surfaceId: `${TALLY}/tally`,
      dataModel: { label: "Count: 0" },
    });
    await command(host, `${TALLY}/event`, { name: "increment" });
    expect(await command(host, `${TALLY}/event`, { name: "increment" })).toEqual({
      messages: [
        {
          version: "1.0",
          updateDataModel: { surfaceId: `${TALLY}/tally`, path: "/label", value: "Count: 2" },
        },
      ],
    });
    expect(await evictIdle(host)).toMatchObject({ [TALLY]: 1, [INGRESS]: 1 });

    hosts.splice(hosts.indexOf(host), 1);
    await host.close();
    host = await start(data);
    await command(host, `${TALLY}/event`, { name: "reset" });
    await command(host, `${TALLY}/event`, { name: "increment" });
    expect(await command(host, `${TALLY}/state`)).toEqual({
      count: 1,
      events: ["increment", "increment", "reset", "increment"],
    });
  });

  it("refuses an unknown event, and is not reachable by its old route", async () => {
    const host = await start(dataDir());
    await request(host, "PUT", `${RUNTIME}/`, { application: { id: APPLICATION } });
    const refused = await request(host, "POST", `${RUNTIME}/commands/${TALLY}/event`, {
      input: { name: "explode" },
    });
    expect(refused.status).toBe(500);
    expect(JSON.stringify(refused.body)).toContain("no event");
    expect(await command(host, `${TALLY}/state`)).toEqual({ count: 0, events: [] });
    for (const path of [`/fragments/${TALLY}/state`, `/${TALLY}/state`]) {
      expect([path, (await request(host, "GET", path)).status]).toEqual([path, 404]);
    }
  });

  it("forwards a model step to the model-proxy instance, which has no key here", async () => {
    const host = await start(dataDir());
    await request(host, "PUT", `${RUNTIME}/`, { application: { id: APPLICATION } });
    const res = await request(host, "POST", `${RUNTIME}/fragments/${MODEL_PROXY}/next`, {
      messages: [{ role: "user", content: "hi" }],
    });
    expect(res).toMatchObject({ status: 409, body: { code: "no-key" } });
    expect((await request(host, "POST", `/fragments/${MODEL_PROXY}/next`, {})).status).toBe(404);
  });
});
