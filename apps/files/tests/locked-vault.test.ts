// An editor of a file whose storage's key is in the vault, while the vault is locked: text typed and
// not saved yet outlives the runtime's restart, and pages that are closed on the question for the
// password (statewalker-platform#1140).

import { servePageFiles } from "@statewalker/core.host/page";
import { Subscriber } from "@statewalker/core.host/testing";
import { localHost } from "@statewalker/core.host.node";
import { registerFilesBackend } from "@statewalker/core.sdk/files";
import { vaultAgent } from "@statewalker/core.shell.browser/vault";
import { viaFetch } from "@statewalker/devkit.app.node/hosts";
import { OpenResource, WriteFile } from "@statewalker/system.files/api";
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
  override async write(...args: Parameters<MemFilesApi["write"]>) {
    if (this.full) throw new Error("the bucket is full");
    return super.write(...args);
  }
}

/** A runtime that sleeps with "typed" in an editor of the bucket's file, which holds "saved": the
 * bucket took no write. */
async function asleepWithTyping() {
  const bucket = new Bucket();
  registerFilesBackend("s3", async () => bucket);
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
    bucket: "team",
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
