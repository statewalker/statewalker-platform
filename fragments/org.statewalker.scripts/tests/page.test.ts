// A project's page, inside workerd (statewalker/statewalker-root#1151): the preview's own functions
// ask it through the edge, as the page of the member who opened it does.

import { Subscriber } from "@statewalker/core.host/testing";
import { testHost } from "@statewalker/core.host.node/testing";
import { asAgent } from "@statewalker/core.sdk/access/tokens";
import { ShowPreview } from "@statewalker/fragment.preview/api";
import { askPage } from "@statewalker/fragment.preview/pages";
import { expect, test } from "vitest";
import { AT_A_TIME, ID } from "../src/api.js";
import { SITE, start } from "./app.js";

const inWorkerd = test.runIf(testHost === "workerd");

const FORM = `export default async (request, { sql }) => {
  await sql("create table if not exists notes (text)");
  if (request.method === "POST") {
    const text = String((await request.formData()).get("text"));
    await sql("insert into notes values (?)", text);
    return new Response(null, { status: 303, headers: { location: "/?saved=1" } });
  }
  const notes = await sql("select text from notes");
  console.log("notes", notes.length);
  return new Response("<ul>" + notes.map((n) => "<li>" + n.text + "</li>").join("") + "</ul>", {
    headers: { "content-type": "text/html" },
  });
};
`;
const says = (text: string) => `export default () => new Response(${JSON.stringify(text)});\n`;

type App = Awaited<ReturnType<typeof start>>["app"];

/** What `token`'s holder is answered by the page of the project. */
const asking =
  (app: App, token: string, file = "main.ts", project = SITE) =>
  (path: string, init?: RequestInit) =>
    askPage(
      (to, { method, headers, body }) =>
        app.host.fetch(
          new Request(`http://local/runtimes/${app.runtime}/fragments/${ID}/${to}`, {
            method,
            headers: { ...headers, cookie: "theirs=1", authorization: `Bearer ${token}` },
            body: body as BodyInit,
          }),
        ),
      { project, file: `${project}/${file}` },
      new Request(`http://ps-x.localhost${path}`, init),
    );

inWorkerd("a form posts, and its answer shows", async () => {
  const { app, make, on } = await start({ "main.ts": FORM });
  await make();
  expect(await on.setPage({ file: "main.ts" })).toEqual({ page: "main.ts" });
  expect(await on.listScripts({})).toMatchObject({ page: "main.ts" });
  const ask = asking(app, await app.host.login("alice"));
  const posted = await ask("/", { method: "POST", body: new URLSearchParams({ text: "né ✓" }) });
  expect([posted.status, posted.headers.get("location")]).toEqual([303, "/?saved=1"]);
  const shown = await ask("/?q=é");
  expect(shown.headers.get("content-type")).toBe("text/html");
  expect(await shown.text()).toBe("<ul><li>né ✓</li></ul>");
  // each request is a run, with its log
  const { runs } = await on.listRuns({});
  expect(runs.map((r) => [r.request, r.state, r.by])).toEqual([
    ["GET /?q=%C3%A9", "ok", "alice"],
    ["POST /", "ok", "alice"],
  ]);
  expect(await on.readRun({ run: runs[0]?.id ?? "" })).toMatchObject({
    answer: '{"status":200,"type":"text/html","bytes":25}',
    log: [{ text: "notes 1" }],
  });
});

inWorkerd("the script gets what the page sent, and nothing of its member", async () => {
  const { app, make, on } = await start({
    "main.ts": `export default async (request) => Response.json(
      { url: request.url, headers: Object.fromEntries(request.headers), body: [...new Uint8Array(await request.arrayBuffer())] },
      { status: 201, headers: { "x-mine": "yes", "set-cookie": "a=1" } },
    );\n`,
  });
  await make();
  await on.setPage({ file: "main.ts" });
  const ask = asking(app, await app.host.login("alice"));
  const answer = await ask("/api?a=1&a=2&token=t", {
    method: "PUT",
    headers: { "x-own": "1", cookie: "theirs=1", "content-type": "application/octet-stream" },
    body: new Uint8Array([0, 10, 255]),
  });
  expect(answer.status).toBe(201);
  expect(answer.headers.get("x-mine")).toBe("yes");
  expect(await answer.json()).toEqual({
    url: "http://ps-x.localhost/api?a=1&a=2&token=t",
    headers: { "content-type": "application/octet-stream", "x-own": "1" },
    body: [0, 10, 255],
  });
});

inWorkerd("only who may read the project is answered", async () => {
  const { app, make, on, write } = await start({ "main.ts": says("hi"), "other.ts": says("no") });
  await make();
  for (const [user, level] of [
    ["bob", "editor"],
    ["carol", "viewer"],
  ])
    await app.call("share", user, level);
  const [alice, bob, carol] = await Promise.all(
    ["alice", "bob", "carol"].map((user) => app.host.login(user)),
  );
  const status = async (token = "", ...more: [file?: string, project?: string]) =>
    (await asking(app, token, ...more)("/")).status;
  // no page yet
  expect(await status(alice)).toBe(404);
  await on.setPage({ file: "main.ts" });
  expect(await status(alice)).toBe(200);
  expect(await status(alice, "other.ts")).toBe(404);
  expect(await status(alice, "main.ts", "resource://w/none")).toBe(404);
  expect(await status(await app.host.login("dave"))).toBeGreaterThanOrEqual(403);
  expect(await status(asAgent(alice ?? "", "assistant"))).toBe(404);
  // a viewer reads, and sends nothing
  expect(await status(carol)).toBe(200);
  expect((await asking(app, carol ?? "")("/", { method: "POST" })).status).toBe(403);
  await app.call("setRules", [{ path: SITE, mode: "hidden", user: "bob" }]);
  expect(await status(bob)).toBe(404);
  await app.call("setRules", [{ path: `${SITE}/main.ts`, mode: "hidden", user: "bob" }]);
  expect(await status(bob)).toBe(404);
  await app.call("setRules", []);
  expect(await status(bob)).toBe(200);
  // taken away
  await on.setPage({ file: "main.ts", on: false });
  expect(await status(alice)).toBe(404);
  await write("lib.ts", "export const n = 1;\n");
  await expect(on.setPage({ file: "lib.ts" })).rejects.toMatchObject({ code: "no-script" });
});

inWorkerd("what goes wrong is told, with its place; many requests at once wait", async () => {
  const { app, make, on } = await start({
    "main.ts": `export default async (request) => {
  const { pathname } = new URL(request.url);
  if (pathname === "/text") return "no response";
  if (pathname === "/fail")
    throw new RangeError("too many");
  await new Promise((r) => setTimeout(r, 20));
  return new Response(pathname);
};\n`,
  });
  await make();
  await on.setPage({ file: "main.ts" });
  const ask = asking(app, await app.host.login("alice"));
  const failed = await ask("/fail");
  expect([failed.status, await failed.text()]).toEqual([500, "RangeError: too many\nmain.ts:5"]);
  expect(await (await ask("/text")).text()).toMatch(/main\.ts answered string, not a Response/);
  const paths = Array.from({ length: AT_A_TIME * 2 + 1 }, (_, i) => `/${i}`);
  const texts = await Promise.all(paths.map(async (path) => (await ask(path)).text()));
  expect(texts).toEqual(paths);
});

inWorkerd("the preview shows the page, and each version put in use", async () => {
  const { app, make, on, write } = await start({ "main.ts": says("one") });
  await on.setDeploy({ deploy: "hand" });
  await make();
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await app.run(ShowPreview, { project: "tools" });
  const page = () => tab.model(surfaceId)?.page;
  await tab.until(() => tab.model(surfaceId)?.project === SITE);
  expect(page()).toBeNull();
  /** As the panel does when the runtime says that something moved. */
  const next = async (moves: () => Promise<unknown>) => {
    const { builds } = tab.model(surfaceId);
    await moves();
    await tab.until(() => tab.model(surfaceId).builds > builds);
    await tab.act(surfaceId, "builds");
  };
  await write(
    ".project/manifest.json",
    JSON.stringify({
      name: "tools",
      natures: [ID],
      scripts: { deploy: "hand", triggers: [{ file: "main.ts", on: "http" }] },
    }),
  );
  await tab.act(surfaceId, "builds");
  expect(page()).toMatchObject({ fragment: ID, file: `${SITE}/main.ts` });
  expect(page().problem).toBe("A newer version waits to be put in use.");
  await next(() => on.useVersion({}));
  const { version, problem } = page();
  expect([typeof version, problem]).toEqual(["string", undefined]);
  await next(async () => {
    await on.setDeploy({ deploy: "save" });
    await write("main.ts", says("two"));
    await make();
  });
  await tab.until(async () => {
    await tab.act(surfaceId, "builds");
    return page().version !== version;
  });
  const ask = asking(app, await app.host.login("alice"));
  expect(await (await ask("/")).text()).toBe("two");
});
