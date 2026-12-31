// The chat application on its hosts (@statewalker/devkit.app.node/hosts):
//   `node scripts/run.ts browser`  its page on the browser host opens on its layout's views: the
//            column of names and a new chat (statewalker-platform#340)
//   `node scripts/run.ts serve [node|cellb|browser] [port]`  its page for a person
//   `node scripts/run.ts screenshots`  its views on the browser host, at deviceScaleFactor 2, into
//            tests/screenshots/ (statewalker-platform#338)
//   `node scripts/run.ts styles`  a new chat with a file beside it in every named style, light and
//            dark, on a desktop and a phone, into data/styles/ (not kept), to compare them

import { servePageFiles } from "@statewalker/core.host/page";
import { createVault, vaultAgent } from "@statewalker/core.shell.browser/vault";
import { pageScreenshots, runOnHost, serve, styleShots } from "@statewalker/devkit.app.node/hosts";
import type { Page } from "playwright-core";
import { serveModel } from "../tests/served-model.ts";
import { app } from "./build.ts";

/** The password of the vault the scenario makes. */
const PASSWORD = "correct horse";

// biome-ignore lint/suspicious/noExplicitAny: the page's window
type Json = any;

/** Runs a command of the page's runtime, as the page's user. */
const runIn = (page: Page, id: string, args: object = {}) =>
  page.evaluate(
    ([id, args]) => (window as Json).pm.call("runtime", "alice/chat", "run", id, args),
    [id, args] as const,
  );

const [command = "serve", kind = "node", port = "8080"] = process.argv.slice(2);
if (command === "serve") await serve(app, kind, Number(port));
else if (command === "browser") {
  await runOnHost(app, "browser", async ({ page: host, api, connect }) => {
    if (!host) throw new Error("no page");
    console.log("\nThe chat's page opens on the views of its layout (#340)");
    await host.open("runtime=alice/chat");
    const page = host.page;
    await page.locator('[data-chat-start="new"]').waitFor();
    const view = (name: string) =>
      page.locator("[data-rail]").and(page.getByRole("button", { name }));
    for (const name of ["New Chat", "Explorer", "Wiki"]) await view(name).waitFor();
    console.log("   a new chat in the middle, the files and the wiki one name away");
    await view("Wiki").click();
    // the Wiki view's wikis follow the files (#347): a folder written becomes a wiki in its list
    await page.getByText("No wiki yet", { exact: false }).first().waitFor();
    await runIn(page, "system.files/write", {
      uri: "resource://notes/guide/sky.md",
      text: "# Sky\nThe sky is blue because of Rayleigh scattering.\n",
    });
    await page.getByText("No wiki yet", { exact: false }).first().waitFor({ state: "detached" });
    console.log("   a folder written: the Wiki view lists it, without a reopen (#347)");
    // opening an open chat brings its tab to the front (#347)
    const { id } = (await runIn(page, "org.statewalker.chat/new", { title: "Sky" })) as {
      id: string;
    };
    const sky = page.locator(".dv-tab", { hasText: "Sky" }).first();
    await view("New Chat").click();
    await page.locator('[data-chat-start="new"]').waitFor();
    await page
      .locator("[data-column-view]")
      .getByRole("button", { name: "Sky", exact: true })
      .waitFor();
    console.log("   the chats are listed in the column, a new one is not (statewalker-root#1212)");
    await runIn(page, "org.statewalker.chat/open", { id });
    await page.waitForFunction(
      () =>
        [...document.querySelectorAll(".dv-tab.dv-active-tab")].some((t) =>
          t.textContent?.includes("Sky"),
        ),
      undefined,
      { timeout: 10_000 },
    );
    await sky.waitFor();
    console.log("   an open chat opened again comes to the front (#347)");
    // a search result opens its file at the page found
    const made = await page.context().newPage();
    await made.setContent(
      ["Plan", "Rooms", "The kitchen deposit is paid."]
        .map((text) => `<p style="break-after: page">${text}</p>`)
        .join(""),
    );
    const base64 = (await made.pdf()).toString("base64");
    await made.close();
    await runIn(page, "system.files/write", { uri: "resource://notes/guide/report.pdf", base64 });
    await runIn(page, "org.statewalker.search/show");
    await page.getByPlaceholder("Search the projects").fill("kitchen deposit");
    await page.getByPlaceholder("Search the projects").press("Enter");
    await page.getByRole("button", { name: /^Open .*report\.pdf/ }).click();
    await page.waitForFunction(
      () => document.querySelector<HTMLInputElement>('input[aria-label="Page"]')?.value === "3",
      undefined,
      { timeout: 30_000 },
    );
    console.log("   a search result in a PDF opens it at its page");

    // a page shows what its `view` blocks and pictures name: a search, a page's section, a PDF, a
    // question that waits for a click; and itself no further
    const block = (command: string, args: object) =>
      `\`\`\`view\ncommand: ${command}\nargs: ${JSON.stringify(args)}\n\`\`\`\n`;
    const search = block("org.statewalker.search/search", { query: "kitchen deposit", limit: 3 });
    await runIn(page, "system.files/write", {
      uri: "resource://notes/guide/home.md",
      text: [
        "# The house\n\nWhat is known of the deposit, from every document:\n",
        search,
        "The sky, from its own page:\n\n![](sky.md#sky)\n",
        block("org.statewalker.wiki/ask", { question: "Why is the sky blue?" }),
        "This page in itself: ![](home.md)\n\n![The report](report.pdf)\n",
      ].join("\n"),
    });
    await runIn(page, "system.files/open", { uri: "resource://notes/guide/home.md" });
    const preview = page.locator("[data-preview]");
    await page
      .locator("[data-toolbox]")
      .getByRole("button", { name: "Preview", exact: true })
      .click();
    const embedded = preview.locator("[data-embed]");
    await embedded.getByText("The kitchen deposit is paid.").first().waitFor();
    await embedded.getByText("because of Rayleigh").waitFor();
    await embedded.getByText("Already shown above").waitFor();
    await embedded.getByRole("button", { name: "Show" }).waitFor();
    if (process.env.SHOTS) {
      await page.waitForTimeout(1500);
      await page.screenshot({ path: `${process.env.SHOTS}/page.png` });
    }
    const report = preview.locator("[data-embed]").last();
    await report.scrollIntoViewIfNeeded();
    await report.locator('[data-page="1"]').waitFor();
    await report.evaluate((e) => e.scrollIntoView({ block: "start" }));
    if (process.env.SHOTS) {
      await page.waitForTimeout(1500);
      await page.screenshot({ path: `${process.env.SHOTS}/page-file.png` });
    }
    console.log("   a page shows a search, a section, a PDF, and itself no further");

    // a file's rows as charts, in the page's text: what the pointer is at is told, and the table
    await runIn(page, "system.files/write", {
      uri: "resource://notes/guide/costs.csv",
      text: [
        "month,room,cost",
        "2027-01,Kitchen,1200",
        "2027-01,Bath,400",
        "2027-02,Kitchen,2600",
        "2027-02,Bath,900",
        "2027-03,Kitchen,1700",
        "2027-03,Bath,2100",
        "2027-04,Kitchen,600",
        "2027-04,Bath,1300",
      ].join("\n"),
    });
    const draw = (args: object) => block("org.statewalker.charts/chart", args);
    await runIn(page, "system.files/write", {
      uri: "resource://notes/guide/costs.md",
      text: [
        "# What the house costs\n\nMonth by month:\n",
        draw({ file: "costs.csv", by: "room", title: "Costs by month" }),
        "Room by room:\n",
        draw({ file: "costs.csv", x: "room", title: "Costs by room" }),
        draw({ file: "costs.csv", y: "price" }),
      ].join("\n"),
    });
    await runIn(page, "system.files/open", { uri: "resource://notes/guide/costs.md" });
    await page
      .locator("[data-toolbox]")
      .getByRole("button", { name: "Preview", exact: true })
      .click();
    const charts = page.locator("[data-preview]:visible [data-chart]");
    await charts.nth(1).getByRole("slider").locator("svg").waitFor();
    const months = charts.first().getByRole("slider");
    await months.locator("svg").waitFor();
    await months.hover();
    await charts.first().getByText("2,600").or(charts.first().getByText("1,700")).waitFor();
    await page.locator("[data-preview]:visible").getByText("There is no column price").waitFor();
    if (process.env.SHOTS) {
      await page.waitForTimeout(1000);
      await page.screenshot({ path: `${process.env.SHOTS}/chart-page.png` });
    }
    await charts.nth(1).getByRole("button", { name: "Table" }).click();
    await charts.nth(1).getByRole("cell", { name: "Kitchen" }).first().waitFor();
    console.log("   a page draws a file's rows as charts, and says why one can't be drawn");

    // the agent's calls, folded in the chat, show what they answered (a scripted model calls them)
    const { header } = await createVault(PASSWORD);
    await api("profile", "alice", "vaultCreate", header);
    servePageFiles(
      (await connect("alice/chat", "storage")) as never,
      async () => {
        throw new Error("no storages here");
      },
      vaultAgent(async () => PASSWORD),
    );
    const served = await serveModel(({ messages }) => {
      // the wiki's own question, and what the agent says once a tool answered
      if (JSON.stringify(messages[0]?.content ?? "").includes("[[/sky.md#sky]]"))
        return "Because of Rayleigh scattering [[/sky.md#sky]].";
      if (/Show the deposit/.test(JSON.stringify(messages.at(-1)?.content ?? "")))
        return `The deposit is **paid**. Every document that says so:\n\n${search}\nAnd the page about the sky:\n\n${block("system.files/show-file", { uri: "resource://notes/guide/sky.md" })}`;
      if (/Show this page/.test(JSON.stringify(messages.at(-1)?.content ?? "")))
        return `The tiles come in May, says the page:\n\n${block("system.files/show-file", { uri: "resource://notes/guide/kitchen.md" })}`;
      return messages.at(-1)?.role === "tool" ? "Here is what I found." : undefined;
    });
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
      const chat = (await runIn(page, "org.statewalker.chat/new", { title: "Results" })) as {
        id: string;
      };
      // two commands the agent found, run by their ids, and one that is a tool of its own (the wiki
      // asks for it): the chat shows them all alike
      for (const [tool, args] of [
        [
          "run_command",
          { command: "org.statewalker.search/search", args: { query: "kitchen deposit" } },
        ],
        [
          "run_command",
          { command: "org.statewalker.wiki/ask", args: { question: "Why is the sky blue?" } },
        ],
        ["org_statewalker_wiki_wikis", {}],
      ] as const)
        await runIn(page, "org.statewalker.chat/send", {
          id: chat.id,
          text: `CALL ${tool} ${JSON.stringify(args)}`,
        });
      const shown = page.locator(".sw-chat [data-in-slot]");
      const unfold = async (call: RegExp, text: string | RegExp) => {
        await page.getByRole("button", { name: call }).click();
        await shown.getByText(text).first().waitFor();
      };
      await unfold(/^Tool: Search kitchen/, "The kitchen deposit is paid.");
      await unfold(/^Tool: Ask the Wikis/, /Rayleigh scattering/);
      await unfold(/^Tool: Wikis/, "notes/guide");
      if (process.env.SHOTS) {
        await page.screenshot({ path: `${process.env.SHOTS}/chat-results-end.png` });
        await page.getByRole("button", { name: /^Tool: Search kitchen/ }).scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${process.env.SHOTS}/chat-results.png` });
      }
      await page.getByRole("button", { name: /^Tool: Wikis/ }).click();
      await page.waitForFunction(
        () => document.querySelectorAll(".sw-chat [data-in-slot]").length === 2,
        undefined,
        { timeout: 10_000 },
      );
      console.log("   search results, a wiki's answer and a plain table shown in the chat");
      await runIn(page, "org.statewalker.chat/send", { id: chat.id, text: "Show the deposit" });
      const words = page.locator(".sw-chat .sw-markdown [data-embed]");
      await words.getByText("The kitchen deposit is paid.").first().waitFor();
      await words.getByText("because of Rayleigh").waitFor();
      // the end of the answer stays in sight as its views come, over the box to write in
      await page.waitForFunction(() => {
        const last = [...document.querySelectorAll(".sw-chat .sw-markdown [data-embed]")].at(-1);
        const box = document.querySelector("textarea[placeholder^='Ask anything']");
        const top = box?.getBoundingClientRect().top ?? 0;
        return !!last && last.getBoundingClientRect().bottom <= top && top < innerHeight;
      });
      if (process.env.SHOTS) {
        await page.waitForTimeout(1000);
        await page.screenshot({ path: `${process.env.SHOTS}/chat-answer.png` });
      }
      console.log("   the assistant's answer shows a search and a page among its words");
      // a page holds the reader's own chat about it, whose answer may show the page: a line then
      const kitchen = "resource://notes/guide/kitchen.md";
      await runIn(page, "system.files/write", {
        uri: kitchen,
        text: `# The kitchen\n\nThe deposit is paid, the tiles come in May.\n\n${block("org.statewalker.chat/page", {})}\nLast changed by Alice.\n`,
      });
      await runIn(page, "system.files/open", { uri: kitchen });
      const about = page.locator("[data-preview] [data-embed]");
      await page
        .locator("[data-toolbox]")
        .getByRole("button", { name: "Preview", exact: true })
        .click();
      const ask = about.getByPlaceholder("Ask about this file");
      await ask.waitFor();
      if (process.env.SHOTS) {
        await page.waitForTimeout(500);
        await page.screenshot({ path: `${process.env.SHOTS}/page-chat-empty.png` });
      }
      await ask.fill("Show this page");
      await ask.press("Enter");
      await about.getByText("The tiles come in May").waitFor();
      await about.getByText("Already shown above").waitFor();
      if (process.env.SHOTS) {
        await page.waitForTimeout(500);
        await page.screenshot({ path: `${process.env.SHOTS}/page-chat.png` });
      }
      console.log("   a page holds a chat about itself, which shows the page no second time");
    } finally {
      served.close();
    }
  });
  console.log("\nOK: every step passed");
} else if (command === "screenshots")
  await pageScreenshots(app, [
    // its layout: the column of names and a new chat
    { name: "1-start" },
    // in use: a wiki of two files, a chat, the wiki's answer
    {
      name: "2-in-use",
      act: async (page) => {
        await runIn(page, "system.files/write", {
          uri: "resource://notes/guide/setup.md",
          text: "# Install\nRun the installer, then restart.\n\n# Index\nThe index persists to disk.\n",
        });
        await runIn(page, "system.files/write", {
          uri: "resource://notes/guide/sky.md",
          text: "# Sky\nThe sky is blue because of Rayleigh scattering.\n",
        });
        const { id } = (await runIn(page, "org.statewalker.chat/new", { title: "Sky" })) as {
          id: string;
        };
        await runIn(page, "org.statewalker.chat/open", { id });
        // the wiki beside it: its list names the guide, its answer cites it
        await page
          .locator("[data-rail]")
          .and(page.getByRole("button", { name: "Wiki" }))
          .click();
        await page.getByPlaceholder("Ask the wikis").fill("Why is the sky blue?");
        await page.getByRole("button", { name: "Ask", exact: true }).click();
        await page.waitForTimeout(1500);
      },
    },
    // at phone width: one view at a time
    { name: "3-phone", viewport: { width: 390, height: 800 } },
  ]);
else if (command === "styles")
  await pageScreenshots(
    app,
    styleShots("alice/chat", async (page, phone) => {
      for (const title of ["Compare the roof offers", "Packing list for March"])
        await runIn(page, "org.statewalker.chat/new", { title });
      await runIn(page, "system.files/write", {
        uri: "resource://notes/roof.md",
        text: "# The roof\n\nThree offers, and one *decision* by May:\n\n- zinc, 7400 euros\n- tile, 8300 euros\n",
      });
      if (!phone) await runIn(page, "system.files/open", { uri: "resource://notes/roof.md" });
      await runIn(page, "org.statewalker.chat/start");
      await page.waitForTimeout(500);
    }),
    `${app.root}data/styles`,
  );
else throw new Error(`Unknown command "${command}": browser, serve, screenshots or styles`);
