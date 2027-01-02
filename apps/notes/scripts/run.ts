// The notes application on its hosts (@statewalker/devkit.app.node/hosts; statewalker-platform#338):
//   `node scripts/run.ts node|workerd|cloudflare|cellb|bun|browser`  its part of the cross-host
//            scenario (scripts/scenario.ts: the platform's model on notes runtimes, from creating
//            them from the application to export and import); in the browser, first that its page
//            opens on the views of its layout, the explorer and the notes (statewalker-platform#340),
//            then the notes application in two tabs of one server runtime (attach), a move to a server
//            and back (scripts/move.ts) and a sign-in with a passkey (scripts/passkeys.ts),
//            a person's applications (scripts/applications.ts) and somebody who starts in their
//            browser and moves to the server later (scripts/start-here.ts), and what a keeper
//            finds and deletes (scripts/keeping.ts)
//   `node scripts/run.ts serve [node|cellb|browser] [port]`  its page for a person: node and cellb
//            answer /api on this server; browser serves only files, the tab runs CellB
//   `node scripts/run.ts sessions <host> [sessions] [rounds]`  100 sessions of four users with
//            different roles, all at work at once on one server (scripts/sessions.ts), on every host
//            but the browser, whose tab serves its own user only (statewalker-platform#742)
//   `node scripts/run.ts screenshots`  its views on the browser host, at deviceScaleFactor 2, into
//            tests/screenshots/ (statewalker-platform#338)

import assert from "node:assert/strict";
import { localHost } from "@statewalker/core.host.node";
import {
  HOSTS,
  type Host,
  pageScreenshots,
  runOnHost,
  serve,
  servePage,
} from "@statewalker/devkit.app.node/hosts";
import { catalog } from "../catalog.ts";
import { applicationsCheck } from "./applications.ts";
import { app } from "./build.ts";
import { keepingCheck } from "./keeping.ts";
import { moveCheck } from "./move.ts";
import { passkeyCheck } from "./passkeys.ts";
import { scenario } from "./scenario.ts";
import { sessionsScenario } from "./sessions.ts";
import { startHereCheck } from "./start-here.ts";

// biome-ignore lint/suspicious/noExplicitAny: the page's window and JSON replies
type Json = any;

/** Client attach (statewalker/statewalker-root#739): the notes app in two tabs of one runtime on
 * this process's server (a tab's own CellB serves only that tab). Each page attaches: its own
 * Workspace from the runtime's snapshot, with markdown's client half; a write in one tab reaches
 * the other as an event, and that tab's outline, proxied over the runtime's command, recomputes. */
async function attachChecks(
  browser: Awaited<ReturnType<typeof import("playwright-core")["chromium"]["launch"]>>,
) {
  console.log("\n24. Attach: the notes app in two tabs of one server runtime (#739)");
  const h = localHost(catalog);
  const server = await servePage(app, 8797, h.fetch, async (name, kind, token) => {
    const port = (await h.connectWith(token, name, kind)) as MessagePort;
    return { port, close: () => port.close() };
  });
  const context = await browser.newContext();
  try {
    const url =
      "http://127.0.0.1:8797/?host=server&runtime=alice/notes&app=org.statewalker.app.notes";
    const NOTE = "resource://notes/welcome.md";
    const open = async () => {
      const tab = await context.newPage();
      tab.on("pageerror", (e) => console.log("page error:", e.message));
      await tab.goto(url);
      await tab.evaluate(() => (window as Json).pm.booted);
      return tab;
    };
    const [one, two] = [await open(), await open()];
    const outline = () =>
      two.evaluate(async (uri) => {
        const resource = (window as Json).pm.workspace.resource(uri);
        const headings = await resource.getById("org.statewalker.markdown/outline").headings();
        return headings.map((h: { text: string }) => h.text) as string[];
      }, NOTE);
    const before = await outline();
    if (!before.includes("Welcome")) throw new Error(`tab two's outline: ${before}`);
    await one.evaluate(
      ([uri]) =>
        (window as Json).pm.call("runtime", "alice/notes", "run", "system.files/write", {
          uri,
          text: "# Welcome\n\n## Written in tab one\n",
        }),
      [NOTE],
    );
    await two.waitForFunction((uri) => (window as Json).pm.changes.includes(uri), NOTE, {
      timeout: 10_000,
    });
    const after = await outline();
    if (!after.includes("Written in tab one")) throw new Error(`tab two's outline: ${after}`);
    console.log(`   tab two heard the write of tab one; its outline: ${before} -> ${after}`);
    await viewsCheck(one);
    await cellsCheck(one);
    await tabsCheck(one, two);
    await sidesCheck(one);
  } finally {
    await context.close();
    server.close();
  }
}

/** A note's live cells in their frames: a table edited in the note reaches a cell through another,
 * and no cell reaches the page or the network. */
async function cellsCheck(tab: Json) {
  console.log("\n25. Live cells: a note's cells run in frames apart from the page");
  const uri = "resource://notes/roof.md";
  const cell = (code: string) => `\`\`\`js cell\n${code}\n\`\`\`\n\n`;
  const text = [
    "# Roof\n\n",
    cell('display("to pay " + total)'),
    cell("const total = d3.sum(tables.Costs, (d) => d.Cost)"),
    cell('display(await fetch("/").then(() => "network", () => "no network"))'),
    cell(
      'const page = window.parent;\ntry { display(page.document.title) } catch { display("no page") }',
    ),
    // the ways out a frame's own policy doesn't close: where the frame itself goes
    cell(
      'const link = Object.assign(document.createElement("a"), { href: "http://away.localhost:9/?" + tables.Costs[0].Item, textContent: "away" });\ndisplay(link);\nsetTimeout(() => link.click(), 300);',
    ),
    cell(
      'const own = Object.assign(document.createElement("a"), { href: "/auth/none" });\nconst shown = display(own);\nconst said = await new Promise((done) => setTimeout(() => {\n  const frame = own.ownerDocument.defaultView;\n  own.click();\n  setTimeout(() => { try { frame.fetch("/").then(() => done("fetched"), () => done("shut in")) } catch { done("shut in") } }, 700);\n}, 300));',
    ),
    cell("display(said)"),
    "## Costs\n\n| Item | Cost |\n| --- | --- |\n| Slate | 400 |\n| Wood | 30 |\n",
  ].join("");
  await tab.evaluate(
    ([uri, text]: string[]) =>
      (window as Json).pm.call("runtime", "alice/notes", "run", "system.files/write", {
        uri,
        text,
      }),
    [uri, text],
  );
  const asked: string[] = [];
  tab.on("request", (request: Json) => {
    if (/away\.localhost|sbx-.*\/(auth|api)\//.test(request.url())) asked.push(request.url());
  });
  await tab.locator(`[data-uri="${uri}"]`).first().click();
  const note = tab.getByTestId("pt-editable");
  const result = (n: number, said: string) =>
    note
      .getByTestId("pt-cell")
      .nth(n)
      .contentFrame()
      .locator("iframe")
      .contentFrame()
      .getByText(said)
      .waitFor();
  // nothing runs before the reader says so
  await note.getByText("Run the cells of this note").first().click();
  await result(0, "to pay 430");
  await result(2, "no network");
  await result(3, "no page");
  await result(6, "shut in");
  if (asked.length) throw new Error(`a cell's frame left its page: ${asked}`);
  await note.getByText("30", { exact: true }).click();
  await tab.waitForTimeout(300); // the editor hears of the click a little later
  await tab.keyboard.press("End");
  await tab.keyboard.type("0");
  await result(0, "to pay 700");
  console.log("   a cost edited in the table: to pay 430 -> 700; no network, no page, no way out");
}

/** Each page has its own tabs of files: a link opens in its note's tab, whose Back returns, or with
 * Ctrl in a new one; what one page opens or closes, the other does not. */
async function tabsCheck(one: Json, two: Json) {
  console.log("\n26. Tabs: each page has its own, and each tab its history");
  const at = (name: string) => `resource://notes/${name}.md`;
  const write = (name: string, text: string) =>
    one.evaluate(
      ([uri, text]: string[]) =>
        (window as Json).pm.call("runtime", "alice/notes", "run", "system.files/write", {
          uri,
          text,
        }),
      [at(name), text],
    );
  await write("shore", "# Shore\n\nSee [the pier](pier.md).\n");
  await write("pier", "# Pier\n\nBeyond is [the sea](sea.md).\n");
  await write("sea", "# Sea\n\nDeep water.\n");
  /** The page's tabs of these notes, in order. */
  const tabs = async (page: Json, expected: string[]) => {
    const now = () =>
      page
        .locator('[data-tab^="editor:"]')
        .evaluateAll((all: HTMLElement[]) => all.map((e) => e.dataset.tab)) as Promise<string[]>;
    const wanted = expected.map((name) => `editor:${at(name)}`);
    for (let i = 0; ; i++) {
      const shown = (await now()).filter((id) => /\/(shore|pier|sea)\.md/.test(id));
      if (shown.join() === wanted.join()) return;
      assert.ok(i < 50, `tabs: ${shown.join()} instead of ${wanted.join()}`);
      await page.waitForTimeout(100);
    }
  };
  const link = (page: Json, text: string) => page.getByTestId("pt-editable").getByText(text);
  await one
    .locator(`[data-uri="${at("shore")}"]`)
    .first()
    .click();
  await link(one, "the pier").click();
  await link(one, "the sea").waitFor();
  await tabs(one, ["pier"]);
  await one.getByRole("button", { name: "Back" }).click();
  await link(one, "the pier").waitFor();
  await tabs(one, ["shore"]);
  await one.keyboard.press("Control+Alt+ArrowRight");
  await link(one, "the sea").click({ modifiers: ["Control"] });
  await link(one, "Deep water.").waitFor();
  await tabs(one, ["pier", "sea"]);
  await tabs(two, []);
  await two
    .locator(`[data-uri="${at("sea")}"]`)
    .first()
    .click();
  await tabs(two, ["sea"]);
  await one.keyboard.press("Alt+w");
  await tabs(one, ["pier"]);
  await link(two, "Deep water.").waitFor();
  await one.reload();
  await one.evaluate(() => (window as Json).pm.booted);
  await tabs(one, ["pier"]);
  await one.getByRole("button", { name: "Back" }).click();
  await link(one, "the pier").waitFor();
  console.log(
    "   a link followed, back, forward, a new tab; the other page's stay; kept on reload",
  );
}

/** A side of the page folds and comes back as wide as it was, with two groups in it too; the menus
 * open from one button; at phone width the explorer is in a drawer. */
async function sidesCheck(page: Json) {
  console.log("\n27. Sides: they fold away, and are drawers on a phone");
  const explorer = page.locator('[data-panel="explorer"]');
  const side = page.getByRole("button", { name: "Left Side" });
  await explorer.waitFor();
  const wide = (await explorer.boundingBox()).width;
  await side.click();
  await explorer.waitFor({ state: "hidden" });
  await page.reload();
  await page.evaluate(() => (window as Json).pm.booted);
  await page.getByTestId("pt-editable").waitFor();
  assert.equal(await explorer.isVisible(), false, "the side is open after a reload");
  await side.click();
  await explorer.waitFor();
  const back = (await explorer.boundingBox()).width;
  assert.ok(Math.abs(back - wide) < 2, `the explorer is ${back} px wide, not ${wide}`);
  await side.click();
  await explorer.waitFor({ state: "hidden" });
  await page.getByRole("menuitem", { name: "Menu", exact: true }).click();
  await page.getByRole("menuitem", { name: "View", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Explorer/ }).click();
  await explorer.waitFor();

  const size = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 800 });
  const drawer = page.locator("[data-drawer]");
  const foot = page.locator('nav[aria-label="Actions"]');
  await foot.getByRole("button", { name: "Explorer" }).click();
  await drawer.locator('[data-uri="resource://notes/sea.md"]').first().click();
  await drawer.waitFor({ state: "detached" });
  await page.getByTestId("pt-editable").getByText("Deep water.").waitFor();
  const across = await page.evaluate(() => document.documentElement.scrollWidth);
  assert.ok(across <= 390, `the phone's page is ${across} px wide`);
  await page.setViewportSize(size);
  console.log("   the explorer folded, kept so on reload, as wide as before; a drawer on a phone");
}

/** A note shows a search, a PDF and another note in the rich text editor, each member's own. */
async function viewsCheck(tab: Json) {
  console.log("\n28. Views in a note: a search and a file among its text");
  const write = (uri: string, more: object) =>
    tab.evaluate(
      ([uri, more]: [string, object]) =>
        (window as Json).pm.call("runtime", "alice/notes", "run", "system.files/write", {
          uri,
          ...more,
        }),
      [uri, more],
    );
  const paper = await tab.context().newPage();
  await paper.setContent("<h1>The plan of the roof</h1><p>Slates, battens, wool.</p>");
  await write("resource://notes/plan.pdf", {
    base64: (await paper.pdf({ width: "600px", height: "400px" })).toString("base64"),
  });
  await paper.close();
  await write("resource://notes/wool.md", { text: "# Wool\n\nRoof insulation of sheep's wool.\n" });
  await write("resource://notes/costs.csv", {
    text: "room,cost\nKitchen,6100\nBath,4700\nRoof,9300\n",
  });
  const uri = "resource://notes/house.md";
  await write(uri, {
    text: [
      "# House",
      "What my notes say of insulation:",
      '```view\ncommand: org.statewalker.search/search\nargs: { query: "sheep wool insulation", limit: 3 }\n```',
      "What it costs:",
      "```view\ncommand: org.statewalker.charts/chart\nargs: { file: costs.csv, title: Costs by room }\n```",
      "The plan it follows:",
      "![The plan](plan.pdf)",
      "",
    ].join("\n\n"),
  });
  await tab.locator(`[data-uri="${uri}"]`).first().click();
  const note = tab.getByTestId("pt-editable");
  const shown = note.locator("[data-embed]");
  await shown.first().getByText("wool.md").first().waitFor();
  if (process.env.SHOTS) await tab.screenshot({ path: `${process.env.SHOTS}/note-top.png` });
  await shown.nth(1).scrollIntoViewIfNeeded();
  await shown.nth(1).getByRole("figure", { name: "Costs by room" }).locator("svg").last().waitFor();
  if (process.env.SHOTS) await tab.screenshot({ path: `${process.env.SHOTS}/note-chart.png` });
  await shown.last().scrollIntoViewIfNeeded();
  await shown.last().locator('[data-page="1"]').waitFor();
  if (process.env.SHOTS) {
    await tab.waitForTimeout(1000);
    await tab.screenshot({ path: `${process.env.SHOTS}/note.png` });
  }
  console.log("   the search finds a note, and the PDF is there to read");

  console.log("\n29. The links of a note under its text, once the setting says so");
  await write("resource://notes/roof.md", {
    text: "# Roof\n\nSlates over the [wool](wool.md) of the [house](house.md).\n",
  });
  await write("resource://notes/wool.md", {
    text: "# Wool\n\nRoof insulation of sheep's wool, for the [house](house.md).\n",
  });
  await tab.evaluate(() =>
    (window as Json).pm.call("runtime", "alice/notes", "run", "system.workbench/set-setting", {
      key: "org.statewalker.notes/links-below",
      value: true,
      scope: "workspace",
    }),
  );
  await tab.locator('[data-uri="resource://notes/wool.md"]').first().click();
  const below = tab.locator('[data-view-slot="file.below"]').last();
  await below.getByRole("heading", { name: "Links and Mentions" }).waitFor();
  await below.getByText("Slates over the").waitFor();
  if (process.env.SHOTS) {
    await tab.waitForTimeout(500);
    await tab.screenshot({ path: `${process.env.SHOTS}/links-below.png` });
  }
  console.log("   what links to the note, and what it links to");
}

const [command = "serve", kind = "node", port = "8080"] = process.argv.slice(2);
if ((HOSTS as readonly string[]).includes(command)) {
  await runOnHost(app, command as Host, async (run) => {
    if (run.page) {
      console.log("\nThe notes application's page opens on the views of its layout (#340)");
      await run.page.open("runtime=layout/notes");
      for (const title of ["Explorer", "Notes"])
        await run.page.page
          .locator(".dv-tab")
          .filter({ hasText: new RegExp(`^${title}$`) })
          .first()
          .waitFor();
      console.log("   the explorer and the notes");
    }
    await scenario(run);
    if (run.page) await attachChecks(run.page.browser);
    if (run.page) await moveCheck(run.page.browser);
    if (run.page) await passkeyCheck(run.page.browser);
    if (run.page) await applicationsCheck(run.page.browser);
    if (run.page) await startHereCheck(run.page.browser);
    if (run.page) await keepingCheck(run.page.browser);
  });
  console.log("\nOK: every step passed");
} else if (command === "serve") await serve(app, kind, Number(port));
else if (command === "sessions") {
  if (kind === "browser" || !(HOSTS as readonly string[]).includes(kind))
    throw new Error(`sessions: a host among ${HOSTS.filter((h) => h !== "browser").join(", ")}`);
  const [sessions = 100, rounds = 3] = process.argv.slice(4).map(Number);
  await runOnHost(app, kind as Host, (run) => sessionsScenario(run, { sessions, rounds }));
  console.log("\nOK: every step passed");
} else if (command === "screenshots") {
  const notesView = (page: Json) => page.locator('[data-panel="notes-alice"]');
  await pageScreenshots(app, [
    // its layout: the explorer and the notes
    { name: "1-start", act: (page) => notesView(page).getByText("No notes yet").waitFor() },
    // in use: two notes in the notes view
    {
      name: "2-in-use",
      act: async (page) => {
        const run = (id: string, args: object) =>
          page.evaluate(
            ([id, args]) => (window as Json).pm.call("runtime", "alice/notes", "run", id, args),
            [id, args] as const,
          );
        await run("org.statewalker.notes/add", { text: "buy bread" });
        await run("org.statewalker.notes/add", { text: "call Ada about the report" });
        await notesView(page).getByText("call Ada about the report").waitFor();
      },
    },
    // at phone width: one view at a time
    {
      name: "3-phone",
      viewport: { width: 390, height: 800 },
      act: (page) => notesView(page).getByText("No notes yet").waitFor(),
    },
  ]);
} else
  throw new Error(
    `Unknown command "${command}": ${HOSTS.join(", ")}, serve, sessions or screenshots`,
  );
