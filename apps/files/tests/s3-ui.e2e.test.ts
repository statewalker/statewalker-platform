// The S3 fragment through the UI in Chromium (`pnpm run build` first), against rustfs
// (tests/s3-support.ts; skipped when it does not answer): the vault created in its view, a storage
// added from the Explorer's "Add S3 Storage…" button through the Storages settings form (its
// secret a password field, never shown back), tested and edited there; the mount in the Explorer:
// a folder and a file made from the context menu, the file edited and saved with Ctrl+S (the
// object checked in the bucket), dragged from the bucket to Browser Storage and back through the
// Copy or Move dialog, renamed with F2 and deleted; unavailable while the vault is locked; removed
// from the settings. `SCREENSHOTS=<dir>` saves screenshots of these steps there.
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
const PASSWORD = "a long test password";
const SCREENSHOTS = process.env.SCREENSHOTS;
const available = await s3Available();

let browser: Browser;
let app: Launched;
let bucket: string;
beforeAll(async () => {
  if (!available) return;
  if (!existsSync(join(DIST, "index.html")))
    throw new Error(`no build at ${DIST}: run \`pnpm run build\` in apps/files first`);
  bucket = await freshBucket("s3-ui");
  browser = await chromium.launch();
  app = await launch("browser");
});
afterAll(async () => {
  await browser?.close();
  await app?.close();
  if (bucket) await emptyBucket(bucket);
});

const row = (page: Page, uri: string) => page.locator(`[role="treeitem"][data-uri="${uri}"]`);
const tab = (page: Page, title: string) =>
  page.locator(".dv-tab", { has: page.getByText(title, { exact: true }) });
const dialog = (page: Page) => page.getByTestId("dialog");
const activity = (page: Page, name: string) =>
  page.getByTestId("activitybar").getByRole("button", { name, exact: true });
const vaultView = (page: Page) => page.getByTestId("vault-view");
const connectionRow = (page: Page, id: string) =>
  page.locator(`[data-testid="s3-connection"][data-id="${id}"]`);

async function screenshot(page: Page, name: string): Promise<void> {
  if (SCREENSHOTS) await page.screenshot({ path: join(SCREENSHOTS, `s3-${name}.png`) });
}

const read = (page: Page, uri: string) =>
  page.evaluate(
    async ({ uri, id }) =>
      (await window.platform.commands.call<{ text: string }>(`${id}/read`, { uri })).text,
    { uri, id: FILES },
  );
const exists = (page: Page, uri: string) =>
  page.evaluate(
    async ({ uri, id }) =>
      (await window.platform.commands.call<{ exists: boolean }>(`${id}/stat`, { uri })).exists,
    { uri, id: FILES },
  );

/** Right-click a row and pick a context menu entry. */
async function contextMenu(page: Page, uri: string, entry: RegExp): Promise<void> {
  await dialog(page).waitFor({ state: "detached" });
  await expect.poll(() => page.evaluate(() => document.body.style.pointerEvents)).not.toBe("none");
  await row(page, uri).click({ button: "right" });
  await page.getByRole("menuitem", { name: entry }).click();
}

async function answerDrop(page: Page, op: "Copy" | "Move"): Promise<void> {
  await dialog(page)
    .getByRole("option", { name: new RegExp(`^${op}`) })
    .click();
  await dialog(page).getByRole("button", { name: "OK" }).click();
}

const mountState = async (page: Page, uri: string) => {
  const root = row(page, uri);
  const status = await root.getAttribute("data-status");
  return status === "ready" ? status : `${status}: ${await root.getAttribute("title")}`;
};

describe.skipIf(!available)("S3 storages through the UI", () => {
  it("adds, tests and edits a storage in Settings, works on its files in the Explorer, removes it", async () => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 860 } });
    const page = await context.newPage();
    page.setDefaultTimeout(30_000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(app.url);
    await page.waitForFunction(() => window.platform !== undefined, undefined, { timeout: 30_000 });
    await row(page, "file:///browser/welcome.md").waitFor();

    // The vault, created in its view.
    await activity(page, "Vault").click();
    await page.locator('[data-testid="vault-view"][data-status="absent"]').waitFor();
    await vaultView(page).getByLabel("Password", { exact: true }).fill(PASSWORD);
    await vaultView(page).getByLabel("Password again").fill(PASSWORD);
    await vaultView(page).getByRole("button", { name: "Create the vault" }).click();
    await page.locator('[data-testid="vault-view"][data-status="unlocked"]').waitFor();

    // The Explorer's "Add S3 Storage…" opens Settings at Storages, on an empty form.
    await activity(page, "Explorer").click();
    await page.getByRole("button", { name: "Add S3 Storage…" }).click();
    const form = page.getByTestId("s3-form");
    await form.waitFor();
    expect(await page.getByTestId("s3-connection").count()).toBe(0);
    const fill = async (key: string, value: string) =>
      page.getByTestId(`s3-field-${key}`).fill(value);
    await fill("title", "Team Bucket");
    await fill("endpoint", S3_ENDPOINT);
    await fill("region", S3_REGION);
    await fill("bucket", bucket);
    await fill("prefix", "ui");
    await fill("accessKeyId", S3_ACCESS_KEY);
    const secret = page.getByTestId("s3-field-secretAccessKey");
    expect(await secret.getAttribute("type")).toBe("password");
    await secret.fill(S3_SECRET_KEY);
    await screenshot(page, "form");
    // Without the secret key: refused, nothing stored.
    await secret.fill("");
    await page.getByTestId("s3-save").click();
    await expect.poll(() => page.getByTestId("s3-error").innerText()).toMatch(/secret access key/);
    expect(await page.getByTestId("s3-connection").count()).toBe(0);
    await secret.fill(S3_SECRET_KEY);
    await page.getByTestId("s3-save").click();
    await form.waitFor({ state: "detached" });

    // Listed, mounted: Test Connection says the bucket answers.
    const id = "team-bucket";
    const mount = `file:///s3-${id}`;
    await expect
      .poll(() => connectionRow(page, id).getAttribute("data-status"), { timeout: 30_000 })
      .toBe("ready");
    await connectionRow(page, id).getByTestId("s3-test").click();
    await expect
      .poll(() => connectionRow(page, id).getByTestId("s3-test-result").getAttribute("data-ok"))
      .toBe("true");
    await screenshot(page, "storages");

    // Edit: the form never shows the key back; a new name alone keeps it.
    await connectionRow(page, id).getByTestId("s3-edit").click();
    await form.waitFor();
    expect(await page.getByTestId("s3-field-bucket").inputValue()).toBe(bucket);
    expect(await secret.inputValue()).toBe("");
    expect(await secret.getAttribute("placeholder")).toBe("Leave empty to keep");
    await fill("title", "Team Files");
    await page.getByTestId("s3-save").click();
    await form.waitFor({ state: "detached" });
    await expect.poll(() => connectionRow(page, id).innerText()).toContain("Team Files");
    // A new prefix needs the key again.
    await connectionRow(page, id).getByTestId("s3-edit").click();
    await fill("prefix", "elsewhere");
    await page.getByTestId("s3-save").click();
    await expect
      .poll(() => page.getByTestId("s3-error").innerText())
      .toMatch(/secret access key again/);
    await page.getByTestId("s3-cancel").click();
    await form.waitFor({ state: "detached" });

    // The Explorer: the mount, a folder and a file made from the context menu.
    await activity(page, "Explorer").click();
    await expect.poll(() => mountState(page, mount), { timeout: 30_000 }).toBe("ready");
    await expect.poll(() => row(page, mount).innerText()).toMatch(/Team Files/i);
    await contextMenu(page, mount, /New Folder/);
    await dialog(page).getByRole("textbox").fill("drafts");
    await dialog(page).getByRole("button", { name: "Create" }).click();
    await row(page, `${mount}/drafts`).waitFor();
    expect(await keysIn(bucket, "ui/drafts")).toEqual(["ui/drafts/"]);
    await contextMenu(page, `${mount}/drafts`, /New File/);
    await dialog(page).getByRole("textbox").fill("plan.md");
    await dialog(page).getByRole("button", { name: "Create" }).click();
    await row(page, `${mount}/drafts/plan.md`).waitFor();
    await tab(page, "plan.md").waitFor();

    // Typed in its editor, saved with Ctrl+S: the object holds the text.
    await page.locator(".cm-content:visible").first().click();
    await page.keyboard.type("# Plan\n\nKept in S3.");
    await page.keyboard.press("Control+s");
    await expect
      .poll(() => objectText(bucket, "ui/drafts/plan.md"), { timeout: 15_000 })
      .toBe("# Plan\n\nKept in S3.");
    await screenshot(page, "explorer");

    // Drag from the bucket onto Browser Storage: Copy or Move, Copy.
    await row(page, `${mount}/drafts/plan.md`).dragTo(row(page, "file:///browser"));
    await expect.poll(() => dialog(page).innerText()).toContain("Copy or Move");
    await screenshot(page, "drop-dialog");
    await answerDrop(page, "Copy");
    // The copy streams: the file exists before its bytes are all written, so wait for them.
    await expect
      .poll(() => read(page, "file:///browser/plan.md").catch(() => undefined))
      .toBe("# Plan\n\nKept in S3.");
    expect(await objectText(bucket, "ui/drafts/plan.md")).toBe("# Plan\n\nKept in S3.");
    // …and from Browser Storage into the bucket's root: Move.
    await row(page, "file:///browser/plan.md").waitFor();
    await row(page, "file:///browser/plan.md").dragTo(row(page, mount));
    await expect.poll(() => dialog(page).innerText()).toContain("Copy or Move");
    await answerDrop(page, "Move");
    await expect.poll(() => objectText(bucket, "ui/plan.md")).toBe("# Plan\n\nKept in S3.");
    await expect.poll(() => exists(page, "file:///browser/plan.md")).toBe(false);
    // …and within the bucket, into a new folder: Move.
    await contextMenu(page, mount, /New Folder/);
    await dialog(page).getByRole("textbox").fill("archive");
    await dialog(page).getByRole("button", { name: "Create" }).click();
    await row(page, `${mount}/archive`).waitFor();
    await row(page, `${mount}/plan.md`).dragTo(row(page, `${mount}/archive`));
    await answerDrop(page, "Move");
    await expect
      .poll(() => keysIn(bucket, "ui/"))
      .toEqual(["ui/archive/", "ui/archive/plan.md", "ui/drafts/", "ui/drafts/plan.md"]);

    // F2 renames in the bucket; Delete removes, after asking.
    await row(page, `${mount}/drafts/plan.md`).click();
    await page.keyboard.press("F2");
    await dialog(page).getByRole("textbox").fill("roadmap.md");
    await dialog(page).getByRole("button", { name: "Rename" }).click();
    await row(page, `${mount}/drafts/roadmap.md`).waitFor();
    await expect
      .poll(() => keysIn(bucket, "ui/drafts/"))
      .toEqual(["ui/drafts/", "ui/drafts/roadmap.md"]);
    await contextMenu(page, `${mount}/drafts/roadmap.md`, /Delete/);
    await dialog(page).getByRole("button", { name: "Delete" }).click();
    await row(page, `${mount}/drafts/roadmap.md`).waitFor({ state: "detached" });
    expect(await keysIn(bucket, "ui/drafts/")).toEqual(["ui/drafts/"]);

    // Locked in the Vault view: the mount is greyed with its reason, no children.
    await activity(page, "Vault").click();
    await vaultView(page).getByRole("button", { name: "Lock" }).click();
    await activity(page, "Explorer").click();
    await expect.poll(() => row(page, mount).getAttribute("data-status")).toBe("unavailable");
    const reason = page.locator(`[data-testid="files-mount-reason"][data-mount="s3-${id}"]`);
    await expect.poll(() => reason.innerText()).toMatch(/vault is locked/);
    expect(await row(page, `${mount}/drafts`).count()).toBe(0);
    await screenshot(page, "unavailable");
    // The Storages page says so too, and refuses to change anything while locked.
    await page.getByRole("menuitem", { name: "File" }).click();
    await page.getByRole("menuitem", { name: "Add S3 Storage…" }).click();
    await expect
      .poll(() => connectionRow(page, id).getByTestId("s3-reason").innerText())
      .toMatch(/vault is locked/);
    await page.getByTestId("s3-cancel").click();

    // Unlocked: removed from the settings, the mount goes; the bucket keeps its objects.
    await activity(page, "Vault").click();
    await vaultView(page).getByLabel("Password", { exact: true }).fill(PASSWORD);
    await vaultView(page).getByRole("button", { name: "Unlock" }).click();
    await page.locator('[data-testid="vault-view"][data-status="unlocked"]').waitFor();
    await page.evaluate(() =>
      window.platform.commands.call("system.settings/open", {
        category: "org.statewalker.fragment-s3/storages",
      }),
    );
    await connectionRow(page, id).getByTestId("s3-remove").click();
    await connectionRow(page, id).getByTestId("s3-remove-confirm").click();
    await connectionRow(page, id).waitFor({ state: "detached" });
    await page.getByTestId("s3-empty").waitFor();
    await activity(page, "Explorer").click();
    await row(page, mount).waitFor({ state: "detached" });
    expect(await keysIn(bucket, "ui/")).toEqual([
      "ui/archive/",
      "ui/archive/plan.md",
      "ui/drafts/",
    ]);
    expect(errors).toEqual([]);
    await context.close();
  }, 240_000);
});
