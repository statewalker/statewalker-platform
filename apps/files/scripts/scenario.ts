// The files application's part of the cross-host scenario (statewalker-platform#338; step 15 of
// apps/platform-model's scenario before): two storages kept the same by the fragment's own clock
// (org.statewalker.folder-sync), through a restart; an S3 bucket mounted, its key sealed in the
// user's vault by a page holding it, and every files command on it; after a sleep the runtime
// holds no key until a page unseals it again; the user's other runtime has the bucket, another
// user's has not. Skipped when no S3 endpoint answers (devkit's `s3Target`: S3_TEST_ENDPOINT).

import assert from "node:assert/strict";
import { servePageFiles } from "@statewalker/core.host/page";
import { Subscriber } from "@statewalker/core.host/testing";
import type { CommandToken } from "@statewalker/core.sdk";
import { createVault, vaultAgent } from "@statewalker/core.shell.browser/vault";
import type { HostRun } from "@statewalker/devkit.app.node/hosts";
import { ListPairs, PairFolders, SyncNow } from "@statewalker/fragment.folder-sync/api";
import { ShowExplorer } from "@statewalker/system.explorer/api";
import {
  CopyTo,
  Delete,
  Duplicate,
  ListFiles,
  MoveTo,
  NewFolder,
  OpenResource,
  ReadFile,
  Rename,
  RestoreFromTrash,
  WriteFile,
} from "@statewalker/system.files/api";
import {
  AddConnection,
  EditConnection,
  ListConnections,
  RemoveConnection,
  TestConnection,
} from "@statewalker/system.s3/api";
import { filesApp } from "../application.ts";

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON, checked by the asserts
type Json = any;

const README = "resource://notes/readme.md";
const DOCS = "resource://notes/docs";

export async function filesScenario(
  { api, connect, restart, s3 }: Pick<HostRun, "api" | "connect" | "restart" | "s3">,
  log: (line: string) => void = console.log,
) {
  const rt = (name: string, method: string, ...args: unknown[]) =>
    api("runtime", name, method, ...args);
  const show = (label: string, value: unknown) => log(`   ${label}: ${JSON.stringify(value)}`);
  const run = <Args>(token: CommandToken<Args, unknown>, args: Args, on: string) =>
    rt(on, "run", token.id, args);
  const client = async (id: string, runtime: string) => new Subscriber(id, await connect(runtime));
  const rowsOf = (c: Subscriber) => (c.model("explorer")?.rows ?? []).map((r: Json) => r.uri);

  log("\nTwo storages kept the same: a change of either comes to the other, after a restart too");
  const S = "alice/folder-sync";
  await rt(S, "create", {
    id: S,
    owner: "alice",
    application: filesApp.id,
    mounts: ["left", "right"],
  });
  const text = async (uri: string) =>
    ((await run(ReadFile, { uri }, S).catch(() => undefined)) as Json)?.text;
  const comes = async (uri: string, expected: string) => {
    const end = Date.now() + 20_000;
    while ((await text(uri)) !== expected) {
      assert.ok(Date.now() < end, `${uri} did not come`);
      await new Promise((r) => setTimeout(r, 100));
    }
  };
  await run(WriteFile, { uri: "resource://left/a.md", text: "a" }, S);
  await run(PairFolders, { a: "resource://left", b: "resource://right" }, S);
  await comes("resource://right/a.md", "a");
  await restart();
  await run(WriteFile, { uri: "resource://right/a.md", text: "a, changed" }, S);
  await comes("resource://left/a.md", "a, changed");
  const { pairs } = (await run(ListPairs, {}, S)) as Json;
  assert.deepEqual(pairs[0].conflicts, []);
  show("files the same", pairs[0].files);

  if (!s3) {
    log("\n(no S3 endpoint: the files application's S3 step is skipped)");
    return;
  }
  log("\nS3: a bucket mounted; every files command works on it");
  // alice's runtime of the files application, her other one, and bob's
  const F = "alice/files";
  const O = "alice/files-2";
  const B = "bob/files";
  for (const [id, owner] of [
    [F, "alice"],
    [O, "alice"],
    [B, "bob"],
  ] as const)
    await rt(id, "create", { id, owner, application: filesApp.id });
  // alice's vault: only a page holding her password seals and unseals what it keeps
  const { header } = await createVault("correct horse");
  await api("profile", "alice", "vaultCreate", header);
  const ftab = await client("files-tab", F);
  await run(WriteFile, { uri: README, text: "# Hello\n" }, F);
  await run(WriteFile, { uri: `${DOCS}/data.json`, text: '{"a":1}' }, F);
  await run(ShowExplorer, {}, F);
  const S3_ROOT = "resource://s3-team-bucket";
  // The key goes to alice's vault, sealed by a page holding it (her password): here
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
  const described = ((await rt(F, "describe")) as Json).mounts.find(
    (m: Json) => m.name === "s3-team-bucket",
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
  assert.equal(stored.files.s3.secretAccessKey, "vault:system.s3/s3-team-bucket.secret-access-key");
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
  // to the trash of the bucket, and back; then there for good
  const gone = (await run(Delete, { uri: `${S3_ROOT}/team/docs`, confirm: false }, F)) as Json;
  assert.equal(await s3.object(`${s3.prefix}/team/docs/data.json`), undefined);
  await run(RestoreFromTrash, { refs: gone.trashed }, F);
  assert.equal(await s3.object(`${s3.prefix}/team/docs/data.json`), '{"a":1}');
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
  await ftab.until(() => ftab.model(`editor:${S3_ROOT}/team/welcome.md`)?.text);
  show("an S3 file in the Markdown editor", ftab.model(`editor:${S3_ROOT}/team/welcome.md`).text);

  log("\nS3: a folder of the bucket and one of the project kept the same");
  const NEAR = "resource://notes/near";
  const FAR = `${S3_ROOT}/far`;
  const until = async (what: string, check: () => Promise<unknown>) => {
    const end = Date.now() + 30_000;
    while (!(await check())) {
      assert.ok(Date.now() < end, what);
      await new Promise((r) => setTimeout(r, 200));
    }
  };
  const inBucket = (path: string) => s3.object(`${s3.prefix}/far/${path}`);
  const near = async (path: string) =>
    ((await run(ReadFile, { uri: `${NEAR}/${path}` }, F).catch(() => undefined)) as Json)?.text;
  const pair = async () => ((await run(ListPairs, {}, F)) as Json).pairs[0];
  await run(NewFolder, { uri: "resource://notes", name: "near" }, F);
  await run(NewFolder, { uri: S3_ROOT, name: "far" }, F);
  await run(WriteFile, { uri: `${NEAR}/one.md`, text: "1" }, F);
  await run(WriteFile, { uri: `${FAR}/sub/two.md`, text: "2" }, F);
  await run(PairFolders, { a: NEAR, b: FAR }, F);
  await until("one.md came to the bucket", async () => (await inBucket("one.md")) === "1");
  await until("two.md came to the project", async () => (await near("sub/two.md")) === "2");
  await run(WriteFile, { uri: `${NEAR}/one.md`, text: "1, changed" }, F);
  await until("the change came", async () => (await inBucket("one.md")) === "1, changed");
  await run(Delete, { uri: `${FAR}/sub/two.md`, confirm: false }, F);
  await until("the deletion came", async () => (await near("sub/two.md")) === undefined);
  show("the pair", await pair());

  // after a sleep the runtime holds no key: a page holding the vault unseals it again
  await restart();
  // a bucket that cannot be read is no empty folder: nothing is deleted
  await run(SyncNow, {}, F).catch(() => {});
  await until("the pair says why it stopped", async () => (await pair()).state === "error");
  show("the pair without the key", await pair());
  assert.equal(await near("one.md"), "1, changed");
  await run(WriteFile, { uri: `${NEAR}/three.md`, text: "3" }, F);
  ftab.reconnect(await connect(F));
  await vaultPage();
  await run(SyncNow, {}, F);
  await until(
    "three.md came once the key is back",
    async () => (await inBucket("three.md")) === "3",
  );
  assert.equal(await inBucket("one.md"), "1, changed");
  // and her other runtime, woken, has the bucket too; bob's has not
  const names = async (id: string) =>
    ((await rt(id, "describe")) as Json).mounts.map((m: Json) =>
      typeof m === "string" ? m : m.name,
    );
  assert.ok((await names(O)).includes("s3-team-bucket"));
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
