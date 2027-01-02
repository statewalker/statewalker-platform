// A web app deployed, inside workerd (statewalker/statewalker-root#1177): the Worker of a release runs
// apart from the project's, with Durable Objects and variables of its own.

import { Subscriber } from "@statewalker/core.host/testing";
import { testHost } from "@statewalker/core.host.node/testing";
import { Build } from "@statewalker/fragment.build/api";
import { askPage } from "@statewalker/fragment.preview/pages";
import { ID as WORKERS } from "@statewalker/fragment.workers/api";
import { webApp } from "@statewalker/fragment.workers/web-app";
import { ReadFile } from "@statewalker/system.files/api";
import { expect, test } from "vitest";
import { LIVE, SITE, start } from "./app.js";

const inWorkerd = test.runIf(testHost === "workerd");

inWorkerd("a release has its Worker, whose objects are not the project's", async () => {
  const files = { ...webApp("tools"), ".dev.vars": "KEY=mine\n" };
  const { app, on, write, workers } = await start(files);
  await app.run(Build, { project: SITE });
  const token = await app.host.login("alice");
  const ask = (project: string, path: string, init?: RequestInit) =>
    askPage(
      (to, { method, headers, body }) =>
        app.host.fetch(
          new Request(`http://local/runtimes/${app.runtime}/fragments/${WORKERS}/${to}`, {
            method,
            headers: { ...headers, authorization: `Bearer ${token}` },
            body: body as BodyInit,
          }),
        ),
      { project, file: `${project}/server/worker.ts` },
      new Request(`http://ps-x.localhost${path}`, init),
    );
  const messages = async (project: string, text?: string) => {
    const init = text ? { method: "POST", body: new URLSearchParams({ text }) } : undefined;
    const all = await (await ask(project, "/api/messages", init)).json();
    return all.map((m: { text: string }) => m.text);
  };
  expect(await messages(SITE, "a draft")).toEqual(["a draft"]);

  const { deployment } = await on.deploy({ project: SITE });
  expect(deployment).toMatchObject({ uri: LIVE, release: "1" });
  expect(await messages(LIVE)).toEqual([]);
  expect(await messages(LIVE, "Ada")).toEqual(["Ada"]);
  const read = (path: string) => app.run(ReadFile, { uri: `${LIVE}/${path}` });
  expect((await read("build/index.html")).text).toContain("Guest book");
  // the server's code is no page, and no secret came along
  for (const path of ["build/server/worker.js", "build/server/worker.js.map", ".dev.vars"])
    await expect(read(path)).rejects.toBeTruthy();
  expect(await workers.readWorker({ project: LIVE })).toMatchObject({
    ...{ main: "server/worker.ts", unset: ["KEY"], objects: [{ class: "GuestBook" }] },
  });

  // the project changes: nothing does there
  const text = `export const clean = (text: string) => text.toUpperCase();\n`;
  await write("server/text.ts", text);
  await app.run(Build, { project: SITE });
  expect(await messages(SITE, "b")).toEqual(["B", "a draft"]);
  expect(await messages(LIVE, "Bob")).toEqual(["Bob", "Ada"]);

  // deployed again, and back: the same data
  await on.deploy({ project: SITE });
  expect(await messages(LIVE, "Eve")).toEqual(["EVE", "Bob", "Ada"]);
  await on.useRelease({ deployment: "tools", release: "1" });
  expect(await messages(LIVE, "Joe")).toEqual(["Joe", "EVE", "Bob", "Ada"]);

  // a variable of its own
  await workers.setVariable({ project: LIVE, name: "KEY", value: "k", secret: false });
  expect(await workers.readWorker({ project: LIVE })).toMatchObject({
    ...{ unset: [], variables: [{ name: "KEY", secret: false, value: "k" }] },
  });
  expect((await workers.readWorker({ project: SITE })).variables).toEqual([]);

  expect(await on.removeDeployment({ deployment: "tools", confirm: false })).toMatchObject({
    ...{ removed: true, erased: { releases: 2, objects: 1, variables: 1 } },
  });
  // one of the same name has nothing of it
  await on.deploy({ project: SITE });
  expect(await messages(LIVE)).toEqual([]);
  expect((await workers.readWorker({ project: LIVE })).variables).toEqual([]);
  expect(await messages(SITE)).toEqual(["B", "a draft"]);
});

inWorkerd(
  "one made again under the same name has none of the variables erased before",
  async () => {
    const { app, on, workers } = await start({
      ...webApp("tools"),
      "server/worker.ts": `export { GuestBook } from "./guest-book.ts";
export default { fetch: (_: Request, env: { KEY?: string }) => new Response(env.KEY ?? "none") };
`,
    });
    const visit = async () => {
      const { url } = await on.setVisitors({ deployment: "tools", visitors: "everyone" });
      return (await app.host.fetch(new Request(`${url}/api`))).text();
    };
    for (const value of ["old", "new"]) {
      await on.deploy({ project: SITE });
      await workers.setVariable({ project: LIVE, name: "KEY", value, secret: false });
      expect(await visit()).toBe(value);
      await on.removeDeployment({ deployment: "tools", confirm: false });
    }
  },
);

inWorkerd(
  "open to visitors, its Worker answers them, and tells no reason of an error",
  async () => {
    const { app, on, write } = await start(webApp("tools"));
    await on.deploy({ project: SITE });
    const { url } = await on.setVisitors({ deployment: "tools", visitors: "everyone" });
    const visit = (path: string, init?: RequestInit) =>
      app.host.fetch(new Request(`${url}${path}`, init));
    const sign = (text: string) =>
      visit("/api/messages", { method: "POST", body: new URLSearchParams({ text }) });
    expect(await (await visit("/")).text()).toContain("Guest book");
    expect(await (await sign("Ada")).json()).toMatchObject([{ text: "Ada" }]);
    expect(await (await visit("/api/messages")).json()).toMatchObject([{ text: "Ada" }]);
    expect((await visit("/server/worker.js")).status).toBe(404);

    await write(
      "server/text.ts",
      'export const clean = (_: string): string => { throw new Error("a private reason"); };\n',
    );
    await on.deploy({ project: SITE });
    const failed = await sign("Bob");
    expect(failed.status).toBe(500);
    expect(await failed.text()).toBe("This page could not be shown");
    await on.setVisitors({ deployment: "tools", visitors: "nobody" });
    expect((await visit("/api/messages")).status).toBe(404);
  },
);

inWorkerd("a Worker that can't run is not deployed", async () => {
  const { on } = await start({
    ...{ "index.md": "# One", "wrangler.json": `{ "main": "a.ts", "durable_objects": 1, }` },
  });
  await expect(on.deploy({ project: SITE })).rejects.toMatchObject({ code: "not-built" });
});

inWorkerd(
  "the variables of the project that a deployment does not have are named there",
  async () => {
    const { app, on, workers } = await start(webApp("tools"));
    await workers.setVariable({ project: SITE, name: "GREETING", value: "Hello", secret: false });
    const tab = new Subscriber("tab", await app.connect());
    const { surfaceId } = await on.showDeployments({});
    await on.deploy({ project: SITE });
    type Row = { unset: string; buttons: { label: string }[] };
    const row = () => (tab.model(surfaceId)?.deployments as Row[] | undefined)?.[0];
    await tab.until(() => row()?.unset);
    expect(row()?.unset).toMatch(/not set here: GREETING$/);
    expect(row()?.buttons.map((b) => b.label)).toContain("Set a variable…");
    await workers.setVariable({ project: LIVE, name: "GREETING", value: "Hi", secret: false });
    await tab.until(() => row()?.unset === "");
  },
);
