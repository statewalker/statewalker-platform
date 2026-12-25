// What the runtime does for a Word document edited in the page: who may edit it, and what is checked
// and kept before a save.

import "@statewalker/core.host.node/backends";
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import versionsRuntime from "@statewalker/fragment.doc-versions";
import { ListVersions } from "@statewalker/fragment.doc-versions/api";
import { server as versionsServer } from "@statewalker/fragment.doc-versions/server";
import filesRuntime from "@statewalker/system.files";
import { ReadFile, WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { strToU8, zipSync } from "fflate";
import { expect, test } from "vitest";
import { CanEdit, PrepareSave } from "../src/api.js";
import office from "../src/index.js";
import { revisionOf } from "../src/revision.js";

const files = withServer(filesRuntime, filesServer);
const versions = withServer(versionsRuntime, versionsServer);
const uri = "resource://notes/report.docx";

async function start(withVersions = true) {
  const app = await testApplication(
    [l10n, workbench, files, office, ...(withVersions ? [versions] : [])],
    { owner: "alice" },
  );
  await app.call("share", "bob", "editor");
  await app.call("share", "carol", "viewer");
  const put = async (bytes: Uint8Array) => {
    await app.run(WriteFile, { uri, base64: Buffer.from(bytes).toString("base64") });
    return revisionOf(bytes);
  };
  return { app, put };
}
const docx = (text: string) =>
  zipSync({
    "[Content_Types].xml": strToU8("<Types/>"),
    "word/document.xml": strToU8(`<document>${text}</document>`),
  });

test("a Word document is edited by whoever may write it, and no other format is", async () => {
  const { app, put } = await start(false);
  await put(docx("one"));
  const may = (user: string, name = uri) => app.runAs(user, CanEdit, { uri: name });
  expect(await may("alice")).toEqual({ editable: true });
  expect(await may("bob")).toEqual({ editable: true });
  expect(await may("carol")).toEqual({ editable: false });
  for (const other of ["old.doc", "text.odt", "budget.xlsx"])
    expect(await may("alice", `resource://notes/${other}`), other).toEqual({ editable: false });
}, 60_000);

test("before a save a version of the file is kept", async () => {
  const { app, put } = await start();
  const rev = await put(docx("one"));
  expect(await app.runAs("bob", PrepareSave, { uri, rev })).toEqual({
    state: "ready",
    version: "kept",
  });
  expect(await app.run(ListVersions, { uri })).toMatchObject({ versions: [{ author: "bob" }] });
}, 60_000);

test("a file changed meanwhile is said to be, and nothing is kept", async () => {
  const { app, put } = await start();
  const rev = await put(docx("one"));
  await put(docx("two"));
  expect(await app.run(PrepareSave, { uri, rev })).toEqual({ state: "changed" });
  expect(await app.run(ListVersions, { uri })).toMatchObject({ versions: [] });
}, 60_000);

test("a version that cannot be kept is told, and so is an application that keeps none", async () => {
  const broken = await start();
  const rev = await broken.put(strToU8("not a document"));
  expect(await broken.app.run(PrepareSave, { uri, rev })).toEqual({
    state: "ready",
    version: "failed",
  });
  const plain = await start(false);
  expect(await plain.app.run(PrepareSave, { uri, rev: await plain.put(docx("one")) })).toEqual({
    state: "ready",
    version: "none",
  });
}, 60_000);

test("a viewer cannot prepare a save", async () => {
  const { app, put } = await start();
  const rev = await put(docx("one"));
  await expect(app.runAs("carol", PrepareSave, { uri, rev })).rejects.toThrow();
  expect(await app.run(ReadFile, { uri, encoding: "base64" })).toBeTruthy();
}, 60_000);
