// The S3 fragment through its commands in Chromium (`pnpm run build` first), against rustfs
// (tests/s3-support.ts; skipped when it does not answer): the vault created, a storage added with
// `org.statewalker.fragment-s3/add-connection`, its key kept in the vault and handed to the server half,
// which serves the bucket as a FilesApi; the mount `file:///s3-<id>` in the Explorer, unavailable
// while the vault is locked (after a reload too) and back once unlocked; files written, read,
// copied and moved within the bucket and across Browser Storage and Temporary through the files
// fragment's commands, every change checked in the bucket itself; the storage edited and removed.
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { type Launched, launch } from "@statewalker/app-shell.node/launch";
import { type Browser, chromium, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  emptyBucket,
  freshBucket,
  keysIn,
  objectText,
  S3_ACCESS_KEY,
  S3_ENDPOINT,
  S3_REGION,
  S3_SECRET_KEY,
  s3Available,
} from "./s3-support.js";

const ROOT = resolve(import.meta.dirname, "..");
const DIST = join(ROOT, "dist");
const FILES = "org.statewalker.fragment-files";
const S3 = "org.statewalker.fragment-s3";
const PASSWORD = "a long test password";
const available = await s3Available();

let browser: Browser;
let app: Launched;
let bucket: string;
beforeAll(async () => {
  if (!available) return;
  if (!existsSync(join(DIST, "index.html")))
    throw new Error(`no build at ${DIST}: run \`pnpm run build\` in apps/files first`);
  bucket = await freshBucket("s3-commands");
  browser = await chromium.launch();
  app = await launch("browser");
});
afterAll(async () => {
  await browser?.close();
  await app?.close();
  if (bucket) await emptyBucket(bucket);
});

const row = (page: Page, uri: string) => page.locator(`[role="treeitem"][data-uri="${uri}"]`);

/** Call a command; a failure rejects with its message and its causes'. */
const call = async <T>(page: Page, command: string, input: unknown = {}): Promise<T> => {
  const result = await page.evaluate(
    async ({ command, input }) => {
      try {
        return { ok: await window.platform.commands.call<T>(command, input) };
      } catch (error) {
        const parts: string[] = [];
        for (let e: unknown = error; e !== undefined && parts.length < 4; ) {
          parts.push(e instanceof Error ? e.message : String(e));
          e = e instanceof Error ? e.cause : undefined;
        }
        return { error: parts.join(": ") };
      }
    },
    { command, input },
  );
  if ("error" in result) throw new Error(result.error);
  return result.ok as T;
};
const exists = async (page: Page, uri: string) =>
  (await call<{ exists: boolean }>(page, `${FILES}/stat`, { uri })).exists;
const read = async (page: Page, uri: string) =>
  (await call<{ text: string }>(page, `${FILES}/read`, { uri })).text;
const mountStatus = (page: Page, id: string) =>
  row(page, `file:///s3-${id}`).getAttribute("data-status");
/** The mount's status and, unavailable, its reason: what a failed poll shows. */
const mountState = async (page: Page, id: string) => {
  const root = row(page, `file:///s3-${id}`);
  const status = await root.getAttribute("data-status");
  return status === "ready" ? status : `${status}: ${await root.getAttribute("title")}`;
};

async function waitForApp(page: Page): Promise<void> {
  await page.waitForFunction(() => window.platform !== undefined, undefined, { timeout: 30_000 });
  await row(page, "file:///browser").waitFor({ timeout: 30_000 });
}

describe.skipIf(!available)("S3 storages through the commands", () => {
  it("adds a storage, mounts it, locks and reloads, edits files across mounts, removes it", async () => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 860 } });
    const page = await context.newPage();
    page.setDefaultTimeout(30_000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(app.url);
    await waitForApp(page);

    // No vault yet: adding is refused, and says why.
    const input = {
      title: "Team Bucket",
      endpoint: S3_ENDPOINT,
      region: S3_REGION,
      bucket,
      prefix: "work",
      pathStyle: true,
      accessKeyId: S3_ACCESS_KEY,
      secretAccessKey: S3_SECRET_KEY,
    };
    await expect(call(page, `${S3}/add-connection`, input)).rejects.toThrow(/Create the vault/);
    await page.evaluate((password) => window.platform.vault.create(password), PASSWORD);

    // Added: its settings hold no key; the vault holds it under the family's name.
    const added = await call<{ connection: { id: string; mount: string } }>(
      page,
      `${S3}/add-connection`,
      input,
    );
    expect(added.connection).toMatchObject({ id: "team-bucket", mount: "s3-team-bucket" });
    const id = added.connection.id;
    const mount = `file:///s3-${id}`;
    const stored = await page.evaluate(async () => ({
      settings: JSON.parse(
        String(window.platform.settings.of("org.statewalker.fragment-s3").get("connections")),
      ) as Record<string, unknown>[],
      names: await window.platform.settings
        .categorySecrets("org.statewalker.fragment-s3/storages")
        ?.names(),
    }));
    expect(stored.settings).toMatchObject([{ id, bucket, prefix: "work" }]);
    expect(Object.keys(stored.settings[0] ?? {})).not.toContain("secretAccessKey");
    expect(stored.names).toEqual(["S3_CONNECTION_TEAM_BUCKET"]);
    // A second storage that would see the same keys (same endpoint and bucket, a prefix equal to,
    // inside or around "work") is refused: copies and Replace between aliased mounts lose files.
    for (const prefix of ["work", "work/sub", "", "/work/"])
      await expect(
        call(page, `${S3}/add-connection`, { ...input, title: `Alias ${prefix}`, prefix }),
      ).rejects.toThrow(/overlaps/);
    for (const endpoint of [`${S3_ENDPOINT}/`, S3_ENDPOINT.toUpperCase()])
      await expect(
        call(page, `${S3}/add-connection`, { ...input, title: "Alias endpoint", endpoint }),
      ).rejects.toThrow(/overlaps/);
    expect(
      await page.evaluate(
        () =>
          JSON.parse(
            String(window.platform.settings.of("org.statewalker.fragment-s3").get("connections")),
          ).length,
      ),
    ).toBe(1);
    await expect.poll(() => mountState(page, id), { timeout: 30_000 }).toBe("ready");
    expect(await call(page, `${S3}/test-connection`, { id })).toEqual({ ok: true });
    const listed = await call<{ connections: { id: string; status: string }[] }>(
      page,
      `${S3}/list-connections`,
    );
    expect(listed.connections).toMatchObject([
      { id, status: "ready", bucket, prefix: "work", keyStored: true },
    ]);
    expect(JSON.stringify(listed)).not.toContain("secretAccessKey");

    // Files: written and read through the mount, each one an object under the prefix.
    await call(page, `${FILES}/write`, { uri: `${mount}/notes/hello.md`, text: "# Hello" });
    expect(await objectText(bucket, "work/notes/hello.md")).toBe("# Hello");
    expect(await read(page, `${mount}/notes/hello.md`)).toBe("# Hello");
    await call(page, `${FILES}/new-folder`, { uri: mount, name: "made" });
    expect(await exists(page, `${mount}/made`)).toBe(true);
    expect(await keysIn(bucket, "work/made")).toEqual(["work/made/"]);

    // Copy: Browser Storage into the bucket (a folder too), the bucket into Browser Storage.
    await call(page, `${FILES}/write`, { uri: "file:///browser/docs/a.txt", text: "alpha" });
    await call(page, `${FILES}/copy-to`, {
      from: ["file:///browser/welcome.md", "file:///browser/docs"],
      to: mount,
    });
    expect(await objectText(bucket, "work/docs/a.txt")).toBe("alpha");
    expect(await objectText(bucket, "work/welcome.md")).toBe(
      await read(page, "file:///browser/welcome.md"),
    );
    await call(page, `${FILES}/copy-to`, {
      from: [`${mount}/notes/hello.md`],
      to: "file:///browser",
    });
    expect(await read(page, "file:///browser/hello.md")).toBe("# Hello");
    expect(await objectText(bucket, "work/notes/hello.md")).toBe("# Hello");

    // Copy and move within the bucket.
    await call(page, `${FILES}/copy-to`, { from: [`${mount}/docs/a.txt`], to: `${mount}/made` });
    expect(await objectText(bucket, "work/made/a.txt")).toBe("alpha");
    await call(page, `${FILES}/move-to`, { from: [`${mount}/notes`], to: `${mount}/made` });
    expect(await objectText(bucket, "work/made/notes/hello.md")).toBe("# Hello");
    expect(await keysIn(bucket, "work/notes/")).toEqual([]);

    // Move: the bucket to Temporary and back.
    await call(page, `${FILES}/move-to`, { from: [`${mount}/made/notes`], to: "file:///temp" });
    expect(await read(page, "file:///temp/notes/hello.md")).toBe("# Hello");
    expect(await keysIn(bucket, "work/made/notes/")).toEqual([]);
    await call(page, `${FILES}/move-to`, { from: ["file:///temp/notes/hello.md"], to: mount });
    expect(await objectText(bucket, "work/hello.md")).toBe("# Hello");
    expect(await exists(page, "file:///temp/notes/hello.md")).toBe(false);
    // …and Browser Storage into the bucket.
    await call(page, `${FILES}/move-to`, { from: ["file:///browser/docs/a.txt"], to: mount });
    expect(await objectText(bucket, "work/a.txt")).toBe("alpha");
    expect(await exists(page, "file:///browser/docs/a.txt")).toBe(false);

    // Rename, duplicate and delete in the bucket.
    await call(page, `${FILES}/rename`, { uri: `${mount}/hello.md`, name: "hi.md" });
    expect(await objectText(bucket, "work/hi.md")).toBe("# Hello");
    expect(await objectText(bucket, "work/hello.md")).toBeUndefined();
    await call(page, `${FILES}/duplicate`, { uri: `${mount}/hi.md` });
    expect(await objectText(bucket, "work/hi copy.md")).toBe("# Hello");
    await call(page, `${FILES}/delete`, { uri: `${mount}/hi copy.md`, confirm: false });
    await call(page, `${FILES}/delete`, { uri: `${mount}/made`, confirm: false });
    expect(await keysIn(bucket, "work/made")).toEqual([]);
    expect(await exists(page, `${mount}/hi copy.md`)).toBe(false);

    // Locked: unavailable, the reason says why, the files commands refuse; unlocked: back.
    await page.evaluate(() => window.platform.vault.lock());
    await expect.poll(() => mountStatus(page, id), { timeout: 30_000 }).toBe("unavailable");
    expect(await row(page, mount).getAttribute("title")).toMatch(/vault is locked/);
    await expect(read(page, `${mount}/hi.md`)).rejects.toThrow(/vault is locked/);
    await expect(call(page, `${S3}/test-connection`, { id })).resolves.toMatchObject({ ok: false });
    await page.evaluate((password) => window.platform.vault.unlock(password), PASSWORD);
    await expect.poll(() => mountState(page, id), { timeout: 30_000 }).toBe("ready");

    // A reload: the storage is still there, unavailable until the vault is unlocked.
    await page.reload();
    await waitForApp(page);
    await expect.poll(() => mountStatus(page, id), { timeout: 30_000 }).toBe("unavailable");
    await page.evaluate((password) => window.platform.vault.unlock(password), PASSWORD);
    await expect.poll(() => mountState(page, id), { timeout: 30_000 }).toBe("ready");
    expect(await read(page, `${mount}/hi.md`)).toBe("# Hello");

    // Edit: a new title alone keeps the key; a new prefix without the key is refused.
    await call(page, `${S3}/update-connection`, {
      ...input,
      id,
      title: "Renamed",
      secretAccessKey: "",
    });
    await expect.poll(() => row(page, mount).innerText()).toMatch(/Renamed/i);
    await expect(
      call(page, `${S3}/update-connection`, { ...input, id, prefix: "other", secretAccessKey: "" }),
    ).rejects.toThrow(/secret access key again/);
    // A wrong key: the storage is mounted unavailable, its error from S3.
    await call(page, `${S3}/update-connection`, { ...input, id, secretAccessKey: "wrong-key" });
    await expect.poll(() => mountStatus(page, id), { timeout: 30_000 }).toBe("unavailable");
    expect(await call(page, `${S3}/test-connection`, { id })).toMatchObject({ ok: false });
    await call(page, `${S3}/update-connection`, { ...input, id });
    await expect.poll(() => mountState(page, id), { timeout: 30_000 }).toBe("ready");

    // Removed: the mount goes, the key leaves the vault, the bucket keeps its objects.
    await call(page, `${S3}/remove-connection`, { id });
    await row(page, mount).waitFor({ state: "detached" });
    expect(
      await page.evaluate(() =>
        window.platform.settings.categorySecrets("org.statewalker.fragment-s3/storages")?.names(),
      ),
    ).toEqual([]);
    expect(await objectText(bucket, "work/hi.md")).toBe("# Hello");
    expect(errors).toEqual([]);
    await context.close();
  }, 240_000);
});
