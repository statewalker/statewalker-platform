// PROTOTYPE: one scenario, run on every host (scripts/run.ts, test/scenario.test.ts). Each step
// prints the state it changed and checks it. `api(kind, name, method, ...args)` reaches a Durable
// Object's `call(method, args)`; `restart()` puts every object to sleep (process restart on
// workerd / CellB). Adapter and command ids come from the fragments' api.ts (their tokens).

import assert from "node:assert/strict";
import { attenuate } from "@statewalker/core.access";
import type { Port } from "@statewalker/core.app-runtime";
import { apiPath, type Kind } from "@statewalker/core.app-runtime";
import { servePageFiles } from "@statewalker/core.app-runtime/page";
import { Subscriber } from "@statewalker/core.app-runtime/testing";
import type { CommandToken } from "@statewalker/core.kernel";
import { isRuntimeEvent, Vault } from "@statewalker/core.kernel";
import {
  createVault,
  seal,
  unlockVault,
  unseal,
  type VaultHeader,
  vaultAgent,
} from "@statewalker/core.page.browser/vault";
import { ID as IMAGE } from "@statewalker/fragment.image/api";
import {
  ID as MARKDOWN,
  Outline,
  OutlineOf,
  RecentNotes,
} from "@statewalker/fragment.markdown/api";
import {
  Drop,
  ID as EXPLORER,
  NewPanel,
  Properties,
  ShowExplorer,
} from "@statewalker/system.explorer/api";
import {
  Copy,
  CopyTo,
  Delete,
  Duplicate,
  EditorsFor,
  FileContent,
  ListFiles,
  Mount,
  Move,
  MoveTo,
  NewFile,
  NewFolder,
  OpenResource,
  OpenWith,
  Paste,
  ProjectFiles,
  ReadFile,
  Rename,
  StatFile,
  WriteFile,
} from "@statewalker/system.files/api";
import { LOCALE_SETTING } from "@statewalker/system.l10n/api";
import {
  AddConnection,
  EditConnection,
  ListConnections,
  RemoveConnection,
  TestConnection,
} from "@statewalker/system.s3/api";
import {
  SetLanguage,
  SetSetting,
  ShowSettings,
  ShowWorkbench,
  THEME_SETTING,
  ToggleTheme,
} from "@statewalker/system.workbench/api";
import { processesSteps } from "./processes.ts";

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON, checked by the asserts
type Json = any;
export type Api = (kind: Kind, name: string, method: string, ...args: unknown[]) => Promise<Json>;

type Fetcher = (request: Request) => Promise<Response>;

/** The user a runtime belongs to, by the scenario's names: "<user>/<name>". */
export const userOf = (runtime: string) => runtime.split("/")[0] ?? "";

/** Session tokens from an edge's development issuer (POST /auth/dev-login), one per user. */
export function devLogin(fetcher: Fetcher): (user: string) => Promise<string> {
  const tokens = new Map<string, Promise<string>>();
  return (user) => {
    let token = tokens.get(user);
    if (!token) {
      token = fetcher(
        new Request("http://local/auth/dev-login", {
          method: "POST",
          body: JSON.stringify({ user }),
        }),
      ).then(async (res) => ((await res.json()) as { token: string }).token);
      tokens.set(user, token);
    }
    return token;
  };
}

/** The scenario's calls as requests to an edge (@statewalker/core.edge): the runtime's public methods,
 * as the runtime's user (the name's first part), and everything it inspects by the debug routes
 * (the edge must serve them: DEBUG_API "1"). */
export const viaFetch =
  (fetcher: Fetcher, login = devLogin(fetcher)): Api =>
  async (kind, name, method, ...args) => {
    const res = await fetcher(
      new Request(`http://local${apiPath(kind, method, name)}`, {
        method: "POST",
        headers: { authorization: `Bearer ${await login(userOf(name))}` },
        body: JSON.stringify({ name, args }),
      }),
    );
    const body = (await res.json()) as { value?: unknown; error?: string };
    if (body.error) throw new Error(body.error);
    return body.value ?? undefined;
  };

export interface S3Target {
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** A folder of the bucket for this run (the hosts share the bucket). */
  prefix: string;
  /** Reads an object of the bucket directly (the S3 SDK on the host). */
  object(key: string): Promise<string | undefined>;
}

export interface Mounted {
  backend: string;
  root?: string;
  handle?: string;
  /** Reads a file the way the host sees it (fs on Node, OPFS in a browser), bypassing the platform. */
  onDisk(path: string): Promise<string>;
}

const APP = "org.statewalker.app.notes";
const A = "alice/notes";
const B = "bob/notes";
const R = "alice/research";
const README = "resource://notes/readme.md";
const THEME = `${MARKDOWN}/theme`;
const CONTENT = FileContent.id;

/** A one-page PDF saying `line`, all ASCII (so it travels as text), with exact xref offsets. */
export function minimalPdf(line: string): string {
  const stream = `BT /F1 24 Tf 72 720 Td (${line}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((body, i) => {
    const at = pdf.length;
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const at of offsets) pdf += `${String(at).padStart(10, "0")} 00000 n \n`;
  return `${pdf}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
}

/** `mounts`: the host's extra storages to try; their files are checked on the host's own disk. */
export async function scenario({
  api,
  connect,
  restart,
  mounts = [],
  s3,
  edge,
  log = console.log,
}: {
  api: Api;
  /** A subscriber connection to a runtime's view hub (a WebSocket, a MessagePort), or, `storage`,
   * a page's storage connection to it (what the page serves: its storages, its vault). */
  connect: (runtime: string, kind?: "runtime" | "events" | "storage") => Promise<Port>;
  restart: () => Promise<unknown>;
  mounts?: Mounted[];
  /** An S3 endpoint and a bucket the scenario may write under its own prefix (step 15). */
  s3?: S3Target;
  /** The edge itself, for the MCP step (16): its requests, and a session token per user. */
  edge?: { fetch: Fetcher; login: (user: string) => Promise<string> };
  log?: (line: string) => void;
}) {
  const rt = (name: string, method: string, ...args: unknown[]) =>
    api("runtime", name, method, ...args);
  const show = (label: string, value: unknown) => log(`   ${label}: ${JSON.stringify(value)}`);
  const step = (title: string) => log(`\n${title}`);

  step("1. Three app runtimes from one application template (overlay adds a fragment)");
  await rt(A, "create", { id: A, owner: "alice", application: APP });
  await rt(B, "create", { id: B, owner: "bob", application: APP });
  await rt(R, "create", {
    id: R,
    owner: "alice",
    application: APP,
    overlay: { add: ["org.statewalker.image"] },
    projects: ["notes", "photos"],
  });
  for (const id of [A, B, R])
    show(
      id,
      (({ fragments, projects }: Json) => ({ fragments, projects }))(await rt(id, "describe")),
    );
  assert.deepEqual((await rt(R, "describe")).fragments, [
    "system.files",
    "system.l10n",
    "system.workbench",
    "org.statewalker.markdown",
    "system.explorer",
    "org.statewalker.pdf",
    "org.statewalker.notes",
    IMAGE,
  ]);

  step("2. Write a resource; read it through views contributed by another fragment");
  await rt(A, "call", README, CONTENT, "write", ["# Hello\n\nWorld.\n\n## Next\n\nMore."]);
  const html = await rt(A, "open", `resource+html://notes/readme.md`);
  show("resource+html", html);
  assert.match(html.body, /<h1>Hello<\/h1>/);
  show("org.statewalker.markdown/outline", await rt(A, "call", README, Outline.id, "headings"));
  show(
    "system.files/project of project://notes (a FilesApi over webrun-files-rpc)",
    await rt(A, "call", "project://notes", ProjectFiles.id, "list"),
  );
  show(
    "org.statewalker.markdown/recent (workspace level, kept by the markdown instance)",
    await rt(A, "call", `workspace://${A}`, RecentNotes.id, "opened", [README]),
  );
  await rt(A, "call", README, CONTENT, "write", ["# Hello again"]);
  const html2 = await rt(A, "open", `resource+html://notes/readme.md`);
  show("after a write, the memoized view recomputes", html2.body);
  assert.match(html2.body, /Hello again/);

  step("3. Isolation: Bob runs the same application, with his own data");
  show(`${B} readme`, await rt(B, "call", README, CONTENT, "text"));
  assert.equal(await rt(B, "call", README, CONTENT, "text"), undefined);

  step("4. Settings by scope: fragment < application < profile < workspace < project");
  const where = async (name: string, uri = "project://notes") => rt(name, "setting", uri, THEME);
  show("default", await where(A));
  assert.equal((await where(A)).from, "application");
  await api("profile", "alice", "setSetting", THEME, "alice-dark");
  show("alice's profile set", { [A]: await where(A), [R]: await where(R), [B]: await where(B) });
  await rt(A, "setSetting", `workspace://${A}`, THEME, "workspace-sepia");
  show(`${A} workspace set`, await where(A));
  await rt(A, "setSetting", "project://notes", THEME, "project-contrast");
  show(`${A} project set`, await where(A));
  show(`${A} other project still sees`, await rt(A, "setting", `workspace://${A}`, THEME));
  assert.match(
    (await rt(A, "open", "resource+html://notes/readme.md")).body,
    /theme-project-contrast/,
  );
  assert.equal((await where(R)).value, "alice-dark");

  step("5. What a resource offers depends on its MIME type and on the runtime's fragments");
  for (const id of [A, R])
    await rt(id, "call", "resource://notes/photo.png", CONTENT, "write", ["PNG 1024x768"]);
  show(`${A} photo.png offers`, await rt(A, "adapters", "resource://notes/photo.png"));
  show(`${R} photo.png offers`, await rt(R, "adapters", "resource://notes/photo.png"));
  show(`${R} resource+thumb?w=256`, await rt(R, "open", "resource+thumb://notes/photo.png?w=256"));
  show(`${R} resource+meta`, await rt(R, "open", "resource+meta://notes/photo.png"));
  await assert.rejects(rt(A, "open", "resource+thumb://notes/photo.png"), /No view "thumb"/);

  step("6. Install and remove a fragment while the runtime runs (data is kept)");
  show("install", await rt(A, "install", IMAGE));
  show(`${A} resource+thumb?w=100`, await rt(A, "open", "resource+thumb://notes/photo.png?w=100"));
  show("remove", await rt(A, "remove", IMAGE));
  await assert.rejects(rt(A, "open", "resource+thumb://notes/photo.png"), /No view "thumb"/);
  show(
    "photo.png content still there",
    await rt(A, "call", "resource://notes/photo.png", CONTENT, "text"),
  );

  step("7. The vault: the profile stores ciphertext, only the client unlocks");
  const { header, key } = await createVault("correct horse");
  await api("profile", "alice", "vaultCreate", header);
  await api(
    "profile",
    "alice",
    "vaultPut",
    "system.s3/secret-key",
    await seal(key, "s3cr3t-value"),
  );
  const disk = await api("profile", "alice", "dump");
  show("profile storage", disk);
  assert.ok(!JSON.stringify(disk).includes("s3cr3t-value"));
  const sealed = await rt(A, "call", `workspace://${A}`, Vault.id, "sealed", [
    "system.s3/secret-key",
  ]);
  const unlocked = await unlockVault(
    (await api("profile", "alice", "vaultHeader")) as VaultHeader,
    "correct horse",
  );
  show(
    "the runtime hands the client the sealed value; the client opens it",
    await unseal(unlocked, sealed),
  );
  await assert.rejects(unlockVault(header, "wrong"), "a wrong password does not unlock");

  step("8. Laziness: fragment instances called since this wake");
  show(`${A} links`, (await rt(A, "describe")).links);

  step("9. Sleep (every object evicted), then wake on the next request");
  await restart();
  const html3 = await rt(A, "open", "resource+html://notes/readme.md");
  show("html after wake", html3.body);
  assert.match(html3.body, /theme-project-contrast/);
  const after = await rt(A, "describe");
  show(`${A} after wake`, { wakes: after.wakes, fragments: after.fragments, links: after.links });
  assert.ok(after.wakes >= 2);
  assert.deepEqual(
    Object.keys(after.links),
    ["system.files"],
    "only the files instance woke for an html view",
  );
  assert.ok(!after.fragments.includes(IMAGE), "the removal survived");
  show(`${R} thumb after wake`, await rt(R, "open", "resource+thumb://notes/photo.png?w=64"));
  show(
    "markdown instance (never called since the wake)",
    await api("fragment", `${A}/${MARKDOWN}`, "stats"),
  );

  step("10. UI as view objects: the runtime publishes, every connection gets the surfaces");
  const client = async (id: string, runtime = A) => new Subscriber(id, await connect(runtime));
  const tab = await client("tab");
  const agent = await client("agent"); // another tab or an agent: another connection
  const ok = async (outcome: Promise<{ ok: boolean; error?: string }>) =>
    assert.deepEqual(await outcome, { ok: true });
  const rowsOf = (c: Subscriber) => (c.model("explorer")?.rows ?? []).map((r: Json) => r.uri);
  const EXP = "explorer";
  const ED = `editor:${README}`;
  assert.deepEqual(await rt(A, "run", ShowExplorer.id, {}), { surfaceId: EXP });
  await tab.until(() => tab.model(EXP)?.rows);
  await agent.until(() => agent.model(EXP)?.rows);
  show("explorer rows (both connections)", rowsOf(agent));
  assert.ok(rowsOf(tab).includes(README));

  await ok(tab.act(EXP, "click", { uri: README, kind: "file" }));
  await agent.until(() => agent.model(ED)?.outline);
  show(
    "the tab clicked readme.md: the agent sees its editor",
    agent.components(ED).map((c) => c.id),
  );
  assert.ok(
    agent.components(ED).some((c) => c.id === "outline"),
    "the markdown editor",
  );
  const typed = "# Edited\n\n## In the page\n";
  await ok(tab.write(ED, "/text", typed));
  await agent.until(() => agent.model(ED).text === typed);
  show("the tab typed: the agent sees the draft", agent.model(ED).text);
  await ok(agent.act(ED, "save"));
  await tab.until(() => tab.model(ED).status === `Saved ${README}`);
  show(
    "the agent saved: the tab sees the outline",
    tab.model(ED).outline.map((h: Json) => h.text),
  );
  assert.deepEqual(
    tab.model(ED).outline.map((h: Json) => h.text),
    ["Edited", "In the page"],
  );
  assert.equal(await rt(A, "call", README, CONTENT, "text"), typed);
  await rt(A, "call", README, CONTENT, "write", ["# Written by a command\n"]);
  await tab.until(() => tab.model(ED).text === "# Written by a command\n");
  show("a write through the JSON API reloads the open editor", tab.model(ED).text);
  assert.deepEqual(await tab.write(ED, "/title", "x"), { ok: false, error: "title" }); // the app's, read-only

  await rt(A, "call", "resource://notes/todo.txt", CONTENT, "write", ["buy milk"]);
  await ok(tab.act(EXP, "click", { uri: "resource://notes/todo.txt", kind: "file" }));
  await agent.until(() => agent.model("editor:resource://notes/todo.txt"));
  show(
    "todo.txt opens in the fallback editor",
    agent.model("editor:resource://notes/todo.txt").title,
  );

  const research = await client("research", R);
  await rt(R, "run", OpenResource.id, { uri: "resource://notes/photo.png" });
  await research.until(() => research.model("editor:resource://notes/photo.png")?.info);
  show(
    `${R} photo.png opens in the image viewer`,
    research.model("editor:resource://notes/photo.png"),
  );

  await rt(A, "call", "resource://notes/paper.pdf", CONTENT, "write", [
    minimalPdf("Hello from a PDF"),
  ]);
  await ok(tab.act(EXP, "click", { uri: "resource://notes/paper.pdf", kind: "file" }));
  const PDF_ED = "editor:resource://notes/paper.pdf";
  await agent.until(() => agent.components(PDF_ED).length);
  const viewer = agent.components(PDF_ED).find((c) => c.component === "PdfViewer");
  show("paper.pdf opens in the PDF fragment's viewer", viewer);
  assert.equal(viewer?.uri, "resource://notes/paper.pdf");
  assert.match(
    atob(
      (
        await rt(A, "run", "system.files/read", {
          uri: "resource://notes/paper.pdf",
          encoding: "base64",
        })
      ).base64,
    ),
    /^%PDF-1\.4/,
  );
  show(
    "client halves the page loads",
    (await rt(A, "clientModules")).map((m: Json) => m.id),
  );

  step("10b. Attach: a client's snapshot, and the runtime's events on its own connection (#739)");
  const snapshot = await rt(A, "attach");
  assert.ok(snapshot.clients.some((c: Json) => c.id === MARKDOWN));
  assert.ok(snapshot.commands.some((c: Json) => c.id === OutlineOf.id && c.access === "read"));
  const heard: string[] = [];
  const events = await connect(A, "events");
  events.addEventListener("message", (e: { data: unknown }) => {
    const event = JSON.parse(String(e.data));
    if (isRuntimeEvent(event)) heard.push(event.uri);
  });
  (events as { start?(): void }).start?.();
  const same = (await rt(A, "run", ReadFile.id, { uri: README })).text;
  await rt(A, "run", WriteFile.id, { uri: README, text: same }); // the same text: no state changes
  for (let i = 0; i < 100 && !heard.includes(README); i++)
    await new Promise((r) => setTimeout(r, 50));
  assert.ok(heard.includes(README), `no resource-changed for ${README}: ${heard}`);
  show("an attached client's events after a write", heard);
  show(
    "its outline, by the command its client half proxies",
    await rt(A, "run", OutlineOf.id, { uri: README }),
  );

  step("11. The files commands: create, rename, move, copy-to, duplicate, delete, read, write");
  const run = <Args>(token: CommandToken<Args, unknown>, args: Args, on = A) =>
    rt(on, "run", token.id, args);
  const ROOT = "resource://notes";
  const DOCS = `${ROOT}/docs`;
  assert.deepEqual(await run(NewFolder, { uri: ROOT, name: "docs" }), { uri: DOCS });
  const PLAN = `${DOCS}/plan.md`;
  assert.deepEqual(await run(NewFile, { uri: DOCS, name: "plan.md" }), { uri: PLAN });
  await agent.until(() => rowsOf(agent).includes(PLAN) && agent.model(`editor:${PLAN}`));
  show("new folder docs, new file plan.md in it (opened, revealed)", {
    rows: rowsOf(agent),
    selected: agent.model(EXP).selected,
  });
  assert.equal(agent.model(EXP).selected, PLAN);
  const ROADMAP = `${DOCS}/roadmap.md`;
  await run(Rename, { uri: PLAN, name: "roadmap.md" });
  await agent.until(() => !agent.model(`editor:${PLAN}`) && agent.model(`editor:${ROADMAP}`));
  show(
    "renamed to roadmap.md: its editor followed",
    agent.surfaces().filter((id) => id.startsWith("editor:")),
  );
  await run(NewFolder, { uri: ROOT, name: "archive" });
  const MOVED = `${ROOT}/archive/roadmap.md`;
  assert.deepEqual(await run(Move, { from: ROADMAP, to: `${ROOT}/archive` }), { uri: MOVED });
  await agent.until(() => !rowsOf(agent).includes(ROADMAP));
  assert.deepEqual(await run(CopyTo, { from: [MOVED], to: `${ROOT}/archive` }), {
    done: [`${ROOT}/archive/roadmap copy.md`],
  });
  assert.deepEqual(await run(Duplicate, { uri: MOVED }), {
    uri: `${ROOT}/archive/roadmap copy 2.md`,
  });
  const archive = await run(ListFiles, { uri: `${ROOT}/archive` });
  show(
    "archive/ after move, copy-to (its own folder: a free name), duplicate",
    archive.entries.map((e: Json) => e.name),
  );
  assert.equal(archive.entries.length, 3);
  await assert.rejects(run(MoveTo, { from: [DOCS], to: DOCS }), /inside itself/);
  assert.deepEqual(await run(Delete, { uri: `${ROOT}/archive`, confirm: false }), {
    deleted: [`${ROOT}/archive`],
  });
  await agent.until(
    () => !rowsOf(agent).some((u: string) => u.includes("/archive") || u.endsWith("/plan.md")),
  );
  assert.equal(await rt(A, "call", MOVED, CONTENT, "exists"), false);
  assert.ok(!agent.surfaces().includes(`editor:${MOVED}`), "its editor closed");
  show("archive/ deleted, its open editor closed", rowsOf(agent));
  await assert.rejects(run(Rename, { uri: ROOT, name: "x" }), /root is not renamed/);

  await run(WriteFile, { uri: `${DOCS}/data.json`, text: '{"a":1}' });
  const read = await run(ReadFile, { uri: `${DOCS}/data.json` });
  show("write then read", read);
  assert.deepEqual([read.text, read.mimeType, read.size], ['{"a":1}', "application/json", 7]);
  assert.deepEqual(await run(StatFile, { uri: `${DOCS}/nothing` }), {
    uri: `${DOCS}/nothing`,
    exists: false,
  });
  assert.deepEqual(
    (await run(ListFiles, {})).entries.map((e: Json) => e.uri),
    [ROOT],
  );

  await run(Properties, { uri: README });
  await tab.until(() => tab.model("properties")?.uri === README);
  show(
    "File Properties of readme.md",
    tab.model("properties").lines.map((l: Json) => l.text),
  );
  assert.ok(tab.model("properties").lines.some((l: Json) => l.text === "Type: text/markdown"));
  const editors = (await run(EditorsFor, { uri: README })).editors;
  show("editors for readme.md", editors);
  // each editor is declared by its own fragment, with the name people know it by
  assert.deepEqual(editors[0], {
    id: "org.statewalker.markdown/editor",
    name: "Markdown Editor (source and preview)",
    source: "org.statewalker.markdown",
    default: true,
  });
  await run(OpenWith, { uri: README, editor: "system.files/text-editor" });
  const PLAIN = `${ED}#system.files/text-editor`;
  await agent.until(() => agent.model(PLAIN)?.title);
  show("readme.md also open as plain text", agent.model(PLAIN).title);
  await ok(agent.act(PLAIN, "close"));
  await tab.until(() => !tab.surfaces().includes(PLAIN));

  step("12. Projects on the host's storages (FilesApi backends registered by the host)");
  const { backends } = await rt(A, "describe");
  show("backends on this host", backends);
  for (const m of mounts) {
    assert.ok(backends.includes(m.backend), `${m.backend} is registered`);
    const name = `on-${m.backend}`;
    await run(Mount, { name, backend: m.backend, root: m.root, handle: m.handle });
    const uri = `resource://${name}/journal/today.md`;
    await run(WriteFile, { uri, text: "" });
    await run(OpenResource, { uri });
    await tab.until(() => tab.model(`editor:${uri}`));
    await ok(tab.write(`editor:${uri}`, "/text", `# Today on ${m.backend}\n`));
    await ok(tab.act(`editor:${uri}`, "save"));
    await tab.until(() => rowsOf(tab).includes(uri));
    show(`${name}`, {
      rows: rowsOf(tab).filter((u: string) => u.startsWith(`resource://${name}`)),
      onDisk: await m.onDisk("journal/today.md"),
    });
    assert.equal(await m.onDisk("journal/today.md"), `# Today on ${m.backend}\n`);
  }

  step("13. Sleep again: mounted projects, the open surfaces and their drafts come back");
  await ok(tab.write(ED, "/text", "an unsaved draft"));
  const before = tab.surfaces().sort();
  await restart();
  tab.reconnect(await connect(A)); // its hello names the surfaces it keeps
  agent.reconnect(await connect(A));
  const back = tab;
  await back.until(() => back.surfaces().length === before.length && back.model(ED)?.text);
  show("surfaces after wake", back.surfaces().sort());
  assert.deepEqual(back.surfaces().sort(), before);
  assert.equal(back.created.length, 0, "resumed, not created again");
  assert.equal(back.model(ED).text, "an unsaved draft");
  show(
    "explorer after wake",
    back
      .model(EXP)
      .rows.filter((r: Json) => r.kind === "mount" || r.kind === "error")
      .map((r: Json) => r.name),
  );
  for (const m of mounts)
    assert.equal(
      await rt(A, "call", `resource://on-${m.backend}/journal/today.md`, CONTENT, "text"),
      `# Today on ${m.backend}\n`,
    );
  step(
    "14. The workbench: menus, dialogs any connection answers, notifications, settings, languages",
  );
  const WB = "workbench";
  await rt(A, "run", ShowWorkbench.id, {});
  await agent.until(() => agent.model(WB)?.menus);
  const bar = agent.model(WB).menus.bar;
  show(
    "the menu bar",
    bar.map((m: Json) => `${m.title}: ${m.items.map((i: Json) => i.title).join(", ")}`),
  );
  assert.deepEqual(
    bar.map((m: Json) => m.id),
    ["file", "edit", "view"],
  );
  assert.ok(bar[0].items.some((i: Json) => i.command === NewFile.id && i.key === "Alt+N"));
  const dialog = async (c: Subscriber) => {
    await c.until(() => c.model(WB)?.dialog);
    return c.model(WB).dialog;
  };
  const answer = (id: string, choice: string, values: Json = {}) =>
    ok(agent.act(WB, "answer", { id, choice, values }));

  // A menu item the tab runs; its dialog shows on every connection, and the agent answers it.
  await ok(tab.act(WB, "run", { command: NewFile.id, args: { uri: DOCS } }));
  const asked = await dialog(agent);
  show("the tab ran New File…: the agent sees the dialog", asked);
  assert.equal(asked.inputs[0].name, "name");
  await answer(asked.id, "ok", { name: "asked.md" });
  const ASKED = `${DOCS}/asked.md`;
  await tab.until(() => rowsOf(tab).includes(ASKED) && !tab.model(WB).dialog);
  show("answered: the file is made and opened", tab.model(EXP).selected);

  // Delete asks (the setting "Confirm delete"): Cancel keeps the file, Delete deletes it.
  const cancelledDelete = run(Delete, { uri: ASKED });
  await answer((await dialog(agent)).id, "cancel");
  assert.deepEqual(await cancelledDelete, { cancelled: true });
  assert.equal((await run(StatFile, { uri: ASKED })).exists, true);
  const confirmedDelete = run(Delete, { uri: ASKED });
  const confirm = await dialog(agent);
  show("Delete asks", confirm.title);
  await answer(confirm.id, "delete");
  assert.deepEqual(await confirmedDelete, { deleted: [ASKED] });

  // A name clash on a copy asks Replace / Keep Both / Skip.
  await run(CopyTo, { from: [README], to: DOCS });
  const clashing = run(CopyTo, { from: [README], to: DOCS });
  const clash = await dialog(agent);
  show("a clash", { title: clash.title, choices: clash.choices.map((c: Json) => c.label) });
  await answer(clash.id, "keep");
  assert.deepEqual(await clashing, { done: [`${DOCS}/readme copy.md`] });

  // A drop asks Copy or Move; the clipboard pastes into a folder.
  await run(NewFolder, { uri: ROOT, name: "inbox" });
  const dropping = run(Drop, { from: [`${DOCS}/readme copy.md`], to: `${ROOT}/inbox` });
  await answer((await dialog(agent)).id, "move");
  assert.deepEqual(await dropping, { done: [`${ROOT}/inbox/readme copy.md`] });
  await run(Copy, { uri: `${DOCS}/data.json` });
  assert.deepEqual(await run(Paste, { uri: `${ROOT}/inbox` }), {
    done: [`${ROOT}/inbox/data.json`],
  });

  // A command that fails from a menu: an error notification on every connection.
  await ok(tab.act(WB, "run", { command: Rename.id, args: { uri: ROOT, name: "x" } }));
  await agent.until(() => agent.model(WB).notifications.some((n: Json) => n.level === "error"));
  show(
    "notifications",
    agent.model(WB).notifications.map((n: Json) => `${n.level}: ${n.message}`),
  );

  // Settings: a dialog of the settings the fragments registered, by group. A value set there
  // applies at once, in the User scope (the profile) or the Workspace one (this runtime, which
  // wins); null resets it to the next scope's.
  await rt(A, "run", ShowSettings.id, {});
  await tab.until(() => tab.model("settings")?.settings);
  const prefs = () => tab.model("settings");
  show(
    "settings groups",
    prefs().groups.map((g: Json) => `${g.parent ? `${g.parent} > ` : ""}${g.id}: ${g.title}`),
  );
  assert.deepEqual(
    prefs().groups.map((g: Json) => g.id),
    [
      "appearance",
      "files",
      "files.mounts",
      "files.editors",
      "files.explorer",
      "editor",
      "editor.markdown",
      "notes",
    ],
  );
  show(
    "settings",
    prefs().settings.map((x: Json) => `${x.group} ${x.key}=${JSON.stringify(x.value)} (${x.from})`),
  );
  const CONFIRM = "system.files/confirm-delete";
  const confirmSetting = () => prefs().settings.find((x: Json) => x.key === CONFIRM);
  await ok(tab.act("settings", "set", { key: CONFIRM, value: false, scope: "user" }));
  await tab.until(() => confirmSetting().user === false && confirmSetting().from === "profile");
  assert.deepEqual(await run(Delete, { uri: `${ROOT}/inbox` }), { deleted: [`${ROOT}/inbox`] });
  await ok(tab.act("settings", "set", { key: CONFIRM, value: true, scope: "workspace" }));
  await tab.until(
    () => confirmSetting().workspace === true && confirmSetting().from === "workspace",
  );
  await run(SetSetting, { key: CONFIRM, value: null, scope: "user" });
  await ok(tab.act("settings", "set", { key: CONFIRM, value: null, scope: "workspace" }));
  await tab.until(
    () =>
      confirmSetting().user === null &&
      confirmSetting().workspace === null &&
      confirmSetting().from === "fragment",
  );
  show("confirm delete after both resets", {
    value: confirmSetting().value,
    from: confirmSetting().from,
  });
  // Closing the dialog closes its object for every connection.
  await ok(tab.act("settings", "close"));
  await tab.until(() => !tab.model("settings"));

  // A file panel: its own folder, sort and selection; it opens a file.
  const { surfaceId: PANEL } = await run(NewPanel, { uri: ROOT });
  await tab.until(() => tab.model(PANEL)?.rows);
  await ok(tab.act(PANEL, "open", { uri: DOCS, kind: "directory" }));
  await tab.until(() => tab.model(PANEL).folder === DOCS);
  await ok(tab.act(PANEL, "sort", { by: "size" }));
  await ok(tab.act(PANEL, "select", { uris: [`${DOCS}/data.json`, `${DOCS}/readme.md`] }));
  await tab.until(() => tab.model(PANEL).status === "2 of 2 selected");
  show(PANEL, {
    crumbs: tab.model(PANEL).crumbs.map((c: Json) => c.label),
    rows: tab.model(PANEL).rows.map((r: Json) => `${r.name} ${r.size}`),
    status: tab.model(PANEL).status,
  });
  // Copy with no uri: the selection of the view last used, the panel's two entries.
  assert.deepEqual((await run(Copy, {})).clipboard, [`${DOCS}/data.json`, `${DOCS}/readme.md`]);

  // The display language: asked in a dialog (the agent picks French), kept as the user's
  // setting (the profile), so alice's other runtime speaks French too and bob's does not. The
  // menus, the page's texts, the dialogs and the views' data follow at once.
  const barTitles = (c: Subscriber) => c.model(WB).menus.bar.map((m: Json) => m.title);
  const choosing = run(SetLanguage, {});
  const languages = await dialog(agent);
  show("Display Language… asks", {
    title: languages.title,
    choices: languages.choices.map((c: Json) => `${c.id}: ${c.label}`),
  });
  await answer(languages.id, "fr");
  assert.deepEqual(await choosing, { locale: "fr" });
  await tab.until(() => barTitles(tab).join() === "Fichier,Édition,Affichage");
  assert.deepEqual(await rt(A, "setting", `workspace://${A}`, LOCALE_SETTING), {
    value: "fr",
    from: "profile",
  });
  assert.equal((await rt(R, "setting", `workspace://${R}`, LOCALE_SETTING)).value, "fr");
  assert.equal((await rt(B, "setting", `workspace://${B}`, LOCALE_SETTING)).value, "en");
  await tab.until(() => tab.model(PANEL).status === "2 sur 2 sélectionnés");
  show("in French", {
    menus: barTitles(tab),
    edit: tab.model(WB).menus.bar[1].items.map((i: Json) => i.title),
    page: tab.model(WB).texts["page.settings.title"],
    panel: tab.model(PANEL).status,
    sizes: tab
      .model(PANEL)
      .rows.map((r: Json) => r.size)
      .filter(Boolean),
  });
  // Assets: the menu item's icon is the French sidecar's badge; the explorer's toolbar icons are
  // its own (no sidecar replaces them)
  const languageItem = tab
    .model(WB)
    .menus.bar[2].items.find((i: Json) => i.command === SetLanguage.id);
  assert.equal(languageItem.icon, "fragments/system.workbench.l10n/assets/fr/language.svg");
  assert.deepEqual(
    tab.model(EXP).toolbar.map((i: Json) => i.icon),
    [
      "fragments/system.explorer/assets/new-file.svg",
      "fragments/system.explorer/assets/new-folder.svg",
      "upload", // a picker and a save only a page has: icons the page draws by name
      "download",
      "fragments/system.explorer/assets/refresh.svg",
      "fragments/system.explorer/assets/collapse.svg",
      undefined, // "+ S3": a title, no icon
    ].slice(0, tab.model(EXP).toolbar.length),
  );
  show("icons in French", { language: languageItem.icon, toolbar: tab.model(EXP).toolbar.length });
  const frenchDelete = run(Delete, { uri: `${DOCS}/data.json` });
  const frenchAsk = await dialog(agent);
  show("a dialog in French", {
    title: frenchAsk.title,
    choices: frenchAsk.choices.map((c: Json) => c.label),
  });
  assert.equal(frenchAsk.title, "Supprimer data.json ?");
  await answer(frenchAsk.id, "cancel");
  await frenchDelete;
  // The translations are sidecars (fragments/<id>.l10n, every locale), loaded with their fragments.
  // Removing the explorer's sidecar leaves the workbench French and the explorer English;
  // installing it back brings the French back.
  assert.ok(((await rt(A, "describe")) as Json).sidecars.includes(`${EXPLORER}.l10n`));
  await rt(A, "remove", `${EXPLORER}.l10n`);
  await tab.until(
    () => tab.model(PANEL).status === "2 of 2 selected" && barTitles(tab)[0] === "Fichier",
  );
  show("without the explorer's sidecar", {
    menus: barTitles(tab),
    edit: tab
      .model(WB)
      .menus.bar[1].items.map((i: Json) => i.title)
      .slice(0, 3),
    panel: tab.model(PANEL).status,
  });
  await rt(A, "install", `${EXPLORER}.l10n`);
  await tab.until(() => tab.model(PANEL).status === "2 sur 2 sélectionnés");
  // Russian, without a dialog: plural forms (2 элемента) and the explorer's own title
  assert.deepEqual(await run(SetLanguage, { locale: "ru" }), { locale: "ru" });
  await ok(tab.act(PANEL, "select", { uris: [] }));
  await tab.until(
    () => tab.model(PANEL).status === "2 элемента" && tab.model(EXP).labels?.title === "Проводник",
  );
  show("in Russian", {
    menus: barTitles(tab),
    panel: tab.model(PANEL).status,
    explorer: tab.model(EXP).labels.title,
  });
  // The theme is a user setting too; the page applies it from the workbench object.
  assert.deepEqual(await run(ToggleTheme, {}), { theme: "dark" });
  await tab.until(() => tab.model(WB).theme === "dark");
  assert.equal((await rt(R, "setting", `workspace://${R}`, THEME_SETTING)).value, "dark");
  show("alice's preferences in her profile", await api("profile", "alice", "settings"));
  // Reset both: back to English and light.
  await run(SetSetting, { key: LOCALE_SETTING, value: null, scope: "user" });
  await run(SetSetting, { key: THEME_SETTING, value: null, scope: "user" });
  await tab.until(
    () => barTitles(tab).join() === "File,Edit,View" && tab.model(WB).theme === "light",
  );

  if (s3) {
    step("15. S3: a bucket mounted as a project; every files command works on it");
    // The files application (apps/files.ts): the notes app's fragments, images, and S3.
    const F = "alice/files";
    await rt(F, "create", { id: F, owner: "alice", application: "org.statewalker.app.files" });
    const ftab = await client("files-tab", F);
    await run(WriteFile, { uri: README, text: "# Hello\n" }, F);
    await run(WriteFile, { uri: `${DOCS}/data.json`, text: '{"a":1}' }, F);
    await run(ShowExplorer, {}, F);
    const S3_ROOT = "resource://s3-team-bucket";
    // The key goes to alice's vault, sealed by a page holding it (her password from step 7): here
    // a client on the page's storage connection, as a page serves it.
    const vaultPage = async () =>
      servePageFiles(
        (await connect(F, "storage")) as never,
        async () => {
          throw new Error("no storages here");
        },
        vaultAgent(async () => "correct horse"),
      );
    await vaultPage();
    const added = await run(
      AddConnection,
      {
        title: "Team bucket",
        endpoint: s3.endpoint,
        bucket: s3.bucket,
        prefix: s3.prefix,
        accessKeyId: s3.accessKeyId,
        secretAccessKey: s3.secretAccessKey,
      },
      F,
    );
    show("added", added);
    assert.deepEqual([added.project, added.status], ["s3-team-bucket", { ok: true }]);
    assert.equal(added.secretAccessKey, undefined);
    const described = ((await rt(F, "describe")) as Json).projects.find(
      (p: Json) => p.name === "s3-team-bucket",
    );
    // the key's place holds a reference to the vault (RustFS's key ID and key can be equal)
    assert.match(described.files.s3.secretAccessKey, /^vault:/);
    assert.deepEqual(
      (await run(ListConnections, {}, F)).connections.map((c: Json) => [c.id, c.secretAccessKey]),
      [["team-bucket", undefined]],
    );
    await ftab.until(() => rowsOf(ftab).includes(S3_ROOT));
    // the mount is alice's (her profile), its key a reference to her vault, and no stored byte
    // holds the key
    const stored = ((await api("profile", "alice", "getSetting", "runtime/mounts")) as Json[]).find(
      (m) => m.name === "s3-team-bucket",
    );
    show("the mount in alice's profile", stored.files.s3);
    assert.equal(
      stored.files.s3.secretAccessKey,
      "vault:system.s3/s3-team-bucket.secret-access-key",
    );
    assert.ok(
      !JSON.stringify(
        await api("profile", "alice", "vaultGet", stored.files.s3.secretAccessKey.slice(6)),
      ).includes(s3.secretAccessKey),
    );

    await run(WriteFile, { uri: `${S3_ROOT}/hello.md`, text: "# Hello S3\n" }, F);
    assert.equal(await s3.object(`${s3.prefix}/hello.md`), "# Hello S3\n");
    assert.equal((await run(ReadFile, { uri: `${S3_ROOT}/hello.md` }, F)).text, "# Hello S3\n");
    await run(NewFolder, { uri: S3_ROOT, name: "team" }, F);
    await run(CopyTo, { from: [README, DOCS], to: `${S3_ROOT}/team` }, F);
    assert.equal(await s3.object(`${s3.prefix}/team/docs/data.json`), '{"a":1}');
    await run(MoveTo, { from: [`${S3_ROOT}/hello.md`], to: DOCS }, F);
    assert.equal(await s3.object(`${s3.prefix}/hello.md`), undefined);
    assert.equal((await run(ReadFile, { uri: `${DOCS}/hello.md` }, F)).text, "# Hello S3\n");
    await run(Rename, { uri: `${S3_ROOT}/team/readme.md`, name: "welcome.md" }, F);
    await run(Duplicate, { uri: `${S3_ROOT}/team/welcome.md` }, F);
    await run(Delete, { uri: `${S3_ROOT}/team/docs`, confirm: false }, F);
    const listed = await run(ListFiles, { uri: `${S3_ROOT}/team` }, F);
    show(
      "the bucket's team/ after copy-to, move-to, rename, duplicate, delete",
      listed.entries.map((e: Json) => e.name),
    );
    assert.deepEqual(listed.entries.map((e: Json) => e.name).sort(), [
      "welcome copy.md",
      "welcome.md",
    ]);
    await run(OpenResource, { uri: `${S3_ROOT}/team/welcome.md` }, F);
    await ftab.until(() => ftab.model(`editor:${S3_ROOT}/team/welcome.md`)?.outline);
    show(
      "an S3 file in the Markdown editor",
      ftab.model(`editor:${S3_ROOT}/team/welcome.md`).outline,
    );

    // after a sleep the runtime holds no key: a page holding the vault unseals it again
    await restart();
    ftab.reconnect(await connect(F));
    await vaultPage();
    // and her other runtime, woken, has the bucket too; bob's has not
    const names = async (id: string) =>
      ((await rt(id, "describe")) as Json).projects.map((p: Json) =>
        typeof p === "string" ? p : p.name,
      );
    assert.ok((await names(A)).includes("s3-team-bucket"));
    assert.ok(!(await names(B)).includes("s3-team-bucket"));
    assert.deepEqual(await run(TestConnection, { id: "team-bucket" }, F), { ok: true });
    const broken = await run(
      EditConnection,
      { id: "team-bucket", ask: false, secretAccessKey: "wrong" },
      F,
    );
    show("a wrong key", broken.status);
    assert.equal(broken.status.ok, false);
    await assert.rejects(
      run(EditConnection, { id: "team-bucket", ask: false, bucket: "other" }, F),
      /needs the secret key again/,
    );
    await run(
      EditConnection,
      { id: "team-bucket", ask: false, secretAccessKey: s3.secretAccessKey },
      F,
    );
    assert.deepEqual(await run(TestConnection, { id: "team-bucket" }, F), { ok: true });
    assert.deepEqual(await run(RemoveConnection, { id: "team-bucket", confirm: false }, F), {
      removed: true,
    });
    await ftab.until(() => !rowsOf(ftab).includes(S3_ROOT));
    show("removed: unmounted, the bucket kept", await s3.object(`${s3.prefix}/team/welcome.md`));
  }

  if (edge) {
    step("16. MCP: an agent's token, narrowed to read tools, lists and calls them");
    const agent = attenuate(
      await edge.login("alice"),
      'check if operation("tools") or operation("run"), command($c), class($c, "read"), exposed($c, "mcp");',
    );
    let id = 0;
    const rpc = async (method: string, params: Json = {}) => {
      const res = await edge.fetch(
        new Request(`http://local/mcp/${A}`, {
          method: "POST",
          headers: { authorization: `Bearer ${agent}`, "content-type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
        }),
      );
      return ((await res.json()) as Json).result;
    };
    assert.equal(
      (await rpc("initialize", { protocolVersion: "2025-06-18" })).capabilities.tools !== undefined,
      true,
    );
    const tools = (await rpc("tools/list")).tools.map((t: Json) => t.name);
    show("tools", tools);
    assert.ok(
      tools.includes("system_files__read") && !tools.includes("system_explorer__show-explorer"),
    );
    const listed = await rpc("tools/call", {
      name: "system_files__list",
      arguments: { uri: "resource://notes" },
    });
    show(
      "system_files__list",
      listed.structuredContent.entries.map((e: Json) => e.name),
    );
    const write = await rpc("tools/call", {
      name: "system_files__write",
      arguments: { uri: "resource://notes/agent.md", text: "no" },
    });
    assert.equal(write.isError, true);
    show("system_files__write with a read token", write.content[0].text);

    step(
      "17. Identity and access: no token, no attach; a narrowed token stays narrow; hidden paths",
    );
    const post = async (token: string | undefined, method: string, ...args: unknown[]) => {
      const res = await edge.fetch(
        new Request(`http://local/api/runtime/${method}`, {
          method: "POST",
          headers: token ? { authorization: `Bearer ${token}` } : {},
          body: JSON.stringify({ name: A, args }),
        }),
      );
      return { status: res.status, ...((await res.json()) as Json) };
    };
    const refused = {
      none: (await post(undefined, "attach")).status,
      forged: (await post("not-a-token", "attach")).status,
    };
    show("attach without a valid token", refused);
    assert.deepEqual(refused, { none: 401, forged: 401 });
    const owner = await edge.login("alice");
    const reader = attenuate(
      owner,
      'check if operation("run"), command($c), class($c, "read"), exposed($c, "agent");',
    );
    const narrowed = {
      read: (await post(reader, "run", ReadFile.id, { uri: README })).status,
      write: (await post(reader, "run", WriteFile.id, { uri: README, text: "no" })).status,
      attach: (await post(reader, "attach")).status,
      share: (await post(reader, "share", "eve", "owner")).status,
    };
    show("a token narrowed to agent reads", narrowed);
    assert.deepEqual(narrowed, { read: 200, write: 403, attach: 403, share: 403 });
    const SECRET = "resource://notes/private/salaries.md";
    assert.equal((await post(owner, "run", WriteFile.id, { uri: SECRET, text: "x" })).status, 200);
    await post(owner, "share", "carol", "viewer");
    await post(owner, "setRules", [
      { path: "resource://notes/private", mode: "hidden", role: "viewer" },
    ]);
    const carol = await edge.login("carol");
    const seen = (
      await post(carol, "run", ListFiles.id, { uri: "resource://notes" })
    ).value.entries.map((e: Json) => e.name);
    const hidden = {
      listed: seen.includes("private"),
      read: (await post(carol, "run", ReadFile.id, { uri: SECRET })).status,
      write: (await post(carol, "run", WriteFile.id, { uri: README, text: "no" })).status,
    };
    show("a viewer, with notes/private hidden from viewers", hidden);
    assert.deepEqual(hidden, { listed: false, read: 404, write: 403 });
    await post(owner, "setRules", []);
    await post(owner, "share", "carol", null);
  }

  step("17. Export with data, import under a new id; remove (the host's alarm set), restore");
  const S = "alice/scratch";
  const C = "alice/scratch-copy";
  await rt(S, "create", { id: S, owner: "alice", application: APP });
  await rt(S, "call", "resource://notes/kept.md", CONTENT, "write", ["# Kept"]);
  const bundle = await rt(S, "exportRuntime", { data: true });
  await rt(C, "importRuntime", { id: C, owner: "alice", bundle });
  const copied = await rt(C, "call", "resource://notes/kept.md", CONTENT, "text");
  show(`${C} kept.md`, copied);
  assert.equal(copied, "# Kept");
  show("removed", await rt(S, "removeRuntime"));
  await assert.rejects(rt(S, "describe"), /No app runtime alice\/scratch/);
  await rt(S, "restoreRuntime");
  assert.equal((await rt(S, "describe")).removed, undefined);
  show("restored", (await rt(S, "describe")).id);

  step("18. The processes application: the FSM process explorer's tests (statewalker-root#792)");
  await processesSteps({ rt, connect, restart, edge, show });

  log("\nOK: every step passed");
}
