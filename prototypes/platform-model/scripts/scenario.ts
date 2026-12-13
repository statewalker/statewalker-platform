// PROTOTYPE: one scenario, run on every host (scripts/run.ts, test/scenario.test.ts). Each step
// prints the state it changed and checks it. `api(kind, name, method, ...args)` reaches a Durable
// Object's `call(method, args)`; `restart()` puts every object to sleep (process restart on
// workerd / CellB). Adapter and command ids come from the fragments' api.ts (their tokens).

import assert from "node:assert/strict";
import { Mount, NewNote, OpenResource, ShowExplorer } from "../fragments/explorer/api.ts";
import { FileContent, ProjectFiles } from "../fragments/files/api.ts";
import { IMAGE } from "../fragments/image/api.ts";
import { MARKDOWN, Outline, RecentNotes } from "../fragments/markdown/api.ts";
import { Vault } from "../src/model/runtime-api.ts";
import {
  createVault,
  seal,
  unlockVault,
  unseal,
  type VaultHeader,
} from "../src/vault/vault-client.ts";
import { ViewClient } from "../src/views/client.ts";
import type { Port } from "../src/views/wire.ts";

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON, checked by the asserts
type Json = any;
export type Api = (
  kind: "runtime" | "fragment" | "profile",
  name: string,
  method: string,
  ...args: unknown[]
) => Promise<Json>;

export interface Mounted {
  backend: string;
  root?: string;
  handle?: string;
  /** Reads a file the way the host sees it (fs on Node, OPFS in a browser), bypassing the platform. */
  onDisk(path: string): Promise<string>;
}

const APP = "org.example.notes-app";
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
  log = console.log,
}: {
  api: Api;
  /** A subscriber connection to a runtime's view hub (a WebSocket, a MessagePort). */
  connect: (runtime: string) => Promise<Port>;
  restart: () => Promise<unknown>;
  mounts?: Mounted[];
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
    overlay: { add: ["org.example.image"] },
    projects: ["notes", "photos"],
  });
  for (const id of [A, B, R])
    show(
      id,
      (({ fragments, projects }: Json) => ({ fragments, projects }))(await rt(id, "describe")),
    );
  assert.deepEqual((await rt(R, "describe")).fragments, [
    "org.example.files",
    "org.example.markdown",
    "org.example.explorer",
    "org.example.pdf",
    IMAGE,
  ]);

  step("2. Write a resource; read it through views contributed by another fragment");
  await rt(A, "call", README, CONTENT, "write", ["# Hello\n\nWorld.\n\n## Next\n\nMore."]);
  const html = await rt(A, "open", `resource+html://notes/readme.md`);
  show("resource+html", html);
  assert.match(html.body, /<h1>Hello<\/h1>/);
  show("markdown/outline", await rt(A, "call", README, Outline.id, "headings"));
  show(
    "files/project of project://notes (a FilesApi over webrun-files-rpc)",
    await rt(A, "call", "project://notes", ProjectFiles.id, "list"),
  );
  show(
    "markdown/recent (workspace level, kept by the markdown instance)",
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
    "org.example.s3/secret-key",
    await seal(key, "s3cr3t-value"),
  );
  const disk = await api("profile", "alice", "dump");
  show("profile storage", disk);
  assert.ok(!JSON.stringify(disk).includes("s3cr3t-value"));
  const sealed = await rt(A, "call", `workspace://${A}`, Vault.id, "sealed", [
    "org.example.s3/secret-key",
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
    ["org.example.files"],
    "only the files instance woke for an html view",
  );
  assert.ok(!after.fragments.includes(IMAGE), "the removal survived");
  show(`${R} thumb after wake`, await rt(R, "open", "resource+thumb://notes/photo.png?w=64"));
  show(
    "markdown instance (never called since the wake)",
    await api("fragment", `${A}/${MARKDOWN}`, "stats"),
  );

  step("10. UI as view objects: the runtime publishes, every connection gets the surfaces");
  const client = async (id: string, runtime = A) => {
    const c = new ViewClient(id, await connect(runtime));
    c.hello();
    return c;
  };
  const tab = await client("tab");
  const agent = await client("agent"); // another tab or an agent: another connection
  const ok = async (outcome: Promise<{ ok: boolean; error?: string }>) =>
    assert.deepEqual(await outcome, { ok: true });
  const rowsOf = (c: ViewClient) =>
    c.model("explorer").projects.flatMap((p: Json) => p.rows.map((r: Json) => r.uri));
  const EXP = "explorer";
  const ED = `editor:${README}`;
  assert.deepEqual(await rt(A, "run", ShowExplorer.id, {}), { surfaceId: EXP });
  await tab.until(() => tab.model(EXP)?.projects);
  await agent.until(() => agent.model(EXP)?.projects);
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
  assert.deepEqual(await tab.write(ED, "/title", "x"), { ok: false, error: "not writable: title" });

  await rt(A, "call", "resource://notes/todo.txt", CONTENT, "write", ["buy milk"]);
  await ok(tab.act(EXP, "click", { uri: "resource://notes/todo.txt", kind: "file" }));
  await agent.until(() => agent.model("editor:resource://notes/todo.txt"));
  show(
    "todo.txt opens in the fallback editor",
    agent.model("editor:resource://notes/todo.txt").title,
  );

  const research = await client("research", R);
  await rt(R, "run", OpenResource.id, { uri: "resource://notes/photo.png" });
  await research.until(() => research.model("editor:resource://notes/photo.png")?.meta);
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
    atob(await rt(A, "call", "resource://notes/paper.pdf", CONTENT, "base64")),
    /^%PDF-1\.4/,
  );
  show(
    "client halves the page loads",
    (await rt(A, "clientModules")).map((m: Json) => m.id),
  );

  step("11. The explorer: folders, new file, rename, move, copy, delete, properties, Open with");
  const named = async (name: string) => ok(tab.write(EXP, "/name", name));
  const select = async (uri: string) => ok(tab.write(EXP, "/selected", uri));
  await select("");
  await named("docs");
  await ok(tab.act(EXP, "newFolder"));
  await named("plan.md");
  await ok(tab.act(EXP, "newFile")); // in the selected folder, docs
  const PLAN = "resource://notes/docs/plan.md";
  await agent.until(() => rowsOf(agent).includes(PLAN) && agent.model(`editor:${PLAN}`));
  show("new folder docs, new file plan.md in it (opened)", rowsOf(agent));
  await named("roadmap.md");
  await ok(tab.act(EXP, "rename"));
  const ROADMAP = "resource://notes/docs/roadmap.md";
  await agent.until(() => !agent.model(`editor:${PLAN}`) && rowsOf(agent).includes(ROADMAP));
  show("renamed to roadmap.md; plan.md's editor closed everywhere", agent.model(EXP).selected);
  await named("archive");
  await ok(tab.act(EXP, "move"));
  const MOVED = "resource://notes/archive/roadmap.md";
  assert.equal(await rt(A, "call", MOVED, CONTENT, "exists"), true);
  await named("archive/copy.md");
  await ok(tab.act(EXP, "copy"));
  assert.equal(await rt(A, "call", "resource://notes/archive/copy.md", CONTENT, "exists"), true);
  await ok(tab.act(EXP, "click", { uri: "resource://notes/archive", kind: "directory" }));
  await agent.until(() => rowsOf(agent).includes("resource://notes/archive/copy.md"));
  show("moved to archive/, copied, archive opened", rowsOf(agent));
  await ok(tab.act(EXP, "delete"));
  await agent.until(() => !rowsOf(agent).some((u: string) => u.includes("/archive")));
  assert.equal(await rt(A, "call", MOVED, CONTENT, "exists"), false);
  show("archive/ deleted", rowsOf(agent));
  assert.deepEqual(await tab.act(EXP, "delete"), {
    ok: false,
    error: "Select a file or folder first",
  });

  await select(README);
  await ok(tab.act(EXP, "refresh"));
  const props = tab.model(EXP).props;
  show(
    "properties of readme.md",
    props.lines.map((l: Json) => l.label),
  );
  assert.ok(props.lines.some((l: Json) => l.label === "Type: text/markdown"));
  show(
    "Open with",
    props.openWith.map((o: Json) => o.id),
  );
  await ok(tab.act(EXP, "openWith", { provider: "files/text-editor" }));
  const PLAIN = `${ED}#files/text-editor`;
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
    await rt(A, "run", Mount.id, { name, backend: m.backend, root: m.root, handle: m.handle });
    const uri = `resource://${name}/journal/today.md`;
    await rt(A, "run", NewNote.id, { uri });
    await tab.until(() => tab.model(`editor:${uri}`));
    await ok(tab.write(`editor:${uri}`, "/text", `# Today on ${m.backend}\n`));
    await ok(tab.act(`editor:${uri}`, "save"));
    const listed = tab.model(EXP).projects.find((p: Json) => p.name === name);
    show(`${name} (${listed.label})`, {
      rows: listed.rows.map((r: Json) => r.label.trim()),
      onDisk: await m.onDisk("journal/today.md"),
    });
    assert.equal(await m.onDisk("journal/today.md"), `# Today on ${m.backend}\n`);
  }

  step("13. Sleep again: mounted projects, the open surfaces and their drafts come back");
  await ok(tab.write(ED, "/text", "an unsaved draft"));
  const before = tab.surfaces().sort();
  await restart();
  const back = new ViewClient("tab", await connect(A));
  back.hello(before); // a reconnect names the surfaces it shows
  await back.until(() => back.surfaces().length === before.length && back.model(ED)?.text);
  show("surfaces after wake", back.surfaces().sort());
  assert.deepEqual(back.surfaces().sort(), before);
  assert.equal(back.created.length, 0, "resumed, not created again");
  assert.equal(back.model(ED).text, "an unsaved draft");
  show(
    "explorer after wake",
    back
      .model(EXP)
      .projects.map(
        (p: Json) => `${p.label}: ${p.rows.length} rows${p.error ? `, ${p.error}` : ""}`,
      ),
  );
  for (const m of mounts)
    assert.equal(
      await rt(A, "call", `resource://on-${m.backend}/journal/today.md`, CONTENT, "text"),
      `# Today on ${m.backend}\n`,
    );
  log("\nOK: every step passed");
}
