// A build interrupted by a host restart, on each host of the platform (statewalker/statewalker-
// root#882), in the CI matrix (.github/workflows/ci.yml, job `apps`):
//
//   node tests/on-hosts/run.ts node|workerd|cellb|bun|browser
//
// The build's test application (catalog.ts: the build fragment and its stand-in builder, whose
// tasks wait the manifest's `delay`) runs on the host through @statewalker/devkit.app-shell.node/
// hosts. A project of four sources is built; once two are built the host restarts (workerd, CellB
// on Bun: the process; CellB on Node: the project loaded again; the browser: the page reloaded;
// Node: every object asleep), and nobody asks again: the build's job resumes by itself and builds
// the rest; the outputs built before the restart are not written again (at most the one in
// flight is). Not on `cloudflare`: wrangler dev does not resume a Workflow after a restart
// (statewalker/statewalker-platform#442).

import { HOSTS, type Host, runOnHost } from "@statewalker/devkit.app-shell.node/hosts";
import { Build, ListProblems, type ProjectProblem } from "@statewalker/fragment.build/api";
import { ReadFile, StatFile, WriteFile } from "@statewalker/system.files/api";
import { UPPER } from "../stand-in.ts";
import { app } from "./build.ts";
import { onHostsApp, RT } from "./catalog.ts";

const ON = ["node", "workerd", "cellb", "bun", "browser"] as const;
const host = process.argv[2] as Host;
if (!(ON as readonly string[]).includes(host) || !(HOSTS as readonly string[]).includes(host))
  throw new Error(`Unknown host "${host}": ${ON.join(", ")}`);

const SITE = "resource://w/site";
const FILES = ["a.txt", "b.txt", "c.txt", "d.txt"];

const fail = (message: string): never => {
  throw new Error(message);
};

await runOnHost(app, host, async (run) => {
  console.log(`\nA build interrupted by a restart of ${host} resumes by itself (#882)`);
  await run.api("runtime", RT, "create", {
    id: RT,
    owner: "alice",
    application: onHostsApp.id,
    mounts: ["w"],
  });
  const command = <T>(c: { id: string }, args: object) =>
    run.api("runtime", RT, "run", c.id, args) as Promise<T>;
  /** The outputs built, with when each was written. */
  const built = async () => {
    const out = new Map<string, number>();
    for (const f of FILES) {
      const s = await command<{ exists: boolean; mtime?: number }>(StatFile, {
        uri: `${SITE}/build/${f}`,
      });
      if (s.exists) out.set(f, Number(s.mtime));
    }
    return out;
  };
  const until = async (what: string, check: () => Promise<boolean>, ms = 90_000) => {
    for (const end = Date.now() + ms; Date.now() < end; ) {
      if (await check().catch(() => false)) return;
      await new Promise((r) => setTimeout(r, 200));
    }
    fail(`timed out: ${what}`);
  };

  // each task waits a while: a build long enough to restart the host in the middle of
  await command(WriteFile, {
    uri: `${SITE}/.project/manifest.json`,
    text: JSON.stringify({ name: "site", builders: [{ id: UPPER, delay: 1500 }] }),
  });
  for (const f of FILES) await command(WriteFile, { uri: `${SITE}/${f}`, text: `${f}\n` });
  // the Build the restart cuts off answers nothing; its job goes on without it
  void command(Build, { project: "site" }).catch(() => {});
  let before = new Map<string, number>();
  await until("two outputs built", async () => {
    before = await built();
    return before.size >= 2;
  });
  if (before.size === FILES.length) fail("the build ended before the restart");
  console.log(`   built before the restart: ${[...before.keys()].join(", ")}`);
  await run.restart();

  let after = new Map<string, number>();
  await until("every output built after the restart", async () => {
    after = await built();
    return after.size === FILES.length;
  });
  const again = [...before.keys()].filter((f) => after.get(f) !== before.get(f));
  if (again.length > 1) fail(`built again after the restart: ${again.join(", ")}`);
  for (const f of FILES) {
    const { text } = await command<{ text: string }>(ReadFile, { uri: `${SITE}/build/${f}` });
    if (text !== `${f.toUpperCase()}\n`) fail(`${f}: built as ${JSON.stringify(text)}`);
  }
  const { problems } = await command<{ problems: ProjectProblem[] }>(ListProblems, {
    project: "site",
  });
  if (problems.length) fail(`problems: ${JSON.stringify(problems)}`);
  console.log(
    `   resumed: every output built, ${again.length ? `${again[0]} (in flight) again, ` : ""}none other again`,
  );
});
console.log("\nOK");
process.exit(0);
