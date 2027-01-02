// The fragment on its own test application, over repositories made with the git CLI: the list of
// repositories and its order, what a search and a plan give, proposals, a release published to a
// folder, and who may do what. A host that runs installed code is needed to install:
// apps/code-studio's tests/repositories.test.ts.

import { Subscriber } from "@statewalker/core.host/testing";
import "@statewalker/core.host.node/backends";
import { testApplication } from "@statewalker/core.host.node/testing";
import {
  command,
  commandsOf,
  commandToken,
  defineFragment,
  withServer,
} from "@statewalker/core.sdk";
import { asAgent } from "@statewalker/core.sdk/access/tokens";
import filesRuntime from "@statewalker/system.files";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { dialogsView, ShowWorkbench } from "@statewalker/system.workbench/api";
import { afterAll, beforeAll, expect, test } from "vitest";
import * as api from "../src/api.js";
import fragmentsRuntime from "../src/index.js";
import { server as fragmentsServer } from "../src/server.js";
import { folder, git } from "./cli.js";
import { serveGit } from "./http-backend.js";
import { archive, digestOf, release } from "./releases.js";

// biome-ignore lint/suspicious/noExplicitAny: a view's model is any JSON
type Json = any;
const [A, B, C] = ["org.example.a", "org.example.b", "org.example.c"] as const;
const RT = "alice/test";
const SHELF = "resource://shelf";
let served = "";
let server: Awaited<ReturnType<typeof serveGit>>;

beforeAll(async () => {
  served = folder("served-");
  await release(
    served,
    "a",
    { id: A, version: "1.0.0", title: "Alpha" },
    {
      id: A,
      version: "1.2.0",
      title: "Alpha",
      requires: { [B]: "^2.0.0", "system.l10n": "*" },
      network: ["api.example.org"],
    },
    { id: A, version: "1.3.0-beta.1", title: "Alpha" },
  );
  await release(served, "b", { id: B, version: "2.0.0" }, { id: B, version: "3.0.0" });
  server = await serveGit(served);
});
afterAll(() => server.close());

async function setUp() {
  const root = folder("shelf-");
  const app = await testApplication(
    [
      l10n,
      workbench,
      withServer(filesRuntime, filesServer),
      withServer(fragmentsRuntime, fragmentsServer),
      testTools,
    ],
    { owner: "alice" },
  );
  await app.run(MountShelf, { root });
  return { app, root, m: commandsOf(app, api) };
}
const MountShelf = commandToken("test.tools/mount-shelf", { title: "Mount" });
const testTools = defineFragment({
  id: "test.tools",
  contributes: [
    command(MountShelf, async (ctx, args) => {
      await ctx.runtime.addMount({
        name: "shelf",
        files: { backend: "node", root: String(args.root) },
      });
      return {};
    }),
  ],
});
const wanted = [{ id: A }];

test("the first repository in the user's order gives a fragment, and what it needs comes along", async () => {
  const { app, root, m } = await setUp();
  const [a, b] = [server.url("a/.git"), server.url("b/.git")];
  await m.addRepository({ uri: a });
  await m.addRepository({ uri: b });
  // the folder of this workspace is asked before the owner's own addresses
  expect(await m.addRepository({ uri: `${SHELF}/` })).toEqual({
    repositories: [
      { uri: SHELF, scope: "workspace" },
      { uri: a, scope: "user" },
      { uri: b, scope: "user" },
    ],
  });
  app.sleep();

  expect(await m.searchFragments({ query: "alpha does" })).toEqual({
    fragments: [
      {
        id: A,
        title: "Alpha",
        description: "What Alpha does",
        version: "1.2.0",
        repository: a,
      },
    ],
    problems: [],
  });
  const plan = await m.planInstall({ wanted });
  expect(plan.releases.map((r) => [r.id, r.version, r.repository, r.requiredBy])).toEqual([
    [A, "1.2.0", a, []],
    [B, "2.0.0", b, [A]],
  ]);
  expect(plan.releases[0]).toMatchObject({
    manifest: digestOf(
      await archive({
        id: A,
        version: "1.2.0",
        title: "Alpha",
        requires: { [B]: "^2.0.0", "system.l10n": "*" },
        network: ["api.example.org"],
      }),
    ),
    permissions: { page: false, network: ["api.example.org"], fragments: [B, "system.l10n"] },
    signed: false,
  });

  // the same fragment in the folder, as a bundle: now it is the first
  const other = folder("other-");
  await release(other, "b", { id: B, version: "2.1.0" });
  git(`${other}/b`, "bundle", "create", "-q", `${root}/b.bundle`, "--all");
  const again = await m.planInstall({ wanted });
  expect(again.releases[1]).toMatchObject({ id: B, version: "2.1.0", repository: SHELF });
  expect((await m.planInstall({ wanted, prereleases: true })).releases[0]?.version).toBe(
    "1.3.0-beta.1",
  );
}, 60_000);

test("what cannot be put together says why, and a repository that does not answer is passed over", async () => {
  const { m } = await setUp();
  await m.addRepository({ uri: "http://127.0.0.1:9/gone.git" });
  await m.addRepository({ uri: "resource://nowhere/my fragments" });
  await m.addRepository({ uri: server.url("a/.git") });
  const { problems } = await m.searchFragments({});
  expect(problems.map((p) => p.repository)).toEqual([
    "resource://nowhere/my fragments",
    "http://127.0.0.1:9/gone.git",
  ]);
  await expect(m.planInstall({ wanted: [{ id: A, range: "^1.2.0" }] })).rejects.toThrow(
    `No repository has the fragment "${B}": "${A}" requires ^2.0.0`,
  );
  // an older one that needs nothing is found when any will do
  const { releases } = await m.planInstall({ wanted });
  expect(releases.map((r) => r.version)).toEqual(["1.0.0"]);
  await expect(m.planInstall({ wanted: [{ id: A, range: "^9.0.0" }] })).rejects.toThrow("^9.0.0");
  await m.blockFragment({ id: A });
  await expect(m.planInstall({ wanted: [{ id: A, range: "~1.0.0" }] })).rejects.toThrow("blocked");
}, 60_000);

test("the owner changes the list; an agent looks and proposes", async () => {
  const { app, m } = await setUp();
  await expect(m.addRepository({ uri: "https://me:secret@example.org/x" })).rejects.toThrow(
    "password",
  );
  await expect(m.addRepository({ uri: "file:///etc" })).rejects.toThrow();
  const uri = server.url("b/.git");
  await m.addRepository({ uri });
  await m.addRepository({ uri: SHELF, scope: "user", first: true });
  expect((await m.listRepositories({})).repositories.map((r) => r.uri)).toEqual([SHELF, uri]);
  await m.removeRepository({ uri: SHELF, confirm: false });
  await expect(m.removeRepository({ uri: SHELF })).rejects.toThrow("No such repository");

  const agent = asAgent(await app.host.login("alice"), "assistant");
  const asIt = async (command: { id: string }, args: object) => {
    const res = await app.host.fetch(
      new Request("http://local/api/runtime/run", {
        method: "POST",
        headers: { authorization: `Bearer ${agent}` },
        body: JSON.stringify({ name: RT, args: [command.id, args] }),
      }),
    );
    return { status: res.status, value: ((await res.json()) as Json).value };
  };
  for (const [command, args] of [
    [api.AddRepository, { uri }],
    [api.InstallFragments, { wanted, approved: [] }],
    [api.RemoveFragment, { id: "system.files" }],
    [api.BlockFragment, { id: B }],
  ] as const)
    expect((await asIt(command, args)).status, command.id).toBe(403);
  expect((await asIt(api.SearchFragments, {})).value.fragments).toMatchObject([
    { id: B, version: "3.0.0" },
  ]);
  await asIt(api.ProposeFragment, { id: B, range: "^2.0.0", reason: "It draws charts" });
  expect(await m.listProposals({})).toMatchObject({
    proposals: [{ id: B, change: "install", reason: "It draws charts", by: "alice · assistant" }],
  });
  expect(await m.dismissProposal({ id: B })).toEqual({ proposals: [] });
}, 60_000);

test("the owner alone sets the repositories, also an editor's setting of the same name counts for nothing", async () => {
  const { app, m } = await setUp();
  const [own, theirs] = [`${SHELF}/own`, `${SHELF}/theirs`];
  await m.addRepository({ uri: own });
  const as = async (user: string, id: string, args: object) => {
    const res = await app.host.fetch(
      new Request("http://local/api/runtime/run", {
        method: "POST",
        headers: { authorization: `Bearer ${await app.host.login(user)}` },
        body: JSON.stringify({ name: RT, args: [id, args] }),
      }),
    );
    return res.status;
  };
  await app.call("share", "bob", "write");
  await app.call("share", "carol", "admin");
  for (const scope of ["workspace", "user"])
    expect(await as("carol", api.AddRepository.id, { uri: theirs, scope })).toBe(403);
  expect(await as("carol", api.RemoveRepository.id, { uri: own, confirm: false })).toBe(403);
  const key = `${api.ID}/${api.REPOSITORIES}`;
  await as("bob", "system.workbench/set-setting", { key, value: [theirs] });
  expect(await m.listRepositories({})).toEqual({
    repositories: [{ uri: own, scope: "workspace" }],
  });
});

test("a stable version is copied to another folder as it is, history and tag too", async () => {
  const { root, m } = await setUp();
  const dir = await release(root, "one", { id: C, version: "1.0.0" }, { id: C, version: "1.1.0" });
  const ask = { from: `${SHELF}/one`, to: `${SHELF}/mine` };
  const { version, commit } = await m.publishRelease(ask);
  expect(version).toBe("1.1.0");
  const at = `${root}/mine/${C}.git`;
  const tag = `${C}@1.1.0`;
  expect(git(at, "rev-parse", tag, `${tag}^{commit}`)).toBe(
    git(dir, "rev-parse", tag, `${tag}^{commit}`),
  );
  git(at, "fsck", "--strict");
  await expect(m.publishRelease(ask)).rejects.toThrow("there already");
  await m.publishRelease({ ...ask, version: "1.0.0" });
  await expect(m.publishRelease({ ...ask, version: "7.0.0" })).rejects.toThrow("no stable version");
  await m.addRepository({ uri: `${SHELF}/mine` });
  const { releases } = await m.planInstall({ wanted: [{ id: C }] });
  expect(releases).toMatchObject([{ id: C, version: "1.1.0", commit }]);
}, 60_000);

test("a host of its own fragments alone says so, and its view offers nothing to install", async () => {
  const { app, m } = await setUp();
  await m.addRepository({ uri: server.url("b/.git") });
  const { installs, fragments } = await m.listFragments({});
  expect(installs).toBe("none");
  expect(fragments.map((f) => [f.id, f.own])).toContainEqual([api.ID, true]);
  const plan = await m.planInstall({ wanted: [{ id: B }] });
  await expect(
    m.installFragments({ wanted: [{ id: B }], approved: plan.releases }),
  ).rejects.toThrow("only the fragments it was built with");
  await expect(m.installFragments({ wanted: [{ id: B }], approved: [] })).rejects.toThrow(
    "look at it again",
  );

  const tab = new Subscriber("alice", await app.connect("alice"));
  const { surfaceId } = await m.showFragments({});
  const model = () => tab.model(surfaceId) as Json;
  await tab.until(() => model()?.labels);
  expect(model().intro).toMatch(/nothing can be installed/);
  expect(model().places).toEqual([
    { uri: server.url("b/.git"), may: [{ uri: server.url("b/.git") }] },
  ]);
}, 60_000);

test("the view lists what came with the application, finds it, and takes a folder chosen in a dialog", async () => {
  const { app, m } = await setUp();
  const tab = new Subscriber("alice", await app.connect("alice"));
  await app.run(ShowWorkbench);
  const { surfaceId } = await m.showFragments({});
  const model = () => tab.model(surfaceId) as Json;
  await tab.until(() => model()?.labels);

  // folded, then each by its title and what it gives
  expect(model().ownList).toEqual([]);
  await tab.act(surfaceId, "fold");
  await tab.until(() => model().ownList.length);
  expect(model().ownList).toContainEqual(
    expect.objectContaining({ title: "Files", detail: "system.files" }),
  );
  await tab.act(surfaceId, "fold");
  await tab.until(() => !model().ownList.length);

  // the search goes through them too
  await tab.write(surfaceId, "/query", "files");
  await tab.act(surfaceId, "search");
  await tab.until(() => model().found.length);
  expect(model().found[0].title).toMatch(/Files · comes with the application/);

  // what is no address says what to write
  await tab.write(surfaceId, "/uri", "lab");
  await tab.act(surfaceId, "add");
  await tab.until(() => model().status);
  expect(model().status).toMatch(/^Write the address of a git repository/);

  const chosen = tab.act(surfaceId, "folder");
  const dialogs = dialogsView("alice");
  await tab.until(() => (tab.model(dialogs) as Json)?.dialog);
  const { dialog } = tab.model(dialogs) as Json;
  expect(dialog.inputs[0].options).toContainEqual({ value: SHELF, label: "shelf" });
  await tab.act(dialogs, "answer", { id: dialog.id, choice: "ok", values: { folder: SHELF } });
  await chosen;
  await tab.until(() => model().places.length);
  expect(model().places[0].uri).toBe(SHELF);
}, 60_000);

/** Presses Undo in the notification that says `said`, on `user`'s page. */
async function undo(tab: Subscriber, user: string, said: string) {
  const box = dialogsView(user);
  // biome-ignore lint/suspicious/noExplicitAny: a view's data
  const notice = (): any => tab.model(box)?.notifications?.find((n: any) => n.message === said);
  await tab.until(() => notice());
  const [{ label, command, args }] = notice().actions;
  expect(label).toBe("Undo");
  await tab.act(box, "run", { command, args });
}

/** Answers the question on `user`'s page, once it is there: `title` is its title. */
async function answer(tab: Subscriber, user: string, title: string, choice = "yes") {
  const box = dialogsView(user);
  // biome-ignore lint/suspicious/noExplicitAny: a view's data
  const dialog = (): any => tab.model(box)?.dialog;
  await tab.until(() => dialog()?.title === title);
  await tab.act(box, "answer", { id: dialog().id, choice, values: {} });
}

test("a repository removed comes back by Undo where it was", async () => {
  const { app, m } = await setUp();
  const tab = new Subscriber("tab", await app.connect());
  await app.run(ShowWorkbench);
  for (const uri of [`${SHELF}/a`, `${SHELF}/b`]) await m.addRepository({ uri });
  await app.run(ShowWorkbench);
  const kept = m.removeRepository({ uri: `${SHELF}/a` });
  await answer(tab, "alice", `Remove the repository ${SHELF}/a?`, "cancel");
  expect((await kept).repositories).toHaveLength(2);
  await m.removeRepository({ uri: `${SHELF}/a`, confirm: false });
  await undo(tab, "alice", `Repository removed: ${SHELF}/a`);
  await expect
    .poll(async () => (await m.listRepositories({})).repositories.map((r) => r.uri))
    .toEqual([`${SHELF}/a`, `${SHELF}/b`]);
});
