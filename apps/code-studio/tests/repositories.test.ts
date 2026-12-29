// Fragments from repositories in the code studio (statewalker/statewalker-root#966), on hosts that
// run installed code: a stable version made here is published to a folder of the workspace, and one that
// needs it is served by a git server; the owner adds both repositories, reviews the install in the
// Fragments view and confirms it, and both run; an update, the way back and a removal follow. On
// workerd and CellB, under the runtime's supervisor.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Subscriber } from "@statewalker/core.host/testing";
import type { HostRun } from "@statewalker/devkit.app.node/hosts";
import { runOnHost } from "@statewalker/devkit.app.node/hosts";
import { Release } from "@statewalker/fragment.build-fragment/api";
import { Commit, Init } from "@statewalker/fragment.git/api";
import * as fragments from "@statewalker/system.fragments/api";
import { afterAll, beforeAll, expect, test } from "vitest";
import { serveGit } from "../../../fragments/system.fragments/tests/http-backend.ts";
import { release } from "../../../fragments/system.fragments/tests/releases.ts";
import { codeStudioApp } from "../application.ts";
import { helloProject } from "./hello-project.ts";
import { installsApp, prepareInstalls } from "./installs-app.ts";

const RT = "alice/studio";
const HELLO = "org.statewalker.hello";
const TOOL = "org.example.tool";
const SUITE = "org.example.suite";
const SHELF = "resource://notes/releases";
// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
type Json = any;

/** A fragment that says its version, written by hand. */
const tool = (version: string, needs: string) => ({
  id: TOOL,
  version,
  title: "Tool",
  requires: { [HELLO]: needs },
  imports: ["@statewalker/core.sdk"],
  code: `import { command, commandToken, defineFragment } from "@statewalker/core.sdk";
export default defineFragment({ id: "${TOOL}", version: "${version}", contributes: [
  command(commandToken("${TOOL}/version", { title: "Its version" }), async () => ({ version: "${version}" })),
] });`,
});

/** An application: no code of its own, but the view it opens. */
const suite = {
  id: SUITE,
  version: "1.0.0",
  title: "Suite",
  requires: { [TOOL]: "^1.0.0" },
  imports: ["@statewalker/core.sdk"],
  code: `import { defineFragment } from "@statewalker/core.sdk";
export default defineFragment({ id: "${SUITE}", version: "1.0.0",
  application: { layout: [{ command: "${fragments.ShowFragments.id}" }] } });`,
};

const served = mkdtempSync(join(tmpdir(), "tools-"));
let server: Awaited<ReturnType<typeof serveGit>>;
beforeAll(async () => {
  server = await serveGit(served);
});
afterAll(async () => {
  await server.close();
  rmSync(served, { recursive: true });
});

test.each(["workerd", "cellb"] as const)(
  "on %s, a fragment and what it needs come from two repositories, are updated, go back and leave",
  { timeout: 240_000 },
  async (host) => {
    await prepareInstalls();
    await runOnHost(installsApp, host, (run) => scenario(run));
  },
);

async function scenario(run: HostRun) {
  const api = (method: string, ...args: unknown[]) =>
    run.api("runtime", RT, method, ...args) as Promise<Json>;
  const call = (command: { id: string }, args: object = {}) => api("run", command.id, args);
  const version = async () => (await api("run", `${TOOL}/version`, {})).version;
  const greet = () => api("run", `${HELLO}/greet`, { name: "Ada" });
  const here = async () =>
    (await call(fragments.ListFragments)).fragments
      .filter((f: Json) => !f.own)
      .map((f: Json) => [f.id, f.version, f.previous]);

  const name = `tool-${run.host}`;
  await release(served, name, tool("1.0.0", "^1.0.0"));
  await api("create", { id: RT, owner: "alice", application: codeStudioApp.id });
  const hello = await helloProject(call, { version: "1.2.0" });
  await hello.build();
  await call(Init, { project: hello.uri });
  const { id: source } = await call(Commit, { project: hello.uri, message: "First" });
  expect(await call(Release, { project: hello.uri })).toMatchObject({ version: "1.2.0", source });
  await call(fragments.PublishRelease, { from: hello.builds, to: SHELF });
  const url = server.url(`${name}/.git`);
  await call(fragments.AddRepository, { uri: SHELF });
  await call(fragments.AddRepository, { uri: url });

  // the owner's view: search, review, install
  let tab = new Subscriber("alice", await run.connect(RT));
  const { surfaceId } = await call(fragments.ShowFragments);
  const model = () => tab.model(surfaceId) as Json;
  await tab.until(() => model()?.labels);
  await tab.act(surfaceId, "search");
  await tab.until(() => model().found.length === 2);
  await tab.act(surfaceId, "review", { id: TOOL });
  await tab.until(() => model().plan.length || model().status);
  expect(model().status).toBe("");
  expect(model().plan[0].releases.map((r: Json) => r.title)).toEqual([
    "Tool · 1.0.0",
    expect.stringContaining(`1.2.0 · needed by ${TOOL}`),
  ]);
  await tab.act(surfaceId, "install");
  // the new code starts once the action is over: the page connects again, as pages do
  await expect.poll(here, { timeout: 30_000 }).toHaveLength(2);
  tab = new Subscriber("alice", await run.connect(RT));
  await tab.until(() => model()?.installed?.length === 2);
  expect(model()).toMatchObject({ plan: [], failed: "" });
  expect(await version()).toBe("1.0.0");
  expect(await greet()).toEqual({ message: "Hello, Ada!", count: 1 });

  // a new version is there: nothing happens until the owner takes it
  await release(served, name, tool("1.1.0", "^1.0.0"));
  await run.restart();
  expect(await version()).toBe("1.0.0");
  const wanted = [{ id: TOOL }];
  const { releases } = await call(fragments.PlanInstall, { wanted });
  expect(releases).toMatchObject([{ id: TOOL, from: "1.0.0", version: "1.1.0", repository: url }]);
  await call(fragments.InstallFragments, { wanted, approved: releases.map(seen) });
  expect(await version()).toBe("1.1.0");
  expect(await call(fragments.RollBack, { id: TOOL })).toEqual({ version: "1.0.0" });
  expect(await version()).toBe("1.0.0");

  // what another needs stays while it does
  await expect(call(fragments.RemoveFragment, { id: HELLO, confirm: false })).rejects.toThrow(TOOL);
  await call(fragments.RemoveFragment, { id: TOOL, confirm: false });
  await expect(version()).rejects.toThrow();
  expect(await here()).toEqual([]);

  // an application of the same fragments: they come along, with its view and its defaults
  await release(served, `suite-${run.host}`, suite);
  await call(fragments.AddRepository, { uri: server.url(`suite-${run.host}/.git`) });
  const asked = [{ id: SUITE }];
  const { releases: all } = await call(fragments.PlanInstall, { wanted: asked });
  expect(all.map((r: Json) => r.id).sort()).toEqual([SUITE, HELLO, TOOL].sort());
  await call(fragments.InstallFragments, { wanted: asked, approved: all.map(seen) });
  const { layout } = await api("describe");
  expect(layout).toHaveLength((codeStudioApp.layout?.length ?? 0) + 1);
  expect(layout.at(-1)).toEqual({ command: fragments.ShowFragments.id });
  // the data of its fragment is what it was
  expect(await greet()).toMatchObject({ message: "Hello, Ada!", count: 2 });
  await call(fragments.RemoveFragment, { id: SUITE, confirm: false });
  expect(await here()).toEqual([]);
  expect((await api("describe")).layout).toEqual(codeStudioApp.layout ?? []);
}

const seen = ({ id, version, manifest }: Json) => ({ id, version, manifest });
