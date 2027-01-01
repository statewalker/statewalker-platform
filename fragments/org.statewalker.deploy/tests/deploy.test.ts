// A project deployed, inside workerd: what runs there is apart from the project, release by release.

import { Subscriber } from "@statewalker/core.host/testing";
import { testHost } from "@statewalker/core.host.node/testing";
import { asAgent } from "@statewalker/core.sdk/access/tokens";
import { Commit, Init, Stage } from "@statewalker/fragment.git/api";
import { askPage } from "@statewalker/fragment.preview/pages";
import * as scriptsApi from "@statewalker/fragment.scripts/api";
import { Delete, FindFiles, ReadFile, WriteFile } from "@statewalker/system.files/api";
import { expect, test } from "vitest";
import { ID } from "../src/api.js";
import { COUNT, LIVE, SITE, start } from "./app.js";

const inWorkerd = test.runIf(testHost === "workerd");

const HTTP = `export default async (request, { sql }) => {
  await sql("create table if not exists guests (name)");
  if (request.method === "POST") await sql("insert into guests values (?)", await request.text());
  return Response.json(await sql("select name from guests"));
};
`;
const read = async ({ app }: Awaited<ReturnType<typeof start>>, uri: string) =>
  (await app.run(ReadFile, { uri })) as { text: string };

inWorkerd("what runs stays as it was deployed, with data and variables of its own", async () => {
  const its = await start(
    { "count.ts": COUNT("one"), "notes.md": "first", "index.md": "# One" },
    { triggers: [{ file: "count.ts", on: "schedule", every: "1 hour" }] },
  );
  const { app, on, scripts, write } = its;
  const { deployment } = await on.deploy({ project: "tools" });
  expect(deployment).toMatchObject({
    name: "tools",
    uri: LIVE,
    project: SITE,
    release: "1",
    releases: [{ id: "1", by: "alice", stable: false }],
  });
  await scripts.setVariable({ project: LIVE, name: "CITY", value: "Lyon" });
  const count = async (project: string) =>
    JSON.parse((await scripts.runScript({ project, file: "count.ts" })).answer ?? "null");
  expect(await count(SITE)).toEqual({ code: "one", n: 1, city: null, note: "first" });
  expect(await count(LIVE)).toEqual({ code: "one", n: 1, city: "Lyon", note: "first" });

  // the project changes: nothing does there
  await write("count.ts", COUNT("two"));
  await write("notes.md", "second");
  await write("index.md", "# Two");
  expect((await count(LIVE)).code).toBe("one");
  expect(await read(its, `${LIVE}/build/index.html`)).toMatchObject({
    text: expect.stringMatching(/>One</),
  });
  await expect(
    app.run(WriteFile, { uri: `${LIVE}/build/index.html`, text: "x" }),
  ).rejects.toThrow();
  // who chooses a file is told which one is the copy
  const { projects } = await app.run(FindFiles, {});
  const copies = projects.map(({ uri, copy }: { uri: string; copy?: string }) => [uri, copy]);
  expect(copies).toContainEqual([LIVE, "Deployment"]);
  expect(copies.filter(([, copy]: unknown[]) => copy)).toHaveLength(1);

  // deployed again: the new code, the same data
  expect((await on.deploy({ project: "tools" })).deployment.release).toBe("2");
  expect(await count(LIVE)).toEqual({ code: "two", n: 3, city: "Lyon", note: "second" });
  expect((await read(its, `${LIVE}/build/index.html`)).text).toMatch(/>Two</);
  // back: the old code, the same data
  expect(await on.useRelease({ deployment: "tools", release: "1" })).toMatchObject({
    release: "1",
    releases: [{ id: "2" }, { id: "1" }],
  });
  expect(await count(LIVE)).toEqual({ code: "one", n: 4, city: "Lyon", note: "first" });
  expect((await read(its, `${LIVE}/build/index.html`)).text).toMatch(/>One</);
  await expect(on.useRelease({ deployment: "tools", release: "9" })).rejects.toMatchObject({
    code: "no-release",
  });

  // the project is gone: it goes on
  await app.run(Delete, { uri: SITE, confirm: false });
  expect((await count(LIVE)).n).toBe(5);
  expect((await on.listDeployments({})).deployments).toHaveLength(1);
});

inWorkerd("a release with no scripts runs none of another's", async () => {
  const { app, on, scripts, write } = await start({ "index.md": "# One" });
  await on.deploy({ project: "tools" });
  await write("count.ts", COUNT("two"));
  await on.deploy({ project: "tools" });
  const run = () => scripts.runScript({ project: LIVE, file: "count.ts" });
  expect((await run()).state).toBe("ok");
  // back to the one before the script was there
  await on.useRelease({ deployment: "tools", release: "1" });
  await expect(run()).rejects.toMatchObject({ code: expect.any(String) });
  await on.useRelease({ deployment: "tools", release: "2" });
  expect((await run()).state).toBe("ok");
  // the script is gone, and then the project has none at all
  await app.run(Delete, { uri: `${SITE}/count.ts`, confirm: false });
  await on.deploy({ project: "tools" });
  await expect(run()).rejects.toMatchObject({ code: expect.any(String) });
  await write("count.ts", COUNT("three"));
  await on.deploy({ project: "tools" });
  expect((await run()).state).toBe("ok");
  const { text } = (await app.run(ReadFile, { uri: `${SITE}/.project/manifest.json` })) as {
    text: string;
  };
  const manifest = JSON.parse(text);
  const natures = manifest.natures.filter((n: string) => n !== scriptsApi.ID);
  await write(".project/manifest.json", JSON.stringify({ ...manifest, natures }));
  await on.deploy({ project: "tools" });
  await expect(run()).rejects.toMatchObject({ code: expect.any(String) });
});

inWorkerd("its page answers; what is kept is told and erased with it", async () => {
  const { app, on, scripts } = await start(
    { "main.ts": HTTP, "index.md": "# One" },
    { triggers: [{ file: "main.ts", on: "http" }] },
  );
  await on.deploy({ name: "guests" });
  const uri = "resource://deployed/guests";
  const token = await app.host.login("alice");
  const ask = (init?: RequestInit) =>
    askPage(
      (to, { method, headers, body }) =>
        app.host.fetch(
          new Request(`http://local/runtimes/${app.runtime}/fragments/${scriptsApi.ID}/${to}`, {
            method,
            headers: { ...headers, authorization: `Bearer ${token}` },
            body: body as BodyInit,
          }),
        ),
      { project: uri, file: `${uri}/main.ts` },
      new Request("http://ps-x.localhost/api", init),
    );
  await ask({ method: "POST", body: "Ada" });
  expect(await (await ask()).json()).toEqual([{ name: "Ada" }]);
  expect(await scripts.listData({ project: SITE })).toEqual({ tables: [], blobs: [] });
  expect((await on.openDeployment({ deployment: "guests" })).surfaceId).toMatch(/^preview-/);
  await scripts.setVariable({ project: uri, name: "A", value: "1" });
  expect(await on.removeDeployment({ deployment: "guests", confirm: false })).toEqual({
    removed: true,
    erased: {
      releases: 1,
      tables: 1,
      blobs: 0,
      objects: 0,
      variables: 1,
      sources: 0,
      schedules: 0,
    },
  });
  expect((await on.listDeployments({})).deployments).toEqual([]);
  // one of that name again starts with nothing
  await on.deploy({ name: "guests" });
  expect(await scripts.listData({ project: uri })).toEqual({ tables: [], blobs: [] });
  expect(await scripts.listVariables({ project: uri })).toEqual({ variables: [] });
});

inWorkerd("a release names its commit; a stable one needs all of it committed", async () => {
  const { app, on, write } = await start({ "count.ts": COUNT("one") });
  await expect(on.deploy({ stable: true })).rejects.toMatchObject({ code: "uncommitted" });
  await write(".gitignore", "node_modules\n");
  await app.run(Init, { project: SITE });
  await app.run(Stage, {
    project: SITE,
    paths: ["count.ts", ".gitignore", ".project/manifest.json"],
  });
  const { id: commit } = await app.run(Commit, { project: SITE, message: "one" });
  expect((await on.deploy({ stable: true })).deployment.releases).toMatchObject([
    { id: "1", stable: true, commit },
  ]);
  await write("count.ts", COUNT("two"));
  await expect(on.deploy({ stable: true })).rejects.toMatchObject({ code: "uncommitted" });
  const { releases } = (await on.deploy({})).deployment;
  expect(releases[0]?.commit).toBeUndefined();
  // but of which commit's files, and how many are changed since
  expect(releases[0]?.since).toEqual({ commit, changed: 1 });
  // the stable one is kept, however many follow
  for (let n = 0; n < 11; n++) await on.deploy({});
  const last = (await on.deploy({})).deployment.releases;
  expect(last).toHaveLength(12);
  expect(last.at(-1)).toMatchObject({ id: "1", stable: true });
});

inWorkerd("scripts of an earlier version are no commit's", async () => {
  const { app, on, scripts, write } = await start({ "count.ts": COUNT("one") });
  await on.deploy({});
  const one = (await scripts.listScripts({ project: SITE })).version as string;
  await write("count.ts", COUNT("two"));
  await write(".gitignore", "node_modules\n");
  await app.run(Init, { project: SITE });
  await app.run(Stage, {
    project: SITE,
    paths: ["count.ts", ".gitignore", ".project/manifest.json"],
  });
  await app.run(Commit, { project: SITE, message: "two" });
  await on.deploy({ stable: true });
  await scripts.useVersion({ project: SITE, version: one });
  await expect(on.deploy({ stable: true })).rejects.toMatchObject({ code: "uncommitted" });
  const { releases } = (await on.deploy({})).deployment;
  expect(releases[0]?.commit).toBeUndefined();
});

inWorkerd("who deploys, and what is left out", async () => {
  const { app, on, write } = await start({
    "count.ts": COUNT("one"),
    "secret.md": "hidden",
    ".env": "KEY=1",
    "node_modules/x/index.js": "1",
  });
  await app.call("share", "bob", "viewer");
  await app.call("setRules", [{ path: `${SITE}/secret.md`, mode: "hidden", user: "bob" }]);
  await expect(app.runAs("bob", `${ID}/deploy`, { project: SITE })).rejects.toThrow();
  const agent = asAgent(await app.host.login("alice"), "assistant");
  const byAgent = async (command: string, args: object) => {
    const answer = await app.host.fetch(
      new Request("http://local/api/runtime/run", {
        method: "POST",
        headers: { authorization: `Bearer ${agent}` },
        body: JSON.stringify({ name: app.runtime, args: [`${ID}/${command}`, args] }),
      }),
    );
    return answer.status;
  };
  // an agent deploys (its person is asked before, by the assistant's policy), and never removes
  expect(await byAgent("deploy", {})).toBe(200);
  expect(await byAgent("use-release", { deployment: "tools", release: "1" })).toBe(200);
  for (const command of ["remove", "export"])
    expect(await byAgent(command, { deployment: "tools" }), command).toBe(403);
  for (const path of ["secret.md", ".env", "node_modules/x/index.js"])
    await expect(app.run(ReadFile, { uri: `${LIVE}/${path}` }), path).rejects.toThrow();
  await expect(
    app.runAs("bob", `${ID}/use-release`, { deployment: "tools", release: "1" }),
  ).rejects.toThrow();
  // a build that fails deploys nothing
  await write("count.ts", "export default (");
  await expect(on.deploy({})).rejects.toMatchObject({
    code: "not-built",
    message: expect.stringMatching(/was not deployed.*\(.+\)/),
  });
  expect((await on.listDeployments({})).deployments[0]?.release).toBe("1");
});

inWorkerd("a project hidden from a member is deployed only where they don't see it", async () => {
  const { app, on } = await start({ "count.ts": COUNT("one"), "pay.csv": "ada,100" });
  await app.call("share", "bob", "viewer");
  const hidden = { mode: "hidden", user: "bob" };
  for (const path of [SITE, "resource://w"]) {
    await app.call("setRules", [{ path, ...hidden }]);
    await expect(on.deploy({}), path).rejects.toMatchObject({ code: "hidden" });
  }
  // one who sees the deployments alone
  await app.call("setRules", [
    { path: "resource://*", ...hidden },
    { path: "resource://deployed", mode: "read", user: "bob" },
  ]);
  await expect(on.deploy({})).rejects.toMatchObject({ code: "hidden" });
  expect((await on.listDeployments({})).deployments).toEqual([]);
  await app.call("setRules", [
    { path: SITE, ...hidden },
    { path: LIVE, ...hidden },
  ]);
  await on.deploy({});
  expect(await app.run(ReadFile, { uri: `${LIVE}/pay.csv` })).toMatchObject({ text: "ada,100" });
  await expect(app.runAs("bob", ReadFile.id, { uri: `${LIVE}/pay.csv` })).rejects.toThrow();
});

inWorkerd("the view: what is deployed, and its buttons", async () => {
  const { app, on, write } = await start({ "count.ts": COUNT("one") });
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await on.showDeployments({});
  await tab.until(() => tab.model(surfaceId)?.none);
  await on.deploy({});
  await write("count.ts", COUNT("two"));
  await on.deploy({});
  type Row = {
    title: string;
    detail: string;
    releases: { text: string }[];
    buttons: { label: string }[];
  };
  const row = () => (tab.model(surfaceId)?.deployments as Row[] | undefined)?.[0];
  await tab.until(() => row()?.releases.length === 1);
  expect(row()).toMatchObject({
    title: "tools",
    detail: expect.stringMatching(/^Release 2 · .* · alice$/),
  });
  expect(row()?.buttons.map((b) => b.label)).toEqual([
    "Open",
    "Scripts",
    "Deploy again",
    "Visitors…",
    "Export…",
    "Remove",
  ]);
  expect(await tab.act(surfaceId, "go", { go: "use", uri: LIVE, at: "1" })).toEqual({ ok: true });
  await tab.until(() => row()?.detail.startsWith("Release 1"));
});

test.runIf(testHost === "node")(
  "a server that runs no scripts says so beside what has some",
  async () => {
    const { app, on } = await start({ "count.ts": COUNT("one") });
    const tab = new Subscriber("tab", await app.connect());
    const { surfaceId } = await on.showDeployments({});
    await on.deploy({});
    const row = () =>
      (tab.model(surfaceId)?.deployments as { title: string; off: string }[] | undefined)?.[0];
    await tab.until(() => row()?.off.startsWith("Its scripts do not run on this server"));
  },
);
