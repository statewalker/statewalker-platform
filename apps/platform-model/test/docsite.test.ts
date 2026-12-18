// The DocSite example's registered run in the debugger (statewalker-fsm's
// apps/fsm-process-debugger/test/docsite.test.ts, statewalker-root#792): one real run kept in git
// (examples/DocSite/examples/run), imported into the examples application's instance with its
// scenarios, alternatives of it whose agent states replay the run's recorded calls (no agent is
// called). Each test imports it into an app runtime of its own and drives one flow on the
// debugger's panels and the run's view.

import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { Subscriber } from "@statewalker/core.app-runtime/testing";
import { localHost } from "@statewalker/core.host.node";
import { ImportRun, ListRuns, OpenDebugger, OpenRun } from "@statewalker/fragment.fsm-process/api";
import { expect, test } from "vitest";
import { catalog } from "../apps/catalog.ts";
import { processExamplesApp } from "../apps/processes.ts";

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
type Json = any;

const RUN_DIR = join(
  import.meta.dirname,
  "../../../fragments/org.statewalker.fsm-process/examples/DocSite/examples/run",
);

const base64 = async (path: string) => (await readFile(path)).toString("base64");

/** The registered run as the import takes it: its manifest's run, bundles and scenarios. */
async function fixture() {
  const manifest = JSON.parse(await readFile(join(RUN_DIR, "run.json"), "utf8"));
  const bundles: Record<string, Record<string, string>> = {};
  for (const hash of manifest.pinned as string[]) {
    const dir = join(RUN_DIR, "bundles", hash);
    bundles[hash] = {};
    for (const entry of await readdir(dir, { recursive: true, withFileTypes: true }))
      if (entry.isFile()) {
        const path = join(entry.parentPath, entry.name);
        bundles[hash][relative(dir, path)] = await base64(path);
      }
  }
  return {
    run: manifest.run as string,
    bundles,
    repository: await base64(join(RUN_DIR, "repository.bundle")),
    index: await base64(join(RUN_DIR, "index-entry.json")),
    owner: { kind: "person", id: "user" },
    scenarios: manifest.scenarios,
  };
}

/** `alice/docsite` of the examples application, the registered run imported, a tab of hers. */
async function docsite(RT = "alice/docsite") {
  const h = localHost(catalog, { debug: true });
  const alice = await h.login("alice");
  const call = async (method: string, ...args: unknown[]) => {
    const res = await h.fetch(
      new Request(`http://local/api/runtime/${method}`, {
        method: "POST",
        headers: { authorization: `Bearer ${alice}` },
        body: JSON.stringify({ name: RT, args }),
      }),
    );
    const json = (await res.json()) as Json;
    if (res.status !== 200) throw new Error(`${res.status} ${JSON.stringify(json)}`);
    return json.value;
  };
  await call("create", { id: RT, owner: "alice", application: processExamplesApp.id });
  const run = (command: { id: string }, args: object = {}) => call("run", command.id, args);
  expect(await run(ImportRun, await fixture())).toEqual({
    run: "real",
    scenarios: ["scenario-sections", "scenario-recovery", "scenario-approval"],
  });
  const t = new Subscriber("tab", await h.connectWith(alice, RT));
  /** Opens a run of the registered run's in the debugger: its panels' models. */
  const open = async (id: string) => {
    await run(OpenDebugger, { run: id });
    const panel = (name: string) => t.model(`fsm-debug-alice-run-${id}-${name}`);
    const act = (name: string, action: string, input: object = {}) =>
      t.act(`fsm-debug-alice-run-${id}-${name}`, action, input);
    await t.until(() => panel("toolbar")?.context?.run === id && panel("tree")?.tree);
    return { panel, act };
  };
  /** The run's view: its open requests, answered there. */
  const view = async (id: string) => {
    await run(OpenRun, { run: id });
    const v = `fsm-run-alice-${id}`;
    await t.until(() => t.model(v)?.run);
    return v;
  };
  return { run, t, open, view };
}

const groupLabel = (tree: Json) => (tree?.groups ?? []).map((g: Json) => g.label).join(" ");
const failed = (t: Subscriber, v: string) =>
  (t.model(v)?.requests ?? []).filter((q: Json) => /the agent failed/.test(q.message));

test("stops at a breakpoint on a section's Draft while three sections run, and steps", async () => {
  const { t, open } = await docsite();
  const d = await open("scenario-sections");
  await t.until(() => d.panel("toolbar")?.control?.status === "paused");
  expect(Object.values(d.panel("chart").charts).map((c: Json) => c.key)).toContain("DocSite");
  await d.act("breakpoints", "set", { breakpoints: [{ kind: "state", state: "Draft" }] });
  await t.until(() => d.panel("breakpoints").breakpoints.length === 1);
  await d.act("toolbar", "continue");
  await t.until(() => d.panel("toolbar").control?.stopped?.reason === "breakpoint", 20_000);
  await t.until(() => /DocSection ×10: .*3 running/.test(groupLabel(d.panel("tree").tree)));
  const group = d.panel("tree").tree.groups[0].key;
  await d.act("tree", "expand", { group });
  await t.until(() => d.panel("tree").tree.groups[0].members?.length === 10);
  await d.act("toolbar", "step", { kind: "into" });
  await t.until(() => ["paused", "stepping"].includes(d.panel("toolbar").control?.status));
  // the data of a section at its Draft: its section, and the notes and sources it gathered
  await d.act("tree", "pick", { instance: "root.1" });
  await t.until(() => d.panel("data")?.instance?.instance === "root.1");
  expect(d.panel("data").instance.process).toBe("DocSection");
  expect(Object.keys(d.panel("data").instance.variables)).toContain("notes");
}, 60_000);

test("parks failed sections on a person", async () => {
  const { t, open, view } = await docsite();
  const v = await view("scenario-recovery");
  await t.until(() => failed(t, v).length > 0, 20_000);
  const d = await open("scenario-recovery");
  const group = d.panel("tree").tree.groups[0].key;
  await d.act("tree", "expand", { group });
  await t.until(() => d.panel("tree").tree.groups[0].members?.length === 10);
  await d.act("tree", "pick", { instance: "root.7" });
  await t.until(() => d.panel("chart")?.context?.picked?.instance === "root.7");
  await t.until(() =>
    Object.values(d.panel("chart").charts).some((c: Json) => c.key === "DocSection"),
  );
}, 60_000);

test("retries the parked sections from the UI", async () => {
  const { t, open, view } = await docsite();
  const v = await view("scenario-recovery");
  await t.until(() => failed(t, v).length > 0, 20_000);
  // each failed section is retried; its recorded calls replay until the site asks to publish
  const publish = () =>
    t
      .model(v)
      .requests.some((q: Json) => /Publish the webrun-vcs documentation site/.test(q.message));
  const until = Date.now() + 50_000;
  while (!publish()) {
    if (Date.now() > until) throw new Error("no publish approval");
    const [next] = failed(t, v);
    if (!next) {
      // the sections the replay moves on are read at the view's next load: an action (a read
      // of the site's index) makes it read again
      await new Promise((resolve) => setTimeout(resolve, 100));
      await t.act(v, "read", { instance: "root", path: "site/index.md" });
      continue;
    }
    await t.act(v, "answer", {
      key: next.key,
      instance: next.instance,
      value: { choice: "retry" },
    });
    await t.until(
      () =>
        !t
          .model(v)
          .requests.some(
            (q: Json) =>
              q.instance === next.instance && q.key === next.key && q.visit === next.visit,
          ),
    );
  }
  const d = await open("scenario-recovery");
  await t.until(() => /DocSection ×10: 10 done/.test(groupLabel(d.panel("tree").tree)));
}, 90_000);

test("takes the publish approval in the UI, and the run ends", async () => {
  const { run, t, view } = await docsite();
  const v = await view("scenario-approval");
  const approval = () =>
    t
      .model(v)
      .requests.find((q: Json) => /Publish the webrun-vcs documentation site/.test(q.message));
  await t.until(() => approval(), 20_000);
  const q = approval();
  await t.act(v, "answer", {
    key: q.key,
    instance: q.instance,
    value: { decision: "approve", comment: "Reviewed: 11 pages, links checked." },
  });
  await t.until(() => t.model(v).run.status === "completed");
  expect(((await run(ListRuns)) as Json[]).find((r) => r.run === "scenario-approval").status).toBe(
    "completed",
  );
}, 60_000);

test("travels back on the registered run's timeline, and restarts from there", async () => {
  const { t, open } = await docsite();
  const d = await open("real");
  expect(d.panel("toolbar").context).toMatchObject({ live: false, mode: "recorded" });
  await t.until(() => d.panel("history")?.entries?.length > 1);
  const second = d.panel("history").entries[1];
  await d.act("history", "seek", { stamp: second.stamp });
  await t.until(() => d.panel("toolbar").context.cursor !== undefined);
  // the other panels reload after the action, each on its own (views.ts `refresh`): the data
  // panel may still show the run before the seek when the toolbar has its cursor
  await t.until(() => d.panel("data")?.instance?.path?.[0] === "DocSite");
  expect(d.panel("data").instance.path[0]).toBe("DocSite");
  // a new alternative: one more branch of the run's repository, its agents replaying
  const before = new Set(t.stub.surfaceIds());
  await d.act("toolbar", "restart");
  const opened = () =>
    t.stub
      .surfaceIds()
      .find(
        (id: string) =>
          id.startsWith("fsm-debug-alice-run-") && id.endsWith("-toolbar") && !before.has(id),
      );
  await t.until(() => opened());
  const restarted = t.model(opened() as string).context;
  expect(restarted.process).toBe("DocSite");
  expect(restarted.run).not.toBe("real");
}, 60_000);
