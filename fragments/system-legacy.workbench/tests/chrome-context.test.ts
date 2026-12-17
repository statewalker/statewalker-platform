// Seam 1: what the chrome reads of the panels' context (menus, keybindings, the status bar), the
// icons and groups of entries, two-stroke keybindings, and dialogs with filled inputs, choices
// and a severity.
import { describe, expect, it } from "vitest";
import { formatChord, normalizeChord } from "../src/index.js";
import { command, ext, fragment, platform } from "./helpers.js";

const FILES = "org.example.files";
const EDITOR = `${FILES}/editor`;
const TREE = `${FILES}/tree`;

const files = (extra: ReturnType<typeof ext>[] = []) =>
  fragment(FILES, [
    ext("views", { id: "editor", title: "Editor", multiple: true }),
    ext("views", { id: "tree", title: "Explorer", zone: "left" }),
    command("save"),
    command("rename"),
    command("refresh"),
    command("preview"),
    ...extra,
  ]);

const key = (k: string, mods: { ctrl?: boolean } = {}) => ({
  key: k,
  code: `Key${k.toUpperCase()}`,
  ctrlKey: mods.ctrl ?? false,
  shiftKey: false,
  altKey: false,
  metaKey: false,
});

describe("menus with icons, groups and the panels' context", () => {
  it("carry an entry's icon and group, and read the targeted panel's keys", async () => {
    const { workbench } = await platform([
      files([
        ext("menus", {
          menu: "view/title",
          command: `${FILES}/refresh`,
          icon: "refresh-cw",
          group: "navigation",
          when: `view == ${TREE}`,
        }),
        ext("menus", {
          menu: "view/context",
          command: `${FILES}/rename`,
          when: `view == ${TREE} && selectionKind == file`,
        }),
      ]),
    ]);
    workbench.open(TREE);
    expect(workbench.menu("view/title", workbench.whenContext({ target: TREE }))).toEqual([
      {
        kind: "command",
        key: expect.any(String),
        command: `${FILES}/refresh`,
        title: "Summary of refresh",
        icon: "refresh-cw",
        group: "navigation",
        fragment: FILES,
      },
    ]);
    expect(workbench.menu("view/context", workbench.whenContext({ target: TREE }))).toEqual([]);
    workbench.panel(TREE).setContext({ selectionKind: "file" });
    expect(
      workbench.menu("view/context", workbench.whenContext({ target: TREE })).map((n) => n.key),
    ).toHaveLength(1);
  });
});

describe("keybindings in context", () => {
  it("run only where their `when` holds against the active panel", async () => {
    const { workbench } = await platform([
      files([
        ext("keybindings", {
          key: "ctrl+s",
          command: `${FILES}/save`,
          when: `activeView == ${EDITOR}`,
        }),
      ]),
    ]);
    workbench.open(TREE);
    expect(workbench.keyCommand(key("s", { ctrl: true }), workbench.whenContext())).toBeUndefined();
    workbench.open(EDITOR, undefined, { instance: "a" });
    expect(workbench.keyCommand(key("s", { ctrl: true }), workbench.whenContext())).toBe(
      `${FILES}/save`,
    );
  });

  it("take two strokes (`ctrl+k v`): the first is a prefix, the second runs it", async () => {
    const { workbench } = await platform([
      files([ext("keybindings", { key: "Ctrl+K V", command: `${FILES}/preview` })]),
    ]);
    expect(normalizeChord("Ctrl+K V")).toBe("ctrl+k v");
    expect(formatChord("ctrl+k v")).toBe("Ctrl+K V");
    expect(workbench.keyCommand(key("k", { ctrl: true }))).toBeUndefined();
    expect(workbench.isKeyPrefix("ctrl+k")).toBe(true);
    expect(workbench.isKeyPrefix("ctrl+j")).toBe(false);
    expect(workbench.keyCommand(key("v"), {}, "ctrl+k")).toBe(`${FILES}/preview`);
    expect(workbench.keyCommand(key("w"), {}, "ctrl+k")).toBeUndefined();
  });
});

describe("the status bar", () => {
  it("fills `{key}` from the active panel's context, hides an item none of whose keys are set", async () => {
    const { workbench } = await platform([
      files([
        ext("statusbar", {
          id: "cursor",
          text: "Ln {line}, Col {column}",
          alignment: "right",
          icon: "text-cursor",
          when: `activeView == ${EDITOR}`,
        }),
        ext("statusbar", { id: "lang", text: "{language}", alignment: "right", order: 1 }),
      ]),
    ]);
    const a = workbench.open(EDITOR, undefined, { instance: "a" });
    expect(workbench.statusbar(workbench.whenContext())).toEqual([]);
    workbench.panel(a).setContext({ line: 3, column: 7 });
    expect(workbench.statusbar(workbench.whenContext())).toEqual([
      {
        id: `${FILES}/cursor`,
        fragment: FILES,
        text: "Ln 3, Col 7",
        icon: "text-cursor",
        alignment: "right",
        order: 0,
      },
    ]);
    workbench.panel(a).setContext({ language: "Markdown" });
    expect(workbench.statusbar(workbench.whenContext()).map((i) => i.text)).toEqual([
      "Ln 3, Col 7",
      "Markdown",
    ]);
  });
});

describe("the activity bar", () => {
  it("carries an entry's icon", async () => {
    const { workbench } = await platform([
      files([ext("activitybar", { id: "files", title: "Explorer", icon: "files", view: TREE })]),
    ]);
    expect(workbench.activitybar()).toEqual([
      {
        id: `${FILES}/files`,
        fragment: FILES,
        title: "Explorer",
        icon: "files",
        order: 0,
        view: TREE,
      },
    ]);
  });
});

describe("dialogs", () => {
  it("fill the input from the params, and carry a severity", async () => {
    const { workbench } = await platform([
      files([
        ext("dialogs", {
          id: "rename",
          title: "Rename",
          input: { label: "New name", value: "{name}" },
          severity: "danger",
        }),
      ]),
    ]);
    void workbench.dialogs.show(`${FILES}/rename`, { name: "ideas.md" });
    expect(workbench.dialogs.pending()[0]).toMatchObject({
      input: { label: "New name", value: "ideas.md" },
      severity: "danger",
    });
  });

  it("list choices, declared or from a param; the answer's value is the choice's id", async () => {
    const { workbench } = await platform([
      files([
        ext("dialogs", {
          id: "pick",
          title: "Pick",
          choices: [
            { id: "text", label: "Text Editor" },
            { id: "md", label: "Markdown", description: "Default for {kind}" },
          ],
        }),
        ext("dialogs", { id: "open-with", title: "Open With", choices: "{editors}" }),
      ]),
    ]);
    const picked = workbench.dialogs.show(`${FILES}/pick`, { kind: "text/markdown" });
    const [pending] = workbench.dialogs.pending();
    expect(pending?.choices).toEqual([
      { id: "text", label: "Text Editor" },
      { id: "md", label: "Markdown", description: "Default for text/markdown" },
    ]);
    workbench.dialogs.answer(pending?.request ?? -1, { action: "ok", value: "md" });
    await expect(picked).resolves.toEqual({ action: "ok", value: "md" });

    void workbench.dialogs.show(`${FILES}/open-with`, {
      editors: [{ id: "image", label: "Image Viewer", description: "Default" }, { bad: 1 }],
    });
    expect(workbench.dialogs.pending()[0]?.choices).toEqual([
      { id: "image", label: "Image Viewer", description: "Default" },
    ]);
  });
});
