// A wiki in the code studio, from its sources to its deployment (statewalker/statewalker-root#1184):
// an agent starts it and says what is out of date, its pages have a chart of a table, an answer is
// kept as a page, and what is deployed stays as it was when the project changes. On CellB on Node and workerd;
// `AGENTS_HOSTS=browser` runs it in the page, sees the chart drawn, at a desk and on a phone, and with
// `SHOTS=<folder>` keeps what it saw. The model that writes follows the rules of the sites' tests.

import { writeFileSync } from "node:fs";
import { servePageFiles } from "@statewalker/core.host/page";
import { createVault, vaultAgent } from "@statewalker/core.shell.browser/vault";
import { type Host, type HostRun, runOnHost } from "@statewalker/devkit.app.node/hosts";
import { ReadSkill, Send } from "@statewalker/fragment.assistant/api";
import { Deploy, ListDeployments } from "@statewalker/fragment.deploy/api";
import { RunScript, ID as SCRIPTS, SetGrant } from "@statewalker/fragment.scripts/api";
import {
  AddPage,
  BuildSite,
  CheckSite,
  ListSites,
  NewSite,
  ReadSite,
  ShowSites,
  SiteStatus,
  WriteSite,
} from "@statewalker/fragment.sites/api";
import { ID as AGENTS, SetProviderKey } from "@statewalker/system.agents/api";
import { OpenResource, ReadFile, WriteFile } from "@statewalker/system.files/api";
import { GetJob } from "@statewalker/system.jobs/api";
import { SetSetting } from "@statewalker/system.workbench/api";
import type { Page } from "playwright-core";
import { afterAll, beforeAll, expect, test } from "vitest";
import { answer, model as rules } from "../../../fragments/org.statewalker.sites/tests/model.ts";
import { type ServedModel, serveModel } from "../../chat/tests/served-model.ts";
import { codeStudioApp } from "../application.ts";
import { app } from "../scripts/build.ts";

// biome-ignore lint/suspicious/noExplicitAny: the runtime's answers, as JSON
type Json = any;

const RT = "alice/studio-wiki";
const HOSTS = (process.env.AGENTS_HOSTS ?? "cellb,workerd").split(",") as Host[];
const PASSWORD = "correct horse";
const WORKS = "resource://notes";
const SITE = `${WORKS}/About`;

let served: ServedModel;
beforeAll(async () => {
  served = await serveModel(({ messages }) => {
    const text = (role: string) =>
      messages
        .filter((m) => m.role === role)
        .map((m) =>
          typeof m.content === "string"
            ? m.content
            : (m.content as Json[]).map((c) => c.text).join("\n"),
        )
        .join("\n");
    const tool = /Answer with one call of "(\w+)"/.exec(
      `${text("system")}\n${text("developer")}`,
    )?.[1];
    return tool && JSON.stringify(answer(tool, text("user")));
  });
});
afterAll(() => served?.close());

const FILES: Record<string, string> = {
  "docs/contract.md": "# Contract\n\nThe budget agreed is 1200 euros.\n",
  "docs/budget.csv": "month,euros\nMay,300\nJune,500\nJuly,200\n",
};

/** Asks again until it is so. */
async function until<T>(check: () => Promise<T | false | undefined>, what: string): Promise<T> {
  const end = Date.now() + 60_000;
  for (;;) {
    const found = await check().catch(() => undefined);
    if (found) return found;
    if (Date.now() > end) throw new Error(`Timed out: ${what}`);
    await new Promise((r) => setTimeout(r, 200));
  }
}

test.each(HOSTS)(
  "%s: a wiki is started by an agent, built with its chart, added to and deployed",
  async (host) => {
    await runOnHost(app, host, async (h: HostRun) => {
      if (h.page) await h.page.open(`runtime=${RT}`);
      else
        await h.api("runtime", RT, "create", {
          id: RT,
          owner: "alice",
          application: codeStudioApp.id,
        });
      const run = (token: { id: string }, args: object = {}) =>
        h.api("runtime", RT, "run", token.id, args) as Promise<Json>;
      const { header } = await createVault(PASSWORD);
      await h.api("profile", "alice", "vaultCreate", header);
      servePageFiles(
        (await h.connect(RT, "storage")) as never,
        async () => {
          throw new Error("no storages here");
        },
        vaultAgent(async () => PASSWORD),
      );
      await run(SetProviderKey, { key: "owner-model-key-5a2f" });
      for (const [key, value] of Object.entries({
        [`${AGENTS}/provider`]: "openai",
        [`${AGENTS}/endpoint`]: `${served.base}/v1`,
        [`${AGENTS}/model`]: "scripted-model",
        "org.statewalker.assistant/policy-write": "allow",
      }))
        await run(SetSetting, { key, value, scope: "user" });
      const read = async (path: string) =>
        (await run(ReadFile, { uri: `${WORKS}/${path}` })).text as string;
      const said = async (text: string) =>
        ((await run(Send, { text })).events as Json[])
          .map((e) => `${e.role}: ${e.text}`)
          .join("\n");
      const tool = (id: string) => id.replace(/[^A-Za-z0-9_-]+/g, "_");
      const agent = ({ id }: { id: string }, args: object = {}) =>
        said(`CALL ${tool(id)} ${JSON.stringify(args)}`);
      const agentRuns = ({ id }: { id: string }, args: object) =>
        said(`CALL run_command ${JSON.stringify({ command: id, args })}`);

      for (const [path, text] of Object.entries(FILES))
        await run(WriteFile, { uri: `${WORKS}/${path}`, text });

      // an agent starts it: told in every session where to read how, with the commands at hand
      await agentRuns(NewSite, { from: `${WORKS}/docs`, name: "About" });
      const sent = served.model.requests.at(-1);
      expect(sent?.system).toContain("\n- sites: a site is a wiki written from files");
      expect(await agentRuns(ReadSkill, { skill: "sites" })).toContain(
        "A site is a wiki written from files a person chose",
      );
      expect(sent?.tools).toEqual(
        expect.arrayContaining([ListSites, SiteStatus, WriteSite, AddPage].map((c) => tool(c.id))),
      );
      expect(await agent(ListSites)).toContain(SITE);
      expect(await agent(SiteStatus, { uri: SITE })).toContain('"state":"planned"');

      // nothing is fetched from npm for it, but where the charts are looked at
      if (!process.env.SHOTS)
        await run(WriteFile, {
          uri: `${SITE}/.project/manifest.json`,
          text: JSON.stringify({
            name: "About",
            builders: [{ id: "org.statewalker.build-notebooks", packages: "cdn" }],
          }),
        });
      // a site of notebooks, then written: its page has the chart of the table
      const built = await run(BuildSite, { uri: SITE });
      expect(built).toMatchObject({ ok: true });
      rules.charts = {
        Budget: [1, 2].map((table) => ({
          table,
          topic: 1,
          kind: "bar",
          x: "month",
          y: "euros",
          title: "euros by month",
        })),
      };
      const { job } = await run(WriteSite, { uri: SITE });
      const endOf = (id: string, what: string) =>
        until(async () => {
          const j = await run(GetJob, { job: id });
          return j.ended !== undefined && j;
        }, what);
      const ended = await endOf(job, "the site written");
      expect(ended.error).toBeUndefined();
      const page = await read("About/budget.md");
      expect(page).toContain("The budget agreed is 1200 euros. [1](../docs/contract.md");
      expect(page).toContain('FileAttachment("data/budget.csv")');
      await until(async () => (await read("About/build/budget.html")).includes("1200"), "it built");

      // the agent keeps an answer in it: words that do not stand are refused
      const kept = (words: string) => ({
        uri: SITE,
        title: "What was agreed?",
        text: "1200 euros were agreed [1].",
        sources: [{ uri: `${WORKS}/docs/contract.md`, words }],
      });
      expect(await agent(AddPage, kept("The budget is 1200 euros."))).toMatch(/does not hold/);
      expect(await agent(AddPage, kept("The budget agreed is 1200 euros."))).toContain("RESULT");
      await until(
        async () => (await read("About/build/what-was-agreed.html")).includes("were agreed"),
        "the answer built",
      );
      // a script, which a schedule runs as well, has its health checked once it is granted: what it
      // proposes waits for a person
      rules.places = { "docs/garden.md": { title: "Garden", description: "What is planted" } };
      await run(WriteFile, { uri: `${WORKS}/docs/garden.md`, text: "Ten apple trees.\n" });
      const keep = `${WORKS}/keep`;
      await run(WriteFile, {
        uri: `${keep}/.project/manifest.json`,
        text: JSON.stringify({ name: "keep", natures: [SCRIPTS] }),
      });
      await run(WriteFile, {
        uri: `${keep}/check.ts`,
        text: `export default (_: unknown, { call }) => call("${CheckSite.id}", { uri: "${SITE}" });\n`,
      });
      await run(SetGrant, { project: keep, commands: [CheckSite.id] });
      // CellB on Node runs no scripts, unless its operator lets it
      const checking =
        host === "cellb"
          ? await run(CheckSite, { uri: SITE })
          : JSON.parse((await run(RunScript, { project: keep, file: "check.ts" })).answer);
      await until(
        async () => (await run(GetJob, { job: checking.job })).ended !== undefined,
        "its health checked",
      );
      const { proposals } = await run(SiteStatus, { uri: SITE });
      // what the check did is told when it proposes nothing
      const checked = JSON.stringify(await run(GetJob, { job: checking.job }));
      expect(
        proposals.map((p: Json) => p.text),
        checked,
      ).toEqual(["Add a page “Garden”: What is planted"]);
      expect(await read("About/contents.md")).not.toContain("Garden");
      expect(await read("About/_log.md")).toContain(
        `${host === "cellb" ? "alice" : "the site itself"}: Its health was checked.`,
      );
      if (h.page) await seen(h.page.page, run);

      // deployed, it stays as it is when a file changes, which the agent is told of
      await run(Deploy, { project: SITE });
      const { deployments } = await run(ListDeployments);
      const [deployed] = deployments;
      await run(WriteFile, {
        uri: `${WORKS}/docs/contract.md`,
        text: "# Contract\n\nThe budget agreed is 1500 euros.\n",
      });
      // a refusal (the site is being written) is a RESULT too: the job it started, and how it ended
      const again = await agent(WriteSite, { uri: SITE });
      const jobAgain = /RESULT: \{"job":"([^"]+)"/.exec(again)?.[1];
      expect(jobAgain, again).toBeTruthy();
      expect((await endOf(jobAgain as string, "the site written again")).error).toBeUndefined();
      const told = JSON.stringify(await run(SiteStatus, { uri: SITE }));
      expect(await read("About/budget.md"), told).toContain("1500");
      await until(
        async () => (await read("About/build/budget.html")).includes("1500"),
        "built again",
      );
      // what was deployed holds the page as it was
      const live = await run(ReadFile, {
        uri: `${deployed.uri.replace(/\/$/, "")}/build/budget.html`,
      });
      expect(live.text).toContain("1200 euros");
      expect(live.text).not.toContain("1500");
    });
  },
  300_000,
);

/** Its pages in the preview and as the application shows them, at a desk and on a phone. */
async function seen(page: Page, run: (token: { id: string }, args?: object) => Promise<Json>) {
  const shots = process.env.SHOTS;
  const shot = async (name: string) => {
    if (!shots) return;
    await page.waitForTimeout(1500);
    for (const toast of await page.getByRole("button", { name: "Close toast" }).all())
      await toast.click({ timeout: 2000 }).catch(() => {});
    const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 2,
      mobile: false,
    });
    const { data } = await cdp.send("Page.captureScreenshot", { format: "png" });
    writeFileSync(`${shots}/${name}.png`, Buffer.from(data, "base64"));
    await cdp.send("Emulation.clearDeviceMetricsOverride");
  };
  if (shots) await page.setViewportSize({ width: 1440, height: 1100 });
  await run(ShowSites);
  await run(OpenResource, { uri: `${SITE}/budget.md` });
  await run(BuildSite, { uri: SITE, show: true });
  const frame = page.locator('[data-panel^="preview-"]').frameLocator("iframe:visible");
  // an agent's call leaves the closed side to the person, who opens it by its icon
  await page
    .locator("[data-rail]")
    .and(page.getByRole("button", { name: /^Preview/ }))
    .click();
  await frame.getByRole("link", { name: "Budget" }).first().click();
  await frame.getByText("The budget agreed is 1200 euros.").first().waitFor({ timeout: 30_000 });
  // the cells load notebook-kit's runtime from its CDN: seen drawn where the shots are taken
  if (shots) await frame.locator("svg [aria-label=bar] rect").first().waitFor({ timeout: 60_000 });
  await shot("17-wiki");
  await run(ReadSite, { uri: `${SITE}/budget.md` });
  const website = page.locator('[data-panel^="site-web:"]').frameLocator("iframe").locator("body");
  await website.getByText("The budget agreed is 1200 euros.").first().waitFor();
  expect(await website.innerText()).not.toContain("FileAttachment");
  await page.setViewportSize({ width: 390, height: 800 });
  // one view at a time there
  await run(ReadSite, { uri: `${SITE}/budget.md` });
  await website.getByText("The budget agreed is 1200 euros.").first().waitFor();
  const wide = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(wide).toBeLessThanOrEqual(0);
  await shot("18-wiki-phone");
}
