// The fragment's contract as a package (ADR fragment-declaration-api,
// statewalker/statewalker-root#1009): every command it names is under its id, with its title, its
// output and descriptions; its tokens are plain data; each declared error is said in every
// language of its sidecar; a refusal reaches the caller as its code, its data and its message.

import { readFileSync } from "node:fs";
import { fragmentPackage } from "@statewalker/core.host.node/testing";
import {
  type CommandFailure,
  contractProblems,
  declaredContributions,
} from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import fragment from "../src/index.js";
import de from "../src/l10n/de.json" with { type: "json" };
import fr from "../src/l10n/fr.json" with { type: "json" };
import sidecar from "../src/l10n/index.js";
import ru from "../src/l10n/ru.json" with { type: "json" };
import { testRuntime } from "./app.js";

const commands = Object.values(api)
  .map((v) => v as { kind?: unknown; id?: unknown; errors?: Record<string, unknown> })
  .filter((v) => typeof v === "object" && v?.kind === "command");

test("the fragment is system.files, its api's ID; every command is under it", () => {
  expect(fragment.id).toBe(api.ID);
  expect(commands.length).toBe(55);
  for (const c of commands) expect(String(c.id).startsWith(`${api.ID}/`), String(c.id)).toBe(true);
});

test("every command declares its title, its output and descriptions (statewalker/statewalker-root#1004)", () => {
  expect(contractProblems(api)).toEqual([]);
});

test("its tokens are plain data: api.json is them as JSON", () => {
  for (const [name, value] of Object.entries(api))
    expect(JSON.parse(JSON.stringify(value)), name).toEqual(value);
});

// The tokens built by `declare(ID)` from core.sdk's schema builders (`s.*`) are those the
// fragment had before, in Valibot through `commandToken(\`${ID}/…\`, …)` (statewalker/statewalker-root#1020),
// kept in tests/fixtures/api-before.json: the same JSON Schema, property for property.
test("its tokens are those of the API before declare(ID) and core.sdk's schemas", () => {
  const before = JSON.parse(
    readFileSync(new URL("./fixtures/api-before.json", import.meta.url), "utf8"),
  ) as Record<string, unknown>;
  const tokens = Object.entries(api).filter(
    ([, v]) => typeof v === "object" && v !== null && "kind" in v,
  );
  /** Declared since, or changed (Delete goes to the trash). */
  const since = [
    "Delete",
    "DeleteForGood",
    "DocumentEditor",
    "EditDocument",
    "EditFile",
    "EmptyTrash",
    "FileDeletes",
    "ListTrash",
    "NewDocument",
    "RestoreFromTrash",
    "ShowTrash",
    "TrashChanged",
    "Picture",
  ];
  const known = tokens.filter(([name]) => !since.includes(name));
  expect(known.map(([name]) => name).sort()).toEqual(
    Object.keys(before)
      .filter((name) => !since.includes(name))
      .sort(),
  );
  for (const [name, value] of known)
    expect(JSON.parse(JSON.stringify(value)), name).toEqual(before[name]);
});

// The runtime half stands alone (ADR fragment-declaration-api, amendment of 2026-12-21): no server
// part, no version, its contributions data; the package's entries pair it with its server part
// and its version.
test("the runtime half stands alone; the package pairs it with its server part and version", async () => {
  expect(fragment.server).toBeUndefined();
  expect(fragment.version).toBeUndefined();
  expect(declaredContributions(fragment)?.length).toBeGreaterThan(40);
  const paired = await fragmentPackage(new URL("..", import.meta.url));
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  expect(paired.version).toBe(pkg.version);
  expect(Object.keys(paired.server ?? {})).toEqual([
    "rpc",
    "poll",
    "unwatch",
    "reopen",
    "histories",
    "adopt",
    "wakeForTrash",
    "alarm",
    "export",
    "import",
  ]);
});

test("every declared error is said in every language of the sidecar (error.<code>)", () => {
  const codes = new Set(commands.flatMap((c) => Object.keys(c.errors ?? {})));
  for (const [locale, texts] of Object.entries({ de, fr, ru }))
    for (const code of codes)
      expect((texts as Record<string, string>)[`error.${code}`], `${locale}: ${code}`).toBeTruthy();
});

test("a refusal is a declared error: its code, its data, its message", async () => {
  const { h, run } = await testRuntime();
  await run(api.WriteFile, { uri: "resource://notes/docs/a.md", text: "a" });
  const failure = (p: Promise<unknown>) =>
    p.then(
      () => undefined,
      (e: unknown) => e as CommandFailure,
    );

  const notFile = await failure(run(api.ReadFile, { uri: "resource://notes/docs" }));
  expect(notFile).toMatchObject({
    code: "not-a-file",
    data: { uri: "resource://notes/docs" },
    message: "Not a file: /notes/docs",
  });

  // a helper's refusal (a folder put inside itself) answers as the running command's error
  const into = await failure(
    run(api.MoveTo, { from: ["resource://notes/docs"], to: "resource://notes/docs" }),
  );
  expect(into).toMatchObject({
    code: "into-itself",
    data: { name: "docs" },
    message: "Cannot put docs inside itself",
  });

  // a URI naming no mount of the workspace
  expect(await failure(run(api.StatFile, { uri: "resource://nowhere/a.md" }))).toMatchObject({
    code: "bad-uri",
    data: { uri: "resource://nowhere/a.md" },
  });

  // a limit the schema says: refused before the command runs
  expect(await failure(run(api.Mount, { name: "Bad Name", backend: "sqlite" }))).toMatchObject({
    code: "invalid-input",
  });
  expect(
    await failure(run(api.Mount, { name: "notes2", backend: "sqlite", mountPoint: "notes" })),
  ).toMatchObject({
    code: "mount-point-taken",
    data: { mountPoint: "notes" },
    message: '"notes" is the mount point of notes',
  });
  expect(await failure(run(api.Rename, { uri: "resource://notes", name: "x" }))).toMatchObject({
    code: "rename-root",
    message: "A project's root is not renamed",
  });
  expect(await failure(run(api.Paste, {}))).toMatchObject({ code: "nothing-to-paste" });
  // a dialog no page shows: the answer is the caller's to pass
  expect(await failure(run(api.NewFolder, { uri: "resource://notes" }))).toMatchObject({
    code: "unavailable",
    data: { title: "New Folder" },
    message: 'unavailable: no page to ask "New Folder"',
  });
  h.sleep();
});

test("a declared error is told in the interface language (its sidecar's error.<code>)", async () => {
  const { h, run } = await testRuntime({
    settings: { "system.l10n/locale": "de" },
    extra: [sidecar],
  });
  const e = (await run(api.ReadFile, { uri: "resource://notes/none.md" }).catch(
    (e: unknown) => e,
  )) as CommandFailure;
  expect(e.code).toBe("not-a-file");
  expect(e.message).toBe("Keine Datei: /notes/none.md");
  h.sleep();
});
