// An app runtime's lifecycle (statewalker-root#741): features and fragments installed and removed,
// fragments added because another requires them, an application upgrade the owner accepts, the
// removal window, and export / import. Everything through the in-process host (seam 1).

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { localHost } from "@statewalker/core.host.node";
import { type Application, type Feature, newCatalog } from "@statewalker/core.sdk";
import type { DoSqlStorage } from "@statewalker/db-sqlite-do";
import { ID as IMAGE } from "@statewalker/fragment.image/api";
import { ID as MARKDOWN } from "@statewalker/fragment.markdown/api";
import { AddNote, ListNotes, ID as NOTES } from "@statewalker/fragment.notes/api";
import { ID as PDF } from "@statewalker/fragment.pdf/api";
import { ID as EXPLORER } from "@statewalker/system.explorer/api";
import { ID as FILES } from "@statewalker/system.files/api";
import { ID as L10N } from "@statewalker/system.l10n/api";
import { ID as WORKBENCH } from "@statewalker/system.workbench/api";
import { afterEach, expect, test, vi } from "vitest";
import { notesApp } from "../application.ts";
import { catalog as appCatalog } from "../catalog.ts";

const DOCS = "org.example.feature.docs";
const MEDIA = "org.example.feature.media";
const LAB = "org.example.app.lab";

const docs: Feature = { id: DOCS, version: "1.0.0", includes: [MARKDOWN, PDF] };
const media: Feature = {
  id: MEDIA,
  version: "1.0.0",
  includes: [IMAGE, PDF],
  settings: { [`${MARKDOWN}/theme`]: "media-dark" },
};
const lab1: Application = {
  id: LAB,
  version: "1.0.0",
  fragments: [FILES, L10N, WORKBENCH, EXPLORER],
  features: [DOCS],
};
const lab2: Application = { ...lab1, version: "1.1.0", features: [DOCS, MEDIA] };
/** An application without the files fragment: what requires it brings it in. */
const bare: Application = {
  id: "org.example.app.bare",
  version: "1.0.0",
  fragments: [L10N, WORKBENCH],
};

const fragments = [...appCatalog.fragments.values()];
const v1 = newCatalog([notesApp, lab1, bare], fragments, [docs, media]);
const v2 = newCatalog([notesApp, lab1, lab2, bare], fragments, [docs, media]);

interface Described {
  id: string;
  formatVersion: number;
  application: { id: string; version: string };
  overlay: { add: string[]; exclude: string[] };
  mounts: unknown[];
  projects: unknown[];
  fragments: string[];
  features: string[];
  required: Record<string, string[]>;
  upgrade?: { from: string; to: string };
  removed?: { at: string; purgeAt: string };
}

/** Hosts over one data directory: a second host is the same machine after a redeploy (the one
 * before it stopped first). */
function machine() {
  const data = mkdtempSync(`${tmpdir()}/notes-lifecycle-`);
  let last: Host | undefined;
  return {
    host: async (catalog = v1, env?: Record<string, string>) => {
      await last?.close();
      last = localHost(catalog, { data, ...(env ? { env } : {}) });
      return last;
    },
  };
}

type Host = ReturnType<typeof localHost>;
const on = (h: Host, name: string) => ({
  api: (method: string, ...args: unknown[]) => h.api("runtime", name, method, ...args),
  describe: () => h.api("runtime", name, "describe") as Promise<Described>,
});

afterEach(() => {
  vi.useRealTimers();
});

// ---- install and remove -------------------------------------------------------------------------

test("an application's features bring their fragments", async () => {
  const lab = on(await machine().host(), "alice/lab");
  await lab.api("create", { id: "alice/lab", owner: "alice", application: LAB });
  const d = await lab.describe();
  expect(d.formatVersion).toBe(2);
  expect(d.features).toEqual([DOCS]);
  expect(d.fragments).toEqual(expect.arrayContaining([FILES, MARKDOWN, PDF]));
  expect(d.fragments).not.toContain(IMAGE);
});

test("installing a feature adds its fragments; removing it drops only what nothing else includes", async () => {
  const lab = on(await machine().host(), "alice/lab");
  await lab.api("create", { id: "alice/lab", owner: "alice", application: LAB });
  await lab.api("install", MEDIA);
  let d = await lab.describe();
  expect(d.overlay.add).toEqual([MEDIA]);
  expect(d.fragments).toEqual(expect.arrayContaining([IMAGE, PDF, MARKDOWN]));

  // docs is the application's: excluded; PDF stays, media includes it too
  await lab.api("remove", DOCS);
  d = await lab.describe();
  expect(d.overlay.exclude).toEqual([DOCS]);
  expect(d.features).toEqual([MEDIA]);
  expect(d.fragments).not.toContain(MARKDOWN);
  expect(d.fragments).toEqual(expect.arrayContaining([IMAGE, PDF]));

  // media was the overlay's own: it leaves the overlay, and PDF and the image go with it
  await lab.api("remove", MEDIA);
  d = await lab.describe();
  expect(d.overlay.add).toEqual([]);
  expect(d.fragments).not.toContain(PDF);
  expect(d.fragments).not.toContain(IMAGE);

  // installing an excluded feature takes it out of the exclusions
  await lab.api("install", DOCS);
  d = await lab.describe();
  expect(d.overlay).toEqual({ add: [], exclude: [] });
  expect(d.fragments).toEqual(expect.arrayContaining([MARKDOWN, PDF]));
});

test("a fragment another one requires is added, and goes when nothing requires it", async () => {
  const rt = on(await machine().host(), "alice/bare");
  await rt.api("create", { id: "alice/bare", owner: "alice", application: bare.id });
  expect((await rt.describe()).fragments).not.toContain(FILES);

  await rt.api("install", PDF);
  let d = await rt.describe();
  expect(d.overlay.add).toEqual([PDF]); // the overlay names only what the user chose
  expect(d.fragments).toEqual(expect.arrayContaining([PDF, FILES]));
  expect(d.required).toEqual({ [FILES]: [PDF] });

  // still required: refused, and nothing changes
  await expect(rt.api("remove", FILES)).rejects.toThrow(`"${FILES}" is required by "${PDF}"`);
  expect((await rt.describe()).fragments).toContain(FILES);

  await rt.api("remove", PDF);
  d = await rt.describe();
  expect(d.fragments).not.toContain(FILES);
  expect(d.required).toEqual({});
});

test("a required fragment installed by the user stays when nothing requires it any more", async () => {
  const rt = on(await machine().host(), "alice/bare");
  await rt.api("create", { id: "alice/bare", owner: "alice", application: bare.id });
  await rt.api("install", PDF);
  await rt.api("install", FILES);
  await rt.api("remove", PDF);
  expect((await rt.describe()).fragments).toContain(FILES);
});

test("an unknown id is refused", async () => {
  const rt = on(await machine().host(), "alice/lab");
  await rt.api("create", { id: "alice/lab", owner: "alice", application: LAB });
  await expect(rt.api("install", "org.example.nothing")).rejects.toThrow(
    'No fragment or feature "org.example.nothing"',
  );
});

// ---- upgrade ------------------------------------------------------------------------------------

test("a newer application is offered, never applied until accepted; accepting keeps the overlay", async () => {
  const m = machine();
  const before = on(await m.host(v1), "alice/lab");
  await before.api("create", { id: "alice/lab", owner: "alice", application: LAB });
  await before.api("install", MARKDOWN); // already in: no change
  await before.api("remove", PDF); // excluded by the user

  // the host is redeployed with lab 1.1.0, which adds the media feature
  const after = on(await m.host(v2), "alice/lab");
  let d = await after.describe();
  expect(d.application.version).toBe("1.0.0");
  expect(d.upgrade).toEqual({ from: "1.0.0", to: "1.1.0" });
  expect(d.fragments).not.toContain(IMAGE);

  expect(await after.api("upgrade")).toMatchObject({ from: "1.0.0", to: "1.1.0" });
  d = await after.describe();
  expect(d.application.version).toBe("1.1.0");
  expect(d.upgrade).toBeUndefined();
  expect(d.features).toEqual([DOCS, MEDIA]);
  expect(d.fragments).toContain(IMAGE); // the new baseline feature
  expect(d.fragments).not.toContain(PDF); // still excluded, though media includes it
  expect(d.overlay.exclude).toEqual([PDF]);
  // the new feature's setting defaults apply
  expect(
    await (await m.host(v2)).api(
      "runtime",
      "alice/lab",
      "setting",
      "workspace://alice/lab",
      `${MARKDOWN}/theme`,
    ),
  ).toEqual({
    value: "media-dark",
    from: "feature",
  });
});

test("an upgrade keeps a baseline feature the user excluded out", async () => {
  const m = machine();
  await on(await m.host(v1), "alice/lab").api("create", {
    id: "alice/lab",
    owner: "alice",
    application: LAB,
  });
  const rt = on(await m.host(v2), "alice/lab");
  await rt.api("remove", MEDIA); // not in 1.0.0 yet: excluded ahead of the upgrade
  await rt.api("upgrade");
  const d = await rt.describe();
  expect(d.features).toEqual([DOCS]);
  expect(d.fragments).not.toContain(IMAGE);
});

test("upgrading at the newest version changes nothing", async () => {
  const rt = on(await machine().host(v2), "alice/lab");
  await rt.api("create", { id: "alice/lab", owner: "alice", application: LAB });
  expect(await rt.api("upgrade")).toEqual({ from: "1.1.0", to: "1.1.0" });
});

// ---- removal ------------------------------------------------------------------------------------

/** Signs in `user` and calls the public API of `name` as them; resolves to the HTTP reply. */
async function asUser(h: Host, user: string, name: string, method: string, ...args: unknown[]) {
  const token = await h.login(user);
  const res = await h.fetch(
    new Request(`http://local/api/runtime/${method}`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify({ name, args }),
    }),
  );
  return { status: res.status, body: (await res.json()) as { value?: unknown; error?: string } };
}

test("only the owner removes an app runtime; it is not routable, and is restorable in its window", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-01T00:00:00Z"));
  const h = await machine().host();
  await asUser(h, "alice", "alice/notes", "create", {
    id: "alice/notes",
    owner: "alice",
    application: notesApp.id,
  });
  await asUser(h, "alice", "alice/notes", "share", "bob", "admin");

  expect((await asUser(h, "bob", "alice/notes", "removeRuntime")).status).toBe(403);
  const removed = await asUser(h, "alice", "alice/notes", "removeRuntime");
  expect(removed.body.value).toEqual({
    at: "2026-12-01T00:00:00.000Z",
    purgeAt: "2026-12-31T00:00:00.000Z",
  });

  // not routable: every call and connection answers as if it did not exist
  for (const user of ["alice", "bob"]) {
    const reply = await asUser(h, user, "alice/notes", "describe");
    expect(reply.status).toBe(404);
  }
  await expect(h.connectWith(await h.login("alice"), "alice/notes")).rejects.toMatchObject({
    status: 404,
  });
  expect((await asUser(h, "bob", "alice/notes", "restoreRuntime")).status).toBe(404);

  vi.setSystemTime(new Date("2026-12-30T00:00:00Z"));
  expect((await asUser(h, "alice", "alice/notes", "restoreRuntime")).status).toBe(200);
  expect((await asUser(h, "bob", "alice/notes", "describe")).status).toBe(200);
});

test("after the window an alarm deletes the fragment instances and their storage", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-01T00:00:00Z"));
  const m = machine();
  const h = await m.host(v1, { RUNTIME_REMOVAL_DAYS: "7" }); // host policy: a shorter window
  const rt = on(h, "alice/notes");
  await rt.api("create", { id: "alice/notes", owner: "alice", application: notesApp.id });
  await h.api(
    "runtime",
    "alice/notes",
    "call",
    "resource://notes/a.md",
    "system.files/content",
    "write",
    ["# A"],
  );
  await h.api(
    "runtime",
    "alice/notes",
    "call",
    "resource://notes/a.md",
    "system.files/content",
    "text",
  );
  const instance = `fragment:alice/notes/${FILES}`;
  expect(h.disk(instance) !== undefined).toBe(true);
  expect(await h.api("fragment", `alice/notes/${FILES}`, "stats")).toMatchObject({
    keys: expect.any(Array),
  });

  const { purgeAt } = (await rt.api("removeRuntime")) as { purgeAt: string };
  expect(purgeAt).toBe("2026-12-08T00:00:00.000Z");
  expect(h.alarms()).toEqual({ "runtime:alice/notes": Date.parse(purgeAt) });

  // not due yet: nothing fires; an alarm fired early keeps the data and is set again
  await h.runAlarms(Date.parse("2026-12-05T00:00:00Z"));
  await h.api("runtime", "alice/notes", "alarm");
  expect(tables(h.disk(instance))).not.toEqual([]);
  expect(h.alarms()).toEqual({ "runtime:alice/notes": Date.parse(purgeAt) });

  vi.setSystemTime(new Date("2026-12-08T00:00:01Z"));
  await h.runAlarms();
  expect(tables(h.disk(instance))).toEqual([]);
  expect(tables(h.disk("runtime:alice/notes"))).toEqual([]); // as if never created
  await expect(rt.describe()).rejects.toThrow("App runtime not created");
  await expect(rt.api("restoreRuntime")).rejects.toThrow("App runtime not created");
  // the id is free again
  await rt.api("create", { id: "alice/notes", owner: "alice", application: notesApp.id });
  expect(
    await h.api(
      "runtime",
      "alice/notes",
      "call",
      "resource://notes/a.md",
      "system.files/content",
      "text",
    ),
  ).toBeUndefined();
});

/** The tables of a Durable Object's storage that hold rows. */
const tables = (disk: DoSqlStorage | undefined) =>
  disk?.sql
    .exec(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'",
    )
    .toArray()
    .map((r) => String(r.name))
    .filter((t) => Number(disk.sql.exec(`SELECT count(*) AS n FROM "${t}"`).toArray()[0].n) > 0) ??
  [];

// ---- export and import --------------------------------------------------------------------------

test("an export holds the document and the data, no secret; an import under a new id reads it back", async () => {
  const h = await machine().host();
  const src = on(h, "alice/notes");
  await src.api("create", {
    id: "alice/notes",
    owner: "alice",
    application: notesApp.id,
    projects: ["notes", "work"],
  });
  await src.api("install", IMAGE);
  await h.api(
    "runtime",
    "alice/notes",
    "call",
    "resource://notes/a.md",
    "system.files/content",
    "write",
    ["# A"],
  );
  await h.api(
    "runtime",
    "alice/notes",
    "call",
    "resource://work/deep/b.md",
    "system.files/content",
    "write",
    ["# B"],
  );
  await h.api(
    "runtime",
    "alice/notes",
    "setSetting",
    "workspace://alice/notes",
    `${MARKDOWN}/theme`,
    "sepia",
  );
  await h.api(
    "runtime",
    "alice/notes",
    "setSetting",
    "project://work",
    `${MARKDOWN}/theme`,
    "dark",
  );
  await h.api(
    "runtime",
    "alice/notes",
    "setSetting",
    "workspace://alice/notes",
    "org.example.s3/key",
    "vault:s3/acme",
  );
  await src.api("share", "bob", "read");

  const doc = (await src.api("exportRuntime")) as Record<string, unknown>;
  expect(doc).toMatchObject({ formatVersion: 2, application: { id: notesApp.id } });
  expect(doc.data).toBeUndefined();
  expect(JSON.stringify(doc)).not.toMatch(/alice|bob/); // no owner, members or tokens

  const bundle = (await src.api("exportRuntime", { data: true })) as Record<string, unknown>;
  expect(bundle.data).toMatchObject({ [FILES]: expect.anything() });
  const json = JSON.stringify(bundle);
  expect(JSON.parse(json)).toEqual(bundle); // plain JSON
  expect(json).toContain('"vault:s3/acme"'); // a secret only as its reference

  const copy = on(h, "carol/copy");
  await copy.api("importRuntime", { id: "carol/copy", owner: "carol", bundle: JSON.parse(json) });
  const d = await copy.describe();
  expect(d).toMatchObject({ id: "carol/copy", owner: "carol", overlay: { add: [IMAGE] } });
  expect(d).not.toHaveProperty("access");
  const read = (uri: string) =>
    h.api("runtime", "carol/copy", "call", uri, "system.files/content", "text");
  expect(await read("resource://notes/a.md")).toBe("# A");
  expect(await read("resource://work/deep/b.md")).toBe("# B");
  const theme = (uri: string) =>
    h.api("runtime", "carol/copy", "setting", uri, `${MARKDOWN}/theme`);
  expect(await theme("workspace://carol/copy")).toMatchObject({ value: "sepia" });
  expect(await theme("project://work")).toMatchObject({ value: "dark" });
  // the copy is its own: a write there leaves the original as it was
  await h.api(
    "runtime",
    "carol/copy",
    "call",
    "resource://notes/a.md",
    "system.files/content",
    "write",
    ["#"],
  );
  expect(
    await h.api(
      "runtime",
      "alice/notes",
      "call",
      "resource://notes/a.md",
      "system.files/content",
      "text",
    ),
  ).toBe("# A");
});

test("an export or import carrying a secret value is refused", async () => {
  const h = await machine().host();
  const rt = on(h, "alice/notes");
  await rt.api("create", { id: "alice/notes", owner: "alice", application: notesApp.id });
  const bundle = (await rt.api("exportRuntime")) as { settings: Record<string, unknown> };
  bundle.settings = { workspace: { "system.s3/connection": { secret: "AKIA-plain" } } };
  await expect(
    on(h, "bob/copy").api("importRuntime", { id: "bob/copy", owner: "bob", bundle }),
  ).rejects.toThrow('A secret in clear at "settings.workspace.system.s3/connection.secret"');

  await h.api(
    "runtime",
    "alice/notes",
    "setSetting",
    "workspace://alice/notes",
    "system.s3/connection",
    {
      password: "hunter2",
    },
  );
  await expect(rt.api("exportRuntime")).rejects.toThrow("A secret in clear");
});

test("a flat setting named like a secret is refused; a project named like one is not", async () => {
  const h = await machine().host();
  const rt = on(h, "alice/notes");
  await rt.api("create", {
    id: "alice/notes",
    owner: "alice",
    application: notesApp.id,
    projects: ["notes", "secrets"],
  });
  await h.api(
    "runtime",
    "alice/notes",
    "call",
    "resource://secrets/a.md",
    "system.files/content",
    "write",
    ["# S"],
  );
  await h.api(
    "runtime",
    "alice/notes",
    "setSetting",
    "project://secrets",
    `${MARKDOWN}/theme`,
    "dark",
  );
  const bundle = (await rt.api("exportRuntime", { data: true })) as Record<string, unknown>;
  await on(h, "bob/copy").api("importRuntime", { id: "bob/copy", owner: "bob", bundle });
  expect(
    await h.api(
      "runtime",
      "bob/copy",
      "call",
      "resource://secrets/a.md",
      "system.files/content",
      "text",
    ),
  ).toBe("# S");

  await h.api(
    "runtime",
    "alice/notes",
    "setSetting",
    "workspace://alice/notes",
    "org.example.llm/apiKey",
    "sk-plain",
  );
  await expect(rt.api("exportRuntime")).rejects.toThrow(
    'A secret in clear at "settings.workspace.org.example.llm/apiKey"',
  );
  await h.api(
    "runtime",
    "alice/notes",
    "setSetting",
    "workspace://alice/notes",
    "org.example.llm/apiKey",
    "vault:llm/key",
  );
  expect(await rt.api("exportRuntime")).toMatchObject({
    settings: { workspace: { "org.example.llm/apiKey": "vault:llm/key" } },
  });
});

test("an import refuses a newer format and an id that exists", async () => {
  const h = await machine().host();
  const rt = on(h, "alice/notes");
  await rt.api("create", { id: "alice/notes", owner: "alice", application: notesApp.id });
  const bundle = (await rt.api("exportRuntime")) as Record<string, unknown>;
  await expect(
    on(h, "bob/copy").api("importRuntime", {
      id: "bob/copy",
      owner: "bob",
      bundle: { ...bundle, formatVersion: 3 },
    }),
  ).rejects.toThrow("format 3, newer than this platform's 2");
  await expect(
    rt.api("importRuntime", { id: "alice/notes", owner: "alice", bundle }),
  ).rejects.toThrow("App runtime alice/notes exists");
});

test("a document stored before formatVersion migrates forward on wake", async () => {
  const m = machine();
  const h = await m.host();
  await on(h, "alice/notes").api("create", {
    id: "alice/notes",
    owner: "alice",
    application: notesApp.id,
  });
  const disk = h.disk("runtime:alice/notes") as DoSqlStorage;
  const row = disk.sql.exec("SELECT v FROM kv WHERE k = 'config'").toArray()[0];
  // as the prototype stored it: no formatVersion, the mounts under `projects`
  const { formatVersion: _, mounts, projects: __, ...old } = JSON.parse(String(row.v));
  disk.sql.exec(
    "UPDATE kv SET v = ? WHERE k = 'config'",
    JSON.stringify({ ...old, projects: mounts, extra: 1 }),
  );
  h.sleep();
  const d = (await on(h, "alice/notes").describe()) as Described & { extra?: number };
  expect(d.formatVersion).toBe(2);
  expect(d.mounts).toEqual(["notes"]); // format 1's `projects` are the mounts
  expect(d.projects).toEqual([]);
  expect(d.extra).toBe(1); // unknown fields are kept
});

test("a fragment removed keeps its instance's data; removed with its data, the data goes (T4)", async () => {
  // no project here: the notes are the fragment's own data, not files
  const rt = on(await machine().host(), "alice/bare");
  await rt.api("create", { id: "alice/bare", owner: "alice", application: bare.id });
  await rt.api("install", NOTES);
  const notes = async () =>
    ((await rt.api("run", ListNotes.id, {})) as { notes: { text: string }[] }).notes.map(
      (n) => n.text,
    );
  await rt.api("run", AddNote.id, { text: "kept" });

  await rt.api("remove", NOTES);
  expect((await rt.describe()).fragments).not.toContain(NOTES);
  await rt.api("install", NOTES);
  expect(await notes()).toEqual(["kept"]);

  await rt.api("remove", NOTES, { deleteData: true });
  expect((await rt.describe()).fragments).not.toContain(NOTES);
  await rt.api("install", NOTES);
  expect(await notes()).toEqual([]);
  // a fragment still required is refused before anything is deleted
  await rt.api("install", PDF);
  await expect(rt.api("remove", FILES, { deleteData: true })).rejects.toThrow(/required/);
});

test("removing with data purges only what was named: a fragment that leaves as no longer required keeps its data (gate of #282)", async () => {
  const rt = on(await machine().host(), "alice/bare");
  await rt.api("create", { id: "alice/bare", owner: "alice", application: bare.id });
  await rt.api("install", PDF); // brings FILES, only required
  const DOC = "resource://notes/a.md";
  await rt.api("call", DOC, "system.files/content", "write", ["# A"]);
  await rt.api("remove", PDF, { deleteData: true });
  expect((await rt.describe()).fragments).not.toContain(FILES);
  await rt.api("install", PDF);
  expect(await rt.api("call", DOC, "system.files/content", "text")).toBe("# A");
});

test("a fragment removed without its data can have it deleted later; a purge is recorded as it succeeds", async () => {
  const rt = on(await machine().host(), "alice/bare");
  await rt.api("create", { id: "alice/bare", owner: "alice", application: bare.id });
  await rt.api("install", NOTES);
  await rt.api("run", AddNote.id, { text: "later" });
  await rt.api("remove", NOTES);
  // already out of the runtime: only its data goes, and the configuration is not touched again
  const before = await rt.describe();
  await rt.api("remove", NOTES, { deleteData: true });
  expect((await rt.describe()).overlay).toEqual(before.overlay);
  await rt.api("install", NOTES);
  expect(((await rt.api("run", ListNotes.id, {})) as { notes: unknown[] }).notes).toEqual([]);
});
