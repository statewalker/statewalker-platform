// PROTOTYPE: one scenario, run on every host (run.mjs). Each step prints the state it changed and
// checks it. `api(kind, name, method, ...args)` reaches a Durable Object's `call(method, args)`;
// `restart()` puts every object to sleep (process restart on workerd / CellB).
import assert from "node:assert/strict";
import { createVault, seal, unlockVault, unseal } from "./src/vault-client.js";

const APP = "org.example.notes-app";
const A = "alice/notes";
const B = "bob/notes";
const R = "alice/research";
const README = "resource://notes/readme.md";
const THEME = "org.example.markdown/theme";

/** A one-page PDF saying `line`, all ASCII (so it travels as text), with exact xref offsets. */
export function minimalPdf(line) {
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
const action = (surfaceId, name, context) => ({
  version: "1.0",
  action: {
    name,
    surfaceId,
    sourceComponentId: "scenario",
    timestamp: new Date().toISOString(),
    context,
  },
});
const updates = (messages, surfaceId) =>
  Object.assign(
    {},
    ...messages
      .filter((m) => m.updateDataModel?.surfaceId === surfaceId)
      .map((m) => ({ [m.updateDataModel.path ?? "/"]: m.updateDataModel.value })),
  );
const componentsOf = (messages, surfaceId) =>
  messages
    .filter((m) => m.updateComponents?.surfaceId === surfaceId)
    .flatMap((m) => m.updateComponents.components);

/**
 * `mounts`: the host's extra storages to try, `{ backend, root?, handle?, onDisk(path) }`, where
 * `onDisk` reads a file the way the host sees it (fs on Node, OPFS in a browser), bypassing the
 * platform, to show the content really lives there.
 */
export async function scenario({ api, restart, mounts = [], log = console.log }) {
  const rt = (name, method, ...args) => api("runtime", name, method, ...args);
  const show = (label, value) => log(`   ${label}: ${JSON.stringify(value)}`);
  const step = (title) => log(`\n${title}`);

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
    show(id, (({ fragments, projects }) => ({ fragments, projects }))(await rt(id, "describe")));
  assert.deepEqual((await rt(R, "describe")).fragments, [
    "org.example.files",
    "org.example.markdown",
    "org.example.explorer",
    "org.example.pdf",
    "org.example.image",
  ]);

  step("2. Write a resource; read it through views contributed by another fragment");
  await rt(A, "call", README, "files/content", "write", ["# Hello\n\nWorld.\n\n## Next\n\nMore."]);
  const html = await rt(A, "open", `resource+html://notes/readme.md`);
  show("resource+html", html);
  assert.match(html.body, /<h1>Hello<\/h1>/);
  show("markdown/outline", await rt(A, "call", README, "markdown/outline", "headings"));
  show(
    "files/folder of project://notes",
    await rt(A, "call", "project://notes", "files/folder", "list"),
  );
  show(
    "markdown/recent (workspace level, kept by the markdown instance)",
    await rt(A, "call", `workspace://${A}`, "markdown/recent", "opened", [README]),
  );
  await rt(A, "call", README, "files/content", "write", ["# Hello again"]);
  const html2 = await rt(A, "open", `resource+html://notes/readme.md`);
  show("after a write, the memoized view recomputes", html2.body);
  assert.match(html2.body, /Hello again/);

  step("3. Isolation: Bob runs the same application, with his own data");
  show(`${B} readme`, await rt(B, "call", README, "files/content", "read"));
  assert.equal(await rt(B, "call", README, "files/content", "read"), undefined);

  step("4. Settings by scope: fragment < application < profile < workspace < project");
  const where = async (name, uri = "project://notes") => rt(name, "setting", uri, THEME);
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
    await rt(id, "call", "resource://notes/photo.png", "files/content", "write", ["PNG 1024x768"]);
  show(`${A} photo.png offers`, await rt(A, "adapters", "resource://notes/photo.png"));
  show(`${R} photo.png offers`, await rt(R, "adapters", "resource://notes/photo.png"));
  show(`${R} resource+thumb?w=256`, await rt(R, "open", "resource+thumb://notes/photo.png?w=256"));
  show(`${R} resource+meta`, await rt(R, "open", "resource+meta://notes/photo.png"));
  await assert.rejects(rt(A, "open", "resource+thumb://notes/photo.png"), /No view "thumb"/);

  step("6. Install and remove a fragment while the runtime runs (data is kept)");
  show("install", await rt(A, "install", "org.example.image"));
  show(`${A} resource+thumb?w=100`, await rt(A, "open", "resource+thumb://notes/photo.png?w=100"));
  show("remove", await rt(A, "remove", "org.example.image"));
  await assert.rejects(rt(A, "open", "resource+thumb://notes/photo.png"), /No view "thumb"/);
  show(
    "photo.png content still there",
    await rt(A, "call", "resource://notes/photo.png", "files/content", "read"),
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
  const sealed = await rt(A, "call", `workspace://${A}`, "runtime/vault", "sealed", [
    "org.example.s3/secret-key",
  ]);
  const unlocked = await unlockVault(await api("profile", "alice", "vaultHeader"), "correct horse");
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
    after.links,
    { "org.example.files": 1 },
    "only the files instance woke for an html view",
  );
  assert.ok(!after.fragments.includes("org.example.image"), "the removal survived");
  show(`${R} thumb after wake`, await rt(R, "open", "resource+thumb://notes/photo.png?w=64"));
  show(
    "markdown instance (never called since the wake)",
    await api("fragment", `${A}/org.example.markdown`, "stats"),
  );

  step(
    "10. The UI comes from the runtime as A2UI: the explorer, then an editor picked by MIME type",
  );
  const shown = await rt(A, "run", "explorer/show");
  const explorerData = updates(shown, "explorer")["/"];
  show(
    "explorer projects",
    explorerData.projects.map((p) => ({ name: p.name, resources: p.resources.map((r) => r.name) })),
  );
  assert.ok(explorerData.projects[0].resources.some((r) => r.uri === README));
  const opened = await rt(A, "action", action("explorer", "explorer/open", { uri: README }));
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
    action("editor", "markdown/save", { uri: README, text: "# Edited\n\n## In the page\n" }),
  );
  show("markdown/save -> data updates", updates(saved, "editor"));
  assert.deepEqual(
    updates(saved, "editor")["/outline"].map((h) => h.text),
    ["Edited", "In the page"],
  );
  assert.equal(
    await rt(A, "call", README, "files/content", "read"),
    "# Edited\n\n## In the page\n",
  );
  await rt(A, "call", "resource://notes/todo.txt", "files/content", "write", ["buy milk"]);
  const plain = await rt(
    A,
    "action",
    action("explorer", "explorer/open", { uri: "resource://notes/todo.txt" }),
  );
  show("todo.txt opens in the fallback editor", updates(plain, "editor")["/"].title);
  const image = await rt(
    R,
    "action",
    action("explorer", "explorer/open", { uri: "resource://notes/photo.png" }),
  );
  show(
    `${R} photo.png opens in the image viewer`,
    componentsOf(image, "editor").map((c) => c.text),
  );
  await rt(A, "call", "resource://notes/paper.pdf", "files/content", "write", [
    minimalPdf("Hello from a PDF"),
  ]);
  const pdf = await rt(
    A,
    "action",
    action("explorer", "explorer/open", { uri: "resource://notes/paper.pdf" }),
  );
  const viewer = componentsOf(pdf, "editor").find((c) => c.component === "PdfViewer");
  show("paper.pdf opens in the PDF fragment's viewer", viewer);
  assert.equal(viewer?.uri, "resource://notes/paper.pdf");
  const bytes = atob(await rt(A, "call", "resource://notes/paper.pdf", "files/content", "base64"));
  assert.match(bytes, /^%PDF-1\.4/);
  show("client halves the page loads", await rt(A, "clientModules"));
  show(
    "commands",
    (await rt(A, "commands")).map((c) => c.id),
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
      action("explorer", "explorer/mount", {
        name,
        backend: m.backend,
        root: m.root,
        handle: m.handle,
      }),
    );
    const uri = `resource://${name}/journal/today.md`;
    const created = await rt(A, "action", action("explorer", "explorer/new-note", { uri }));
    await rt(
      A,
      "action",
      action("editor", "markdown/save", { uri, text: `# Today on ${m.backend}\n` }),
    );
    const listed = updates(created, "explorer")["/"].projects.find((p) => p.name.startsWith(name));
    show(`${name} (${listed.name})`, {
      resources: listed.resources.map((r) => r.name),
      onDisk: await m.onDisk("journal/today.md"),
    });
    assert.equal(await m.onDisk("journal/today.md"), `# Today on ${m.backend}\n`);
  }

  step("12. Sleep again: mounted projects, edits and the explorer come back");
  await restart();
  const again = updates(await rt(A, "run", "explorer/show"), "explorer")["/"];
  show(
    "explorer after wake",
    again.projects.map(
      (p) => `${p.name}: ${p.resources.length} resources${p.error ? `, ${p.error}` : ""}`,
    ),
  );
  for (const m of mounts)
    assert.equal(
      await rt(A, "call", `resource://on-${m.backend}/journal/today.md`, "files/content", "read"),
      `# Today on ${m.backend}\n`,
    );
  log("\nOK: every step passed");
}
