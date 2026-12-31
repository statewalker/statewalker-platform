// Identity and access (statewalker/statewalker-root#740, seam 1: the app runtime in process,
// every call through the edge). The access list gives roles to users and teams; path rules hide
// paths or make them read-only, for the runtime and per project; the runtime checks the URIs a
// call names and drops hidden ones from what it answers (replies and view frames); an instance
// holding derived data checks its URIs with `access/check`; consent is per app runtime.

import { Subscriber } from "@statewalker/core.host/testing";
import { localHost } from "@statewalker/core.host.node";
import {
  adapter,
  adapterToken,
  command,
  commandToken,
  defineFragment,
  defineServer,
  forward,
  newCatalog,
} from "@statewalker/core.sdk";
import { issueToken } from "@statewalker/core.sdk/access/tokens";
import { s } from "@statewalker/core.sdk/schema";
import { ID as IMAGE } from "@statewalker/fragment.image/api";
import { OutlineOf, RecentOf } from "@statewalker/fragment.markdown/api";
import { ShowExplorer } from "@statewalker/system.explorer/api";
import {
  CopyTo,
  Delete,
  EditMount,
  ListFiles,
  Mount,
  MoveTo,
  OpenResource,
  ReadFile,
  StatFile,
  WriteFile,
} from "@statewalker/system.files/api";
import { expect, test } from "vitest";
import { catalog as base } from "../catalog.ts";

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
type Json = any;
const FILES_APP = "org.statewalker.app.files";
const RT = "alice/files";
const PLAN = "resource://notes/docs/private/plan.md";
const README = "resource://notes/docs/readme.md";
const FIXED = "resource://notes/docs/fixed/terms.md";

/** A fragment that answers with URIs it never checks: the runtime's safety net must drop them. */
const LEAKY = "org.statewalker.leaky";
const leakyServer = defineServer({
  // derived data in an instance that does not filter it
  everything: () => [README, PLAN],
  // derived data in one that does: the batched access/check for the envelope's principal
  checked: async ({ access, envelope }) => {
    const seen = await access.check([README, PLAN]);
    return {
      for: envelope.principal ?? null,
      uris: [README, PLAN].filter((u) => seen[u] !== "hidden"),
    };
  },
});
/** Its gateway, as the caller (the `checked` read names them). */
const Leaky = adapterToken<{
  everything(): Promise<string[]>;
  checked(): Promise<{ for: string | null; uris: string[] }>;
}>(`${LEAKY}/server`);
const leaky = defineFragment({
  id: LEAKY,
  server: leakyServer,
  contributes: [
    adapter(Leaky, forward("everything", "checked")),
    command(
      commandToken(`${LEAKY}/all`, {
        title: "All",
        access: "read",
        input: s.json<object>({ type: "object" }),
      }),
      async (ctx) => ({
        uris: await ctx.get(Leaky).everything(),
        first: PLAN,
        text: `see ${PLAN}`,
      }),
    ),
    command(
      commandToken(`${LEAKY}/one`, {
        title: "One",
        access: "read",
        input: s.json<object>({ type: "object" }),
      }),
      async () => PLAN,
    ),
    command(
      commandToken(`${LEAKY}/checked`, {
        title: "Checked",
        access: "read",
        input: s.json<object>({ type: "object" }),
      }),
      async (ctx) => ctx.get(Leaky).checked(),
    ),
  ],
});
const catalog = newCatalog(
  [...base.applications.values()],
  [...base.fragments.values(), leaky as never],
);

const setup = async () => {
  const h = localHost(catalog, { debug: true });
  const call = async (token: string, method: string, name: string, ...args: unknown[]) => {
    const res = await h.fetch(
      new Request(`http://local/api/runtime/${method}`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ name, args }),
      }),
    );
    return { status: res.status, ...((await res.json()) as Json) };
  };
  const run = (token: string, id: string, args: unknown, name = RT) =>
    call(token, "run", name, id, args);
  const content = (token: string, uri: string, name = RT) =>
    h.fetch(
      new Request(
        `http://local/api/runtime/content?name=${encodeURIComponent(name)}&uri=${encodeURIComponent(uri)}`,
        { headers: { authorization: `Bearer ${token}` } },
      ),
    );
  const token = (user: string, teams: string[] = []) =>
    issueToken(h.env.AUTH_SECRET_KEY as string, user, { teams });
  const alice = await h.login("alice");
  return { h, call, run, content, token, alice };
};

/** alice/files with a readme, a private plan and a fixed file; bob a viewer, carol an editor. */
const shared = async () => {
  const s = await setup();
  const { call, run, alice } = s;
  expect(
    (await call(alice, "create", RT, { id: RT, owner: "alice", application: FILES_APP })).status,
  ).toBe(200);
  for (const [uri, text] of [
    [README, "# Readme"],
    [PLAN, "# Plan\n## Secret"],
    [FIXED, "# Terms"],
  ])
    expect((await run(alice, WriteFile.id, { uri, text })).status).toBe(200);
  expect((await call(alice, "install", RT, LEAKY)).status).toBe(200);
  expect((await call(alice, "share", RT, "bob", "viewer")).status).toBe(200);
  expect((await call(alice, "share", RT, "carol", "editor")).status).toBe(200);
  const rules = [
    { path: "resource://notes/docs/private", mode: "hidden", role: "editor" },
    { path: "resource://notes/docs/private", mode: "hidden", role: "viewer" },
    { path: "resource://notes/docs/fixed", mode: "read" },
  ];
  expect((await call(alice, "setRules", RT, rules)).status).toBe(200);
  return { ...s, bob: s.token("bob"), carol: s.token("carol") };
};

test("roles: a viewer cannot write; an editor writes but cannot change access, rules or consent", async () => {
  const { call, run, alice, bob, carol } = await shared();
  const described = await call(alice, "describe", RT);
  expect(described.value.access).toEqual({ bob: "read", carol: "write" });
  const note = { uri: "resource://notes/new.md", text: "x" };
  expect((await run(bob, WriteFile.id, note)).status).toBe(403);
  expect((await run(bob, ReadFile.id, { uri: README })).value.text).toBe("# Readme");
  expect((await run(carol, WriteFile.id, note)).status).toBe(200);
  expect((await call(carol, "share", RT, "carol", "owner")).status).toBe(403);
  expect((await call(carol, "setRules", RT, [])).status).toBe(403);
  expect((await call(carol, "consent", RT, IMAGE, "block")).status).toBe(403);
  expect((await call(carol, "install", RT, "org.statewalker.pdf")).status).toBe(403);
  // a role the access list does not know is refused, and nothing changes
  expect((await call(alice, "share", RT, "eve", "root")).status).toBeGreaterThanOrEqual(400);
  expect((await call(alice, "describe", RT)).value.access).toEqual({ bob: "read", carol: "write" });
});

test("teams: a team owns a runtime or holds a role in one; its membership comes from the token", async () => {
  const { call, run, token } = await setup();
  const dave = token("dave", ["staff"]);
  const erin = token("erin", ["staff"]);
  const frank = token("frank");
  const wiki = "staff/wiki";
  expect(
    (await call(dave, "create", wiki, { id: wiki, owner: "staff", application: FILES_APP })).status,
  ).toBe(200);
  expect((await call(erin, "share", wiki, "editors", "editor")).status).toBe(200); // any member owns
  expect((await call(frank, "describe", wiki)).status).toBe(403);
  const gina = token("gina", ["editors"]);
  expect(
    (await run(gina, WriteFile.id, { uri: "resource://notes/a.md", text: "a" }, wiki)).status,
  ).toBe(200);
  expect((await call(gina, "share", wiki, "gina", "owner")).status).toBe(403);
});

test("hidden paths are missing from listings, reads, derived views and copies", async () => {
  const { h, call, run, content, alice, carol } = await shared();
  const names = async (token: string, uri: string) =>
    ((await run(token, ListFiles.id, { uri })).value?.entries ?? []).map((e: Json) => e.name);
  expect(await names(alice, "resource://notes/docs")).toEqual(
    expect.arrayContaining(["readme.md", "private", "fixed"]),
  );
  expect(await names(carol, "resource://notes/docs")).not.toContain("private");
  expect((await run(carol, ListFiles.id, { uri: "resource://notes/docs/private" })).status).toBe(
    404,
  );
  expect((await run(carol, ReadFile.id, { uri: PLAN })).status).toBe(404);
  expect((await run(carol, StatFile.id, { uri: PLAN })).status).toBe(404);
  // a derived view over the hidden file (markdown's outline, its html rendition) is not reachable
  expect((await run(carol, OutlineOf.id, { uri: PLAN })).status).toBe(404);
  expect((await content(carol, PLAN)).status).toBe(404);
  expect((await content(carol, PLAN.replace("resource:", "resource+html:"))).status).toBe(404);
  expect((await run(carol, OutlineOf.id, { uri: README })).status).toBe(200);
  // nor writable: an editor cannot create a file in a hidden folder
  expect((await run(carol, WriteFile.id, { uri: `${PLAN}.bak`, text: "x" })).status).toBe(404);

  // a copy of a folder holding a hidden one walks through the caller's storage: the hidden part
  // is never read, so it never lands where the editor can see it
  const copied = await run(carol, CopyTo.id, {
    from: ["resource://notes/docs"],
    to: "resource://notes",
  });
  expect(copied.status).toBe(200);
  expect(
    (await run(alice, ListFiles.id, { uri: "resource://notes/docs copy" })).value.entries.map(
      (e: Json) => e.name,
    ),
  ).not.toContain("private");

  // a folder holding what she cannot see is neither moved nor deleted by her
  expect(
    (await run(carol, Delete.id, { uri: "resource://notes/docs", confirm: false })).status,
  ).toBe(403);
  expect(
    (
      await run(carol, MoveTo.id, {
        from: ["resource://notes/docs"],
        to: "resource://notes/docs copy",
      })
    ).status,
  ).toBe(403);
  expect((await run(alice, ReadFile.id, { uri: PLAN })).value.text).toContain("Secret");

  // read-only paths: read, never written (content route, a command, a copy into them)
  expect((await run(carol, ReadFile.id, { uri: FIXED })).value.text).toBe("# Terms");
  expect((await run(carol, WriteFile.id, { uri: FIXED, text: "changed" })).status).toBe(403);
  const put = await h.fetch(
    new Request(
      `http://local/api/runtime/content?name=${encodeURIComponent(RT)}&uri=${encodeURIComponent(FIXED)}`,
      {
        method: "PUT",
        body: "changed",
        headers: { authorization: `Bearer ${carol}` },
      },
    ),
  );
  expect(put.status).toBe(403);
  expect(
    (await run(carol, CopyTo.id, { from: [README], to: "resource://notes/docs/fixed" })).status,
  ).toBe(403);
  expect((await run(alice, ReadFile.id, { uri: FIXED })).value.text).toBe("# Terms");
  // the owner is not named by these rules: they see and write everything
  expect((await run(alice, ReadFile.id, { uri: PLAN })).value.text).toContain("Secret");
  expect((await call(alice, "describe", RT)).status).toBe(200);
});

test("project rules travel with the project's declaration", async () => {
  const { call, run, token, alice } = await setup();
  const rt = "alice/wiki";
  const projects = [
    { name: "wiki", mountPoint: "wiki", rules: [{ path: "hr", mode: "hidden", user: "staff" }] },
  ];
  expect(
    (await call(alice, "create", rt, { id: rt, owner: "alice", application: FILES_APP, projects }))
      .status,
  ).toBe(200);
  await run(alice, WriteFile.id, { uri: "resource://wiki/hr/pay.md", text: "x" }, rt);
  await run(alice, WriteFile.id, { uri: "resource://wiki/home.md", text: "x" }, rt);
  await call(alice, "share", rt, "staff", "viewer");
  const dave = token("dave", ["staff"]);
  const listed = await run(dave, ListFiles.id, { uri: "resource://wiki" }, rt);
  expect(listed.value.entries.map((e: Json) => e.name)).toEqual(["home.md"]);
  expect((await run(dave, ReadFile.id, { uri: "resource://wiki/hr/pay.md" }, rt)).status).toBe(404);
});

test("an instance with derived data checks its URIs; the runtime's safety net drops the rest", async () => {
  const { run, alice, carol, h } = await shared();
  // the markdown instance keeps the notes opened last; each caller hears only what they may read
  for (const uri of [README, PLAN])
    await h.api(
      "runtime",
      RT,
      "call",
      "resource://notes",
      "org.statewalker.markdown/recent",
      "opened",
      [uri],
    );
  expect((await run(alice, RecentOf.id, {})).value).toEqual([PLAN, README]);
  expect((await run(carol, RecentOf.id, {})).value).toEqual([README]);
  // an instance that checks: access/check for the envelope's principal
  expect((await run(carol, `${LEAKY}/checked`, {})).value).toEqual({
    for: "carol",
    uris: [README],
  });
  expect((await run(alice, `${LEAKY}/checked`, {})).value).toEqual({
    for: "alice",
    uris: [README, PLAN],
  });
  // a fragment that does not check: dropped from lists, nulled in fields, texts left alone
  expect((await run(carol, `${LEAKY}/all`, {})).value).toEqual({
    uris: [README],
    first: null,
    text: `see ${PLAN}`,
  });
  expect((await run(carol, `${LEAKY}/one`, {})).status).toBe(404);
  expect((await run(alice, `${LEAKY}/one`, {})).value).toBe(PLAN);
});

test("a shared view never shows a connection what its principal may not read", async () => {
  const { h, run, alice, carol } = await shared();
  expect((await run(alice, ShowExplorer.id, {})).status).toBe(200);
  const { surfaceId: hers } = (await run(carol, ShowExplorer.id, {})).value;
  expect((await run(alice, OpenResource.id, { uri: PLAN })).status).toBe(200);
  const own = new Subscriber("tab", await h.connectWith(alice, RT));
  const tab = new Subscriber("tab", await h.connectWith(carol, RT));
  await own.until(() => own.model(`editor:${PLAN}`));
  await tab.until(() => tab.model(hers)?.rows?.length);
  // nor is another's explorer hers to see
  expect(tab.surfaces()).not.toContain("explorer");
  const json = JSON.stringify(tab.surfaces().map((id) => [id, tab.model(id)]));
  expect(json).not.toContain("private");
  expect(tab.surfaces()).not.toContain(`editor:${PLAN}`);
  // an action naming a hidden URI is not run for her: it is refused, as a command is (404,
  // naming nothing), within the request (#365)
  const clicked = await Promise.race([
    tab.act(hers, "click", { uri: PLAN }),
    new Promise((r) => setTimeout(() => r("no answer"), 2000)),
  ]);
  expect(clicked).toEqual({ ok: false, error: "Not found" });
  // an action on a surface hidden from her is answered as one on a surface that is not there
  const onHidden = await tab.act(`editor:${PLAN}`, "save", {});
  const onMissing = await tab.act("editor:resource://notes/docs/none.md", "save", {});
  expect(onHidden).toEqual(onMissing);
  expect(JSON.stringify(tab.model(hers))).not.toContain("private");
  h.sleep();
});

test("an attached client hears of no change to a resource hidden from its user", async () => {
  const { h, call, run, alice, bob } = await shared();
  const heard = async (token: string) => {
    const uris: string[] = [];
    const port = (await h.connectWith(token, RT, "events")) as MessagePort;
    port.addEventListener("message", (e) => uris.push(JSON.parse(String(e.data)).uri));
    port.start();
    return uris;
  };
  const short = issueToken(h.env.AUTH_SECRET_KEY as string, "bob", { ttl: 1500 });
  const [own, theirs, expired] = [await heard(alice), await heard(bob), await heard(short)];
  await new Promise((r) => setTimeout(r, 2100)); // a date in a token holds whole seconds
  for (const uri of [PLAN, README]) await run(alice, WriteFile.id, { uri, text: "# Changed" });
  await expect.poll(() => own).toEqual(expect.arrayContaining([PLAN, README]));
  // a token that expired since it connected takes nothing from a member, and gives nothing more
  for (const uris of [theirs, expired]) {
    await expect.poll(() => uris).toContain(README);
    expect(uris.join()).not.toContain("private");
  }
  // rules as they stand now
  expect((await call(alice, "setRules", RT, [])).status).toBe(200);
  await run(alice, WriteFile.id, { uri: PLAN, text: "# Shown" });
  await expect.poll(() => theirs).toContain(PLAN);
});

test("consent is per app runtime: allowed in one, blocked in another", async () => {
  const { call, alice } = await setup();
  const notes = "alice/notes";
  const research = "alice/research";
  for (const id of [notes, research])
    expect(
      (
        await call(alice, "create", id, {
          id,
          owner: "alice",
          application: FILES_APP,
        })
      ).status,
    ).toBe(200);
  expect((await call(alice, "consent", notes, LEAKY, "allow")).status).toBe(200);
  expect((await call(alice, "consent", research, LEAKY, "block")).status).toBe(200);
  expect((await call(alice, "install", notes, LEAKY)).status).toBe(200);
  const refused = await call(alice, "install", research, LEAKY);
  expect(refused.status).toBe(403);
  expect(refused.error.message).toMatch(/blocked/);
  expect((await call(alice, "describe", notes)).value.consent).toEqual({ [LEAKY]: "allow" });
  expect((await call(alice, "describe", research)).value.consent).toEqual({ [LEAKY]: "block" });
  expect((await call(alice, "describe", research)).value.fragments).not.toContain(LEAKY);
  // blocking an installed fragment removes it; its data stays (fragment-lifecycle)
  expect((await call(alice, "consent", notes, LEAKY, "block")).status).toBe(200);
  expect((await call(alice, "describe", notes)).value.fragments).not.toContain(LEAKY);
});

test("review #237: another spelling of a URI is the same resource to the rules", async () => {
  const { h, run, content, carol, bob } = await shared();
  for (const uri of [
    "resource://notes/docs/x/../private/plan.md",
    "resource://notes/docs/./private/plan.md",
    "resource://notes/docs/%70rivate/plan.md",
    "resource+html://notes/docs/%70rivate/plan.md",
    // pass 2: an encoded slash or an empty segment, which the files layer resolves after decoding
    "resource://notes/docs/x/%2E%2E%2Fprivate/plan.md",
    "resource://notes/docs/%2E%2E%2Fdocs/private/plan.md",
    "resource://notes/docs//private/plan.md",
    "resource://notes/docs/%2Fprivate/plan.md",
  ]) {
    expect((await run(carol, ReadFile.id, { uri })).status).toBe(404);
    expect((await run(bob, OutlineOf.id, { uri })).status).toBe(404);
    expect((await content(carol, uri)).status).toBe(404);
  }
  for (const uri of [
    "resource://notes/docs/x/%2E%2E%2Ffixed/terms.md",
    "resource://notes/docs//fixed/terms.md",
    "resource://notes/docs/%2Ffixed/terms.md",
    "resource://notes/docs/%66ixed/terms.md",
    "resource://notes/docs/a/../fixed/terms.md",
  ])
    expect((await run(carol, WriteFile.id, { uri, text: "PWNED" })).status).toBe(403);
  h.sleep();
});

test("review #237: while rules exist, only an owner changes the mounts; the owner's move keeps them", async () => {
  const { run, alice, carol, bob } = await shared();
  expect((await run(carol, EditMount.id, { name: "notes", mountPoint: "elsewhere" })).status).toBe(
    403,
  );
  expect(
    (await run(carol, Mount.id, { name: "alias", backend: "sqlite", root: "notes" })).status,
  ).toBe(403);
  expect(
    (await run(bob, ReadFile.id, { uri: "resource://alias/docs/private/plan.md" })).status,
  ).not.toBe(200);
  // the owner moves the project: the rules follow it
  expect((await run(alice, EditMount.id, { name: "notes", mountPoint: "elsewhere" })).status).toBe(
    200,
  );
  expect(
    (await run(carol, ReadFile.id, { uri: "resource://elsewhere/docs/private/plan.md" })).status,
  ).toBe(404);
  expect(
    (await run(carol, WriteFile.id, { uri: "resource://elsewhere/docs/fixed/terms.md", text: "x" }))
      .status,
  ).toBe(403);
  expect(
    (await run(alice, ReadFile.id, { uri: "resource://elsewhere/docs/private/plan.md" })).value
      .text,
  ).toContain("Secret");
});

test("review #237: a folder holding read-only entries is neither deleted, moved nor replaced by an editor", async () => {
  const { call, run, alice, carol } = await shared();
  const LOCKED = "resource://notes/a/locked/terms.md";
  expect((await run(alice, WriteFile.id, { uri: LOCKED, text: "# Locked" })).status).toBe(200);
  const rules = (await call(alice, "describe", RT)).value.rules;
  await call(alice, "setRules", RT, [
    ...rules,
    { path: "resource://notes/a/locked", mode: "read" },
  ]);
  expect((await run(carol, Delete.id, { uri: "resource://notes/a", confirm: false })).status).toBe(
    403,
  );
  expect(
    (await run(carol, MoveTo.id, { from: ["resource://notes/a"], to: "resource://notes/docs" }))
      .status,
  ).toBe(403);
  // replacing a clashing folder removes it first
  await run(carol, WriteFile.id, { uri: "resource://notes/b/a/x.md", text: "x" });
  expect(
    (
      await run(carol, CopyTo.id, {
        from: ["resource://notes/b/a"],
        to: "resource://notes",
        onClash: "replace",
      })
    ).status,
  ).toBe(403);
  expect((await run(alice, ReadFile.id, { uri: LOCKED })).value.text).toBe("# Locked");
});
