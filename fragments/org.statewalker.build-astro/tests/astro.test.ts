// The Astro builder on the test application (statewalker/statewalker-root#859): an Astro project
// is built from its sources into what Astro's Cloudflare build writes (wrangler.json, one Worker
// module, the client files) in the manifest's output folder, by cellb.dev's astro-builder
// (vendored) with Astro's compiler as WebAssembly and packages from the project's node_modules,
// then the npm registry. The Worker renders its pages. An edit of a page builds it again; a page
// that does not compile is a problem; a project without astro.config is not built.

import {
  Build,
  type BuildInfo,
  BuildStatus,
  ListProblems,
  type ProjectProblem,
} from "@statewalker/fragment.build/api";
import { ReadFile, StatFile } from "@statewalker/system.files/api";
import { afterEach, beforeEach, expect, test } from "vitest";
import { ID } from "../src/api.js";
import { trustProjectCode } from "../src/trust.js";
import { start, until } from "./app.js";

const SITE = "resource://w/site";

async function project() {
  const app = await start(["w"]);
  const { alice, write } = app;
  await write(alice, `${SITE}/.project/manifest.json`, JSON.stringify({ name: "site" }));
  await write(
    alice,
    `${SITE}/package.json`,
    JSON.stringify({ name: "site", type: "module", dependencies: { astro: "7.5.2" } }),
  );
  await write(
    alice,
    `${SITE}/astro.config.mjs`,
    'import { defineConfig } from "astro/config";\nexport default defineConfig({});\n',
  );
  await write(
    alice,
    `${SITE}/src/pages/index.astro`,
    "---\nconst title: string = 'Hi from Astro';\n---\n<h1>{title}</h1>\n",
  );
  await write(alice, `${SITE}/src/pages/about.astro`, "<p>About</p>\n");
  await write(alice, `${SITE}/public/robots.txt`, "User-agent: *\n");
  return app;
}

// This host (the test's own) trusts its projects' writers with its authority; one test takes
// that back.
beforeEach(() => trustProjectCode(true));
afterEach(() => trustProjectCode(false));

type App = Awaited<ReturnType<typeof project>>;

const text = async (app: App, uri: string) =>
  (await app.ok<{ text: string }>(app.alice, ReadFile, { uri })).text;
const exists = async (app: App, uri: string) =>
  (await app.ok<{ exists: boolean }>(app.alice, StatFile, { uri })).exists;
const status = async (app: App) =>
  (await app.ok<{ builds: BuildInfo[] }>(app.alice, BuildStatus, { project: "site" })).builds[0];

/** The built Worker, run: its answer at `path`. */
async function render(code: string, path: string): Promise<string> {
  const mod = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);
  const env = { ASSETS: { fetch: async () => new Response("", { status: 404 }) } };
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  const res = (await mod.default.fetch(
    new Request(`http://site.test${path}`),
    env,
    ctx,
  )) as Response;
  return `${res.status} ${await res.text()}`;
}

test("an Astro project (its nature) is built into Astro's Cloudflare output, whose Worker renders its pages", async () => {
  const app = await project();
  const { builds } = await app.ok<{ builds: BuildInfo[] }>(app.alice, Build, { project: "site" });
  expect(builds[0]).toEqual(
    expect.objectContaining({ builder: ID, state: "ok", title: "Astro site" }),
  );
  const wrangler = JSON.parse(await text(app, `${SITE}/build/wrangler.json`));
  expect(wrangler).toEqual(expect.objectContaining({ main: "server/entry.mjs" }));
  const worker = await text(app, `${SITE}/build/server/entry.mjs`);
  expect(await render(worker, "/")).toBe("200 <!DOCTYPE html><h1>Hi from Astro</h1>");
  expect(await render(worker, "/about")).toContain("<p>About</p>");
  expect(await text(app, `${SITE}/build/client/robots.txt`)).toBe("User-agent: *\n");
  // the build leaves the host as it found it: its working directory, no project files in memory
  expect(process.cwd()).toBe(cwd);
  expect((globalThis as Record<string, unknown>).__astroVfs).toBeUndefined();
}, 120_000);

const cwd = process.cwd();

test("a host that does not trust its projects' writers runs no project code: one problem, nothing written", async () => {
  trustProjectCode(false);
  const app = await project();
  // the config would run with the host's authority
  await app.write(
    app.alice,
    `${SITE}/astro.config.mjs`,
    "globalThis.__ran = true;\nexport default {};\n",
  );
  const { builds } = await app.ok<{ builds: BuildInfo[] }>(app.alice, Build, { project: "site" });
  expect(builds[0]).toEqual(expect.objectContaining({ builder: ID, state: "failed" }));
  const { problems } = await app.ok<{ problems: ProjectProblem[] }>(app.alice, ListProblems, {});
  expect(problems).toEqual([
    expect.objectContaining({
      project: SITE,
      builder: ID,
      path: "astro.config.mjs",
      message: expect.stringContaining("trustProjectCode"),
    }),
  ]);
  expect((globalThis as Record<string, unknown>).__ran).toBeUndefined();
  expect(await exists(app, `${SITE}/build/server`)).toBe(false);
}, 60_000);

test("an edit of a page builds the site again; a page that does not compile is a problem", async () => {
  const app = await project();
  await app.ok(app.alice, Build, { project: "site" });
  await app.write(app.alice, `${SITE}/src/pages/index.astro`, "<h1>Edited</h1>\n");
  await until(
    async () =>
      (await render(await text(app, `${SITE}/build/server/entry.mjs`), "/")).includes("Edited"),
    60_000,
  );
  await app.write(app.alice, `${SITE}/src/pages/about.astro`, "---\nconst = ;\n---\n<p>x</p>\n");
  await until(async () => (await status(app))?.state === "failed", 60_000);
  const { problems } = await app.ok<{ problems: ProjectProblem[] }>(app.alice, ListProblems, {});
  expect(problems.length).toBeGreaterThan(0);
  expect(problems[0]).toEqual(
    expect.objectContaining({ project: SITE, builder: ID, severity: "error" }),
  );
  // the last good site stays
  expect(await render(await text(app, `${SITE}/build/server/entry.mjs`), "/")).toContain("Edited");
}, 180_000);

test("a page added builds the site again, with its route; so does a file added to public", async () => {
  const app = await project();
  await app.ok(app.alice, Build, { project: "site" });
  await app.write(app.alice, `${SITE}/src/pages/new.astro`, "<p>Brand new</p>\n");
  await until(
    async () =>
      (await render(await text(app, `${SITE}/build/server/entry.mjs`), "/new")).includes(
        "Brand new",
      ),
    60_000,
  );
  await app.write(app.alice, `${SITE}/public/extra.txt`, "extra\n");
  await until(async () => await exists(app, `${SITE}/build/client/extra.txt`), 60_000);
}, 180_000);

test("a project with no astro.config is no Astro site", async () => {
  const app = await start(["w"]);
  await app.write(app.alice, `${SITE}/.project/manifest.json`, JSON.stringify({ name: "site" }));
  await app.write(app.alice, `${SITE}/index.html`, "<p>plain</p>\n");
  const { builds } = await app.ok<{ builds: BuildInfo[] }>(app.alice, Build, { project: "site" });
  expect(builds.map((b) => b.builder)).not.toContain(ID);
  expect(await exists(app, `${SITE}/build/server`)).toBe(false);
});
