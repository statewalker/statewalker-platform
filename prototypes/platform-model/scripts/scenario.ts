// PROTOTYPE: one scenario, run on every host (scripts/run.ts, test/scenario.test.ts). Each step
// prints the state it changed and checks it. `api(kind, name, method, ...args)` reaches a Durable
// Object's `call(method, args)`; `restart()` puts every object to sleep (process restart on
// workerd / CellB). Adapter and command ids come from the fragments' api.ts (their tokens).

import assert from "node:assert/strict";
import { Mount, NewNote, OpenResource, ShowExplorer } from "../fragments/explorer/api.ts";
import { FileContent, ProjectFiles } from "../fragments/files/api.ts";
import { IMAGE } from "../fragments/image/api.ts";
import { MARKDOWN, Outline, RecentNotes, SaveMarkdown } from "../fragments/markdown/api.ts";
import type { A2uiMessage, Component } from "../src/a2ui/messages.ts";
import { Vault } from "../src/model/runtime-api.ts";
import type { CommandToken } from "../src/model/tokens.ts";
import {
  createVault,
  seal,
  unlockVault,
  unseal,
  type VaultHeader,
} from "../src/vault/vault-client.ts";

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

/** An A2UI 1.0 `action` message, as the page sends when a Button is pressed. */
const action = <A>(surfaceId: string, command: CommandToken<A, unknown>, context: A) => ({
  version: "1.0",
  action: {
    name: command.id,
    surfaceId,
    sourceComponentId: "scenario",
    timestamp: new Date().toISOString(),
    context,
  },
});
const updates = (messages: A2uiMessage[], surfaceId: string): Record<string, Json> =>
  Object.assign(
    {},
    ...messages.flatMap((m) =>
      "updateDataModel" in m && m.updateDataModel.surfaceId === surfaceId
        ? [{ [m.updateDataModel.path ?? "/"]: m.updateDataModel.value }]
        : [],
    ),
  );
const componentsOf = (messages: A2uiMessage[], surfaceId: string): Component[] =>
  messages.flatMap((m) =>
    "updateComponents" in m && m.updateComponents.surfaceId === surfaceId
      ? m.updateComponents.components
      : [],
  );

/** `mounts`: the host's extra storages to try; their files are checked on the host's own disk. */
export async function scenario({
  api,
  restart,
  mounts = [],
  log = console.log,
}: {
  api: Api;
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

  step(
    "10. The UI comes from the runtime as A2UI: the explorer, then an editor picked by MIME type",
  );
  const shown = await rt(A, "run", ShowExplorer.id, {});
  const explorerData = updates(shown, "explorer")["/"];
  show(
    "explorer projects",
    explorerData.projects.map((p: Json) => ({
      name: p.name,
      resources: p.resources.map((r: Json) => r.name),
    })),
  );
  assert.ok(explorerData.projects[0].resources.some((r: Json) => r.uri === README));
  const opened = await rt(A, "action", action("explorer", OpenResource, { uri: README }));
  show(
    "explorer/open readme.md -> components",
    componentsOf(opened, "editor").map((c) => `${c.id}:${c.component}`),
  );
  assert.ok(
    componentsOf(opened, "editor").some((c) => c.id === "outline"),
    "the markdown editor, not the plain one",
  );
  const saved = await rt(
    A,
    "action",
    action("editor", SaveMarkdown, { uri: README, text: "# Edited\n\n## In the page\n" }),
  );
  show("markdown/save -> data updates", updates(saved, "editor"));
  assert.deepEqual(
    updates(saved, "editor")["/outline"].map((h: Json) => h.text),
    ["Edited", "In the page"],
  );
  assert.equal(await rt(A, "call", README, CONTENT, "text"), "# Edited\n\n## In the page\n");
  await rt(A, "call", "resource://notes/todo.txt", CONTENT, "write", ["buy milk"]);
  const plain = await rt(
    A,
    "action",
    action("explorer", OpenResource, { uri: "resource://notes/todo.txt" }),
  );
  show("todo.txt opens in the fallback editor", updates(plain, "editor")["/"].title);
  const image = await rt(
    R,
    "action",
    action("explorer", OpenResource, { uri: "resource://notes/photo.png" }),
  );
  show(
    `${R} photo.png opens in the image viewer`,
    componentsOf(image, "editor").map((c) => c.text),
  );
  await rt(A, "call", "resource://notes/paper.pdf", CONTENT, "write", [
    minimalPdf("Hello from a PDF"),
  ]);
  const pdf = await rt(
    A,
    "action",
    action("explorer", OpenResource, { uri: "resource://notes/paper.pdf" }),
  );
  const viewer = componentsOf(pdf, "editor").find((c) => c.component === "PdfViewer");
  show("paper.pdf opens in the PDF fragment's viewer", viewer);
  assert.equal(viewer?.uri, "resource://notes/paper.pdf");
  const bytes = atob(await rt(A, "call", "resource://notes/paper.pdf", CONTENT, "base64"));
  assert.match(bytes, /^%PDF-1\.4/);
  show("client halves the page loads", await rt(A, "clientModules"));
  show(
    "commands",
    (await rt(A, "commands")).map((c: Json) => c.id),
  );

  step("11. Projects on the host's storages (FilesApi backends registered by the host)");
  const { backends } = await rt(A, "describe");
  show("backends on this host", backends);
  for (const m of mounts) {
    assert.ok(backends.includes(m.backend), `${m.backend} is registered`);
    const name = `on-${m.backend}`;
    await rt(
      A,
      "action",
      action("explorer", Mount, {
        name,
        backend: m.backend,
        root: m.root,
        handle: m.handle,
      }),
    );
    const uri = `resource://${name}/journal/today.md`;
    const created = await rt(A, "action", action("explorer", NewNote, { uri }));
    await rt(
      A,
      "action",
      action("editor", SaveMarkdown, { uri, text: `# Today on ${m.backend}\n` }),
    );
    const listed = updates(created, "explorer")["/"].projects.find((p: Json) =>
      p.name.startsWith(name),
    );
    show(`${name} (${listed.name})`, {
      resources: listed.resources.map((r: Json) => r.name),
      onDisk: await m.onDisk("journal/today.md"),
    });
    assert.equal(await m.onDisk("journal/today.md"), `# Today on ${m.backend}\n`);
  }

  step("12. Sleep again: mounted projects, edits and the explorer come back");
  await restart();
  const again = updates(await rt(A, "run", ShowExplorer.id, {}), "explorer")["/"];
  show(
    "explorer after wake",
    again.projects.map(
      (p: Json) => `${p.name}: ${p.resources.length} resources${p.error ? `, ${p.error}` : ""}`,
    ),
  );
  for (const m of mounts)
    assert.equal(
      await rt(A, "call", `resource://on-${m.backend}/journal/today.md`, CONTENT, "text"),
      `# Today on ${m.backend}\n`,
    );
  log("\nOK: every step passed");
}
