// Seam 2 on CellB on Node for the files app (statewalker/statewalker-root#736, #813): the app's
// ingress Worker (runtime/) and the S3 fragment's server half on CellB's fragment host. The S3
// fragment speaks HTTP (a FilesApi over HTTP per connection), so the app runtime forwards
// `/runtimes/<user>/<name>/fragments/org.statewalker.fragment-s3/<path>` to its instance's `fetch`.
// The instance is reachable only through the app runtime.
//
// `pnpm test:seam2` runs it (CI's job `seam 2 (cellb-node)`); `pnpm test` leaves it out: it needs
// kernel-legacy.core built (the Workers import its dist).

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createFragmentHost, type FragmentHost } from "@statewalker/cellb-ingress/node";
import { parseJsonc } from "@statewalker/kernel-legacy.core";
import { afterEach, describe, expect, it } from "vitest";
import { APPLICATION, catalog, FILES, S3 } from "../runtime/catalog.js";

const APP = resolve(import.meta.dirname, "..");
const INGRESS = "org.statewalker.app-files";
const RUNTIME = "/runtimes/john-smith/files";

const hosts: FragmentHost[] = [];
const dirs: string[] = [];

afterEach(async () => {
  for (const host of hosts.splice(0)) await host.close().catch(() => {});
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function dataDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "seam2-files-"));
  dirs.push(dir);
  return dir;
}

async function start(data: string): Promise<FragmentHost> {
  const host = createFragmentHost({ data, ingress: INGRESS, hibernateAfterMs: false });
  hosts.push(host);
  await host.add(S3, join(APP, "fragments", "s3"));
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

describe("seam 2 on CellB Node: the files app's S3 fragment", () => {
  it("names each fragment by the manifest its fragment.jsonc holds", () => {
    const dirs: Record<string, string> = { [FILES]: "files", [S3]: "s3" };
    for (const { manifest } of catalog.fragments) {
      const { value } = parseJsonc(
        readFileSync(join(APP, "fragments", dirs[manifest.id] ?? "", "fragment.jsonc"), "utf8"),
      );
      expect(manifest).toEqual(value);
    }
  });

  it("forwards a request to the S3 instance, which has no connection here", async () => {
    const host = await start(dataDir());
    expect(await request(host, "PUT", `${RUNTIME}/`, { application: { id: APPLICATION } })).toEqual(
      { status: 201, body: { id: "john-smith/files" } },
    );
    expect(await request(host, "GET", `${RUNTIME}/fragments/${S3}/connections`)).toEqual({
      status: 200,
      body: { connections: [] },
    });
    expect((await request(host, "GET", `${RUNTIME}/fragments/${S3}/nothing`)).status).toBe(404);
    // The files fragment has no instance; the old route reaches nothing.
    for (const path of [`${RUNTIME}/fragments/${FILES}/x`, `/fragments/${S3}/connections`]) {
      expect([path, (await request(host, "GET", path)).status]).toEqual([path, 404]);
    }
  });
});
