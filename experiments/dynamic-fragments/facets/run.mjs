// The facet-per-fragment benchmark on workerd (or HOST=cellb, CellB on Node): markdown's Outline
// over system.files' FileContent, and a listing, with both fragments in the runtime's facet
// (today's shape), each in its own facet (proxied through the runtime), or files alone apart.
//
//   node facets/run.mjs
import { spawn } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { workerdConfig } from "@statewalker/core.host.workerd";
import { rolldown } from "rolldown";

const require = createRequire(import.meta.url);
const here = import.meta.dirname;
const dir = resolve(here, "../.workerd/facets");
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });

const build = async (input, opts = {}) => {
  const b = await rolldown({
    input,
    platform: "neutral",
    external: (id) => /^(node|cloudflare):/.test(id),
    ...opts,
  });
  const { output } = await b.generate({ format: "esm", codeSplitting: false });
  return output[0].code;
};
// the facets' code: the host, the two fragments, the kernel's bits they use, in one module
const facetMain = await build(join(here, "facet-host.mjs"));
writeFileSync(join(dir, "facet-code.json"), JSON.stringify({ modules: { "main.js": facetMain } }));
writeFileSync(
  join(dir, "worker.js"),
  await build(join(here, "supervisor.mjs"), {
    resolve: { alias: { "./facet-code.json": join(dir, "facet-code.json") } },
  }),
);
const port = 8805;
const { capnp, args, disks } = workerdConfig({
  name: "facets",
  modules: [{ name: "worker.js", esModule: "worker.js" }],
  compatibilityDate: "2026-11-01",
  address: `127.0.0.1:${port}`,
  data: join(dir, "data"),
  durableObjects: [{ binding: "SUP", className: "Supervisor" }],
  loader: true,
});
for (const d of disks) mkdirSync(d, { recursive: true });
writeFileSync(join(dir, "config.capnp"), capnp);
const HOST = process.env.HOST ?? "workerd";
const cellb = join(dir, "cellb");
if (HOST === "cellb") {
  mkdirSync(join(cellb, "data"), { recursive: true });
  writeFileSync(
    join(cellb, "wrangler.json"),
    JSON.stringify({
      name: "facets",
      main: join(dir, "worker.js"),
      compatibility_date: "2026-11-01",
      durable_objects: { bindings: [{ name: "SUP", class_name: "Supervisor" }] },
      migrations: [{ tag: "v1", new_sqlite_classes: ["Supervisor"] }],
      worker_loaders: [{ binding: "LOADER" }],
    }),
  );
}
const proc =
  HOST === "cellb"
    ? spawn(
        process.execPath,
        [
          resolve(here, "../../../packages/devkit.app-shell.node/dist/hosts/cellb-server.js"),
          cellb,
          join(cellb, "data"),
          String(port),
        ],
        {
          stdio: ["ignore", "ignore", "inherit"],
          env: { ...process.env, CELLB_ASYNC_HOOKS_OK: "1" },
        },
      )
    : spawn(require("workerd").default, args(join(dir, "config.capnp")), {
        stdio: ["ignore", "ignore", "inherit"],
      });
console.log(`host: ${HOST}`);
const base = `http://127.0.0.1:${port}`;
for (let i = 0; i < 100; i++) {
  try {
    await fetch(base);
    break;
  } catch {
    await new Promise((r) => setTimeout(r, 100));
  }
}
const post = async (body, sup = "bench") => {
  const t = performance.now();
  const res = await fetch(`${base}/?sup=${sup}`, { method: "POST", body: JSON.stringify(body) });
  const out = await res.json();
  if (out.error || res.status !== 200) throw new Error(JSON.stringify(out));
  return { ...out, wall: performance.now() - t };
};
const reset = () => fetch(`${base}/reset`, { method: "POST" });

// a 20 KB note with 200 headings
const note = Array.from(
  { length: 200 },
  (_, i) => `## Heading ${i}\n\n${"lorem ipsum ".repeat(8)}\n`,
).join("\n");
const N = 200;
const ROUNDS = 5;
const fmt = (x) => x.toFixed(3);
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const CONFIGS = [
  ["together", false],
  ["together", true],
  ["files-apart", false],
  ["apart", false],
  ["apart", true],
];
try {
  const rows = {};
  for (const [placement, access] of CONFIGS) {
    const c = { placement, access };
    await post({ ...c, op: "write", body: note });
    for (let i = 0; i < 100; i++)
      await post({ ...c, op: "write", uri: `resource://p/docs/n${i}.md`, body: `# n${i}` });
    const m = { cold: [], warm: [], edit: [], coldList: [], list: [], noop: [] };
    let headings;
    for (let r = 0; r < ROUNDS; r++) {
      await reset();
      m.cold.push((await post({ ...c, op: "outline" })).wall); // isolates start, memo empty
      const warm = await post({ ...c, op: "outline", n: N }); // memo hits
      headings = warm.last;
      m.warm.push(warm.ms / N);
      m.edit.push((await post({ ...c, op: "edit-outline", n: 50, body: note })).ms / 50);
      await reset();
      m.coldList.push((await post({ ...c, op: "list" })).wall);
      m.list.push((await post({ ...c, op: "list", n: N })).ms / N);
      m.noop.push((await post({ ...c, op: "noop", n: N })).ms / N);
    }
    rows[`${placement}${access ? " +access" : ""}`] = {
      "outline cold, client wall (ms)": fmt(median(m.cold)),
      "outline warm, memo hit (ms)": fmt(median(m.warm)),
      "write + outline (ms)": fmt(median(m.edit)),
      "list 101 cold, client wall (ms)": fmt(median(m.coldList)),
      "list 101 warm (ms)": fmt(median(m.list)),
      "runtime facet noop (ms)": fmt(median(m.noop)),
      headings,
    };
  }
  console.log(
    `median of ${ROUNDS} rounds; warm figures per call, averaged over ${N} calls (write + outline over 50)`,
  );
  console.table(rows);

  console.log("\naccess probes (apart, access on; then together, access on):");
  for (const placement of ["apart", "together"])
    console.log(
      placement,
      JSON.stringify((await post({ placement, access: true, op: "probe" })).last, null, 1),
    );

  // parallelism: CPU in two facets of ONE supervisor at once, vs one, vs two supervisors at once
  const loops = 150_000_000;
  await post({ placement: "apart", op: "spin1", loops: 1 });
  await post({ placement: "apart", op: "spin2", loops: 1 });
  await post({ placement: "apart", op: "spin1", loops: 1 }, "other");
  const one = await post({ placement: "apart", op: "spin1", loops });
  const two = await post({ placement: "apart", op: "spin2", loops });
  const rt = await post({ placement: "apart", op: "spin-rt", loops });
  const [a, b] = await Promise.all([
    post({ placement: "apart", op: "spin1", loops }),
    post({ placement: "apart", op: "spin1", loops }, "other"),
  ]);
  console.log("\nCPU-bound work (wall ms, measured by the client):");
  console.table({
    "one facet": fmt(one.wall),
    "two facets of one supervisor, at once": fmt(two.wall),
    "runtime facet + a fragment facet, at once": fmt(rt.wall),
    "two supervisors (two DOs), at once": fmt(Math.max(a.wall, b.wall)),
  });
} finally {
  proc.kill("SIGTERM");
}
