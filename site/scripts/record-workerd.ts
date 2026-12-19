// Records the isomorphism demo's exchanges (lib/demos/hello-exchanges.ts) on workerd, into
// lib/demos/hello-workerd.json: the template application built and served by workerd, as its CI
// job runs it (devkit's runOnHost), each request sent through workerd's edge as alice. Run it
// again after a change that moves an answer (site/tests/isomorphism.test.ts says which):
//   pnpm --filter "@statewalker/template.app^..." run build
//   node site/scripts/record-workerd.ts
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { app } from "../../apps/template/scripts/build.ts";
import { runOnHost } from "../../packages/devkit.app-shell.node/dist/hosts/index.js";
import { EXCHANGES, runExchanges } from "../lib/demos/hello-exchanges.ts";

const site = join(import.meta.dirname, "..");
process.chdir(join(site, "../apps/template")); // the host resolves workerd from the application

let answers: Awaited<ReturnType<typeof runExchanges>> = [];
await runOnHost(app, "workerd", async ({ edge }) => {
  if (!edge) throw new Error("the workerd host gives no edge");
  const token = await edge.login("alice");
  answers = await runExchanges(async (e) => {
    const res = await edge.fetch(
      new Request(`http://local${e.path}`, {
        method: e.method,
        headers: { authorization: `Bearer ${token}`, ...e.headers },
        body: e.method === "POST" ? JSON.stringify(e.body) : undefined,
      }),
    );
    return { status: res.status, json: await res.json().catch(() => null) };
  });
});
const exchanges = EXCHANGES.map((e, i) => ({ ...e, answer: answers[i] }));
const file = join(site, "lib/demos/hello-workerd.json");
writeFileSync(file, `${JSON.stringify({ host: "workerd", exchanges }, null, 2)}\n`);
console.log(`recorded ${exchanges.length} exchanges on workerd into ${file}`);
