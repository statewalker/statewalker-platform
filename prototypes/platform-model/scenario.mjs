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

export async function scenario({ api, restart, log = console.log }) {
  const rt = (name, method, ...args) => api("runtime", name, method, ...args);
  const show = (label, value) => log(`   ${label}: ${JSON.stringify(value)}`);
  const step = (title) => log(`\n${title}`);

  step("1. Three app runtimes from one application template (overlay adds a fragment)");
  await rt(A, "create", { id: A, owner: "alice", application: APP });
  await rt(B, "create", { id: B, owner: "bob", application: APP });
  await rt(R, "create", { id: R, owner: "alice", application: APP, overlay: { add: ["org.example.image"] }, projects: ["notes", "photos"] });
  for (const id of [A, B, R]) show(id, (({ fragments, projects }) => ({ fragments, projects }))(await rt(id, "describe")));
  assert.deepEqual((await rt(R, "describe")).fragments, ["org.example.files", "org.example.markdown", "org.example.image"]);

  step("2. Write a resource; read it through views contributed by another fragment");
  await rt(A, "call", README, "files/content", "write", ["# Hello\n\nWorld.\n\n## Next\n\nMore."]);
  const html = await rt(A, "open", `resource+html://notes/readme.md`);
  show("resource+html", html);
  assert.match(html.body, /<h1>Hello<\/h1>/);
  show("markdown/outline", await rt(A, "call", README, "markdown/outline", "headings"));
  show("files/folder of project://notes", await rt(A, "call", "project://notes", "files/folder", "list"));
  show("markdown/recent (workspace level, kept by the markdown instance)", await rt(A, "call", `workspace://${A}`, "markdown/recent", "opened", [README]));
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
  assert.match((await rt(A, "open", "resource+html://notes/readme.md")).body, /theme-project-contrast/);
  assert.equal((await where(R)).value, "alice-dark");

  step("5. What a resource offers depends on its MIME type and on the runtime's fragments");
  for (const id of [A, R]) await rt(id, "call", "resource://notes/photo.png", "files/content", "write", ["PNG 1024x768"]);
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
  show("photo.png content still there", await rt(A, "call", "resource://notes/photo.png", "files/content", "read"));

  step("7. The vault: the profile stores ciphertext, only the client unlocks");
  const { header, key } = await createVault("correct horse");
  await api("profile", "alice", "vaultCreate", header);
  await api("profile", "alice", "vaultPut", "org.example.s3/secret-key", await seal(key, "s3cr3t-value"));
  const disk = await api("profile", "alice", "dump");
  show("profile storage", disk);
  assert.ok(!JSON.stringify(disk).includes("s3cr3t-value"));
  const sealed = await rt(A, "call", `workspace://${A}`, "runtime/vault", "sealed", ["org.example.s3/secret-key"]);
  const unlocked = await unlockVault(await api("profile", "alice", "vaultHeader"), "correct horse");
  show("the runtime hands the client the sealed value; the client opens it", await unseal(unlocked, sealed));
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
  assert.deepEqual(after.links, { "org.example.files": 1 }, "only the files instance woke for an html view");
  assert.ok(!after.fragments.includes("org.example.image"), "the removal survived");
  show(`${R} thumb after wake`, await rt(R, "open", "resource+thumb://notes/photo.png?w=64"));
  show("markdown instance (never called since the wake)", await api("fragment", `${A}/org.example.markdown`, "stats"));
  log("\nOK: every step passed");
}
