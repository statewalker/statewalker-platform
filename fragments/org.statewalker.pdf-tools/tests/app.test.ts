// The commands on the fragment's test application, with the Worker its server part loads: what is
// made and where, what is asked of the person, who may do it, and what is refused.

import "@statewalker/core.host.node/backends";
import { Subscriber } from "@statewalker/core.host/testing";
import { testApplication } from "@statewalker/core.host.node/testing";
import { commandsOf, withServer } from "@statewalker/core.sdk";
import filesRuntime from "@statewalker/system.files";
import { FileActionsFor, ListFiles, ReadFile, WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import { LOCALE_SETTING } from "@statewalker/system.l10n/api";
import workbench from "@statewalker/system.workbench";
import { dialogsView } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import tools from "../src/index.js";
import texts from "../src/l10n/index.js";
import { server } from "../src/server.js";
import { pdf, seen, textsOf } from "./pdfs.js";

const IN_WORKERD = navigator.userAgent === "Cloudflare-Workers";
const AT = "resource://notes/papers";

async function application({ loads = true, locale = "" } = {}) {
  // inside workerd the host has a Worker Loader of its own
  const { loader, running } = IN_WORKERD
    ? { loader: undefined, running: new Set() }
    : (await import("./loader.js")).threads();
  const app = await testApplication(
    [l10n, workbench, withServer(filesRuntime, filesServer), withServer(tools, server), texts],
    {
      owner: "alice",
      ...(loads && loader ? { bindings: { loader } } : {}),
      ...(locale ? { settings: { [LOCALE_SETTING]: locale } } : {}),
    },
  );
  const write = (name: string, bytes: Uint8Array) =>
    app.run(WriteFile, {
      uri: `${AT}/${name}`,
      base64: Buffer.from(bytes).toString("base64"),
    });
  const read = async (uri: string) => {
    const { base64 = "" } = (await app.run(ReadFile, { uri, encoding: "base64" })) as {
      base64?: string;
    };
    return new Uint8Array(Buffer.from(base64, "base64"));
  };
  const names = async (uri = AT) =>
    ((await app.run(ListFiles, { uri })) as { entries: { name: string }[] }).entries
      .map(({ name }) => name)
      .sort();
  await write("a.pdf", await pdf("A", 2));
  await write("b.pdf", await pdf("B", 3));
  return { app, run: commandsOf(app, api), write, read, names, running };
}

test("merged beside the first, under a name nothing has; the sources stay as they are", async () => {
  const { run, read, names, running } = await application();
  const before = await read(`${AT}/a.pdf`);
  const files = [`${AT}/b.pdf`, `${AT}/a.pdf`];
  const made = await run.mergePdfs({ files });
  expect(made).toEqual({ uri: `${AT}/b, merged.pdf`, pages: 5 });
  expect(await textsOf(await read(made.uri as string))).toEqual([
    "B 1",
    "B 2",
    "B 3",
    "A 1",
    "A 2",
  ]);
  expect((await seen(await read(made.uri as string))).outline).toEqual([
    ["b", 1],
    ["a", 4],
  ]);
  // two at once take two names
  const both = await Promise.all([run.mergePdfs({ files }), run.mergePdfs({ files })]);
  expect(both.map((b) => b.uri).sort()).toEqual([`${AT}/b, merged 2.pdf`, `${AT}/b, merged 3.pdf`]);
  const named = await run.mergePdfs({ files, name: "Both / all.pdf", folder: "resource://notes" });
  expect(named.uri).toBe("resource://notes/Both all.pdf");
  expect(await read(`${AT}/a.pdf`)).toEqual(before);
  expect(await names()).toEqual([
    "a.pdf",
    "b, merged 2.pdf",
    "b, merged 3.pdf",
    "b, merged.pdf",
    "b.pdf",
  ]);
  await expect.poll(() => running.size).toBe(0);
}, 60_000);

test("split into a folder of its own; pages arranged", async () => {
  const { run, read, names } = await application();
  const split = await run.splitPdf({ file: `${AT}/b.pdf`, ranges: "2-3, 1" });
  expect(split).toEqual({
    folder: `${AT}/b, split`,
    files: [
      { uri: `${AT}/b, split/b, pages 2-3.pdf`, pages: 2 },
      { uri: `${AT}/b, split/b, page 1.pdf`, pages: 1 },
    ],
  });
  expect(await textsOf(await read(`${AT}/b, split/b, pages 2-3.pdf`))).toEqual(["B 2", "B 3"]);
  expect((await run.splitPdf({ file: `${AT}/b.pdf` })).files).toHaveLength(3);
  const made = await run.arrangePages({ file: `${AT}/b.pdf`, remove: "2", turn: 90 });
  expect(made).toEqual({ uri: `${AT}/b, arranged.pdf`, pages: 2 });
  expect((await seen(await read(made.uri as string))).pages.map((p) => p.turn)).toEqual([90, 90]);
  // what fails leaves nothing behind
  const before = await names();
  await expect(run.splitPdf({ file: `${AT}/b.pdf`, ranges: "1, 9" })).rejects.toThrow(
    "There is no page 9: the file has 3",
  );
  expect(await names()).toEqual(before);
}, 60_000);

test("a file that came meanwhile is not replaced", async () => {
  const { run, write, read, names } = await application();
  const own = Buffer.from("the person's own");
  await write("a.pdf", await pdf("A", 400));
  const merged = run.mergePdfs({ files: [`${AT}/a.pdf`, `${AT}/b.pdf`] });
  // the work has begun, and is not done
  await new Promise((done) => setTimeout(done, 60));
  await write("a, merged.pdf", own);
  expect(await merged).toEqual({ uri: `${AT}/a, merged 2.pdf`, pages: 403 });
  expect(Buffer.from(await read(`${AT}/a, merged.pdf`))).toEqual(own);
  const long = `${"ж".repeat(120)}.pdf`;
  await write(long, await pdf("L", 1));
  const turned = await run.arrangePages({ file: `${AT}/${long}`, turn: 90 });
  expect(turned.uri).toMatch(/ж, arranged\.pdf$/);
  expect(await names()).toHaveLength(6);
}, 60_000);

test("what can't be done is refused in words", async () => {
  const { run, write, names } = await application();
  await write("bad.pdf", Buffer.from("no PDF"));
  await write(
    "locked.pdf",
    await pdf("L", 1, (d) => d.encrypt({ userPassword: "x", ownerPassword: "y" })),
  );
  const merge = (...files: string[]) => run.mergePdfs({ files: files.map((f) => `${AT}/${f}`) });
  await expect(merge("a.pdf", "bad.pdf")).rejects.toThrow("bad.pdf is damaged, or is no PDF");
  await expect(merge("locked.pdf", "a.pdf")).rejects.toThrow("locked.pdf is protected");
  await expect(merge("a.pdf", "none.pdf")).rejects.toThrow("No file /notes/papers/none.pdf");
  await expect(run.mergePdfs({})).rejects.toThrow("Select PDF files first");
  const file = `${AT}/a.pdf`;
  await expect(run.arrangePages({ file })).rejects.toThrow("Say which pages");
  await expect(run.arrangePages({ file, pages: "x" })).rejects.toThrow('Not pages: "x"');
  await expect(run.arrangePages({ file, remove: "1-" })).rejects.toThrow("No page is left");
  await expect(run.splitPdf({ file, folder: `${AT}/none` })).rejects.toThrow("is not a folder");
  expect(await names()).toEqual(["a.pdf", "b.pdf", "bad.pdf", "locked.pdf"]);
  // the next is worked on as ever
  expect(await merge("a.pdf", "b.pdf")).toMatchObject({ pages: 5 });
  if (IN_WORKERD) return;
  const alone = await application({ loads: false });
  await expect(alone.run.arrangePages({ file, turn: 90 })).rejects.toThrow(
    "where this application runs",
  );
}, 60_000);

test("only who may read the files and write in the folder", async () => {
  const { app } = await application();
  const files = [`${AT}/a.pdf`, `${AT}/b.pdf`];
  await expect(app.runAs("mallory", api.MergePdfs, { files })).rejects.toThrow();
  await app.call("share", "bob", "viewer");
  await expect(app.runAs("bob", api.MergePdfs, { files })).rejects.toThrow();
  const offered = async (user: string, uris: string[]) =>
    ((await app.runAs(user, FileActionsFor, { uris })) as { actions: { title: string }[] }).actions
      .filter((a) => (a as { command?: string }).command?.startsWith(api.ID))
      .map((a) => a.title);
  expect(await offered("bob", files)).toEqual([]);
  expect(await offered("alice", files)).toEqual(["Merge PDFs…"]);
  expect(await offered("alice", [files[0] as string])).toEqual(["Arrange Pages…", "Split…"]);
  expect(await offered("alice", [AT])).toEqual([]);
  const tools = ((await app.call("tools")) as { name: string }[]).map((t) => t.name);
  for (const local of ["merge", "split", "arrange"])
    expect(
      tools.some((t) => t.includes("pdf-tools") && t.endsWith(local)),
      local,
    ).toBe(true);
}, 60_000);

test("from the menu the person chooses, and is asked again when it can't be", async () => {
  const { app, run, read } = await application({ locale: "de" });
  const tab = new Subscriber("tab", await app.connect());
  const view = dialogsView("alice");
  const dialog = () => tab.model(view)?.dialog;
  const answer = (values: Record<string, string>, choice = "ok") =>
    tab.act(view, "answer", { id: dialog().id, choice, values });
  const merged = run.mergePdfs({ files: [`${AT}/a.pdf`, `${AT}/b.pdf`], choose: true });
  await tab.until(() => dialog()?.title === "PDFs zusammenfügen");
  expect(dialog().inputs[0].value).toBe("a.pdf\nb.pdf");
  await answer({ files: "b.pdf\nc.pdf", name: "x" });
  await tab.until(() => dialog()?.problem === "Keine Datei c.pdf");
  await answer({ files: "b.pdf\na.pdf\nb.pdf", name: "x" });
  const made = await merged;
  expect(made).toEqual({ uri: `${AT}/x.pdf`, pages: 8 });

  const arranged = run.arrangePages({ file: made.uri as string, choose: true });
  await tab.until(() => dialog()?.title === "Seiten anordnen");
  expect(dialog().message).toBe("x.pdf, Seiten: 8");
  const given = { pages: "1-8", remove: "2-7", turn: "0", turned: "", name: "" };
  await answer({ ...given, pages: "9" });
  await tab.until(() => /Es gibt keine Seite 9/.test(dialog()?.problem ?? ""));
  await answer(given);
  const two = await arranged;
  expect(await textsOf(await read(two.uri as string))).toEqual(["B 1", "B 3"]);

  const split = run.splitPdf({ file: `${AT}/a.pdf`, choose: true });
  await tab.until(() => dialog()?.title === "PDF aufteilen");
  await answer({}, "cancel");
  expect(await split).toEqual({ cancelled: true });
}, 60_000);
