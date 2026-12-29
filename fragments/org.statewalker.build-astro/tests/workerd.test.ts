// The Astro builder on workerd (statewalker/statewalker-root#859, statewalker-platform#413;
// statewalker-platform#344's host tests): its test application as a Worker under `workerd serve`,
// driven over HTTP through the edge. workerd evaluates no code (no `data:` import, no `new
// Function`), which Astro's config needs.
//
// - With a Worker Loader (`tests/hosts/entry-workerd-loader.ts`, LOADER bound): the site is built
//   in a Worker the loader loads, on a host that does not trust its projects' writers; the project's
//   code there reaches none of the host's bindings, nor its network.
// - Without one (`tests/hosts/entry-workerd.ts`): the build fails with one problem, at the config,
//   and writes nothing.

import { createRequire } from "node:module";
import { join } from "node:path";
import { catalogWorkflows } from "@statewalker/core.host.workerd";
import { newCatalog } from "@statewalker/core.sdk";
import {
  Build,
  type BuildInfo,
  ListProblems,
  type ProjectProblem,
} from "@statewalker/fragment.build/api";
import { ReadFile, StatFile, WriteFile } from "@statewalker/system.files/api";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { ID } from "../src/api.js";
import { astroTestApp, FRAGMENTS } from "./app-catalog.js";
import { startWorkerd, type Workerd } from "./hosts/workerd.js";

/** The catalog's Workflows, as the hosts' Workers export them. */
const workflows = catalogWorkflows(newCatalog([astroTestApp], FRAGMENTS));

const require = createRequire(import.meta.url);
const RT = "alice/astro";
const SITE = "resource://w/site";
const ESBUILD_WASM = { "esbuild-wasm/esbuild.wasm": "esbuild-wasm/esbuild.wasm" };

/** A runtime of the test application on `w`, alice's (`RT`, or `name`), and its commands. */
async function runtime(w: Workerd, name = RT) {
  const alice = await w.login("alice");
  const created = await w.call(alice, name, "create", {
    id: name,
    owner: "alice",
    application: "org.statewalker.build-astro.tests",
    mounts: ["w"],
  });
  expect(created.status).toBe(200);
  const ok = async <T>(command: { id: string }, args: object): Promise<T> => {
    const r = await w.call<T>(alice, name, "run", command.id, args);
    if (r.status !== 200) throw new Error(`${command.id}: ${r.status} ${r.error}`);
    return r.value as T;
  };
  const write = (path: string, text: string) => ok(WriteFile, { uri: `${SITE}/${path}`, text });
  const build = async () =>
    (await ok<{ builds: BuildInfo[] }>(Build, { project: "site" })).builds[0];
  const problems = async () =>
    (await ok<{ problems: ProjectProblem[] }>(ListProblems, {})).problems;
  const exists = async (path: string) =>
    (await ok<{ exists: boolean }>(StatFile, { uri: `${SITE}/${path}` })).exists;
  const text = async (path: string) =>
    (await ok<{ text: string }>(ReadFile, { uri: `${SITE}/${path}` })).text;
  await write(".project/manifest.json", JSON.stringify({ name: "site" }));
  return { write, build, problems, exists, text };
}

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

describe("with a Worker Loader", () => {
  let w: Workerd;
  beforeAll(async () => {
    const wasm = Object.fromEntries(
      Object.entries(ESBUILD_WASM).map(([spec, file]) => [spec, require.resolve(file)]),
    );
    w = await startWorkerd(
      join(import.meta.dirname, "hosts", "entry-workerd-loader.ts"),
      "astro-loader",
      wasm,
      // the catalog's Workflows on workerd's engine: builds are jobs (statewalker/statewalker-root#882)
      { loader: true, workflows },
    );
  }, 120_000);
  afterAll(() => w?.stop());

  test("an Astro site is built in a loaded Worker, on a host that does not trust its projects' writers", async () => {
    const site = await runtime(w);
    await site.write(
      "package.json",
      JSON.stringify({ name: "site", type: "module", dependencies: { astro: "7.5.2" } }),
    );
    await site.write(
      "astro.config.mjs",
      'import { defineConfig } from "astro/config";\nexport default defineConfig({});\n',
    );
    await site.write(
      "src/pages/index.astro",
      "---\nconst title: string = 'Hi from workerd';\n---\n<h1>{title}</h1>\n",
    );
    await site.write("public/robots.txt", "User-agent: *\n");
    const built = await site.build();
    expect(await site.problems()).toEqual([]);
    expect(built).toEqual(expect.objectContaining({ builder: ID, state: "ok" }));
    expect(JSON.parse(await site.text("build/wrangler.json"))).toEqual(
      expect.objectContaining({ main: "server/entry.mjs" }),
    );
    expect(await render(await site.text("build/server/entry.mjs"), "/")).toBe(
      "200 <!DOCTYPE html><h1>Hi from workerd</h1>",
    );
    expect(await site.text("build/client/robots.txt")).toBe("User-agent: *\n");
  }, 300_000);

  /** A minimal site in `name`'s runtime whose page says `title`. */
  async function site(name: string, title: string) {
    const s = await runtime(w, name);
    await s.write(
      "package.json",
      JSON.stringify({ name: "site", type: "module", dependencies: { astro: "7.5.2" } }),
    );
    await s.write(
      "astro.config.mjs",
      'import { defineConfig } from "astro/config";\nexport default defineConfig({});\n',
    );
    await s.write("src/pages/index.astro", `<h1>${title}</h1>\n`);
    return s;
  }

  test("the project's own node_modules reach the build in the loaded Worker", async () => {
    const s = await site("alice/local", "unused");
    await s.write(
      "node_modules/site-title/package.json",
      JSON.stringify({ name: "site-title", version: "1.0.0", type: "module", main: "index.js" }),
    );
    await s.write("node_modules/site-title/index.js", 'export default "From node_modules";\n');
    await s.write(
      "src/pages/index.astro",
      '---\nimport title from "site-title";\n---\n<h1>{title}</h1>\n',
    );
    await s.build();
    expect(await s.problems()).toEqual([]);
    expect(await render(await s.text("build/server/entry.mjs"), "/")).toBe(
      "200 <!DOCTYPE html><h1>From node_modules</h1>",
    );
  }, 300_000);

  test("two runtimes building the same config at once each get their own site", async () => {
    const [a, b] = await Promise.all([site("alice/one", "One"), site("alice/two", "Two")]);
    await Promise.all([a.build(), b.build()]);
    expect(await render(await a.text("build/server/entry.mjs"), "/")).toBe(
      "200 <!DOCTYPE html><h1>One</h1>",
    );
    expect(await render(await b.text("build/server/entry.mjs"), "/")).toBe(
      "200 <!DOCTYPE html><h1>Two</h1>",
    );
  }, 300_000);

  test("the project's code in the loaded Worker reaches none of the host's bindings, storage or network", async () => {
    const site = await runtime(w, "alice/probe");
    // the config reports what it can reach, as its build's error
    await site.write(
      "astro.config.mjs",
      `const g = globalThis;
// the Worker's env, as any module of a Worker reads it (a specifier esbuild leaves alone)
let workers;
try {
  const spec = ["cloudflare", "workers"].join(":");
  workers = Object.keys((await import(spec)).env ?? {});
} catch (e) {
  workers = "no cloudflare:workers: " + e.message;
}
const seen = {
  workers,
  globals: ["RUNTIME", "FRAGMENT", "PROFILE", "LOADER", "AUTH_SECRET_KEY"].filter((k) => k in g),
  process: Object.keys(g.process?.env ?? {}),
  // every string the realm holds as a global (a token or key would be one)
  strings: Object.getOwnPropertyNames(g)
    .filter((k) => typeof g[k] === "string")
    .map((k) => k + "=" + g[k]),
};
// the network: its host's own address, another name of it, and a public one (in a hook: a Worker
// fetches nothing while its modules load)
const urls = ${JSON.stringify([`${w.base}/auth/dev-login`, w.base.replace("127.0.0.1", "localhost"), "https://registry.npmjs.org/astro"])};
const probe = async () => {
  const network = await Promise.all(
    urls.map((url) =>
      fetch(url, { method: "POST", body: '{"user":"alice"}' }).then(
        (r) => url + " answered " + r.status,
        () => "refused",
      ),
    ),
  );
  throw new Error("PROBE " + JSON.stringify({ ...seen, network }) + " END");
};
export default { integrations: [{ name: "probe", hooks: { "astro:config:setup": probe } }] };
`,
    );
    await site.write("src/pages/index.astro", "<h1>Hi</h1>\n");
    const built = await site.build();
    expect(built).toEqual(expect.objectContaining({ builder: ID, state: "failed" }));
    const [problem] = await site.problems();
    const seen = JSON.parse(/PROBE (.*) END/.exec(problem?.message ?? "")?.[1] ?? "null");
    // its Worker's env is empty: no Durable Object namespace (the host's storage), no Worker
    // Loader, no key; nor are they globals or process.env
    expect(seen).toEqual(expect.objectContaining({ workers: [], globals: [], process: [] }));
    // nor does it reach the network, its host's own address first (statewalker-platform#419)
    expect(seen.network).toEqual(["refused", "refused", "refused"]);
    // no credential of any kind: not the host's keys, no token
    for (const s of seen.strings as string[]) {
      for (const key of w.keys) expect(s).not.toContain(key);
      expect(s).not.toMatch(/bearer|token|cookie|secret|^E[A-Za-z0-9_-]{40,}/i);
    }
    expect(await site.exists("build/server/entry.mjs")).toBe(false);
  }, 300_000);
});

describe("without a Worker Loader", () => {
  let w: Workerd;
  beforeAll(async () => {
    w = await startWorkerd(
      join(import.meta.dirname, "hosts", "entry-workerd.ts"),
      "astro",
      {},
      {
        workflows,
      },
    );
  }, 120_000);
  afterAll(() => w?.stop());

  test("an Astro site is refused with one clear problem, nothing written", async () => {
    const site = await runtime(w);
    await site.write("astro.config.mjs", "export default {};\n");
    await site.write("src/pages/index.astro", "<h1>Hi</h1>\n");
    expect(await site.build()).toEqual(
      expect.objectContaining({ builder: ID, state: "failed", errors: 1 }),
    );
    expect(await site.problems()).toEqual([
      expect.objectContaining({
        path: "astro.config.mjs",
        message: expect.stringMatching(/evaluates no code/),
      }),
    ]);
    expect(await site.exists("build/server/entry.mjs")).toBe(false);
  }, 120_000);
});
