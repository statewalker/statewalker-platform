// The previewer on the test application (statewalker/statewalker-root#859): a member's preview
// view of a project, filled as them; the session origin answers from the output folder as that
// member reads it; editing a source builds it again and the preview's version moves on, so its
// frame reloads with the new output: the acceptance criterion "editing a file rebuilds
// incrementally, and the preview updates", end to end below the page.

import { Subscriber } from "@statewalker/core.host/testing";
import { defineFragment, provide } from "@statewalker/core.sdk";
import { Build, Builder, ListProblems } from "@statewalker/fragment.build/api";
import { reportProblems } from "@statewalker/fragment.build/builder";
import { Delete, OpenResource, ReadFile } from "@statewalker/system.files/api";
import {
  dialogsView,
  PageTabs,
  ShowWorkbench,
  WORKBENCH_VIEW,
} from "@statewalker/system.workbench/api";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { expect, test } from "vitest";
import { serveOutput } from "../client/serve.js";
import { PreviewSource, previewView, ShowPage, ShowPreview, sessionName } from "../src/api.js";
import { RT, start } from "./app.js";

// biome-ignore lint/suspicious/noExplicitAny: a view's model is any JSON
type Json = any;

const WEB = "resource://w/web";

async function project(extra: Parameters<typeof start>[1] = []) {
  const app = await start(["w"], extra);
  const { alice, write } = app;
  await write(alice, `${WEB}/.project/manifest.json`, JSON.stringify({ name: "web" }));
  await write(
    alice,
    `${WEB}/index.html`,
    '<!doctype html><script type="module" src="./src/main.js"></script>\n',
  );
  await write(alice, `${WEB}/src/main.ts`, 'export const v: string = "one";\n');
  await write(alice, `${WEB}/secret/s.txt`, "secret\n");
  await app.h.api("runtime", RT, "setRules", [
    { path: `${WEB}/build/secret`, mode: "hidden", user: "bob" },
  ]);
  return app;
}

type App = Awaited<ReturnType<typeof project>>;

/** The page's content route as `token`'s member: a file's bytes, undefined when missing. */
const reader = (app: App, token: string) => async (uri: string) => {
  const r = await app.run<{ base64: string }>(token, ReadFile, { uri, encoding: "base64" });
  if (r.status === 404) return undefined;
  if (r.status !== 200) throw Object.assign(new Error(r.error), { status: r.status });
  return Uint8Array.from(Buffer.from(r.value?.base64 ?? "", "base64"));
};

const get = (path: string, method = "GET") =>
  new Request(`http://ps-x.localhost${path}`, { method });

test("a member's preview: theirs alone, of a project they see, its session origin stable", async () => {
  const app = await project();
  const bobTab = new Subscriber("bob", await app.h.connectWith(app.bob, RT));
  const aliceTab = new Subscriber("alice", await app.h.connectWith(app.alice, RT));
  const { surfaceId } = await app.ok<{ surfaceId: string }>(app.bob, ShowPreview, {});
  expect(surfaceId).toBe(previewView("bob"));
  // the model's fields come frame by frame: wait for all of them
  await bobTab.until(() => {
    const m = bobTab.model(surfaceId) as Json;
    // declared fields come as null until they are filled
    return !!m?.session && Array.isArray(m.projects) && typeof m.built === "boolean";
  });
  const m = bobTab.model(surfaceId) as Json;
  expect(m).toEqual(
    expect.objectContaining({
      project: WEB,
      name: "web",
      output: `${WEB}/build`,
      built: false,
      session: sessionName(RT, "bob", WEB),
      projects: [{ uri: WEB, name: "web" }],
    }),
  );
  expect(m.session).toMatch(/^pv-[a-z0-9]+$/);
  expect(sessionName(RT, "alice", WEB)).not.toBe(m.session);
  expect(aliceTab.model(surfaceId)).toBeUndefined();
  expect((await app.run(app.bob, ShowPreview, { project: "nope" })).status).toBe(404);
});

test("arguments that do not fit its input are refused before it runs (statewalker/statewalker-root#1005)", async () => {
  const app = await project();
  const call = (args: object) =>
    app.h
      .fetch(
        new Request("http://local/api/runtime/run", {
          method: "POST",
          headers: { authorization: `Bearer ${app.bob}` },
          body: JSON.stringify({ name: RT, args: [ShowPreview.id, args] }),
        }),
      )
      .then(async (res) => ({ status: res.status, body: (await res.json()) as Json }));
  const number = await call({ project: 5 });
  expect(number.status).toBe(400);
  expect(number.body.error).toMatchObject({ code: "invalid-input" });
  expect(number.body.error.message).toContain("A project's name or its folder's URI");
  expect((await call({ project: "web", extra: true })).body.error.code).toBe("invalid-input");
});

test("editing a file rebuilds incrementally, and the preview updates", async () => {
  const app = await project();
  const tab = new Subscriber("bob", await app.h.connectWith(app.bob, RT));
  const { surfaceId } = await app.ok<{ surfaceId: string }>(app.bob, ShowPreview, {
    project: "web",
  });
  await app.ok(app.alice, Build, { project: "web" });
  await tab.until(() => (tab.model(surfaceId) as Json)?.built === true);
  const read = reader(app, app.bob);
  const output = (tab.model(surfaceId) as Json).output;
  const page = await serveOutput(read, output, get("/"));
  expect(page.headers.get("content-type")).toBe("text/html; charset=utf-8");
  expect(await page.text()).toContain("./src/main.js");
  expect(await (await serveOutput(read, output, get("/src/main.js"))).text()).toContain('"one"');

  const version = (tab.model(surfaceId) as Json).version ?? 0;
  await app.write(app.alice, `${WEB}/src/main.ts`, 'export const v: string = "two";\n');
  await tab.until(() => ((tab.model(surfaceId) as Json)?.version ?? 0) > version);
  // a style sheet alone moves no version: the page keeps its state
  const { version: moved } = tab.model(surfaceId) as Json;
  await app.write(app.alice, `${WEB}/site.css`, "p { color: red }\n");
  await tab.until(() => !!(tab.model(surfaceId) as Json).styles);
  expect((tab.model(surfaceId) as Json).version).toBe(moved);
  // a build that fails says so, and what was built stays; one that works again clears it
  await app.write(app.alice, `${WEB}/src/main.ts`, "export const v: string = ;\n");
  const builds = async (done: (m: Json) => boolean) => {
    for (let at = -1; ; ) {
      await tab.until(() => (tab.model(surfaceId) as Json).builds > at);
      at = (tab.model(surfaceId) as Json).builds;
      await tab.act(surfaceId, "builds");
      if (done(tab.model(surfaceId))) return;
    }
  };
  await builds((m) => !!m.failed && !!m.problems?.length);
  expect((tab.model(surfaceId) as Json).problems[0]).toMatchObject({
    uri: `${WEB}/src/main.ts`,
    path: "src/main.ts",
    line: 1,
  });
  await app.write(app.alice, `${WEB}/src/main.ts`, 'export const v: string = "two";\n');
  await builds((m) => !m.failed && !m.building);
  // where the builds stand is read when they move on, not because it was read
  const { builds: at } = tab.model(surfaceId) as Json;
  for (let i = 0; i < 3; i++) await tab.act(surfaceId, "builds");
  expect((tab.model(surfaceId) as Json).builds).toBe(at);
  // the frame reloads: what it reads now is the new build
  const main = await serveOutput(read, output, get("/src/main.js"));
  expect(main.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
  expect(await main.text()).toContain('"two"');
});

test("the session origin answers as the member reads, only from the output folder", async () => {
  const app = await project();
  await app.ok(app.alice, Build, { project: "web" });
  const output = `${WEB}/build`;
  // bob may not read build/secret; alice may
  expect((await serveOutput(reader(app, app.bob), output, get("/secret/s.txt"))).status).toBe(404);
  expect(
    await (await serveOutput(reader(app, app.alice), output, get("/secret/s.txt"))).text(),
  ).toBe("secret\n");
  const read = reader(app, app.bob);
  for (const path of [
    "/../.project/manifest.json",
    "/%2e%2e/.project/manifest.json",
    "/nothing.js",
  ])
    expect((await serveOutput(read, output, get(path))).status, path).toBe(404);
  expect((await serveOutput(read, output, get("/", "POST"))).status).toBe(405);
  // a page by its name; HEAD has no body
  const head = await serveOutput(read, output, get("/index", "HEAD"));
  expect(head.status).toBe(200);
  expect(await head.text()).toBe("");
  // a cross-origin isolated page's frame: COEP and CORP on what it loads
  const isolated = await serveOutput(read, output, get("/"), true);
  expect(isolated.headers.get("cross-origin-embedder-policy")).toBe("require-corp");
  expect(isolated.headers.get("cross-origin-resource-policy")).toBe("cross-origin");
  expect(
    (await serveOutput(read, output, get("/"))).headers.get("cross-origin-embedder-policy"),
  ).toBeNull();
});

test("the view's actions run as its member: another project, a build", async () => {
  const app = await project();
  await app.write(
    app.alice,
    "resource://w/other/.project/manifest.json",
    JSON.stringify({ name: "other" }),
  );
  await app.write(app.alice, "resource://w/other/index.html", "<p>other</p>\n");
  for (let i = 0; i < 60; i++)
    await app.write(app.alice, `resource://w/other/p${i}.html`, `${i}\n`);
  const tab = new Subscriber("alice", await app.h.connectWith(app.alice, RT));
  const { surfaceId } = await app.ok<{ surfaceId: string }>(app.alice, ShowPreview, {
    project: "web",
  });
  await tab.until(() => (tab.model(surfaceId) as Json)?.projects?.length === 2);
  await tab.act(surfaceId, "project", { project: "resource://w/other" });
  await tab.until(() => (tab.model(surfaceId) as Json)?.name === "other");
  expect((tab.model(surfaceId) as Json).built).toBe(false);
  await tab.act(surfaceId, "build");
  // the action ends as the build starts: the view tells of the build while it runs
  await tab.until(() => (tab.model(surfaceId) as Json)?.building === true);
  await tab.until(() => (tab.model(surfaceId) as Json)?.built === true);
  // (a page asks again as the builds move on)
  await expect
    .poll(
      async () => {
        await tab.act(surfaceId, "builds");
        return (tab.model(surfaceId) as Json).ended;
      },
      { timeout: 10_000 },
    )
    .toBe(true);
  const r = await serveOutput(reader(app, app.alice), "resource://w/other/build", get("/"));
  expect(await r.text()).toBe("<p>other</p>\n");
});

test("the preview is refused to a member who may not read the output folder, and to an agent", async () => {
  const app = await project();
  await app.ok(app.alice, Build, { project: "web" });
  // carol, a viewer the output folder is hidden from: no preview, and nothing through the route
  await app.h.api("runtime", RT, "share", "carol", "viewer");
  const carol = await app.h.login("carol");
  await app.h.api("runtime", RT, "setRules", [
    { path: `${WEB}/build`, mode: "hidden", user: "carol" },
  ]);
  expect((await app.run(carol, ShowPreview, { project: "web" })).status).toBe(404);
  expect((await serveOutput(reader(app, carol), `${WEB}/build`, get("/"))).status).toBe(404);
  // a viewer who may read it gets it, read-only
  await app.h.api("runtime", RT, "setRules", []);
  expect((await app.run(carol, ShowPreview, { project: "web" })).status).toBe(200);
  // an agent acting for alice: the preview is no tool of agents, whatever alice may do
  expect((await app.run(app.agent, ShowPreview, { project: "web" })).status).toBe(403);
  // and the output under a rule for agents is hidden from its reads too
  await app.h.api("runtime", RT, "setRules", [
    { path: `${WEB}/build`, mode: "hidden", agent: true },
  ]);
  expect((await serveOutput(reader(app, app.agent), `${WEB}/build`, get("/"))).status).toBe(404);
  expect((await serveOutput(reader(app, app.alice), `${WEB}/build`, get("/"))).status).toBe(200);
});

test("with no project yet, the preview opens saying so, and shows one once it exists (statewalker-platform#395)", async () => {
  const app = await start(["w"]);
  const tab = new Subscriber("alice", await app.h.connectWith(app.alice, RT));
  // an application's layout opens it before any project exists: not a refusal
  const { surfaceId } = await app.ok<{ surfaceId: string }>(app.alice, ShowPreview, {});
  expect(surfaceId).toBe(previewView("alice"));
  // the model arrives in parts: wait for every field asserted (statewalker-platform#435)
  await tab.until(() => {
    const m = tab.model(surfaceId) as Json;
    return Array.isArray(m?.projects) && m.built != null && m.error != null;
  });
  expect(tab.model(surfaceId)).toEqual(
    expect.objectContaining({ projects: [], built: false, error: "" }),
  );
  // a project named and absent is still a 404
  expect((await app.run(app.alice, ShowPreview, { project: "nope" })).status).toBe(404);
  // once a project exists, Refresh shows it
  await app.write(app.alice, `${WEB}/.project/manifest.json`, JSON.stringify({ name: "web" }));
  expect((await tab.act(surfaceId, "refresh")).ok).toBe(true);
  await tab.until(() => (tab.model(surfaceId) as Json)?.project === WEB);
  expect(tab.model(surfaceId)).toEqual(
    expect.objectContaining({ name: "web", projects: [{ uri: WEB, name: "web" }] }),
  );
});

test("projects made and removed while the preview is open: it is marked stale, and its list follows", async () => {
  const app = await start(["w"]);
  const tab = new Subscriber("alice", await app.h.connectWith(app.alice, RT));
  const { surfaceId } = await app.ok<{ surfaceId: string }>(app.alice, ShowPreview, {});
  const model = () => tab.model(surfaceId) as Json;
  await tab.until(() => Array.isArray(model()?.projects));
  /** What the panel does when `stale` moves on. */
  const follow = async (since: number) => {
    await tab.until(() => (model()?.stale ?? 0) > since);
    await tab.act(surfaceId, "projects");
  };

  await app.write(app.alice, `${WEB}/.project/manifest.json`, JSON.stringify({ name: "web" }));
  await follow(0);
  await tab.until(() => model().project === WEB);

  const second = "resource://w/other";
  let at = model().stale;
  await app.write(app.alice, `${second}/.project/manifest.json`, JSON.stringify({ name: "other" }));
  await follow(at);
  await tab.until(() => model().projects.length === 2);
  expect(model().project).toBe(WEB);

  at = model().stale;
  await app.ok(app.alice, Delete, { uri: WEB, confirm: false });
  await follow(at);
  await tab.until(() => model().project === second);
  expect(model().projects.map((p: Json) => p.name)).toEqual(["other"]);
});

test("the preview follows the project of the file in front, unless it stays on one", async () => {
  const app = await project();
  const { alice, bob, write } = app;
  await write(alice, "resource://w/api/.project/manifest.json", JSON.stringify({ name: "api" }));
  await write(alice, "resource://w/api/a.txt", "a\n");
  await write(alice, "resource://w/loose.txt", "l\n");
  const tab = new Subscriber("alice", await app.h.connectWith(alice, RT));
  const theirs = new Subscriber("bob", await app.h.connectWith(bob, RT));
  await app.ok(alice, ShowWorkbench, {});
  await tab.until(() => !!tab.model(WORKBENCH_VIEW));
  const id = previewView("alice");
  const front = async (uri: string) => {
    const { surfaceId } = await app.ok<{ surfaceId: string }>(alice, OpenResource, { uri });
    await tab.until(() => tab.surfaces().includes(surfaceId));
    await tab.act(WORKBENCH_VIEW, "activate", { id: surfaceId });
  };
  const m = () => tab.model(id) as Json;
  await front(`${WEB}/src/main.ts`);
  // opened for no project: the one worked in
  await app.ok(alice, ShowPreview, {});
  await tab.until(() => m()?.project === WEB);
  await app.ok(bob, ShowPreview, {});
  const bobs = previewView("bob");
  await theirs.until(() => !!(theirs.model(bobs) as Json)?.project);

  await front("resource://w/api/a.txt");
  await tab.until(() => m().current === "resource://w/api");
  await tab.act(id, "follow"); // what its panel does
  await tab.until(() => m().name === "api");
  // a file of no project leaves it, and nobody else's preview moved
  await front("resource://w/loose.txt");
  expect(m().current).toBe("resource://w/api");
  expect((theirs.model(bobs) as Json).current).toBeFalsy();

  await tab.act(id, "pin", { on: true });
  await front(`${WEB}/src/main.ts`);
  await tab.until(() => m().current === WEB);
  await tab.act(id, "follow");
  expect(m().name).toBe("api");
  // another one asked for by name: it stays on that one from now on
  await app.ok(alice, ShowPreview, { project: WEB });
  await tab.until(() => m().name === "web" && m().pinned === WEB);
  await tab.act(id, "projects");
  expect(m().name).toBe("web");
  await tab.act(id, "project", { project: "resource://w/api" });
  await tab.until(() => m().name === "api");
  await tab.act(id, "pin", { on: false });
  await tab.until(() => m().name === "web");
  // a project chosen here is the one worked in
  await tab.act(id, "project", { project: "resource://w/api" });
  await tab.until(() => m().current === "resource://w/api");
  expect(m().name).toBe("api");
});

test("a viewer's preview follows the file in front of them too", async () => {
  const app = await project();
  const { carol } = app;
  const tab = new Subscriber("carol", await app.h.connectWith(carol, RT));
  // what a page says as it starts
  await app.ok(carol, PageTabs, { page: "p1", open: [] });
  const own = dialogsView("carol");
  await tab.until(() => !!tab.model(own));
  await app.ok(carol, ShowPreview, {});
  const { surfaceId } = await app.ok<{ surfaceId: string }>(app.alice, OpenResource, {
    uri: `${WEB}/src/main.ts`,
  });
  await tab.act(own, "activate", { id: surfaceId });
  await tab.until(() => (tab.model(previewView("carol")) as Json)?.current === WEB);
});

test("a builder that judges the others (a project's tests) says nothing of the page it shows", async () => {
  const storage = new MemFilesApi();
  const judge = defineFragment({
    id: "org.example.judge",
    contributes: [
      provide(Builder, {
        level: "workspace",
        create: () => ({
          id: "org.example.judge",
          nature: "org.statewalker.build-modules",
          last: true,
          storage,
          pipeline: () => [
            {
              id: "judge",
              inputs: ["sources"],
              outputs: ["problems"],
              async run(ctx) {
                reportProblems(ctx, "judge", [
                  { builder: "org.example.judge", path: ctx.key, severity: "error", message: "no" },
                ]);
              },
            },
          ],
        }),
      }),
    ],
  });
  const app = await project([judge]);
  await app.ok(app.alice, Build, { project: "web" });
  const { problems } = await app.ok<{ problems: object[] }>(app.alice, ListProblems, {});
  expect(problems.length).toBeGreaterThan(0);
  const tab = new Subscriber("alice", await app.h.connectWith(app.alice, RT));
  const { surfaceId } = await app.ok<{ surfaceId: string }>(app.alice, ShowPreview, {
    project: "web",
  });
  await tab.until(() => (tab.model(surfaceId) as Json)?.built === true);
  await tab.act(surfaceId, "builds");
  expect(tab.model(surfaceId)).toMatchObject({ failed: "", building: false, problems: [] });
});

test("the page one file becomes, to show beside its text: of a build that makes pages, as the member reads it", async () => {
  const storage = new MemFilesApi();
  const pages = defineFragment({
    id: "org.example.pages",
    contributes: [
      provide(Builder, {
        level: "workspace",
        create: () => ({
          id: "org.example.pages",
          nature: "org.statewalker.build-modules",
          storage,
          pipeline: () => [],
          pageOf: (path) => (path.endsWith(".md") ? path.replace(/\.md$/, ".html") : undefined),
        }),
      }),
    ],
  });
  // a fragment that answers for the project (its scripts): the page beside a notebook asks it too
  const answers = defineFragment({
    id: "org.example.answers",
    contributes: [
      provide(PreviewSource, {
        level: "workspace",
        create: () => ({
          page: async () => ({ version: "", files: { "now.json": `${WEB}/now.ts` } }),
        }),
      }),
    ],
  });
  const app = await project([pages, answers]);
  const note = `${WEB}/notes/a.md`;
  await app.write(app.alice, note, "# A\n");
  const page = (token: string, uri: string) =>
    app.run<{ surfaceId: string }>(token, ShowPage, { uri });
  const tab = new Subscriber("bob", await app.h.connectWith(app.bob, RT));
  const { surfaceId } = (await page(app.bob, note)).value ?? { surfaceId: "" };
  await tab.until(() => !!(tab.model(surfaceId) as Json)?.only);
  expect(tab.model(surfaceId)).toMatchObject({ project: WEB, only: "/notes/a.html" });
  // the panel follows as soon as it is there: it stays at its page
  await tab.act(surfaceId, "follow", {});
  await tab.act(surfaceId, "builds", {});
  expect(tab.model(surfaceId)).toMatchObject({ project: WEB, only: "/notes/a.html" });
  expect((tab.model(surfaceId) as Json).page ?? null).toBeNull();
  await app.write(app.alice, `${WEB}/build/notes/a.html`, "<p>A</p>");
  await page(app.bob, note);
  await tab.until(() => !!(tab.model(surfaceId) as Json).page);
  expect((tab.model(surfaceId) as Json).page).toMatchObject({
    fragment: "org.example.answers",
    files: { "now.json": `${WEB}/now.ts` },
  });
  // an origin of its own beside the project's preview
  expect((tab.model(surfaceId) as Json).session).not.toBe(sessionName(RT, "bob", WEB));
  // its address holds, whatever its name
  const sharp = `${WEB}/notes/C%23 50%25.md`;
  await app.write(app.alice, sharp, "# C\n");
  const named = (await page(app.bob, sharp)).value ?? { surfaceId: "" };
  await tab.until(() => !!(tab.model(named.surfaceId) as Json)?.only);
  expect((tab.model(named.surfaceId) as Json).only).toBe("/notes/C%23%2050%25.html");
  // no page: another kind of file, what a build wrote or leaves out, a file of no project
  await app.write(app.alice, `${WEB}/.projectignore`, "drafts\n");
  await app.write(app.alice, `${WEB}/drafts/b.md`, "# B\n");
  await app.write(app.alice, `${WEB}/private/c.md`, "# C\n");
  await app.h.api("runtime", RT, "setRules", [
    { path: `${WEB}/private`, mode: "hidden", user: "carol" },
  ]);
  for (const uri of [
    `${WEB}/src/main.ts`,
    `${WEB}/build/x.md`,
    `${WEB}/drafts/b.md`,
    `${WEB}/private/c.md`,
    "resource://w/x.md",
  ])
    expect(await page(app.bob, uri)).toMatchObject({ status: 422, error: expect.any(String) });
  // what a member may not read, they do not see as a page either
  await app.h.api("runtime", RT, "setRules", [
    { path: `${WEB}/notes`, mode: "hidden", user: "bob" },
  ]);
  expect((await page(app.bob, note)).status).toBe(404);
});
