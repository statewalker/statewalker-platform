// A deployment as a folder that runs with no platform (statewalker/statewalker-root#1167): under
// `wrangler dev` and CellB, its pages, its scripts and its data are as they were deployed.

import { type ChildProcess, spawn } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer as createHttp, request } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { servePageFiles } from "@statewalker/core.host/page";
import "@statewalker/core.host.node/backends";
import { vaultAgent } from "@statewalker/core.shell.browser/vault";
import { Build } from "@statewalker/fragment.build/api";
import { webApp } from "@statewalker/fragment.workers/web-app";
import { Mount } from "@statewalker/system.files/api";
import { afterAll, expect, test } from "vitest";
import { LIVE, SITE, start } from "./app.js";

const SOURCES = {
  "index.md": "# Guests\n\n[more](more)\n",
  "more.md": "# More\n",
  "notes.md": "bring cake",
  "server/main.ts": `import { VISITS } from "./table.js";
export default async (request: Request, { sql, vars, files, call, sources, blobs }: any) => {
  const { pathname } = new URL(request.url);
  if (pathname === "/fails") throw new Error("a secret reason");
  if (request.method === "POST") await sql("insert into visits (name) values (?)", await request.text());
  const refused = async (what: () => Promise<unknown>) => what().then(() => "done", (e) => e.message);
  return Response.json({
    names: (await sql(VISITS)).map((r: any) => r.name),
    ticked: await (await blobs.get("tick"))?.json(),
    city: vars.CITY,
    note: await (await files.read("notes.md")).text(),
    listed: (await files.list("server")).map((f: any) => f.path),
    page: (await (await files.read("build/more/index.html") ?? await files.read("build/more.html"))?.text())?.includes("More"),
    key: vars.TOKEN,
    weather: await (await sources.weather.fetch("paris")).text(),
    refused: [
      await refused(() => files.write("a.md", "a")),
      await refused(() => call("system.files/read")),
      await refused(() => sources.team.read("a.md")),
    ],
  });
};
`,
  "server/table.ts": 'export const VISITS = "select name from visits order by id";\n',
  "data/count.json.ts": `export default async (_: unknown, { sql }: any) => ({ visits: (await sql("select count(*) as n from visits"))[0].n });\n`,
  "tick.ts": `export default async (input: any, { blobs }: any) => void (await blobs.put("tick", JSON.stringify(input)));\n`,
};
const MANIFEST = {
  sources: { weather: { kind: "service" }, team: { kind: "folder" } },
  triggers: [
    { file: "server/main.ts", on: "http" },
    { file: "tick.ts", on: "schedule", every: "1 minute" },
  ],
};

const folders: string[] = [];
const processes: ChildProcess[] = [];
afterAll(() => {
  service.close();
  for (const p of processes) p.kill();
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

/** A web service that wants a key. */
const service = createHttp((req, res) =>
  res.end(
    `${req.url} ${req.headers.authorization === `Bearer ${KEY}` ? "with" : "without"} the key`,
  ),
);
const KEY = "the service's key";
const TOKEN = "a secret of the vault";

async function exported() {
  const port = await new Promise<number>((resolve) => {
    service.listen(0, "127.0.0.1", () => resolve((service.address() as { port: number }).port));
  });
  const { app, on, scripts } = await start(SOURCES, MANIFEST);
  await scripts.setVariable({ name: "CITY", value: "Lyon" });
  await app.run(Build, { project: SITE });
  await scripts.setSchedule({ file: "tick.ts", every: "1 minute", on: true });
  const { deployment } = await on.deploy({});
  await scripts.setVariable({ project: LIVE, name: "CITY", value: "Oslo" });
  const query = (sql: string) => scripts.changeData({ project: LIVE, sql });
  // the owner's page, which holds the vault's password
  const page = await app.host.connect(app.runtime, "storage");
  const agent = vaultAgent(async () => "correct horse");
  servePageFiles(page as never, async () => ({}) as never, { answer: (r) => agent.answer(r) });
  await scripts.setVariable({ project: LIVE, name: "TOKEN", value: TOKEN, secret: true });
  const address = `http://127.0.0.1:${port}/v1`;
  await scripts.setSource({ project: LIVE, name: "weather", kind: "service", address, key: KEY });
  await scripts.setSource({ project: LIVE, name: "team", kind: "folder", address: "resource://w" });
  await query("create table visits (id integer primary key, name text)");
  await query("insert into visits (name) values ('Ada')");
  const root = mkdtempSync(join(tmpdir(), "deployed-"));
  folders.push(root);
  await app.run(Mount, { name: "out", backend: "node", root });
  const told = await on.exportDeployment({
    deployment: deployment.name,
    to: "resource://out/site",
    data: true,
  });
  return { on, told, folder: join(root, "site") };
}

type Ask = (path: string, init?: RequestInit) => Promise<Response>;

async function behaves(ask: Ask) {
  expect(await (await ask("/")).text()).toMatch(/>Guests</);
  expect(await (await ask("/more")).text()).toMatch(/>More</);
  const before = await (await ask("/visits")).json();
  expect(before).toMatchObject({
    names: ["Ada"],
    city: "Oslo",
    key: TOKEN,
    weather: "/v1/paris with the key",
    note: "bring cake",
    listed: ["server/main.ts", "server/table.ts"],
    page: true,
  });
  expect(before.refused).toEqual([
    expect.stringMatching("only read"),
    expect.stringMatching("the platform's"),
    expect.stringMatching("a folder of the platform"),
  ]);
  const after = await ask("/visits", { method: "POST", body: "Bob" });
  expect((await after.json()).names).toEqual(["Ada", "Bob"]);
  const made = await ask("/data/count.json");
  expect(made.headers.get("content-type")).toBe("application/json");
  expect(await made.json()).toEqual({ visits: 2 });
  const failed = await ask("/fails");
  expect(failed.status).toBe(500);
  expect(await failed.text()).not.toMatch("secret reason");
  // the project's files and data are no pages
  for (const path of ["files/notes.md", "data/tables.json", "%66iles/notes.md"])
    expect((await ask(`/_statewalker/${path}`)).status).toBe(404);
  expect((await ask("/%5fstatewalker/files/notes.md")).status).toBe(404);
}

/** The status of a request as `fetch` does not send one. */
const odd = (port: string, options: { method?: string; path?: string; host?: string }) =>
  new Promise((resolve, reject) => {
    const { host = "x", ...rest } = options;
    request({ port, host: "127.0.0.1", headers: { host }, ...rest }, (res) => {
      res.resume();
      resolve(res.statusCode);
    })
      .on("error", reject)
      .end();
  });

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });

/** Runs the folder as its README says, under CellB, then under wrangler. */
async function bothRun(folder: string, behaves: (ask: Ask) => Promise<void>) {
  // CellB is the repository's, and may reach the service on this machine
  const program = readFileSync(join(folder, "serve.mjs"), "utf8");
  const cellb = import.meta.resolve("@statewalker/cellb/node");
  writeFileSync(
    join(folder, "serve.mjs"),
    program
      .replace('"@statewalker/cellb/node"', JSON.stringify(cellb))
      .replace("import { loadProject }", "import { loadProject, PRIVATE_NETWORK }")
      .replace("data:", "network: PRIVATE_NETWORK, data:"),
  );
  const under = async (
    command: string,
    args: (port: string) => string[],
    first?: (port: string) => Promise<void>,
  ) => {
    const port = String(await freePort());
    const server = spawn(command, args(port), {
      cwd: folder,
      env: { ...process.env, PORT: port, CI: "1", WRANGLER_SEND_METRICS: "false" },
    });
    processes.push(server);
    let said = "";
    for (const out of [server.stdout, server.stderr])
      out.on("data", (d) => {
        said += d;
      });
    const ask: Ask = (path, init) => fetch(`http://127.0.0.1:${port}${path}`, init);
    await expect
      .poll(async () => (await ask("/").catch(() => undefined))?.status ?? said, {
        timeout: 40_000,
        interval: 300,
      })
      .toBe(200);
    await first?.(port);
    await behaves(ask);
    server.kill();
  };
  await under(
    process.execPath,
    () => ["--env-file-if-exists=.dev.vars", "serve.mjs"],
    async (port) => {
      // what is no request is refused, and the program goes on
      for (const options of [{ host: "x:y" }, { method: "TRACE" }, { path: "http://other/" }])
        expect(await odd(port, options), JSON.stringify(options)).toBe(400);
      expect(await odd(port, { path: "//" })).toBeLessThan(500);
    },
  );
  const wrangler = join(import.meta.dirname, "../node_modules/.bin/wrangler");
  const local = ["dev", "--ip", "127.0.0.1", "--inspector-port", "0", "--port"];
  await under(wrangler, (port) => [...local, port]);
}

test("an exported deployment runs under wrangler and CellB, with its data", async () => {
  const { on, told, folder } = await exported();
  expect(told).toMatchObject({
    uri: "resource://out/site",
    secrets: ["TOKEN", "SOURCE_KEY_weather"],
    without: ["team"],
  });
  const text = readdirSync(folder, { recursive: true, encoding: "utf8" })
    .filter((f) => statSync(join(folder, f)).isFile())
    .map((f) => readFileSync(join(folder, f), "utf8"));
  for (const secret of [TOKEN, KEY]) expect(text.filter((t) => t.includes(secret))).toEqual([]);
  expect(readFileSync(join(folder, "README.md"), "utf8")).toMatch("npx wrangler dev");
  expect(existsSync(join(folder, "assets/_statewalker/files/notes.md"))).toBe(true);
  await expect(
    on.exportDeployment({ deployment: "tools", to: "resource://out/site" }),
  ).rejects.toMatchObject({ code: "not-empty" });
  await expect(
    on.exportDeployment({ deployment: "tools", to: `${LIVE}/copy` }),
  ).rejects.toMatchObject({ code: "bad-folder" });

  writeFileSync(join(folder, ".dev.vars"), `TOKEN="${TOKEN}"\nSOURCE_KEY_weather="${KEY}"\n`);

  await bothRun(folder, behaves);
});

test("an exported web app runs under wrangler and CellB, with its Durable Objects", async () => {
  const its = webApp("tools");
  const { app, on, workers } = await start({
    ...its,
    ".dev.vars": "TOKEN=mine\n",
    "public/robots.txt": "none",
    "wrangler.json": JSON.stringify({
      ...JSON.parse(its["wrangler.json"] ?? ""),
      ...{ assets: { directory: "./public" }, vars: { CITY: "Oslo" }, env: { test: {} } },
    }),
    "server/worker.ts": (its["server/worker.ts"] ?? "").replace(
      "const { pathname }",
      `if (request.url.endsWith("/env")) return Response.json(env);
    const { pathname }`,
    ),
  });
  await app.run(Build, { project: SITE });
  await on.deploy({ project: SITE });
  await workers.setVariable({ project: LIVE, name: "CITY", value: "Bergen", secret: false });
  const root = mkdtempSync(join(tmpdir(), "deployed-"));
  folders.push(root);
  await app.run(Mount, { name: "out", backend: "node", root });
  expect(
    await on.exportDeployment({ deployment: "tools", to: "resource://out/site" }),
  ).toMatchObject({ secrets: ["TOKEN"], without: [] });
  const folder = join(root, "site");
  const all = readdirSync(folder, { recursive: true, encoding: "utf8" });
  expect(all.filter((f) => f.startsWith("assets/")).sort()).toEqual([
    ...["index.html", "main.js", "main.js.map", "robots.txt", "style.css"].map(
      (f) => `assets/${f}`,
    ),
  ]);
  expect(readFileSync(join(folder, "README.md"), "utf8")).toMatch("`TOKEN`");
  writeFileSync(join(folder, ".dev.vars"), `TOKEN="${TOKEN}"\n`);
  await bothRun(folder, async (ask) => {
    expect(await (await ask("/")).text()).toMatch("Guest book");
    expect(await (await ask("/robots.txt")).text()).toBe("none");
    expect(await (await ask("/env")).json()).toMatchObject({ CITY: "Bergen", TOKEN });
    const sign = (text: string) =>
      ask("/api/messages", { method: "POST", body: new URLSearchParams({ text }) });
    expect((await sign(" ")).status).toBe(400);
    await sign("Ada");
    expect(await (await sign("Bob")).json()).toMatchObject([{ text: "Bob" }, { text: "Ada" }]);
    for (const path of ["/server/worker.js", "/worker.js", "/.project/worker.js"])
      expect((await ask(path)).status).toBe(404);
  });
});
