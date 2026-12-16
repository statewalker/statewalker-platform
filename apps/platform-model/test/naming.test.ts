// The naming rules (statewalker-root ADR fragment-and-key-naming): ids, keys under their
// fragment's id, tool names, and the folder <-> id <-> `api.ts` mapping of every fragment here.

import { existsSync, readdirSync } from "node:fs";
import {
  checkKeys,
  command,
  commandOfTool,
  commandToken,
  defineFragment,
  isId,
  MAX_TOOL_NAME,
  ownsKey,
  splitKey,
  toolName,
} from "@statewalker/core.kernel";
import { expect, test } from "vitest";
import { catalog } from "../apps/catalog.ts";
import { fragmentFolder } from "../scripts/build.ts";

const run = async () => undefined;

test("ids are lowercase dot-separated parts, each starting with a letter", () => {
  for (const id of [
    "system.files",
    "org.statewalker.portable-text",
    "org.statewalker.app.files",
    "a1.b-2",
  ])
    expect(isId(id), id).toBe(true);
  for (const id of ["System.files", "org..x", "org.1x", "org.x_y", ".org", "org.", "", "org/x"])
    expect(isId(id), id).toBe(false);
});

test("a key is `<fragment id>/<local key>` and belongs to that id alone", () => {
  expect(splitKey("system.files/new-file")).toEqual({ owner: "system.files", local: "new-file" });
  expect(splitKey("system.files/menus.file")).toEqual({
    owner: "system.files",
    local: "menus.file",
  });
  expect(splitKey("new-file")).toBeUndefined();
  expect(splitKey("system.files/a/b")).toBeUndefined();
  expect(splitKey("system.files/A")).toBeUndefined();
  expect(ownsKey("system.files", "system.files/save")).toBe(true);
  expect(ownsKey("system", "system.files/save")).toBe(false);
});

test("tool names: `.` -> `_`, `/` -> `__`, and back", () => {
  expect(toolName("system.files/new-file")).toBe("system_files__new-file");
  expect(toolName("org.statewalker.markdown/open-preview")).toBe(
    "org_statewalker_markdown__open-preview",
  );
  for (const key of ["system.files/new-file", "org.statewalker.a-b/c.d"])
    expect(commandOfTool(toolName(key))).toBe(key);
  for (const name of [toolName("system.files/new-file")])
    expect(name).toMatch(/^[a-zA-Z0-9_-]{1,64}$/);
});

test("the kernel refuses an ill-formed id, a key under another id, and an exposed command too long as a tool", () => {
  const f =
    (id: string, ...contributions: ReturnType<typeof command>[]) =>
    () =>
      checkKeys(defineFragment({ id, version: "1.0.0" }), contributions);
  expect(f("Org.x")).toThrow('Fragment "Org.x": not a well-formed id');
  expect(f("com.acme.crm", command(commandToken("system.files/save"), run))).toThrow(
    'Fragment "com.acme.crm": command "system.files/save" is not under "com.acme.crm/"',
  );
  const long = `com.acme.crm/${"x".repeat(MAX_TOOL_NAME)}`;
  expect(f("com.acme.crm", command(commandToken(long, { expose: ["mcp"] }), run))).toThrow(
    `Fragment "com.acme.crm": command "${long}" is too long as a tool name (more than ${MAX_TOOL_NAME})`,
  );
  // not exposed to agents: no tool name, no limit
  expect(f("com.acme.crm", command(commandToken(long), run))).not.toThrow();
});

test("every fragment sits in `fragments/<id>`, here or as a package; a non-sidecar's `api.ts` exports its `ID`", async () => {
  // the app's own folders are fragments of the catalog; the others are packages (S10, #759)
  const folders = readdirSync(new URL("../fragments/", import.meta.url));
  const ids = [...catalog.fragments.keys()];
  expect(folders.filter((f) => !ids.includes(f))).toEqual([]);
  for (const id of ids) expect(existsSync(`${fragmentFolder(id)}/index.ts`), id).toBe(true);
  for (const [id, fragment] of catalog.fragments) {
    expect(id, id).toMatch(/^(system|org\.statewalker)\./);
    if (fragment.sidecarOf) {
      expect(id).toBe(
        fragment.locale
          ? `${fragment.sidecarOf}.l10n-${fragment.locale}`
          : `${fragment.sidecarOf}.l10n`,
      );
      continue;
    }
    const api = `${fragmentFolder(id)}/api.ts`;
    expect(existsSync(api), `${id}/api.ts`).toBe(true);
    const module = (await import(api)) as { ID?: string };
    expect(module.ID, `${id}/api.ts ID`).toBe(id);
  }
});

test("applications are `org.statewalker.app.<name>`", () => {
  for (const id of catalog.applications.keys())
    expect(id).toMatch(/^org\.statewalker\.app\.[a-z][a-z0-9-]*$/);
});
