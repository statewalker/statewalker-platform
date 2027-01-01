// From a sentence to an application (statewalker/statewalker-root#1235), in the code studio on the
// browser host: with no project the page asks what to make, and says so while no model is chosen; the
// sentence makes a project, whose page is shown before a stand-in for a model changes it.
// The template's React comes from esm.sh: the network is needed, so it runs by hand.

import { join } from "node:path";
import { runOnHost } from "@statewalker/devkit.app.node/hosts";
import { app } from "./build.ts";
import { RT } from "./code-studio.ts";
import { chooseModel, type Next, runIn, serveModel } from "./stand-in.ts";

const SENTENCE = "A list of errands that my family shares";
const PAGE = "resource://notes/errands/src/app.tsx";

/** Reads the page's source, gives it another title, and says so. */
function next(_asked: string, results: string[]): Next {
  const last = results.at(-1) ?? "";
  if (!results.length) return { command: "system.files/read", args: { uri: PAGE } };
  if (results.length === 1)
    return {
      command: "system.files/write",
      args: {
        uri: PAGE,
        text: String(JSON.parse(last).text).replace(/(<h1[^>]*>)[^<]*(<)/, "$1Our errands$2"),
      },
    };
  return "The list is called “Our errands” now. Anyone of the family adds to it and ticks off.";
}

/** Runs it; `shots`: a folder for its pictures. */
export async function fromSentence(shots?: string) {
  const seen: string[] = [];
  const model = await serveModel(next, seen);
  try {
    await runOnHost(app, "browser", async (h) => {
      if (!h.page) throw new Error("no page");
      const { page } = h.page;
      const shoot = async (name: string) =>
        shots && void (await page.screenshot({ path: join(shots, `${name}.png`) }));
      const check = (ok: unknown, what: string) => {
        if (!ok) throw new Error(`${what}\n${seen.join("\n")}`);
        console.log(`ok ${what}`);
      };
      const run = runIn(page);
      try {
        await page.setViewportSize({ width: 390, height: 844 });
        await h.page.open(`runtime=${RT}`);
        const field = page.getByRole("textbox", { name: "What do you want to make?" });
        await field.waitFor();
        await shoot("sentence-0-phone");
        await page.setViewportSize({ width: 1500, height: 900 });
        await h.page.open(`runtime=${RT}`);
        await field.waitFor();
        await page.getByText("No model answers here yet").first().waitFor();
        check(
          await page.getByRole("button", { name: "New Project…" }).isVisible(),
          "with no model it says so, and offers a project without one",
        );
        await shoot("sentence-1-no-model");
        await chooseModel(h, model.base);
        await field.click();
        await page.getByText("No model answers here yet").waitFor({ state: "detached" });
        await field.fill(SENTENCE);
        await shoot("sentence-2-asked");
        await field.press("Enter");
        const allow = page.getByRole("button", { name: "Allow in this conversation" });
        await allow.waitFor({ timeout: 60_000 });
        const site = page.locator('[data-panel^="preview-"]').frameLocator("iframe:visible");
        const title = site.getByRole("heading", { level: 1 });
        await title.waitFor({ timeout: 30_000 });
        const before = await title.innerText();
        check(before !== "Our errands", "the template's page is shown before the agent changes it");
        const { sessions } = await run("org.statewalker.chat/list");
        check(sessions[0].title === SENTENCE, "the chat is about the sentence");
        check(!(await field.isVisible()), "what asked is gone");
        await shoot("sentence-3-template");
        await allow.click();
        await page.getByText("is called “Our errands” now").waitFor({ timeout: 30_000 });
        await site.getByRole("heading", { name: "Our errands" }).waitFor({ timeout: 30_000 });
        await shoot("sentence-4-changed");
        check(true, "the agent's change is in the page beside the chat");
        await h.page.open(`runtime=${RT}`);
        await page.getByText("is called “Our errands” now").waitFor({ timeout: 30_000 });
        check(!(await field.count()), "with a project it is not asked again");
      } catch (e) {
        await shoot("sentence-error");
        console.log(seen.map((x) => `did ${x.slice(0, 400)}`).join("\n"));
        throw e;
      }
    });
  } finally {
    model.close();
  }
}
