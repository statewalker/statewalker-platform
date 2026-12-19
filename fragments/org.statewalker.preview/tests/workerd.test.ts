// The previewer on workerd (statewalker/statewalker-root#859, statewalker-platform#344's host
// tests): its test application as a Worker (`tests/hosts/entry-workerd.ts`) under `workerd
// serve`, driven over HTTP through the edge. A member's preview opens; the session origin's
// answers come from the runtime's content route as that member reads it: the output of a build,
// then of the build an edit made by itself, and nothing they may not read.

import { join } from "node:path";
import { catalogWorkflows } from "@statewalker/core.host.workerd";
import { newCatalog } from "@statewalker/core.kernel";
import { Build } from "@statewalker/fragment.build/api";
import { WriteFile } from "@statewalker/system.files/api";
import { afterAll, beforeAll, expect, test } from "vitest";
import { serveOutput } from "../client/serve.js";
import { previewView, ShowPreview } from "../src/api.js";
import { FRAGMENTS, previewTestApp } from "./app-catalog.js";
import { startWorkerd, type Workerd } from "./hosts/workerd.js";

const RT = "alice/preview";
const WEB = "resource://w/web";
let w: Workerd;

beforeAll(async () => {
  w = await startWorkerd(
    join(import.meta.dirname, "hosts", "entry-workerd.ts"),
    "preview",
    {},
    // the catalog's Workflows on workerd's engine: builds are jobs (statewalker/statewalker-root#882)
    { workflows: catalogWorkflows(newCatalog([previewTestApp], FRAGMENTS)) },
  );
}, 120_000);
afterAll(() => w?.stop());

test("on workerd: a member's preview, served from the content route as they read it", async () => {
  const alice = await w.login("alice");
  const bob = await w.login("bob");
  expect(
    (
      await w.call(alice, RT, "create", {
        id: RT,
        owner: "alice",
        application: "org.statewalker.preview.tests",
        mounts: ["w"],
      })
    ).status,
  ).toBe(200);
  await w.call(alice, RT, "share", "bob", "editor");
  await w.call(alice, RT, "setRules", [
    { path: `${WEB}/build/secret.txt`, mode: "hidden", user: "bob" },
  ]);
  const ok = async <T>(token: string, command: { id: string }, args: object): Promise<T> => {
    const r = await w.call<T>(token, RT, "run", command.id, args);
    if (r.status !== 200) throw new Error(`${command.id}: ${r.status} ${r.error}`);
    return r.value as T;
  };
  const write = (uri: string, text: string) => ok(alice, WriteFile, { uri, text });
  await write(`${WEB}/.project/manifest.json`, JSON.stringify({ name: "web" }));
  await write(`${WEB}/index.html`, "<p>one</p>\n");
  await write(`${WEB}/secret.txt`, "secret\n");
  expect(await ok(bob, ShowPreview, { project: "web" })).toEqual({ surfaceId: previewView("bob") });
  await ok(alice, Build, { project: "web" });

  /** The content route as bob, what his page's session handler reads. */
  const read = async (uri: string) => {
    const res = await fetch(`${w.base}/runtimes/${RT}/content?uri=${encodeURIComponent(uri)}`, {
      headers: { authorization: `Bearer ${bob}` },
    });
    if (res.status === 404) return undefined;
    if (!res.ok) throw Object.assign(new Error(res.statusText), { status: res.status });
    return new Uint8Array(await res.arrayBuffer());
  };
  const page = (path: string) =>
    serveOutput(read, `${WEB}/build`, new Request(`http://ps-x.localhost${path}`), true);
  expect(await (await page("/")).text()).toBe("<p>one</p>\n");
  expect((await page("/secret.txt")).status).toBe(404);

  await write(`${WEB}/index.html`, "<p>two</p>\n");
  for (let i = 0; i < 200 && (await (await page("/")).text()) !== "<p>two</p>\n"; i++)
    await new Promise((r) => setTimeout(r, 50));
  expect(await (await page("/")).text()).toBe("<p>two</p>\n");
}, 120_000);
