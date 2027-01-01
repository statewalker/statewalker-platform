// The LLM wiki in Code studio with a real model: a site written from the house's documents, with a
// chart of its costs, one written from the platform's guide, and questions asked of the wikis.
import { codeStudioApp } from "../application.ts";
import { app } from "../scripts/build.ts";
import { houseDocuments, pause, platformDocuments, type Trial, trial, uri } from "./lib.ts";

const SITES = {
  "House wiki": `---
sources: [house/**]
---
# The renovation of 14 Mill Lane

- [The roof](roof.md): the state of the old roof, the three offers compared, the one chosen, the rules of the town
- [Costs](costs.md): what was agreed, what was spent by month and for what, what is still to be signed
- [Planning](planning.md): the dates as they stand now, and what changed them
`,
  "Platform wiki": `---
sources: [platform/**]
---
# How the platform works

- [Fragments](fragments.md): what a fragment is and its parts
  - The server part: what it keeps and when
- [Commands and views](commands-and-views.md): how people and agents act, and how the page is drawn
`,
};
const ASKS = [
  {
    ask: "Why was the insulation of the attic postponed, and until when?",
    expected: "The roof must be tight first, and Nordic Roofing had no crane in March: from 27 April.",
  },
  {
    ask: "Where should a fragment keep data that must survive a restart?",
    expected: "In its server part (a Durable Object), in declared state or SQLite tables.",
  },
];

async function site(t: Trial, name: string, contents: string) {
  const slug = name.toLowerCase().replace(/\W+/g, "-");
  const pages = [...contents.matchAll(/\((\S+\.md)\)/g)].map((m) => m[1] as string);
  await t.step(`${name}: written`, "wiki", async (row) => {
    row.asked = contents;
    await t.write(`${name}/contents.md`, contents);
    const built = await t.run("org.statewalker.sites/build", { uri: uri(encodeURI(name)) });
    const { job } = await t.run("org.statewalker.sites/write", { uri: uri(encodeURI(name)) });
    const ended = await t.job(job, 40);
    const texts: Record<string, string> = {};
    for (const page of [...pages, "verification.md"])
      texts[page] = await t.read(`${encodeURI(name)}/${page}`).catch((e) => `(not there: ${e.message})`);
    row.more = { built, output: ended.output, pages: texts };
    row.answer = pages.map((p) => texts[p]).join("\n\n");
  });
  await t.step(`${name}: seen`, "wiki", async () => {
    await t.run("system.files/open", { uri: uri(`${encodeURI(name)}/${pages[0]}`) });
    await t.run("org.statewalker.sites/build", { uri: uri(encodeURI(name)), show: true });
    await pause(4000);
    await t.shot(`${slug}-studio`);
    const heading = /^# (.*)$/m.exec(contents)?.[1] ?? "";
    const titles = [...contents.matchAll(/^- \[([^\]]+)\]/gm)].map((m) => m[1] as string);
    // the built notebooks: the page of the table's chart, else the first
    const built = t.page.frameLocator("iframe:visible").first();
    const chosen = titles.find((x) => x === "Costs") ?? (titles[0] as string);
    // where the page is narrow, its menu is folded
    await built.getByText(heading).first().waitFor();
    if (!(await built.getByRole("link", { name: chosen }).first().isVisible())) await built.locator("summary").first().click();
    await built.getByRole("link", { name: chosen }).first().click();
    await built.locator("svg [aria-label=bar] rect").first().waitFor({ timeout: 15_000 }).catch(() => {});
    await t.shot(`${slug}-notebook`);
    await t.run("org.statewalker.sites/read", { uri: uri(encodeURI(name)) });
    const website = t.page.locator(`iframe[title="${heading}"]`).last().contentFrame();
    for (const title of titles) {
      await website.getByRole("link", { name: title, exact: true }).first().click();
      await website.getByRole("heading", { level: 1, name: title }).waitFor();
      await t.shot(`${slug}-${title.toLowerCase().replace(/\W+/g, "-")}`);
    }
  });
}

await trial(app, "wiki", codeStudioApp.id, async (t) => {
  await t.step("documents", "setup", async () => {
    await houseDocuments(t, true);
    await platformDocuments(t);
    await t.run("org.statewalker.search/reindex");
  });
  for (const [name, contents] of Object.entries(SITES)) await site(t, name, contents);
  for (const [i, { ask, expected }] of ASKS.entries())
    await t.step(`ask ${i + 1}`, "ask", async (row) => {
      Object.assign(row, { asked: ask, expected });
      await t.run("org.statewalker.wiki/show");
      const field = t.page.getByRole("textbox", { name: /ask/i }).last();
      await field.fill(ask);
      await field.press("Enter");
      const said = t.page.locator("h1,h2,h3,h4,p,div").getByText(ask, { exact: true }).last();
      await said.waitFor({ timeout: 240_000 });
      await pause(1500);
      row.answer = await said.evaluate((e) => {
        let at: Element = e;
        while (at.parentElement && (at.textContent ?? "").length < 250) at = at.parentElement;
        return (at as HTMLElement).innerText;
      });
      await said.evaluate((e) => e.scrollIntoView({ block: "start" }));
      await t.shot(`ask-${i + 1}`);
    });
  await t.step("sites", "wiki", async () => {
    await t.run("org.statewalker.sites/show");
    await t.shot("sites");
  });
});
