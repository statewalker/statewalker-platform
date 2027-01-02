// An editor of a file whose storage's key is in the vault, while the vault is locked: text typed and
// not saved yet outlives the runtime's restart, and pages that are closed on the question for the
// password (statewalker-platform#1140).

import { servePageFiles } from "@statewalker/core.host/page";
import { Subscriber } from "@statewalker/core.host/testing";
import { localHost } from "@statewalker/core.host.node";
import { registerFilesBackend } from "@statewalker/core.sdk/files";
import { vaultAgent } from "@statewalker/core.shell.browser/vault";
import { viaFetch } from "@statewalker/devkit.app.node/hosts";
import { DeleteForGood, Move, OpenResource, WriteFile } from "@statewalker/system.files/api";
import { AddConnection } from "@statewalker/system.s3/api";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { expect, test } from "vitest";
import { catalog } from "../catalog.ts";

const RT = "alice/locked";
const FILE = "resource://s3-team/a.txt";
// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;

/** The bucket; `full` when it takes no writes. */
class Bucket extends MemFilesApi {
  full = false;
  /** It does not answer. */
  away = false;
  /** Its reads wait for it. */
  slow: Promise<void> | undefined;
  override async *read(...args: Parameters<MemFilesApi["read"]>) {
    await this.slow;
    yield* super.read(...args);
  }
  override async write(...args: Parameters<MemFilesApi["write"]>) {
    if (this.full) throw new Error("the bucket is full");
    return super.write(...args);
  }
}

/** By name, one for each test: the runtimes of an earlier test may still save into theirs. */
const buckets = new Map<string, Bucket>();
registerFilesBackend("s3", async ({ s3 }) => {
  const bucket = buckets.get((s3 as { bucket: string }).bucket);
  if (!bucket || bucket.away) throw new Error("the bucket does not answer");
  return bucket;
});

/** A runtime that sleeps with "typed" in an editor of the bucket's file, which holds "saved": the
 * bucket took no write. */
async function asleepWithTyping() {
  const bucket = new Bucket();
  const name = `team-${buckets.size}`;
  buckets.set(name, bucket);
  const h = localHost(catalog);
  const run = (command: { id: string }, args: object) =>
    viaFetch(h.fetch)("runtime", RT, "run", command.id, args) as Promise<Json>;
  /** A page whose person answers the question for the password with `password`. */
  const page = (password: () => Promise<string>) => {
    const port = h.connect(RT, "storage") as MessagePort;
    servePageFiles(port as never, async () => new MemFilesApi(), vaultAgent(password));
    return port;
  };
  await h.api("runtime", RT, "create", {
    id: RT,
    owner: "alice",
    application: "org.statewalker.app.files",
  });
  const first = page(async () => "correct horse");
  await run(AddConnection, {
    title: "Team",
    endpoint: "http://127.0.0.1:1",
    bucket: name,
    accessKeyId: "AK",
    secretAccessKey: "s",
  });
  await run(WriteFile, { uri: FILE, text: "saved" });
  const tab = new Subscriber("tab", h.connect(RT));
  const { surfaceId } = await run(OpenResource, { uri: FILE });
  await tab.until(() => tab.model(surfaceId)?.text === "saved");
  bucket.full = true;
  expect(await tab.write(surfaceId, "/text", "typed")).toEqual({ ok: true });
  await new Promise((r) => setTimeout(r, 1500)); // past the autosave, refused
  first.close();
  h.sleep();
  return { h, bucket, run, page, surfaceId };
}

test("unsaved text survives a restart with a locked vault, whatever pages come and go", async () => {
  const { h, page, surfaceId } = await asleepWithTyping();
  let asked = 0;
  const closed = page(() => {
    asked++;
    return new Promise(() => {});
  });
  const woken = new Subscriber("woken", h.connect(RT));
  await expect.poll(() => asked, { timeout: 10_000 }).toBeGreaterThan(0);
  await new Promise((r) => setTimeout(r, 2000)); // longer than the page's start waits
  closed.close();
  page(async () => "correct horse");
  await woken.until(() => woken.model(surfaceId)?.text !== undefined);
  expect(woken.model(surfaceId).text).toBe("typed");
  h.sleep();
}, 60_000);

test("unsaved text survives restarts with no page to open the vault, and comes back with one", async () => {
  const { h, bucket, page, run, surfaceId } = await asleepWithTyping();
  for (let n = 0; n < 2; n++) {
    const woken = new Subscriber(`woken-${n}`, h.connect(RT));
    await expect(run(OpenResource, { uri: FILE })).rejects.toThrow();
    expect(woken.surfaces()).not.toContain(surfaceId);
    h.sleep();
  }

  const last = new Subscriber("last", h.connect(RT));
  await expect(run(OpenResource, { uri: FILE })).rejects.toThrow();
  bucket.full = false;
  page(async () => "correct horse");
  // by itself, and saved now that the bucket takes it
  await last.until(() => last.model(surfaceId)?.text !== undefined);
  expect(last.model(surfaceId).text).toBe("typed");
  await expect
    .poll(() => h.api("runtime", RT, "call", FILE, "system.files/content", "text"))
    .toBe("typed");
  h.sleep();
}, 60_000);

test("a file opened while its unsaved text is still on its way opens with it", async () => {
  const { h, page, run, surfaceId } = await asleepWithTyping();
  page(async () => {
    await new Promise((r) => setTimeout(r, 1000));
    return "correct horse";
  });
  const woken = new Subscriber("woken", h.connect(RT));
  await run(OpenResource, { uri: FILE });
  await woken.until(() => woken.model(surfaceId)?.text !== undefined);
  expect(woken.model(surfaceId).text).toBe("typed");
  h.sleep();
}, 60_000);

/** `asleepWithTyping`, woken with the vault open but the bucket away, so the typing is kept; the
 * bucket is back then, and nobody is told. */
async function keptTyping() {
  const at = await asleepWithTyping();
  at.bucket.away = true;
  at.page(async () => "correct horse");
  const tab = new Subscriber("tab", at.h.connect(RT));
  await expect(at.run(OpenResource, { uri: FILE })).rejects.toThrow();
  at.bucket.away = false;
  at.bucket.full = false;
  const text = (uri: string) =>
    at.h.api("runtime", RT, "call", uri, "system.files/content", "text");
  return { ...at, tab, text };
}

test("a deleted file stays deleted, whatever was typed in it", async () => {
  const { h, run, tab, surfaceId, text } = await keptTyping();
  await run(DeleteForGood, { uri: FILE, confirm: false });
  await new Promise((r) => setTimeout(r, 1500)); // past the autosave
  expect(tab.surfaces()).not.toContain(surfaceId);
  expect(await text(FILE)).toBeUndefined();
  h.sleep();
}, 60_000);

test("unsaved text goes with its file when that moves", async () => {
  const { h, run, tab, surfaceId, text } = await keptTyping();
  const to = "resource://s3-team/b.txt";
  await run(Move, { from: FILE, to });
  await expect.poll(() => text(to), { timeout: 5000 }).toBe("typed");
  expect(tab.surfaces()).not.toContain(surfaceId);
  expect(await text(FILE)).toBeUndefined();
  h.sleep();
}, 60_000);

test("what changes while the open files come back is remembered, should the runtime sleep again", async () => {
  const { h, bucket, run, page, surfaceId } = await asleepWithTyping();
  let answer = () => {};
  page(
    () =>
      new Promise((done) => {
        answer = () => done("correct horse");
      }),
  );
  const note = "resource://notes/meanwhile.txt";
  await run(WriteFile, { uri: note, text: "saved" });
  const { surfaceId: other } = await run(OpenResource, { uri: note });
  h.sleep();
  answer();

  const woken = new Subscriber("woken", h.connect(RT));
  bucket.full = false;
  page(async () => "correct horse");
  await woken.until(() => woken.model(surfaceId)?.text !== undefined);
  expect(woken.model(surfaceId).text).toBe("typed");
  await woken.until(() => woken.model(other)?.text === "saved");
  h.sleep();
}, 60_000);

/** A wake of `asleepWithTyping` in which the file's read does not end before `answer`. */
async function wokenSlowly() {
  const at = await asleepWithTyping();
  let answer = () => {};
  at.bucket.slow = new Promise((done) => {
    answer = done;
  });
  at.page(async () => "correct horse");
  const uri = "resource://notes/meanwhile.txt";
  await at.run(WriteFile, { uri, text: "saved" });
  await at.run(OpenResource, { uri });
  const late = async () => {
    answer();
    await new Promise((r) => setTimeout(r, 300));
  };
  return { ...at, late };
}

test("a runtime that slept stores nothing over what the one after it stored", async () => {
  const { h, bucket, page, surfaceId, late } = await wokenSlowly();
  h.sleep();
  bucket.slow = undefined;
  page(async () => "correct horse");
  const second = new Subscriber("second", h.connect(RT));
  await second.until(() => second.model(surfaceId)?.text === "typed");
  expect(await second.write(surfaceId, "/text", "typed more")).toEqual({ ok: true });
  await late();
  h.sleep();

  page(async () => "correct horse");
  const third = new Subscriber("third", h.connect(RT));
  await third.until(() => third.model(surfaceId)?.text !== undefined);
  expect(third.model(surfaceId).text).toBe("typed more");
  h.sleep();
}, 60_000);

test("a host closed while the open files come back ends with no error of theirs", async () => {
  const { h, late } = await wokenSlowly();
  const errors: unknown[] = [];
  const hear = (e: unknown) => errors.push(e);
  process.on("uncaughtException", hear);
  await h.close();
  await late();
  process.off("uncaughtException", hear);
  expect(errors).toEqual([]);
}, 60_000);
