// The fragment's contract as a package: its id is its api's ID, every command it names is under
// that id, its contract is complete and plain data, its menu item is the command's, and a session
// name is a DNS label, the same for the same member and project.

import { readFileSync } from "node:fs";
import { contractProblems } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import fragment from "../src/index.js";

test("the fragment is org.statewalker.preview, its api's ID", () => {
  expect(api.ID).toBe("org.statewalker.preview");
  expect(fragment.id).toBe(api.ID);
});

test("every command the api names is under the fragment's id", () => {
  const keys = Object.values(api)
    .map((v) => v as { kind?: unknown; id?: unknown })
    .filter((v) => typeof v === "object" && v?.kind === "command")
    .map((v) => v.id);
  expect(keys).toEqual([
    `${api.ID}/page`,
    `${api.ID}/show`,
    `${api.ID}/read-page`,
    `${api.ID}/use-page`,
  ]);
});

test("a session's name is a DNS label, stable per workspace, member and project", () => {
  const a = api.sessionName("a/notes", "alice", "resource://w/web");
  expect(a).toMatch(/^pv-[a-z0-9]{1,8}$/);
  expect(api.sessionName("a/notes", "alice", "resource://w/web")).toBe(a);
  expect(api.sessionName("a/notes", "bob", "resource://w/web")).not.toBe(a);
  // the same project's address in another workspace: its page must not read what this one stored
  expect(api.sessionName("b/notes", "alice", "resource://w/web")).not.toBe(a);
});

test("every command declares its title, its output and descriptions (statewalker/statewalker-root#1004)", () => {
  expect(contractProblems(api)).toEqual([]);
});

test("its tokens are plain data: api.json is them as JSON", () => {
  for (const [name, value] of Object.entries(api))
    if (typeof value !== "function") expect(JSON.parse(JSON.stringify(value)), name).toEqual(value);
});

test("its menu items are its command's declaration: View > Preview, Run > Run Project", () => {
  const show = fragment.contributes?.find(
    (c) => c.kind === "command" && c.id === api.ShowPreview.id,
  ) as { title?: string; menus?: object[] } | undefined;
  expect(show?.title).toBe("Preview");
  expect(show?.menus).toEqual([
    {
      kind: "menu",
      command: api.ShowPreview.id,
      menu: "view",
      title: "Preview",
      group: "development",
      order: 1,
      icon: "play",
    },
    {
      kind: "menu",
      command: api.ShowPreview.id,
      menu: "run",
      title: "Run Project",
      group: "start",
      icon: "play",
      key: "Ctrl+F5",
    },
  ]);
});

// The amended declaration API (statewalker/statewalker-root#1020): its tokens and keys, built by
// `declare(ID)` from core.sdk's schemas, equal those it declared before (`commandToken(\`${ID}/…\`,
// …)` with Valibot), kept in tests/fixtures/api-before.json.
test("its tokens and keys are those of the API before declare(ID) and s.*", () => {
  const before = JSON.parse(
    readFileSync(new URL("./fixtures/api-before.json", import.meta.url), "utf8"),
  ) as Record<string, unknown>;
  const now = api as Record<string, unknown>;
  /** Declared since (statewalker/statewalker-root#1151, #1172, #1239). */
  const since = [
    "PageChanged",
    "PreviewSource",
    "ReadPage",
    "MAX_PAGE_TEXT",
    "MAX_PAGE_LINES",
    "MAX_PAGE_LINE",
    "UsePage",
    "MAX_CONTROLS",
    "MAX_OPTIONS",
    "MAX_CONTROL_TEXT",
    "MAX_STEPS",
    "MAX_TYPED",
    "MAX_CHANGED",
  ];
  expect(
    Object.keys(now)
      .filter((k) => typeof now[k] !== "function" && !since.includes(k))
      .sort(),
  ).toEqual(Object.keys(before).sort());
  for (const [name, value] of Object.entries(before))
    expect(JSON.parse(JSON.stringify(now[name])), name).toEqual(value);
});
