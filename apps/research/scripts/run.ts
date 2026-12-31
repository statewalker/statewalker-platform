// The Research application on its hosts (@statewalker/devkit.app.node/hosts):
//   `node scripts/run.ts browser`  its page on the browser host: its three columns, a table made
//            from a collection, its sources, a document changed since, a chat, and what the collection
//            is about (statewalker-root#1198, #1189)
//   `node scripts/run.ts serve [node|cellb|browser] [port]`  its page for a person
//   `node scripts/run.ts screenshots`  its views on the browser host, at deviceScaleFactor 2, into
//            tests/screenshots/

import { servePageFiles } from "@statewalker/core.host/page";
import { createVault, vaultAgent } from "@statewalker/core.shell.browser/vault";
import {
  type HostRun,
  pageScreenshots,
  runOnHost,
  serve,
} from "@statewalker/devkit.app.node/hosts";
import { strToU8, zipSync } from "fflate";
import type { Page } from "playwright-core";
import { app } from "./build.ts";
import { offersModel, QUESTION, SUMMARY } from "./scripted.ts";

const RT = "alice/research";
/** The password of the vault the scenario makes. */
const PASSWORD = "correct horse";

// biome-ignore lint/suspicious/noExplicitAny: the page's window, and answers of any JSON
type Json = any;

/** Runs a command of the page's runtime, as the page's user. */
const runIn = (page: Page, id: string, args: object = {}): Promise<Json> =>
  page.evaluate(([rt, id, args]) => (window as Json).pm.call("runtime", rt, "run", id, args), [
    RT,
    id,
    args,
  ] as const);
/** Shows the collections, from the column of names. */
const collections = async (page: Page) => {
  const name = page
    .locator("[data-rail]")
    .and(page.getByRole("button", { name: "Collections", exact: true }));
  if ((await name.getAttribute("aria-pressed")) !== "true") await name.click();
  await tab(page, "Collections").waitFor();
};
const tab = (page: Page, title: string) =>
  page.locator(".dv-tab, [role=tab]", { hasText: title }).first();

const said = (name: string, price: number, roof: string, month: string) =>
  `Offer ${name}: ${price} euros, ${roof}, done by ${month}.`;
const offer = (...of: Parameters<typeof said>) => `# Offer ${of[0]}\n\n${said(...of)}\n`;

/** An offer printed to a PDF, on the second of its three pages. */
async function printed(page: Page, text: string): Promise<string> {
  const made = await page.context().newPage();
  const sheet = (words: string) => `<p style="break-after: page">${words}</p>`;
  await made.setContent(`${sheet("A letter comes first.")}${sheet(text)}<p>The terms.</p>`);
  const base64 = (await made.pdf()).toString("base64");
  await made.close();
  return base64;
}

/** A workbook of one sheet, with a row of these cells. */
function workbook(sheet: string, cells: string[]): string {
  const row = cells.map((text) => `<c t="inlineStr"><is><t>${text}</t></is></c>`).join("");
  const parts = {
    "xl/workbook.xml": `<workbook><sheets><sheet name="${sheet}" r:id="r1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels":
      '<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>',
    "xl/worksheets/sheet1.xml": `<worksheet><sheetData><row>${row}</row></sheetData></worksheet>`,
  };
  const entries = Object.entries(parts).map(([name, xml]) => [name, strToU8(xml)]);
  return Buffer.from(zipSync(Object.fromEntries(entries))).toString("base64");
}

/** Waits until the PDF in front stands at its page `n`. */
const atPage = (page: Page, n: number) =>
  page.waitForFunction((n) => {
    const all = [...document.querySelectorAll(`[data-page="${n}"]`)];
    return all.some((sheet) => {
      const { top, height } = sheet.getBoundingClientRect();
      const box = sheet.closest("[data-keeps-scroll]")?.getBoundingClientRect();
      return !!box && height > 0 && Math.abs(top - box.top) < box.height / 3;
    });
  }, n);

/** A page of the web, for whoever asks for it. */
const ADDRESS = "https://roofs.example.com/zinc";
const WEB_PAGE = `<!doctype html><html><head><title>Zinc roofs</title></head><body><article><h1>Zinc roofs</h1>
${"<p>A zinc roof lasts for sixty years, and needs no paint in all that time.</p>".repeat(8)}</article></body></html>`;

/** Two offers, and the collection that names them. */
async function offers(page: Page): Promise<string> {
  for (const [path, text] of [
    ["roof/offer-a.md", offer("A", 9200, "slate", "May")],
    ["roof/offer-b.md", offer("B", 7400, "zinc", "July")],
    ["diary.md", "# Diary\n\nNothing about roofs.\n"],
  ] as const)
    await runIn(page, "system.files/write", { uri: `resource://notes/${path}`, text });
  const { uri } = await runIn(page, "org.statewalker.collections/make", {
    title: "New roof",
    files: ["notes/roof"],
  });
  return uri;
}

/** The scripted model as the owner's, its key in a vault of theirs. */
async function withModel(
  { api, connect }: Pick<HostRun, "api" | "connect">,
  page: Page,
  work: () => Promise<void>,
) {
  const { header } = await createVault(PASSWORD);
  await api("profile", "alice", "vaultCreate", header);
  servePageFiles(
    (await connect(RT, "storage")) as never,
    async () => {
      throw new Error("no storages here");
    },
    vaultAgent(async () => PASSWORD),
  );
  const served = await offersModel();
  try {
    await runIn(page, "system.agents/set-key", { key: "scripted" });
    for (const [key, value] of Object.entries({
      provider: "openai",
      endpoint: `${served.base}/v1`,
      model: "scripted-model",
    }))
      await runIn(page, "system.workbench/set-setting", {
        key: `system.agents/${key}`,
        value,
        scope: "user",
      });
    await work();
  } finally {
    served.close();
  }
}

const [command = "serve", kind = "node", port = "8080"] = process.argv.slice(2);
if (command === "serve") await serve(app, kind, Number(port));
else if (command === "browser") {
  await runOnHost(app, "browser", async (run) => {
    const { page: host } = run;
    if (!host) throw new Error("no page");
    const { page } = host;
    const shot = async (name: string) => {
      if (!process.env.SHOTS) return;
      await page.waitForTimeout(800);
      await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
    };
    console.log("\nThe page opens on a new chat, its collections one name away");
    await host.open(`runtime=${RT}`);
    await page.locator('[data-chat-start="new"]').waitFor();
    await collections(page);
    const side = await page.locator(".dv-groupview[data-place=start]").first().boundingBox();
    if (Math.abs((side?.width ?? 0) - 340) > 2)
      throw new Error("The collections are not as wide as the layout says");
    await page.getByText("No collections yet", { exact: false }).waitFor();
    console.log("   the reports wait at the end; an empty collection says what to do");

    console.log("\nA collection starts empty, and asks for documents");
    await page.context().route(`${ADDRESS}**`, (route) =>
      route.fulfill({
        contentType: "text/html",
        headers: { "access-control-allow-origin": "*" },
        body: WEB_PAGE,
      }),
    );
    await page.getByRole("button", { name: "New collection" }).click();
    await page.getByRole("textbox", { name: "Title" }).fill("Zinc");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByText("No documents yet", { exact: false }).waitFor();
    await shot("empty-collection");
    await page.getByRole("button", { name: "Add a web page" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox").fill(ADDRESS);
    await dialog.getByRole("textbox").press("Enter");
    // it opens; the collection is the tab beside it
    await page.locator("[data-preview]:visible").getByText("sixty years").first().waitFor();
    await tab(page, "zinc.collection.json").click();
    await page.getByRole("button", { name: /collections\/zinc\/.*\.md/i }).waitFor();
    await page.getByRole("button", { name: "Ask about these documents" }).waitFor();
    console.log("   a page of the web is its first one");

    await withModel(run, page, async () => {
      console.log("\nA table made from a collection");
      const collection = await offers(page);
      for (const [name, base64] of [
        ["offer-c.pdf", await printed(page, said("C", 8300, "tile", "June"))],
        ["offer-d.xlsx", workbook("Offers", [said("D", 8800, "copper", "August"), "by post"])],
      ])
        await runIn(page, "system.files/write", { uri: `resource://notes/roof/${name}`, base64 });
      // the views follow what is made elsewhere: no reload
      await page.getByRole("button", { name: /^New roof/ }).waitFor();
      await page
        .locator("[data-rail]")
        .and(page.getByRole("button", { name: "Reports" }))
        .click();
      await tab(page, "Reports").waitFor();
      await page.getByRole("combobox").first().selectOption({ label: "New roof" });
      await page.getByRole("button", { name: "Make: Comparison Table" }).click();
      const made = page.getByRole("button", { name: "Comparison Table: New roof", exact: true });
      await made.waitFor({ timeout: 60_000 });
      await made.click();
      const preview = page.locator("[data-toolbox]").getByRole("button", {
        name: "Preview",
        exact: true,
      });
      await preview.click();
      const report = page.locator("[data-preview]:visible");
      await report.getByRole("cell", { name: /7400 euros/ }).waitFor();
      await report.getByText("Offer B: 7400 euros, zinc, done by July.").waitFor();
      // a PDF and a workbook are read as the pages of text are
      for (const price of ["8300", "8800"])
        await report.getByRole("cell", { name: new RegExp(`${price} euros`) }).waitFor();
      console.log("   of pages, a PDF and a workbook, each cell with the words it rests on");
      await shot("report");

      console.log("\nA source opens beside it, and a change of it is told");
      await report.getByRole("link", { name: /offer-b\.md/ }).click();
      await tab(page, "offer-b.md").waitFor();
      await runIn(page, "system.files/write", {
        uri: "resource://notes/roof/offer-b.md",
        text: offer("B", 7900, "zinc", "July"),
      });
      await page.getByText("its documents have changed").waitFor({ timeout: 30_000 });
      await page.getByRole("button", { name: "Make again: Comparison Table: New roof" }).click();
      await page
        .getByText("its documents have changed")
        .waitFor({ state: "detached", timeout: 60_000 });
      const { text } = await runIn(page, "system.files/read", {
        uri: "resource://notes/reports/new-roof-table.md",
      });
      if (!text.includes("7900 euros")) throw new Error(`Not made again: ${text}`);
      console.log("   made again with the new price");

      console.log("\nThe report as a workbook and as slides, and a mind map");
      const saveAs = async (as: string, name: string) => {
        await page
          .getByRole("button", { name: "Save as an Office file: Comparison Table: New roof" })
          .click();
        await page.getByRole("menuitem", { name: as }).click();
        await tab(page, name).waitFor();
        await shot(name);
        const { markdown } = await runIn(page, "system.files/read-document", {
          uri: `resource://notes/reports/${name}`,
        });
        if (!/7900/.test(markdown)) throw new Error(`Not what the report says: ${markdown}`);
      };
      await saveAs("Excel workbook", "new-roof-table.xlsx");
      await saveAs("Presentation", "new-roof-table.pptx");
      const uri = "resource://notes/map.md";
      await runIn(page, "system.files/write", {
        uri,
        text: '# Map\n\n```mermaid\nmindmap\n  root(("Offers"))\n    n0["zinc"]\n      n1["7900 euros"]\n    n2["slate"]\n```\n',
      });
      await runIn(page, "system.files/open", { uri });
      const map = page.locator("[data-preview]:visible img[alt^=mindmap]:visible");
      await map.waitFor();
      if (
        !(await map.evaluate((img: HTMLImageElement) => img.decode().then(() => img.naturalWidth)))
      )
        throw new Error("The mind map is not drawn");
      await shot("mind-map");
      console.log("   made beside its page, and drawn");

      console.log("\nA source opens at the page that says it");
      await made.click();
      await report
        .getByRole("link", { name: /offer-c\.pdf/ })
        .first()
        .click();
      await atPage(page, 2);
      await shot("source-pdf");
      console.log("   the second page of the PDF");

      console.log("\nA chat that rests on the collection");
      const chat = await runIn(page, "org.statewalker.chat/new", { title: "Roof", collection });
      await runIn(page, "org.statewalker.search/reindex");
      await runIn(page, "org.statewalker.chat/send", {
        id: chat.id,
        text: `CALL run_command ${JSON.stringify({ command: "org.statewalker.search/search", args: { query: "roofs euros" } })}`,
      });
      await page.getByText("Offer B is the cheaper one", { exact: false }).waitFor();
      await page
        .getByRole("button", { name: /New roof/ })
        .last()
        .waitFor();
      await page.getByRole("button", { name: /^Tool: Search/ }).click();
      const found = page.locator("[data-in-slot]");
      await found.getByText("offer-a.md", { exact: false }).first().waitFor();
      if (await found.getByText("diary", { exact: false }).count())
        throw new Error("The chat found a document outside its collection");
      await shot("chat");
      console.log("   its search finds the offers, and not the diary");

      console.log("\nThe answer is kept as a page, whose links open its sources");
      await page.getByRole("button", { name: "Save as a page" }).last().click();
      const answer = page.locator("[data-preview]:visible");
      await answer.getByRole("link", { name: "offer C" }).waitFor();
      await shot("answer-page");
      await answer.getByRole("link", { name: "offer C" }).click();
      await atPage(page, 2);
      await runIn(page, "org.statewalker.chat/open", { id: chat.id });
      await page.getByRole("link", { name: "offer B" }).last().click();
      await tab(page, "offer-b.md").waitFor();
      console.log("   and so do those of the chat");

      console.log("\nWhat the collection is about, once its owner turns summaries on");
      await runIn(page, "org.statewalker.summaries/show");
      await page.getByText("Files with text:", { exact: false }).waitFor();
      await page.getByRole("button", { name: "Turn on", exact: true }).click();
      await page.getByText("all summed up").waitFor({ timeout: 60_000 });
      await shot("summaries");
      await collections(page);
      await page
        .getByRole("button", { name: /^New roof/ })
        .first()
        .click();
      const about = page.getByRole("region", { name: "Summary, written by the model" });
      await about.getByText(SUMMARY).waitFor({ timeout: 60_000 });
      await shot("collection");
      await page.getByRole("button", { name: QUESTION }).click();
      await page.getByRole("textbox", { name: /^Ask/ }).last().waitFor();
      await page.waitForFunction(
        (q) => [...document.querySelectorAll("textarea")].some((t) => t.value === q),
        QUESTION,
      );
      console.log("   its page tells it, what each offer says, and what to ask first");
    });
  });
  console.log("\nOK: every step passed");
} else if (command === "screenshots") {
  const viewport = { width: 390, height: 800 };
  const start = (page: Page) => page.locator('[data-chat-start="new"]').waitFor();
  const inUse = async (page: Page) => {
    const collection = await offers(page);
    await runIn(page, "org.statewalker.chat/new", { title: "Which offer?", collection });
    await page.waitForTimeout(1500);
  };
  await pageScreenshots(app, [
    // empty: the column of names and a new chat
    { name: "1-start", act: start },
    // a chat that rests on a collection
    { name: "2-in-use", act: inUse },
    // at phone width: one view at a time
    { name: "3-phone", viewport, act: inUse },
  ]);
} else throw new Error(`Unknown command "${command}": browser, serve or screenshots`);
