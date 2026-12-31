// Pages, pasted text and e-books as files of a project, through the fragment's commands: on its
// test application, its pages from a source of the test's.

import "@statewalker/core.host.node/backends";
import { Subscriber } from "@statewalker/core.host/testing";
import { testApplication } from "@statewalker/core.host.node/testing";
import { commandsOf, defineFragment, provide, toBase64, withServer } from "@statewalker/core.sdk";
import { asAgent } from "@statewalker/core.sdk/access/tokens";
import filesRuntime from "@statewalker/system.files";
import {
  FileActionsFor,
  OpenResource,
  ReadDocument,
  ReadFile,
  WriteFile,
} from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { dialogsView } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import webPages from "../src/index.js";
import { epub } from "./epub.js";

const AT = "https://news.example/tides";
const paragraph = (n: number) =>
  `<p>Paragraph ${n} says that the sea rises, and falls, twice a day, as the moon pulls it along the shore.</p>`;
const article = (...numbers: number[]) =>
  `<html><head><title>Tides: how?</title></head><body><article>${numbers.map(paragraph).join("")}</article></body></html>`;

async function pagesApp() {
  const pages: Record<string, string> = { [AT]: article(1, 2, 3, 4) };
  const during: { read?: () => Promise<unknown> } = {};
  const source = defineFragment({
    id: "test.source",
    contributes: [
      provide(api.PageSource, {
        level: "workspace",
        create: () => ({
          read: async (address) => {
            await during.read?.();
            return {
              status: address in pages ? 200 : 404,
              type: "text/html",
              body: new Response(pages[address] ?? "").body,
            };
          },
        }),
      }),
    ],
  });
  const app = await testApplication(
    [l10n, workbench, withServer(filesRuntime, filesServer), webPages, source],
    { owner: "alice" },
  );
  const text = async (uri: string) => (await app.run(ReadFile, { uri })).text as string;
  return { app, pages, during, text, run: commandsOf(app, api) };
}
const FOLDER = "resource://notes/sources";

test("a page is kept with its address and date; the same one again is no second file", async () => {
  const { app, run, text } = await pagesApp();
  await app.run(WriteFile, { uri: `${FOLDER}/a.md`, text: "a" });
  const kept = await run.addPage({ address: "news.example/tides", folder: FOLDER });
  expect(kept).toMatchObject({ uri: `${FOLDER}/Tides how.md`, title: "Tides: how?" });
  expect(await text(`${FOLDER}/Tides how.md`)).toMatch(
    /^---\ntitle: "Tides: how\?"\naddress: "https:\/\/news\.example\/tides"\nread: \d{4}-\d\d-\d\dT[\d:.]+Z\nmark: "[0-9a-f]{16}"\n---\n\n# Tides: how\?\n\nParagraph 1 says/,
  );
  expect(await run.addPage({ address: AT, folder: FOLDER })).toMatchObject({
    uri: `${FOLDER}/Tides how.md`,
  });
  // an edited one is left alone
  await app.run(WriteFile, {
    uri: `${FOLDER}/Tides how.md`,
    text: `${await text(`${FOLDER}/Tides how.md`)}\nMine.\n`,
  });
  expect(await run.addPage({ address: AT, folder: FOLDER })).toMatchObject({
    uri: `${FOLDER}/Tides how 2.md`,
  });
}, 60_000);

test("read again: what changed is told and written, an edited file only when asked", async () => {
  const { app, run, text, pages } = await pagesApp();
  const kept = (await run.addPage({ address: AT, folder: "resource://notes" })) as { uri: string };
  const { uri } = kept;
  const before = await text(uri);
  expect(await run.readAgain({ uri })).toMatchObject({ changed: false, added: [], removed: [] });
  expect(await text(uri)).toBe(before);
  pages[AT] = article(1, 3, 4, 5);
  expect(await run.readAgain({ uri })).toMatchObject({
    changed: true,
    added: [expect.stringContaining("Paragraph 5")],
    removed: [expect.stringContaining("Paragraph 2")],
    addedCount: 1,
    removedCount: 1,
  });
  const edited = `${await text(uri)}\nMine.\n`;
  await app.run(WriteFile, { uri, text: edited });
  await expect(run.readAgain({ uri })).rejects.toThrow(/was edited since/);
  expect(await text(uri)).toBe(edited);
  expect(await run.readAgain({ uri, replace: true })).toMatchObject({ removed: ["Mine."] });
  expect(await text(uri)).not.toContain("Mine.");
  await app.run(WriteFile, { uri: "resource://notes/a.md", text: "a" });
  await expect(run.readAgain({ uri: "resource://notes/a.md" })).rejects.toThrow(/not made from/);
}, 60_000);

test("a person's own properties, and what they write while the page is read, are never lost", async () => {
  const { app, run, text, pages, during } = await pagesApp();
  const folder = "resource://notes";
  const { uri } = (await run.addPage({ address: AT, folder })) as { uri: string };
  const kept = await text(uri);
  for (const mine of [
    kept.replace("\nread:", "\ntags: [a, b]\nread:"),
    kept.replace('title: "Tides: how?"', "title: Mine"),
  ]) {
    pages[AT] = article(1, 2, 3, 4);
    await app.run(WriteFile, { uri, text: mine });
    const other = (await run.addPage({ address: AT, folder })) as { uri: string };
    expect(other.uri).not.toBe(uri);
    pages[AT] = article(1, 3, 4, 5);
    await expect(run.readAgain({ uri })).rejects.toThrow(/was edited since/);
    expect(await text(uri)).toBe(mine);
  }
  await app.run(WriteFile, { uri, text: kept });
  const typed = `${kept}\nTyped while reading.\n`;
  during.read = () => app.run(WriteFile, { uri, text: typed });
  await expect(run.readAgain({ uri })).rejects.toThrow(/was edited since/);
  expect(await text(uri)).toBe(typed);
}, 60_000);

test("pasted text: under its title, else its first line; a taken name is left alone", async () => {
  const { run, text } = await pagesApp();
  const folder = "resource://notes";
  expect(await run.addText({ text: "\n# Plan\r\n\r\nGo.", folder })).toMatchObject({
    uri: "resource://notes/Plan.md",
    title: "Plan",
  });
  expect(await text("resource://notes/Plan.md")).toMatch(
    /^---\ntitle: "Plan"\nadded: \S+\n---\n\n# Plan\n\nGo\.\n$/,
  );
  expect(await run.addText({ text: "other", title: "Plan", folder })).toMatchObject({
    uri: "resource://notes/Plan 2.md",
  });
  await expect(run.addText({ text: " ", folder })).rejects.toThrow("There is no text to keep");
}, 60_000);

test("refused: a private address, a folder that is none, a caller who only reads", async () => {
  const { app, run } = await pagesApp();
  await expect(run.addPage({ address: "http://10.0.0.1/" })).rejects.toThrow(/Only public/);
  await expect(run.addPage({ address: "https://news.example/no" })).rejects.toThrow(/error 404/);
  await expect(run.addPage({ address: AT, folder: "resource://notes/none" })).rejects.toThrow(
    /is not a folder/,
  );
  // no page to ask on
  await expect(run.addPage({})).rejects.toThrow(/unavailable/);
  await app.call("share", "bob", "viewer");
  await expect(app.runAs("bob", api.AddPage, { address: AT })).rejects.toThrow();
  const agent = asAgent(await app.host.login("bob"), "assistant");
  const res = await app.host.fetch(
    new Request("http://local/api/runtime/run", {
      method: "POST",
      headers: { authorization: `Bearer ${agent}` },
      body: JSON.stringify({ name: app.runtime, args: [api.AddPage.id, { address: AT }] }),
    }),
  );
  expect(res.ok).toBe(false);
}, 60_000);

test("a person is asked for the address, again when it can't be read", async () => {
  const { app, run, text } = await pagesApp();
  const tab = new Subscriber("tab", await app.connect());
  const view = dialogsView("alice");
  const dialog = () => tab.model("workbench")?.dialog ?? tab.model(view)?.dialog;
  const surface = () => (tab.model(view)?.dialog ? view : "workbench");
  const kept = run.addPage({ folder: "resource://notes" });
  await tab.until(() => dialog()?.title === "Add a Web Page");
  await tab.act(surface(), "answer", {
    id: dialog().id,
    choice: "ok",
    values: { address: "localhost" },
  });
  await tab.until(() => /Only public addresses/.test(dialog()?.problem ?? ""));
  await tab.act(surface(), "answer", { id: dialog().id, choice: "ok", values: { address: AT } });
  const { uri } = (await kept) as { uri: string };
  expect(await text(uri)).toContain("Paragraph 1");
}, 60_000);

test("an e-book is read by chapters", async () => {
  const { app } = await pagesApp();
  const uri = "resource://notes/book.epub";
  const book = epub({ "a.xhtml": "<h1>One</h1><p>a</p>", "b.xhtml": "<h1>Two</h1><p>b</p>" });
  await app.run(WriteFile, { uri, base64: toBase64(book) });
  const read = await app.run(ReadDocument, { uri, section: "two" });
  expect(read).toMatchObject({ markdown: "# Two\n\nb", sectionCount: 2 });
  await app.run(WriteFile, { uri, text: "x" });
  await expect(app.run(ReadDocument, { uri })).rejects.toThrow(/damaged/);
}, 60_000);

test("an e-book opens in a reading view: its chapters, or why it can't be read", async () => {
  const { app } = await pagesApp();
  const uri = "resource://notes/book.epub";
  const book = epub({ "a.xhtml": "<h1>One</h1><p>a</p>", "b.xhtml": "<h1>Two</h1><p>b</p>" });
  await app.run(WriteFile, { uri, base64: toBase64(book) });
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = (await app.run(OpenResource, { uri })) as { surfaceId: string };
  const shown = () => JSON.parse(tab.model(surfaceId)?.book ?? "{}") as Partial<api.Ebook>;
  await tab.until(() => shown().sections?.length === 2);
  expect(shown()).toMatchObject({
    problem: "",
    sections: [
      { key: "one", title: "One", level: 1 },
      { key: "two", title: "Two", level: 1 },
    ],
  });
  await app.run(WriteFile, { uri, text: "x" });
  await tab.until(() => /can't be read/.test(shown().problem ?? ""));
}, 60_000);

test("a pasted text's first line is its title once", async () => {
  const { run, text } = await pagesApp();
  const folder = "resource://notes";
  const { uri } = (await run.addText({ text: "Berths\n\nCall them.", folder })) as { uri: string };
  expect(await text(uri)).toMatch(/\n---\n\n# Berths\n\nCall them\.\n$/);
}, 60_000);

test("the menus offer a page or a text on a folder, reading again on a file made from a page", async () => {
  const { app, run } = await pagesApp();
  await app.run(WriteFile, { uri: `${FOLDER}/a.md`, text: "a" });
  const { uri } = (await run.addPage({ address: AT, folder: FOLDER })) as { uri: string };
  const offered = async (at: string, user = "alice") =>
    (await app.runAs(user, FileActionsFor, { uris: [at] })).actions.map(
      (a: { command: string }) => a.command,
    );
  expect(await offered(FOLDER)).toEqual([api.AddPage.id, api.AddText.id]);
  expect(await offered("resource://notes")).toEqual([api.AddPage.id, api.AddText.id]);
  expect(await offered(uri)).toEqual([api.ReadAgain.id]);
  expect(await offered(`${FOLDER}/a.md`)).toEqual([]);
  await app.call("share", "bob", "viewer");
  expect(await offered(FOLDER, "bob")).toEqual([]);
}, 60_000);
