// Seam 1: settings categories (statewalker-root#611). Fragments contribute categories on the
// `settings-categories` point (with an optional view of their own), schema pages name the category
// they belong to, and the model gives the categories as a tree, searches settings across them,
// marks modified values, and resets a whole category.

import { SecretsError } from "@statewalker/system.profile";
import { describe, expect, it } from "vitest";
import { type SettingsCategory, SYSTEM_SETTINGS_ID } from "../src/index.js";
import { fragmentWith, notesPage, platform } from "./helpers.js";

const FILES = "org.example.files";
const TEXT = "org.example.text";
const MARKDOWN = "org.example.markdown";
const NOTES = "org.example.notes";

const filesFragment = fragmentWith(FILES, [
  { point: "settings-categories", data: { id: "files", title: "Files", icon: "files", order: 10 } },
  { point: "settings-categories", data: { id: "editor", title: "Editor", order: 20 } },
  {
    point: "settings-categories",
    data: { id: "editor-fonts", title: "Fonts", parent: `${FILES}/editor`, order: 1 },
  },
  {
    point: "settings",
    data: {
      title: "Explorer",
      category: `${FILES}/files`,
      schema: {
        type: "object",
        properties: {
          hidden: { type: "boolean", title: "Show hidden files", default: false },
          foldersFirst: {
            type: "boolean",
            title: "Folders first",
            description: "Sort folders before files",
            default: true,
          },
        },
      },
    },
  },
]);

const textFragment = fragmentWith(TEXT, [
  {
    point: "settings",
    data: {
      title: "Text Editor",
      category: `${FILES}/editor`,
      order: 1,
      schema: {
        type: "object",
        properties: { tabSize: { type: "integer", title: "Tab size", default: 2 } },
      },
    },
  },
]);

const markdownFragment = fragmentWith(MARKDOWN, [
  {
    point: "settings",
    data: {
      title: "Markdown",
      category: `${FILES}/editor`,
      order: 2,
      schema: {
        type: "object",
        properties: {
          preview: { type: "boolean", title: "Open preview beside", default: false },
        },
      },
    },
  },
]);

const notesFragment = fragmentWith(NOTES, [{ point: "settings", data: notesPage }]);

const shape = (categories: readonly SettingsCategory[]): unknown =>
  categories.map((c) => ({
    id: c.id,
    pages: c.pages.map((p) => p.fragment),
    ...(c.children.length > 0 ? { children: shape(c.children) } : {}),
  }));

describe("settings categories", () => {
  it("nests contributed categories, puts each page in the category it names, by order", async () => {
    const { settings } = await platform([
      notesFragment,
      markdownFragment,
      textFragment,
      filesFragment,
    ]);
    // A page naming no category is a category of its own (its fragment's id, its page's title).
    expect(shape(settings.tree())).toEqual([
      { id: NOTES, pages: [NOTES] },
      { id: `${FILES}/files`, pages: [FILES] },
      {
        id: `${FILES}/editor`,
        pages: [TEXT, MARKDOWN],
        children: [{ id: `${FILES}/editor-fonts`, pages: [] }],
      },
    ]);
    const editor = settings.category(`${FILES}/editor`);
    expect(editor).toMatchObject({ title: "Editor", fragment: FILES, order: 20, hasView: false });
    expect(settings.category(NOTES)).toMatchObject({ title: "Notes", implicit: true });
    // The flat list, depth first.
    expect(settings.categories().map((c) => c.id)).toEqual([
      NOTES,
      `${FILES}/files`,
      `${FILES}/editor`,
      `${FILES}/editor-fonts`,
    ]);
  });

  it("gives a page naming a category nobody contributes a category of its own", async () => {
    const { settings } = await platform([textFragment, markdownFragment]);
    // Each its own category, sorted by the pages' order.
    expect(shape(settings.tree())).toEqual([
      { id: TEXT, pages: [TEXT] },
      { id: MARKDOWN, pages: [MARKDOWN] },
    ]);
  });

  it("puts a category whose parent is missing, or that names itself, at the root", async () => {
    const { settings } = await platform([
      fragmentWith(FILES, [
        { point: "settings-categories", data: { id: "a", title: "A", parent: `${FILES}/b` } },
        { point: "settings-categories", data: { id: "b", title: "B", parent: `${FILES}/a` } },
        { point: "settings-categories", data: { id: "c", title: "C", parent: "nobody/x" } },
        { point: "settings-categories", data: { id: "d", title: "D", parent: `${FILES}/d` } },
      ]),
    ]);
    const roots = settings.tree().map((c) => c.id);
    expect(roots).toContain(`${FILES}/c`);
    expect(roots).toContain(`${FILES}/d`);
    // A cycle is broken: every category shows exactly once.
    expect(
      settings
        .categories()
        .map((c) => c.id)
        .sort(),
    ).toEqual([`${FILES}/a`, `${FILES}/b`, `${FILES}/c`, `${FILES}/d`]);
  });

  it("follows the contributors: a disabled fragment's categories and pages leave", async () => {
    const { settings, kernel } = await platform([filesFragment, textFragment]);
    await kernel.disable(FILES);
    expect(shape(settings.tree())).toEqual([{ id: TEXT, pages: [TEXT] }]);
    await kernel.enable(FILES);
    await kernel.activate("client");
    expect(settings.category(`${FILES}/editor`)?.pages.map((p) => p.fragment)).toEqual([TEXT]);
  });

  it("refuses category data the point's schema refuses", async () => {
    const { settings, refused } = await platform([
      fragmentWith(FILES, [
        { point: "settings-categories", data: { id: "Bad Id", title: "Bad" } },
        { point: "settings-categories", data: { id: "ok", title: "Ok", extra: true } },
      ]),
    ]);
    expect(settings.categories()).toEqual([]);
    expect(refused().length).toBe(2);
  });

  it("marks a category with a view, and resolves it through the host", async () => {
    const component = () => null;
    const { settings } = await platform(
      [
        fragmentWith(FILES, [
          {
            point: "settings-categories",
            data: { id: "keys", title: "Keyboard Shortcuts", keywords: ["keybinding"] },
            reference: { module: "./index.js", export: "Keys" },
          },
        ]),
      ],
      { module: async () => component },
    );
    expect(settings.category(`${FILES}/keys`)).toMatchObject({ hasView: true, pages: [] });
    await expect(settings.view(`${FILES}/keys`)).resolves.toBeTypeOf("function");
    await expect(settings.view("nobody/none")).resolves.toBeUndefined();
  });

  it("titles categories in the interface language", async () => {
    const { settings, l10n } = await platform(
      [
        fragmentWith(FILES, [
          { point: "settings-categories", data: { id: "files", title: "Files" } },
          {
            point: "l10n",
            data: {
              locale: "fr",
              messages: { "settings-categories.files.title": "Fichiers" },
            },
          },
        ]),
      ],
      { locale: "fr" },
    );
    expect(settings.category(`${FILES}/files`)?.title).toBe("Fichiers");
    l10n?.setLocale("en");
    expect(settings.category(`${FILES}/files`)?.title).toBe("Files");
  });
});

describe("searching settings", () => {
  it("finds settings by label, description or key across categories, every word", async () => {
    const { settings } = await platform([filesFragment, textFragment, markdownFragment]);
    const found = (query: string) =>
      settings.search(query).map((r) => ({
        category: r.category.id,
        fields: r.pages.flatMap((p) => p.fields.map((f) => `${p.page.fragment}:${f.key}`)),
      }));
    expect(found("folders")).toEqual([
      { category: `${FILES}/files`, fields: [`${FILES}:foldersFirst`] },
    ]);
    expect(found("SORT before")).toEqual([
      { category: `${FILES}/files`, fields: [`${FILES}:foldersFirst`] },
    ]);
    expect(found("tabsize")).toEqual([
      { category: `${FILES}/editor`, fields: [`${TEXT}:tabSize`] },
    ]);
    // A category's own title brings every setting of it.
    expect(found("editor")).toEqual([
      { category: `${FILES}/editor`, fields: [`${TEXT}:tabSize`, `${MARKDOWN}:preview`] },
    ]);
    expect(found("nothing like this")).toEqual([]);
    // An empty query finds nothing to filter: every category, every setting.
    expect(found("  ").length).toBe(3);
  });

  it("finds a category with a view by its title and keywords", async () => {
    const { settings } = await platform(
      [
        fragmentWith(FILES, [
          {
            point: "settings-categories",
            data: { id: "keys", title: "Keyboard Shortcuts", keywords: ["keybinding", "chord"] },
            reference: { module: "./index.js", export: "Keys" },
          },
        ]),
      ],
      { module: async () => () => null },
    );
    expect(settings.search("chord").map((r) => r.category.id)).toEqual([`${FILES}/keys`]);
    expect(settings.search("keyboard").map((r) => r.category.id)).toEqual([`${FILES}/keys`]);
    expect(settings.search("fonts")).toEqual([]);
  });
});

describe("modified values and resets", () => {
  it("marks the values set away from their default, and resets a category's pages", async () => {
    const { settings } = await platform([filesFragment, textFragment, markdownFragment]);
    settings.of(TEXT).set("tabSize", 4);
    settings.of(MARKDOWN).set("preview", false); // the default: not modified
    settings.of(FILES).set("hidden", true);
    expect(settings.state().modified).toEqual({ [FILES]: ["hidden"], [TEXT]: ["tabSize"] });
    settings.resetCategory(`${FILES}/editor`);
    expect(settings.of(TEXT).values()).toEqual({ tabSize: 2 });
    expect(settings.state().modified).toEqual({ [FILES]: ["hidden"] });
  });
});

describe("opening the settings", () => {
  it("opens the view through the workbench and asks it to reveal a category", async () => {
    const opened: string[] = [];
    const { settings } = await platform([filesFragment], {
      workbench: { open: (id: string) => opened.push(id) },
    });
    const seen: unknown[] = [];
    settings.observeReveal((r) => seen.push(r && { category: r.category, query: r.query }));
    expect(settings.open({ category: `${FILES}/files`, query: "hidden" })).toBe("view");
    expect(opened).toEqual([`${SYSTEM_SETTINGS_ID}/settings`]);
    expect(seen.at(-1)).toEqual({ category: `${FILES}/files`, query: "hidden" });
    expect(settings.dialog().open).toBe(false);
  });

  it("opens the dialog without a workbench, and closes it", async () => {
    const { settings } = await platform([filesFragment]);
    expect(settings.open({ category: `${FILES}/files` })).toBe("dialog");
    expect(settings.dialog()).toEqual({ open: true });
    expect(settings.revealed()?.category).toBe(`${FILES}/files`);
    settings.closeDialog();
    expect(settings.dialog()).toEqual({ open: false });
    settings.openDialog();
    expect(settings.dialog().open).toBe(true);
  });
});

describe("a reveal request", () => {
  // A window opened later (the activity bar's Settings entry) must not apply an old request.
  it("is applied once: consumed, a later window gets none, the next request still counts", async () => {
    const { settings } = await platform([filesFragment], {
      workbench: { open: () => {} },
    });
    settings.open({ category: `${FILES}/files`, query: "hidden" });
    const first = settings.revealed();
    expect(first?.category).toBe(`${FILES}/files`);
    settings.consumeReveal(first?.seq ?? 0);
    expect(settings.revealed()).toBeUndefined();
    const later: unknown[] = [];
    settings.observeReveal((r) => later.push(r));
    expect(later).toEqual([undefined]);
    settings.open({ query: "editor" });
    expect(settings.revealed()?.seq).toBeGreaterThan(first?.seq ?? 0);
    expect(later.at(-1)).toMatchObject({ query: "editor" });
    // Consuming an older request leaves a newer one alone.
    settings.consumeReveal(first?.seq ?? 0);
    expect(settings.revealed()?.query).toBe("editor");
  });
});

describe("the core fragments' categories", () => {
  it("are accepted by the point: system.l10n's Language, system.workbench's Keyboard Shortcuts", async () => {
    const { systemWorkbenchArchive } = await import("@statewalker/system-legacy.workbench");
    const aspect = JSON.parse(systemWorkbenchArchive["fragment.client.jsonc"] ?? "{}") as {
      extensions: { point: string; data: unknown; reference?: unknown }[];
    };
    const ours = aspect.extensions.filter((e) => e.point === "settings-categories");
    expect(ours.length).toBe(1);
    const { settings, refused } = await platform(
      [fragmentWith("org.example.workbench-copy", ours)],
      { locale: "en", module: async () => () => null },
    );
    expect(refused()).toEqual([]);
    expect(settings.category("org.example.workbench-copy/keyboard-shortcuts")).toMatchObject({
      title: "Keyboard Shortcuts",
      hasView: true,
    });
    // system.l10n is a core fragment of this platform: its category comes with it.
    expect(settings.category("system.l10n/language")).toMatchObject({
      title: "Language",
      hasView: true,
    });
  });
});

describe("hidden settings", () => {
  const S3 = "org.example.s3";
  const s3Fragment = fragmentWith(S3, [
    { point: "settings-categories", data: { id: "storages", title: "Storages" } },
    {
      point: "settings",
      data: {
        title: "S3",
        category: `${S3}/storages`,
        schema: {
          type: "object",
          properties: {
            connections: {
              type: "string",
              title: "Connections",
              hidden: true,
              default: "[]",
            },
          },
        },
      },
    },
    {
      point: "settings",
      data: { title: "Second page: ignored", schema: { type: "object", properties: {} } },
    },
  ]);
  const mixed = fragmentWith(NOTES, [
    {
      point: "settings",
      data: {
        title: "Notes",
        schema: {
          type: "object",
          properties: {
            secretList: { type: "string", title: "Secret list", hidden: true, default: "[]" },
            sort: { type: "string", title: "Sort", enum: ["a", "b"], default: "a" },
          },
        },
      },
    },
  ]);

  it("are stored, read and reset like any other, but the pages and the search leave them out", async () => {
    const { settings, store, refused } = await platform([s3Fragment, mixed]);
    expect(refused()).toEqual([]);
    const s3 = settings.of(S3);
    expect(s3.values()).toEqual({ connections: "[]" });
    s3.set("connections", '[{"id":"work"}]');
    expect(s3.get("connections")).toBe('[{"id":"work"}]');
    expect(store.get(`settings/${S3}`)).toEqual({
      version: 1,
      values: { connections: '[{"id":"work"}]' },
    });
    // A page whose every setting is hidden is no section; the category (with its view) stays.
    expect(settings.page(S3)).toBeUndefined();
    expect(settings.pages().map((p) => p.fragment)).toEqual([NOTES]);
    expect(settings.category(`${S3}/storages`)?.pages).toEqual([]);
    expect(settings.page(NOTES)?.fields.map((f) => f.key)).toEqual(["sort"]);
    // The search finds no hidden field, by title or key.
    expect(settings.search("connections").flatMap((m) => m.pages)).toEqual([]);
    expect(settings.search("secret").flatMap((m) => m.pages)).toEqual([]);
    // No modified marker; "Reset all" of a category keeps them.
    settings.of(NOTES).set("secretList", '["x"]');
    settings.of(NOTES).set("sort", "b");
    expect(settings.state().modified[NOTES]).toEqual(["sort"]);
    settings.resetCategory(NOTES);
    expect(settings.of(NOTES).values()).toEqual({ secretList: '["x"]', sort: "a" });
    // An explicit reset clears them.
    s3.reset("connections");
    expect(s3.values()).toEqual({ connections: "[]" });
    expect(() => s3.set("connections", 1)).toThrow();
  });
});

describe("a category view's secrets", () => {
  const A = "org.example.a";
  const B = "org.example.b";
  const withSecrets = (id: string, secret: string) =>
    fragmentWith(id, [
      { point: "settings-categories", data: { id: "main", title: id } },
      { point: "secrets", data: { name: "CONNECTION", family: true } },
      { point: "secrets", data: { name: secret } },
    ]);

  it("is its contributor's scope: writes its names, refuses another fragment's, never reads", async () => {
    const { settings, profile } = await platform(
      [withSecrets(A, "A_KEY"), withSecrets(B, "B_KEY")],
      { secrets: true },
    );
    const a = settings.categorySecrets(`${A}/main`);
    expect(a).toBeDefined();
    if (!a) return;
    await a.put("A_KEY", "a-value");
    await a.put("CONNECTION_WORK", "a-work");
    await expect(a.put("B_KEY", "x")).rejects.toThrow(SecretsError);
    await expect(a.delete("B_KEY")).rejects.toThrow(SecretsError);
    expect(await profile.vault.secrets(A).get("A_KEY")).toBe("a-value");
    expect(await profile.vault.secrets(B).names()).toEqual([]);
    expect(await a.names()).toEqual(["A_KEY", "CONNECTION_WORK"]);
    // B's view gets B's scope: A's member is not among its names.
    expect(await settings.categorySecrets(`${B}/main`)?.names()).toEqual([]);
    expect("get" in a).toBe(false);

    const seen: string[] = [];
    const stop = a.observe((state) => seen.push(state.status));
    expect(seen).toEqual(["unlocked"]);
    profile.vault.lock();
    await profile.secrets.settled();
    stop();
    expect(a.state()).toEqual({ status: "locked" });
    expect(seen.at(-1)).toBe("locked");
    await a.delete("A_KEY").then(
      () => expect.unreachable(),
      (error: unknown) => expect((error as Error).name).toBe("VaultLockedError"),
    );
  });

  it("is absent without the host's secrets, and for an unknown category", async () => {
    const { settings } = await platform([withSecrets(A, "A_KEY")]);
    expect(settings.categorySecrets(`${A}/main`)).toBeUndefined();
    const wired = await platform([withSecrets(A, "A_KEY")], { secrets: true });
    expect(wired.settings.categorySecrets("org.example.none/x")).toBeUndefined();
  });
});
