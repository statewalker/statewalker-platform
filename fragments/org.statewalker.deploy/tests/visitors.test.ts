// A deployment at its public address, asked by visitors who have no account (statewalker/statewalker-
// root#1166), inside workerd.

import { Subscriber } from "@statewalker/core.host/testing";
import { testHost } from "@statewalker/core.host.node/testing";
import { asAgent } from "@statewalker/core.sdk/access/tokens";
import { ShowWorkbench } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import { ID } from "../src/api.js";
import { LIVE, start } from "./app.js";

const inWorkerd = test.runIf(testHost === "workerd");
const AT = "https://tools.sites.example.org";

const HTTP = (code: string) => `export default async (request, { sql }) => {
  const url = new URL(request.url);
  if (url.pathname === "/boom") throw new Error("a private reason");
  await sql("create table if not exists guests (name)");
  if (request.method === "POST") await sql("insert into guests values (?)", await request.text());
  return Response.json({
    code: ${JSON.stringify(code)},
    url: request.url,
    cookie: request.headers.get("cookie"),
    guests: await sql("select name from guests"),
  }, { headers: { "set-cookie": "mine=1; Path=/" } });
};
`;
const SOURCES = {
  "main.ts": HTTP("one"),
  "index.md": "# One",
  "data/sums.json.ts": "export default () => ({ sum: 3 });",
  "data/bad.json.ts": 'export default () => { throw new Error("a private reason"); };',
  ".env": "KEY=of the project alone",
};
const MANIFEST = { triggers: [{ file: "main.ts", on: "http" }] };

type App = Awaited<ReturnType<typeof start>>["app"];
/** A visitor: a browser with no account, whose cookies `cookie` has. */
const visitor =
  (app: App, at = AT) =>
  (path: string, { cookie, ...init }: RequestInit & { cookie?: string } = {}) =>
    app.host.fetch(
      new Request(`${at}${path}`, {
        redirect: "manual",
        ...init,
        headers: { ...(init.headers as Record<string, string>), ...(cookie && { cookie }) },
      }),
    );

inWorkerd("open to everyone: its pages and scripts, and nothing else", async () => {
  const { app, on, write } = await start(SOURCES, MANIFEST);
  const visit = visitor(app);
  const { deployment } = await on.deploy({});
  // a new one is open to nobody
  expect(deployment.address).toBeUndefined();
  expect((await visit("/")).status).toBe(404);

  expect(await on.setVisitors({ deployment: "tools", visitors: "everyone" })).toEqual({
    url: AT,
    visitors: "everyone",
  });
  const page = await visit("/");
  expect(page.status).toBe(200);
  expect(page.headers.get("content-type")).toBe("text/html; charset=utf-8");
  expect(await page.text()).toMatch(/>One</);
  // unchanged: not sent again; in parts
  const etag = page.headers.get("etag") ?? "";
  expect((await visit("/", { headers: { "if-none-match": etag } })).status).toBe(304);
  const part = await visit("/index.html", { headers: { range: "bytes=0-8" } });
  expect([part.status, (await part.text()).length]).toEqual([206, 9]);
  expect(part.headers.get("content-range")).toMatch(/^bytes 0-8\/\d+$/);
  expect((await visit("/index.html", { headers: { range: "bytes=9999999-" } })).status).toBe(416);

  // the scripts: with the site's own cookies
  await visit("/guests", { method: "POST", body: "Ada" });
  const answer = await visit("/guests?x=a%20b", { cookie: "mine=1" });
  expect(answer.headers.getSetCookie()).toEqual(["mine=1; Path=/"]);
  expect(await answer.json()).toEqual({
    code: "one",
    url: `${AT}/guests?x=a%20b`,
    cookie: "mine=1",
    guests: [{ name: "Ada" }],
  });
  expect(await (await visit("/data/sums.json")).json()).toEqual({ sum: 3 });

  // why a script failed is not told, nor what the project has beside its pages
  for (const path of ["/boom", "/data/bad.json"]) {
    const res = await visit(path);
    expect([res.status, await res.text()]).toEqual([500, "This page could not be shown"]);
  }
  for (const path of ["/.env", "/main.ts", "/.project/manifest.json", "/%2e%2e/main.ts"])
    expect(await (await visit(path)).text(), path).not.toMatch(/of the project|natures|private/);
  // the platform's own routes are the site's here, whoever asks
  const authorization = `Bearer ${await app.host.login("alice")}`;
  for (const path of ["/api/runtime/describe", `/runtimes/${app.runtime}/api/describe`]) {
    const body = JSON.stringify({ name: app.runtime, args: [] });
    const res = await visit(path, { method: "POST", headers: { authorization }, body });
    expect(await res.json()).toMatchObject({ code: "one" });
  }

  // the address stays, over releases and restarts
  await write("main.ts", HTTP("two"));
  await write("index.md", "# Two");
  const again = (await on.deploy({})).deployment;
  expect(again.address).toEqual({ url: AT, visitors: "everyone" });
  const changed = await visit("/", { headers: { "if-none-match": etag } });
  expect(await changed.text()).toMatch(/>Two</);
  expect(await (await visit("/guests")).json()).toMatchObject({ code: "two" });
  await on.useRelease({ deployment: "tools", release: "1" });
  expect(await (await visit("/")).text()).toMatch(/>One</);

  // closed, it has its address still; removed, nothing is there
  await on.setVisitors({ deployment: "tools", visitors: "nobody" });
  expect((await visit("/")).status).toBe(404);
  await on.setVisitors({ deployment: "tools", visitors: "everyone" });
  expect((await visit("/")).status).toBe(200);
  await on.removeDeployment({ deployment: "tools", confirm: false });
  expect((await visit("/")).status).toBe(404);
  // one of that name again is closed, and may have the address again
  expect((await on.deploy({})).deployment.address).toBeUndefined();
  expect((await visit("/")).status).toBe(404);
  expect((await on.setVisitors({ deployment: "tools", visitors: "everyone" })).url).toBe(AT);
});

inWorkerd("open to who has the link, until there is a new one", async () => {
  const { app, on } = await start(SOURCES, MANIFEST);
  const visit = visitor(app);
  await on.deploy({});
  const { link = "" } = await on.setVisitors({ deployment: LIVE, visitors: "link" });
  expect(link).toMatch(/^https:\/\/tools\.sites\.example\.org\/\?_visit=[0-9a-f]{32}$/);
  const secret = new URL(link).search.slice(1);
  for (const path of [
    "/",
    "/guests",
    "/data/sums.json",
    "/nothing.png",
    "/?_visit=",
    "/?_visit=x",
  ]) {
    const res = await visit(path);
    expect([res.status, await res.text()], path).toEqual([
      403,
      "This page opens with the link that its owner gives",
    ]);
  }
  expect((await visit("/guests", { method: "POST", body: "Eve" })).status).toBe(403);

  // the secret leaves the address at once
  const first = await visit(`//evil.example/?a=1&${secret}`);
  expect(first.status).toBe(303);
  expect(first.headers.get("location")).toBe(`${AT}//evil.example/?a=1`);
  const set = first.headers.get("set-cookie") ?? "";
  expect(set).toMatch(/; Path=\/; Max-Age=\d+; HttpOnly; SameSite=Lax; Secure$/);
  const cookie = set.split(";")[0] ?? "";
  const page = await visit("/", { cookie });
  expect(page.status).toBe(200);
  expect(page.headers.get("cache-control")).toBe("private, no-cache");
  expect(page.headers.get("x-robots-tag")).toBe("noindex");
  // no script sees it, in a cookie or in an address
  const seen = await visit("/guests", { cookie: `a=1; ${cookie}; b=2` });
  expect(await seen.json()).toMatchObject({ cookie: "a=1; b=2", guests: [] });
  const sent = await visit(`/guests?${secret}&c=1`, { method: "POST", body: "Ada" });
  expect(await sent.json()).toMatchObject({ url: `${AT}/guests?c=1`, guests: [{ name: "Ada" }] });

  // the link is told to administrators alone
  await app.call("share", "bob", "viewer");
  const told = JSON.stringify([
    await on.listDeployments({}),
    await app.runAs("bob", `${ID}/list`, {}),
  ]);
  expect(told).toContain(AT);
  expect(told).not.toContain(secret);

  const next = await on.setVisitors({ deployment: LIVE, visitors: "link", newLink: true });
  expect(next.link).not.toBe(link);
  expect((await visit("/", { cookie })).status).toBe(403);
  expect((await visit(`/?${secret}`)).status).toBe(403);
});

inWorkerd("who opens one, and at which address", async () => {
  const { app, on } = await start(SOURCES, MANIFEST);
  await on.deploy({});
  await on.deploy({ name: "other" });
  await app.call("share", "bob", "editor");
  await expect(
    app.runAs("bob", `${ID}/visitors`, { deployment: "tools", visitors: "everyone" }),
  ).rejects.toThrow();
  const agent = asAgent(await app.host.login("alice"), "assistant");
  const byAgent = await app.host.fetch(
    new Request("http://local/api/runtime/run", {
      method: "POST",
      headers: { authorization: `Bearer ${agent}` },
      body: JSON.stringify({
        name: app.runtime,
        args: [`${ID}/visitors`, { deployment: "tools", visitors: "everyone" }],
      }),
    }),
  );
  expect(byAgent.status).toBe(403);

  const open = (deployment: string, address?: string) =>
    on.setVisitors({ deployment, visitors: "everyone", ...(address && { address }) });
  expect((await open("tools", "other")).url).toBe("https://other.sites.example.org");
  await expect(open("tools", "another")).rejects.toMatchObject({ code: "has-address" });
  await expect(open("other", "other")).rejects.toMatchObject({ code: "address-taken" });
  await expect(open("none")).rejects.toMatchObject({ code: "no-deployment" });
  // its name is taken: a longer one
  const { url = "" } = await open("other");
  expect(url).toMatch(/^https:\/\/other-[0-9a-f]{8}\.sites\.example\.org$/);
  expect((await visitor(app, url)("/")).status).toBe(200);
});

inWorkerd("the view: asked in a dialog, with the link for who may give it", async () => {
  const { app, on } = await start(SOURCES, MANIFEST);
  await on.deploy({});
  await app.call("share", "bob", "viewer");
  type Row = { address: string; link?: string; buttons: { label: string }[] };
  const seen = async (user: string) => {
    const tab = new Subscriber(user, await app.connect(user));
    const { surfaceId } = (await app.runAs(user, `${ID}/show`)) as { surfaceId: string };
    const row = () => (tab.model(surfaceId)?.deployments as Row[] | undefined)?.[0];
    await tab.until(() => row() !== undefined);
    return { tab, surfaceId, row };
  };
  const [alice, bob] = [await seen("alice"), await seen("bob")];
  expect(alice.row()?.buttons.map((b) => b.label)).toContain("Visitors…");
  expect(bob.row()?.buttons.map((b) => b.label)).not.toContain("Visitors…");
  const { link = "" } = await on.setVisitors({ deployment: "tools", visitors: "link" });
  await alice.tab.until(() => alice.row()?.link === link);
  await bob.tab.until(() => bob.row()?.address === `Open to who has the link: ${AT}`);
  await on.setVisitors({ deployment: "tools", visitors: "nobody" });
  await bob.tab.until(() => bob.row()?.address === `Closed to visitors: ${AT}`);
});

inWorkerd("an address that is not allowed, or taken, is asked for again", async () => {
  const { app, on } = await start(SOURCES, MANIFEST);
  for (const name of ["tools", "other"]) await on.deploy({ name });
  await expect(
    on.setVisitors({ deployment: "tools", visitors: "everyone", address: "Tools Lab" }),
  ).rejects.toMatchObject({ code: "invalid-input" });
  await on.setVisitors({ deployment: "other", visitors: "everyone", address: "taken" });
  const tab = new Subscriber("alice", await app.connect("alice"));
  await app.runAs("alice", ShowWorkbench.id);
  const view = "workbench";
  type Dialog = { id: string; message: string; inputs: { name: string; value: string }[] };
  const answered = new Set<string>();
  const asked = async (): Promise<Dialog> => {
    const now = () => tab.model(view)?.dialog as Dialog | undefined;
    await tab.until(() => !!now() && !answered.has(now()?.id as string));
    return now() as Dialog;
  };
  const answer = async (address: string) => {
    const { id } = await asked();
    answered.add(id);
    await tab.act(view, "answer", { id, choice: "ok", values: { visitors: "everyone", address } });
  };
  const value = (dialog: Dialog, name: string) => dialog.inputs.find((i) => i.name === name)?.value;
  const done = on.setVisitors({ deployment: "tools" });
  await answer("Tools Lab");
  const again = await asked();
  expect(again.message).toContain("An address can't hold “Tools Lab”");
  expect([value(again, "visitors"), value(again, "address")]).toEqual(["everyone", "tools-lab"]);
  await answer("taken");
  expect((await asked()).message).toContain("The address “taken” is taken.");
  await answer("tools-lab");
  expect((await done).url).toBe("https://tools-lab.sites.example.org");
});
