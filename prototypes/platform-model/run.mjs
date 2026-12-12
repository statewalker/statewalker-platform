// PROTOTYPE: runs scenario.mjs on one host: `node run.mjs node|workerd|cellb`.
//   node     the cells in this process (src/local.js); sleep = drop every live cell
//   workerd  `workerd serve` with a generated config.capnp (every src/ and app/ module listed,
//            no bundler); sleep = process restart; storage on disk in data/workerd
//   cellb    @statewalker/cellb's loadProject over wrangler.jsonc, in this process; sleep =
//            close the project and load it again over the same data directory (data/cellb)
import { spawn } from "node:child_process";
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { scenario } from "./scenario.mjs";

const host = process.argv[2] ?? "node";
const root = new URL(".", import.meta.url).pathname;

const viaFetch = (fetcher) => async (kind, name, method, ...args) => {
  const res = await fetcher(
    new Request(`http://local/api/${kind}/${method}`, { method: "POST", body: JSON.stringify({ name, args }) }),
  );
  const body = await res.json();
  if (body.error) throw new Error(body.error);
  return body.value ?? undefined;
};

async function runNode() {
  const { localHost } = await import("./src/local.js");
  const { catalog } = await import("./app/catalog.js");
  const h = localHost(catalog);
  // JSON round trip, as over HTTP: undefined becomes null
  const api = async (...a) => JSON.parse(JSON.stringify((await h.api(...a)) ?? null)) ?? undefined;
  await scenario({ api, restart: async () => h.sleep() });
}

async function runWorkerd() {
  const data = `${root}data/workerd`;
  rmSync(data, { recursive: true, force: true });
  mkdirSync(data, { recursive: true });
  const modules = ["src/worker.js", ...["src", "app"].flatMap((d) => readdirSync(`${root}${d}`).map((f) => `${d}/${f}`))]
    .filter((f, i, all) => f.endsWith(".js") && all.indexOf(f) === i && f !== "src/local.js")
    .map((f) => `(name = "${f}", esModule = embed "../${f}")`);
  const ns = ["AppRuntimeDO", "FragmentDO", "ProfileDO"];
  mkdirSync(`${root}workerd`, { recursive: true });
  writeFileSync(
    `${root}workerd/config.capnp`,
    `using Workerd = import "/workerd/workerd.capnp";
const config :Workerd.Config = (
  services = [ (name = "app", worker = .app), (name = "disk", disk = (path = "${data}", writable = true)) ],
  sockets = [ (name = "http", address = "127.0.0.1:8799", http = (), service = "app") ],
);
const app :Workerd.Worker = (
  modules = [ ${modules.join(",\n    ")} ],
  compatibilityDate = "2026-11-01",
  durableObjectNamespaces = [ ${ns.map((c) => `(className = "${c}", uniqueKey = "pm-${c}", enableSql = true)`).join(", ")} ],
  durableObjectStorage = (localDisk = "disk"),
  bindings = [ (name = "RUNTIME", durableObjectNamespace = "AppRuntimeDO"),
               (name = "FRAGMENT", durableObjectNamespace = "FragmentDO"),
               (name = "PROFILE", durableObjectNamespace = "ProfileDO") ],
);
`,
  );
  const bin = createRequire(import.meta.url).resolve("workerd/bin/workerd");
  let proc;
  const start = async () => {
    proc = spawn(bin, ["serve", `${root}workerd/config.capnp`], { stdio: ["ignore", "inherit", "inherit"] });
    for (let i = 0; i < 100; i++) {
      try {
        await fetch("http://127.0.0.1:8799/");
        return;
      } catch {
        await new Promise((r) => setTimeout(r, 100));
      }
    }
    throw new Error("workerd did not start");
  };
  const stop = () =>
    new Promise((r) => {
      proc.once("exit", r);
      proc.kill("SIGTERM");
    });
  await start();
  try {
    const api = viaFetch((req) => fetch(req.url.replace("http://local", "http://127.0.0.1:8799"), req));
    const restart = async () => {
      await stop();
      await start();
    };
    await scenario({ api, restart });
  } finally {
    await stop();
  }
}

async function runCellb() {
  const { loadProject } = await import("@statewalker/cellb/node");
  const data = `${root}data/cellb`;
  rmSync(data, { recursive: true, force: true });
  mkdirSync(data, { recursive: true });
  let project = await loadProject(root, { data });
  if (project.unsupported.length) console.log("cellb unsupported:", project.unsupported);
  try {
    const api = viaFetch((req) => project.fetch(req));
    await scenario({
      api,
      restart: async () => {
        await project.close();
        project = await loadProject(root, { data });
      },
    });
  } finally {
    await project.close();
  }
}

await { node: runNode, workerd: runWorkerd, cellb: runCellb }[host]();
