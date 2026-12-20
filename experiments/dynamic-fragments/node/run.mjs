// PROTOTYPE (experiment a): a Node host whose catalog does NOT include org.statewalker.hello. The
// fragment is built alone (build-fragment.mjs), loaded at run time with import(), installed in a
// running app runtime, upgraded to a new build, removed and unloaded: no rebuild, no restart.
//
//   node build-fragment.mjs ../../fragments/org.statewalker.hello dist/hello
//   node build-fragment.mjs <hello v2 dir> dist/hello-v2   (see run.sh)
//   node node/run.mjs dist/hello dist/hello-v2
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { localHost } from "@statewalker/core.host.node";
import { newCatalog, Views } from "@statewalker/core.kernel";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { loadFragment, registerFragmentStore, unloadFragment } from "./fragment-loader.mjs";

const [v1, v2] = process.argv.slice(2).map((p) => resolve(p));
registerFragmentStore(resolve("dist"), import.meta.url);

const application = { id: "demo", version: "0.0.0", fragments: [l10n.id, workbench.id] };
const catalog = newCatalog([application], [l10n, workbench]); // no hello in the host's build
const host = localHost(catalog, { debug: true });
const runtime = "alice/demo";
const call = async (method, ...args) => {
  const res = await host.fetch(
    new Request(`http://local/api/runtime/${method}`, {
      method: "POST",
      headers: { authorization: `Bearer ${await host.login("alice")}` },
      body: JSON.stringify({ name: runtime, args }),
    }),
  );
  const body = await res.json();
  if (res.status !== 200 || body.error) throw new Error(body.error ?? `HTTP ${res.status}`);
  return body.value;
};
const run = (command, args = {}) => call("run", command, args);
const step = (s) => console.log(`\n== ${s}`);

await call("create", { id: runtime, owner: "alice", application: "demo" });
step("the running runtime has no hello");
await assert.rejects(call("install", "org.statewalker.hello"), /No fragment or feature/);

step("load hello v1 from its archive, install it in the running runtime");
const t0 = performance.now();
const one = await loadFragment(catalog, v1);
console.log(`loaded ${one.url} in ${(performance.now() - t0).toFixed(1)} ms`);
// one copy of the kernel: the fragment's `requires` holds the host's own Views token
assert.ok(one.fragment.requires.includes(Views), "the fragment shares the host's core.kernel");
console.log("installed:", await call("install", "org.statewalker.hello"));
console.log(await run("org.statewalker.hello/greet", { name: "Ada" }));
console.log(await run("org.statewalker.hello/greet", { name: "Bob" }));
const tools = (await call("tools")).map((t) => t.name).filter((n) => n.includes("hello"));
console.log("agent tools:", tools);
step("its Workflow: the host's Workflows were fixed when it started");
await run("org.statewalker.hello/greet-later", { name: "Lin", seconds: 1 }).then(
  (r) => console.log("greet-later:", r),
  (e) => console.log("greet-later refused:", e.message),
);

step("sleep: the count is in the fragment's instance");
host.sleep();
assert.deepEqual(await run("org.statewalker.hello/greetings"), { count: 2, last: "Bob" });

if (v2) {
  step("upgrade in place: load v2 (a new archive), the runtime rebuilds over the same instance");
  const two = await loadFragment(catalog, v2);
  console.log(`v${two.manifest.version} from ${two.url}`);
  host.sleep(); // the next wake assembles the registry from the catalog's new definition
  console.log(await run("org.statewalker.hello/greet", { name: "Cy" }));
  console.log(await run("org.statewalker.hello/greetings"));
}

step("remove from the runtime, then unload from the catalog");
console.log("fragments now:", await call("remove", "org.statewalker.hello"));
await assert.rejects(run("org.statewalker.hello/greet", { name: "Dee" }));
unloadFragment(catalog, "org.statewalker.hello");
await assert.rejects(call("install", "org.statewalker.hello"), /No fragment or feature/);

step("load again, install again: the kept instance still has its count");
await loadFragment(catalog, v2 ?? v1);
await call("install", "org.statewalker.hello");
console.log(await run("org.statewalker.hello/greetings"));
await host.close();
console.log("\nOK");
