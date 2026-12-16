// The workerd host of app runtimes (statewalker/statewalker-root#737, spec #732): the latest workerd
// (npm `workerd`, pinned once in the pnpm catalog) serving an app's ingress Worker and one Worker
// per fragment of its catalog, with service bindings between them.
//
// `workerd serve` reads one wrangler project only, without service bindings
// (statewalker-root research do-topology-runtime-support), so the host generates a `.capnp`
// configuration: one service per Worker, the ingress (its first Worker) on the socket, each
// fragment's Worker named by the fragment id (the ingress's `services[].service`), every Durable
// Object class under the stable key `<service>-<class>` on one disk directory. Each Worker's
// `main` is bundled into one ES module first (esbuild): workerd resolves no packages.
//
//   workerOf / workersOf / workerdConfig   the configuration, from parsed wrangler configs
//   workerdHost                            bundles, writes the configuration, starts and stops
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { parseJsonc } from "@statewalker/kernel-legacy.core";

/** @typedef {import("./workerd.d.mts").WranglerConfig} WranglerConfig */
/** @typedef {import("./workerd.d.mts").WorkerdWorker} WorkerdWorker */
/** @typedef {import("./workerd.d.mts").WorkersOptions} WorkersOptions */

/**
 * A Worker of the configuration, from its wrangler config and its bundle.
 * @param {string} service
 * @param {WranglerConfig} config
 * @param {string} bundle
 * @returns {WorkerdWorker}
 */
export function workerOf(service, config, bundle) {
  const sql = new Set((config.migrations ?? []).flatMap((m) => m.new_sqlite_classes ?? []));
  return {
    service,
    bundle,
    compatibilityDate: config.compatibility_date,
    compatibilityFlags: [...(config.compatibility_flags ?? [])],
    durableObjects: (config.durable_objects?.bindings ?? []).map((b) => ({
      binding: b.name,
      className: b.class_name,
      sql: sql.has(b.class_name),
    })),
    services: (config.services ?? []).map((s) => ({
      binding: s.binding,
      service: s.service,
      ...(s.entrypoint ? { entrypoint: s.entrypoint } : {}),
    })),
    vars: Object.fromEntries(
      Object.entries(config.vars ?? {}).map(([k, v]) => [
        k,
        typeof v === "string" ? v : JSON.stringify(v),
      ]),
    ),
  };
}

/**
 * The Workers of an app: its ingress first, then one per catalog fragment with a server half,
 * named by the fragment id. Refuses a fragment with no Worker and a service binding to a Worker
 * that is not there.
 * @param {WorkersOptions} options
 * @returns {WorkerdWorker[]}
 */
export function workersOf({ catalog, ingress, fragments }) {
  const workers = [workerOf(ingress.config.name, ingress.config, ingress.bundle)];
  for (const { manifest } of catalog.fragments) {
    if (!manifest.aspects?.server) continue;
    const project = fragments[manifest.id];
    if (!project) throw new Error(`The catalog's fragment "${manifest.id}" has no Worker`);
    workers.push(workerOf(manifest.id, project.config, project.bundle));
  }
  const names = new Set(workers.map((w) => w.service));
  for (const worker of workers) {
    for (const s of worker.services) {
      if (!names.has(s.service)) {
        throw new Error(
          `${worker.service}: the service binding ${s.binding} names "${s.service}", which is not a Worker of this app`,
        );
      }
    }
  }
  return workers;
}

/** A Cap'n Proto text literal. */
const text = (value) => JSON.stringify(String(value));

/**
 * The `.capnp` configuration: the Workers, the disk keeping their Durable Objects, and the socket
 * serving the first Worker.
 * @param {{ workers: readonly WorkerdWorker[], data: string, address: string }} options
 * @returns {string}
 */
export function workerdConfig({ workers, data, address }) {
  const [first] = workers;
  if (!first) throw new Error("workerdConfig: no Worker");
  const constName = (i) => `worker${i}`;
  const services = [
    ...workers.map((w, i) => `(name = ${text(w.service)}, worker = .${constName(i)})`),
    `(name = "disk", disk = (path = ${text(data)}, writable = true))`,
  ];
  const definitions = workers.map((w, i) => {
    const bindings = [
      ...w.durableObjects.map(
        (d) => `(name = ${text(d.binding)}, durableObjectNamespace = ${text(d.className)})`,
      ),
      ...w.services.map(
        (s) =>
          `(name = ${text(s.binding)}, service = (name = ${text(s.service)}${
            s.entrypoint ? `, entrypoint = ${text(s.entrypoint)}` : ""
          }))`,
      ),
      ...Object.entries(w.vars).map(([k, v]) => `(name = ${text(k)}, text = ${text(v)})`),
    ];
    const namespaces = w.durableObjects.map(
      (d) =>
        `(className = ${text(d.className)}, uniqueKey = ${text(`${w.service}-${d.className}`)}, enableSql = ${d.sql})`,
    );
    return `const ${constName(i)} :Workerd.Worker = (
  modules = [ (name = "worker.js", esModule = embed ${text(w.bundle)}) ],
  compatibilityDate = ${text(w.compatibilityDate)},
  compatibilityFlags = [ ${w.compatibilityFlags.map(text).join(", ")} ],
  durableObjectNamespaces = [ ${namespaces.join(", ")} ],
  durableObjectStorage = (localDisk = "disk"),
  bindings = [ ${bindings.join(", ")} ],
);`;
  });
  return `# Generated by @statewalker/app-shell.node/workerd: do not edit.
using Workerd = import "/workerd/workerd.capnp";

const config :Workerd.Config = (
  services = [ ${services.join(",\n               ")} ],
  sockets = [ (name = "http", address = ${text(address)}, http = (), service = ${text(first.service)}) ],
);

${definitions.join("\n\n")}
`;
}

/** A wrangler project's config: `wrangler.jsonc`, else `wrangler.json`. */
function readWrangler(dir) {
  for (const file of ["wrangler.jsonc", "wrangler.json"]) {
    let source;
    try {
      source = readFileSync(join(dir, file), "utf8");
    } catch {
      continue;
    }
    return /** @type {WranglerConfig} */ (parseJsonc(source).value);
  }
  throw new Error(`No wrangler.jsonc in ${dir}`);
}

/** A project given as its directory, or as its directory and another entry module. */
const projectOf = (p) => (typeof p === "string" ? { dir: p, main: undefined } : p);

/** Bundles a Worker's entry (`main`, unless another is given) into one ES module for workerd. */
async function bundle(project, config, outfile) {
  const { build } = await import("esbuild");
  await build({
    entryPoints: [project.main ?? resolve(project.dir, config.main)],
    outfile,
    bundle: true,
    format: "esm",
    platform: "browser",
    conditions: ["workerd", "worker", "browser"],
    external: ["cloudflare:*", "node:*"],
    logLevel: "error",
  });
}

/** A free port on 127.0.0.1. */
function freePort() {
  return new Promise((done, fail) => {
    const server = createServer();
    server.once("error", fail);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => done(typeof address === "object" && address ? address.port : 0));
    });
  });
}

/**
 * An app on workerd: bundles the ingress and every catalog fragment's server half, writes the
 * configuration into `out`, and runs `workerd serve` on it. `stop` then `start` is a process
 * restart over the same data.
 * @param {import("./workerd.d.mts").WorkerdHostOptions} options
 * @returns {Promise<import("./workerd.d.mts").WorkerdHost>}
 */
export async function workerdHost(options) {
  const { catalog, data, out } = options;
  mkdirSync(out, { recursive: true });
  mkdirSync(data, { recursive: true });
  const port = options.port ?? (await freePort());
  const address = `127.0.0.1:${port}`;
  const url = `http://${address}`;

  const ingress = projectOf(options.ingress);
  const ingressConfig = readWrangler(ingress.dir);
  // Embedded by paths relative to config.capnp: workerd reads an absolute one as an import path.
  const ingressBundle = "ingress.js";
  await bundle(ingress, ingressConfig, join(out, ingressBundle));
  /** @type {WorkersOptions["fragments"]} */
  const fragments = {};
  for (const { manifest } of catalog.fragments) {
    const given = options.fragments[manifest.id];
    if (!manifest.aspects?.server || !given) continue;
    const project = projectOf(given);
    const config = readWrangler(project.dir);
    const file = `${manifest.id}.js`;
    await bundle(project, config, join(out, file));
    fragments[manifest.id] = { config, bundle: file };
  }
  const workers = workersOf({
    catalog,
    ingress: { config: ingressConfig, bundle: ingressBundle },
    fragments,
  });
  const configPath = join(out, "config.capnp");
  writeFileSync(configPath, workerdConfig({ workers, data: resolve(data), address }));

  const bin = createRequire(import.meta.url).resolve("workerd/bin/workerd");
  /** @type {import("node:child_process").ChildProcess | undefined} */
  let proc;
  /** @type {string[]} */
  const output = [];
  const answers = async () => {
    try {
      await fetch(url, { signal: AbortSignal.timeout(500) });
      return true;
    } catch {
      return false;
    }
  };

  const start = async () => {
    if (proc) throw new Error("workerd is running");
    // Its own process group: `workerd/bin/workerd` may be the package's Node wrapper, which
    // spawns the real server; stopping the group stops both.
    const child = spawn(bin, ["serve", "--verbose", configPath], {
      stdio: ["ignore", "pipe", "pipe"],
      detached: true,
    });
    proc = child;
    // The group goes when this process exits, however it ends (a crash, an interrupted run):
    // workerd would otherwise keep its port and its data.
    const onExit = () => {
      try {
        process.kill(-(/** @type {number} */ (child.pid)), "SIGKILL");
      } catch {
        // the group is gone already
      }
    };
    process.once("exit", onExit);
    child.once("exit", () => process.off("exit", onExit));
    child.stdout?.on("data", (d) => output.push(String(d)));
    child.stderr?.on("data", (d) => output.push(String(d)));
    let exited = false;
    child.once("exit", () => {
      exited = true;
    });
    for (let i = 0; i < 200 && !exited; i++) {
      if (await answers()) return;
      await new Promise((r) => setTimeout(r, 50));
    }
    await stop();
    throw new Error(`workerd did not start:\n${output.join("").slice(-4000)}`);
  };

  // Stops the whole group, then waits until the port answers no more: the next start must meet
  // the new server, not the old one.
  const stop = async () => {
    const child = proc;
    proc = undefined;
    if (!child?.pid) return;
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {
      // the group is gone already
    }
    for (let i = 0; i < 200; i++) {
      if (!(await answers())) return;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error("workerd did not stop");
  };

  return {
    url,
    configPath,
    start,
    stop,
    output: () => output.join(""),
  };
}
