// Mount types in Chromium, served from `dist/` (`pnpm run build` first): a test-only fragment,
// installed at run time, contributes a mount type on `org.statewalker.fragment-files/mount-types` whose
// reference (its client module, served by the test) gives a mount source over a tiny in-memory
// FilesApi the test drives from the page. Its mounts appear as Explorer roots, change, become
// unavailable (greyed, the reason under them, no children), disappear, and go with the fragment
// when it is disabled; files are written, read, opened, copied and moved across mounts through
// the commands, the clipboard and drag and drop.
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { type Launched, launch } from "@statewalker/app-shell.node/launch";
import { type Browser, chromium, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "..");
const DIST = join(ROOT, "dist");
const FILES = "org.statewalker.fragment-files";
const TEST_FRAGMENT = "org.example.test-mounts";

let browser: Browser;
let app: Launched;
beforeAll(async () => {
  if (!existsSync(join(DIST, "index.html"))) {
    throw new Error(`no build at ${DIST}: run \`pnpm run build\` in apps/files first`);
  }
  browser = await chromium.launch();
  app = await launch("browser");
});
afterAll(async () => {
  await browser?.close();
  await app?.close();
});

/**
 * The test fragment's client module: a FilesApi over a Map (files and folders), and a mount
 * source whose mounts `window.testMounts.set({ … })` changes: `test-a` (ready or unavailable with
 * a reason), `test-b` when `extra`, and a clashing `browser` when `clash`.
 */
const MODULE = `
const enc = new TextEncoder();
const norm = (p) => "/" + p.split("/").filter(Boolean).join("/");
const parent = (p) => norm(p.slice(0, p.lastIndexOf("/")));
const baseName = (p) => p.slice(p.lastIndexOf("/") + 1);
function tinyFiles() {
  const files = new Map();
  const dirs = new Set(["/"]);
  const mkdirs = (p) => { for (let d = norm(p); !dirs.has(d); d = parent(d)) dirs.add(d); };
  const under = (p, q) => q === p || q.startsWith(p === "/" ? "/" : p + "/");
  const api = {
    files,
    async *read(path, options = {}) {
      const f = files.get(norm(path));
      if (!f) throw new Error("no file " + path);
      const start = options.start ?? 0;
      const end = options.length === undefined ? f.bytes.length : start + options.length;
      const bytes = f.bytes.subarray(start, end);
      for (let i = 0; i < bytes.length; i += 1024) yield bytes.slice(i, i + 1024);
    },
    async write(path, content) {
      const chunks = [];
      for await (const c of content) chunks.push(c);
      const size = chunks.reduce((n, c) => n + c.length, 0);
      const bytes = new Uint8Array(size);
      let at = 0;
      for (const c of chunks) { bytes.set(c, at); at += c.length; }
      mkdirs(parent(norm(path)));
      files.set(norm(path), { bytes, mtime: Date.now() });
    },
    async mkdir(path) { mkdirs(path); },
    async *list(path, options = {}) {
      const dir = norm(path);
      const seen = new Set();
      const all = [...dirs].filter((d) => d !== dir && under(dir, d)).map((d) => [d, "directory"])
        .concat([...files.keys()].filter((f) => under(dir, f)).map((f) => [f, "file"]));
      for (const [p, kind] of all.sort((a, b) => a[0].localeCompare(b[0]))) {
        if (!options.recursive && parent(p) !== dir) continue;
        if (seen.has(p)) continue;
        seen.add(p);
        if (kind === "directory") yield { kind, name: baseName(p), path: p };
        else { const f = files.get(p); yield { kind, name: baseName(p), path: p, size: f.bytes.length, lastModified: f.mtime }; }
      }
    },
    async stats(path) {
      const p = norm(path);
      if (dirs.has(p)) return { kind: "directory" };
      const f = files.get(p);
      return f ? { kind: "file", size: f.bytes.length, lastModified: f.mtime } : undefined;
    },
    async exists(path) { return (await api.stats(path)) !== undefined; },
    async remove(path) {
      const p = norm(path);
      let found = false;
      for (const f of [...files.keys()]) if (under(p, f)) { files.delete(f); found = true; }
      for (const d of [...dirs]) if (d !== "/" && under(p, d)) { dirs.delete(d); found = true; }
      return found;
    },
    async copy(source, target) {
      const s = norm(source), t = norm(target);
      const stats = await api.stats(s);
      if (!stats) return false;
      if (stats.kind === "file") { mkdirs(parent(t)); files.set(t, { ...files.get(s) }); return true; }
      for (const d of [...dirs]) if (under(s, d)) dirs.add(t + d.slice(s.length));
      for (const [f, v] of [...files]) if (under(s, f)) files.set(t + f.slice(s.length), { ...v });
      mkdirs(parent(t));
      return true;
    },
    async move(source, target) {
      if (!(await api.copy(source, target))) return false;
      await api.remove(source);
      return true;
    },
  };
  return api;
}
const a = tinyFiles();
const b = tinyFiles();
await a.write("/readme.txt", [enc.encode("from test-a")]);
const listeners = new Set();
let state = { ready: true, reason: "", extra: false, clash: false };
const contexts = [];
window.testMounts = {
  a, b, contexts,
  text: (files, path) => { const f = files.files.get(path); return f ? new TextDecoder().decode(f.bytes) : undefined; },
  set(next) { state = { ...state, ...next }; for (const l of [...listeners]) l(); },
};
export function testMounts(context) {
  contexts.push(context);
  return {
    mounts() {
      const list = [state.ready
        ? { id: "test-a", title: "Test A", icon: "database", status: "ready", files: a, backend: "tiny" }
        : { id: "test-a", title: "Test A", icon: "database", status: "unavailable", reason: state.reason }];
      if (state.extra) list.push({ id: "test-b", title: "Test B", status: "ready", files: b });
      if (state.clash) list.push({ id: "browser", title: "Impostor", status: "ready", files: b });
      return list;
    },
    onChange(listener) { listeners.add(listener); return () => listeners.delete(listener); },
  };
}
`;

/** The app in a fresh profile and memory storage, the test module served at its archive path. */
async function open(): Promise<{ page: Page; errors: string[]; warnings: string[] }> {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 860 },
    serviceWorkers: "block",
  });
  await context.route(`**/archives/${TEST_FRAGMENT}/client/index.js`, (route) =>
    route.fulfill({ contentType: "text/javascript", body: MODULE }),
  );
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  const errors: string[] = [];
  const warnings: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "warning") warnings.push(message.text());
  });
  await page.goto(`${app.url}?storage=memory`);
  await page.waitForFunction(() => window.platform !== undefined);
  await row(page, "file:///browser/welcome.md").waitFor();
  return { page, errors, warnings };
}

/** Install and enable the test fragment: its mount type on the files fragment's point. */
async function installTestMounts(page: Page): Promise<void> {
  await page.evaluate(async (id) => {
    const manifest = JSON.stringify({
      $schema: "../../node_modules/@statewalker/kernel-legacy.core/schemas/fragment.v1.schema.json",
      id,
      version: "0.1.0",
      name: "Test mounts",
      engines: { platform: "^0.1.0" },
      aspects: { client: {} },
    });
    const client = JSON.stringify({
      $schema:
        "../../node_modules/@statewalker/kernel-legacy.core/schemas/fragment-aspect.v1.schema.json",
      extensions: [
        {
          point: "org.statewalker.fragment-files/mount-types",
          data: { id: "test", title: "Test Storage", icon: "database" },
          reference: { module: "./index.js", export: "testMounts" },
        },
      ],
    });
    const { kernel } = window.platform;
    const [installed] = await kernel.install([
      { "fragment.jsonc": manifest, "fragment.client.jsonc": client },
    ]);
    if (installed) await kernel.enable(installed.id);
  }, TEST_FRAGMENT);
  await row(page, "file:///test-a").waitFor();
}

const row = (page: Page, uri: string) => page.locator(`[role="treeitem"][data-uri="${uri}"]`);
const tab = (page: Page, title: string) =>
  page.locator(".dv-tab", { has: page.getByText(title, { exact: true }) });
const dialog = (page: Page) => page.getByTestId("dialog");

/** Call a command; a failure rejects with its message and its causes' (the bus wraps them). */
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
/** A file's text as the test mount's own FilesApi holds it (not through the files fragment). */
const inMount = (page: Page, mount: "a" | "b", path: string) =>
  page.evaluate(
    ({ mount, path }) => {
      const t = (window as unknown as { testMounts: Record<string, unknown> }).testMounts as {
        text(files: unknown, path: string): string | undefined;
        a: unknown;
        b: unknown;
      };
      return t.text(t[mount], path);
    },
    { mount, path },
  );
const setMounts = (page: Page, next: Record<string, unknown>) =>
  page.evaluate((next) => {
    (window as unknown as { testMounts: { set(n: unknown): void } }).testMounts.set(next);
  }, next);

async function expand(page: Page, uri: string): Promise<void> {
  const folder = row(page, uri);
  if ((await folder.getAttribute("aria-expanded")) !== "true") await folder.click();
  await expect.poll(() => folder.getAttribute("aria-expanded")).toBe("true");
}

async function answerDrop(page: Page, op: "Copy" | "Move"): Promise<void> {
  await dialog(page)
    .getByRole("option", { name: new RegExp(`^${op}`) })
    .click();
  await dialog(page).getByRole("button", { name: "OK" }).click();
}

describe("mount types", () => {
  it("mounts a contributed source live: appear, change, unavailable, clash, disappear", async () => {
    const { page, errors, warnings } = await open();
    await installTestMounts(page);
    // The source is built with its contributor's context; its mount is a root with its icon.
    expect(
      await page.evaluate(
        () => (window as unknown as { testMounts: { contexts: unknown[] } }).testMounts.contexts,
      ),
    ).toEqual([{ fragment: TEST_FRAGMENT }]);
    const root = row(page, "file:///test-a");
    await expect.poll(() => root.innerText()).toMatch(/Test A/i);
    expect(await root.getAttribute("data-status")).toBe("ready");
    expect(await root.locator('[data-icon="database"]').count()).toBe(1);
    const listed = await call<{ entries: { uri: string }[] }>(page, `${FILES}/list`, {
      uri: "file:///",
    });
    expect(listed.entries.map((e) => e.uri)).toEqual([
      "file:///browser",
      "file:///temp",
      "file:///test-a",
    ]);
    await expand(page, "file:///test-a");
    await row(page, "file:///test-a/readme.txt").waitFor();

    // Another mount appears, then goes.
    await setMounts(page, { extra: true });
    await row(page, "file:///test-b").waitFor();
    await setMounts(page, { extra: false });
    await row(page, "file:///test-b").waitFor({ state: "detached" });

    // A clash with a built-in mount is refused with a warning: one Browser Storage root still.
    await setMounts(page, { clash: true });
    await expect.poll(() => warnings.join("\n")).toMatch(/mount "browser".*refused/);
    expect(await row(page, "file:///browser").count()).toBe(1);
    expect(await read(page, "file:///browser/welcome.md")).toMatch(/Welcome/);
    await setMounts(page, { clash: false });

    // Unavailable: greyed, its reason under it, no children; the commands say why.
    await setMounts(page, { ready: false, reason: "The vault is locked." });
    await expect.poll(() => root.getAttribute("data-status")).toBe("unavailable");
    const reason = page.locator('[data-testid="files-mount-reason"][data-mount="test-a"]');
    await expect.poll(() => reason.innerText()).toBe("The vault is locked.");
    expect(await root.getAttribute("title")).toBe("The vault is locked.");
    expect(await row(page, "file:///test-a/readme.txt").count()).toBe(0);
    await root.click({ force: true });
    expect(await root.getAttribute("aria-expanded")).toBeNull();
    await expect(call(page, `${FILES}/list`, { uri: "file:///test-a" })).rejects.toThrow(
      /vault is locked/,
    );
    await expect(
      call(page, `${FILES}/write`, { uri: "file:///test-a/x.txt", text: "x" }),
    ).rejects.toThrow(/unavailable/);

    // Ready again: it lists again.
    await setMounts(page, { ready: true });
    await expect.poll(() => root.getAttribute("data-status")).toBe("ready");
    await expand(page, "file:///test-a");
    await row(page, "file:///test-a/readme.txt").waitFor();

    // The mount type's fragment disabled: its mount disappears.
    await page.evaluate((id) => window.platform.kernel.disable(id), TEST_FRAGMENT);
    await row(page, "file:///test-a").waitFor({ state: "detached" });
    await expect(exists(page, "file:///test-a/readme.txt")).rejects.toThrow(/no mount holds/);
    expect(errors).toEqual([]);
  });

  it("reads, writes, opens, copies and moves files across mounts", async () => {
    const { page, errors } = await open();
    await installTestMounts(page);

    // write and read through the commands land in the mount's own FilesApi.
    await call(page, `${FILES}/write`, { uri: "file:///test-a/notes/hello.md", text: "# Hello" });
    expect(await inMount(page, "a", "/notes/hello.md")).toBe("# Hello");
    expect(await read(page, "file:///test-a/readme.txt")).toBe("from test-a");
    await call(page, `${FILES}/new-folder`, { uri: "file:///test-a", name: "made" });
    expect(await exists(page, "file:///test-a/made")).toBe(true);

    // copy-to: Browser Storage → the mount, a folder too; and back.
    await call(page, `${FILES}/write`, { uri: "file:///browser/docs/a.txt", text: "alpha" });
    await call(page, `${FILES}/copy-to`, {
      from: ["file:///browser/welcome.md", "file:///browser/docs"],
      to: "file:///test-a",
    });
    expect(await inMount(page, "a", "/docs/a.txt")).toBe("alpha");
    expect(await inMount(page, "a", "/welcome.md")).toBe(
      await read(page, "file:///browser/welcome.md"),
    );
    await call(page, `${FILES}/copy-to`, {
      from: ["file:///test-a/readme.txt"],
      to: "file:///browser",
    });
    expect(await read(page, "file:///browser/readme.txt")).toBe("from test-a");

    // move-to: the mount → Temporary and back; the source goes, an open tab follows.
    await expand(page, "file:///test-a");
    await expand(page, "file:///test-a/notes");
    await row(page, "file:///test-a/notes/hello.md").dblclick();
    await tab(page, "hello.md").waitFor();
    await call(page, `${FILES}/move-to`, { from: ["file:///test-a/notes"], to: "file:///temp" });
    expect(await exists(page, "file:///test-a/notes")).toBe(false);
    expect(await inMount(page, "a", "/notes/hello.md")).toBeUndefined();
    expect(await read(page, "file:///temp/notes/hello.md")).toBe("# Hello");
    await expect
      .poll(async () =>
        (
          await call<{ views: { instance?: string }[] }>(page, "system.workbench/list-views")
        ).views.some((v) => v.instance === "file:///temp/notes/hello.md"),
      )
      .toBe(true);
    await call(page, `${FILES}/move-to`, {
      from: ["file:///temp/notes/hello.md"],
      to: "file:///test-a",
    });
    expect(await inMount(page, "a", "/hello.md")).toBe("# Hello");
    expect(await exists(page, "file:///temp/notes/hello.md")).toBe(false);

    // rename and delete within the mount, duplicate there.
    await call(page, `${FILES}/rename`, { uri: "file:///test-a/hello.md", name: "hi.md" });
    expect(await inMount(page, "a", "/hi.md")).toBe("# Hello");
    await call(page, `${FILES}/duplicate`, { uri: "file:///test-a/hi.md" });
    expect(await inMount(page, "a", "/hi copy.md")).toBe("# Hello");
    await call(page, `${FILES}/delete`, { uri: "file:///test-a/hi copy.md", confirm: false });
    expect(await exists(page, "file:///test-a/hi copy.md")).toBe(false);

    // The clipboard: copy in Browser Storage, paste into the mount.
    await call(page, `${FILES}/copy`, { uri: "file:///browser/readme.txt" });
    await call(page, `${FILES}/paste`, { uri: "file:///test-a/made" });
    expect(await inMount(page, "a", "/made/readme.txt")).toBe("from test-a");

    // Drag and drop: a Browser Storage file onto the mount's root, Move.
    await call(page, `${FILES}/write`, { uri: "file:///browser/drag.txt", text: "dragged" });
    await row(page, "file:///browser/drag.txt").waitFor();
    await row(page, "file:///browser/drag.txt").dragTo(row(page, "file:///test-a"));
    await expect.poll(() => dialog(page).innerText()).toContain("Copy or Move");
    await answerDrop(page, "Move");
    await expect.poll(() => inMount(page, "a", "/drag.txt")).toBe("dragged");
    expect(await exists(page, "file:///browser/drag.txt")).toBe(false);
    // …and back, Copy.
    await row(page, "file:///test-a/drag.txt").waitFor();
    await row(page, "file:///test-a/drag.txt").dragTo(row(page, "file:///temp"));
    await answerDrop(page, "Copy");
    await expect.poll(() => exists(page, "file:///temp/drag.txt")).toBe(true);
    expect(await inMount(page, "a", "/drag.txt")).toBe("dragged");

    // File Properties names the backend.
    await row(page, "file:///test-a/drag.txt").click();
    await call(page, `${FILES}/properties`);
    await expect
      .poll(() =>
        page
          .getByTestId("files-properties")
          .innerText()
          .catch(() => ""),
      )
      .toMatch(/Test A \(TINY\)|Test A \(tiny\)/);
    expect(errors).toEqual([]);
  });
});
