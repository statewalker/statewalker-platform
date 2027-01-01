// An agent uses the page it works on (statewalker/statewalker-root#1239), in the code studio on the
// browser host: a new app from the template "App", with an error put in on purpose; a stand-in for a
// model that fills the form as a person would, sees that it fails, corrects the source and tries
// again; the person allows it once for the conversation, sees each step, and stops it at the end.
// The template's React comes from esm.sh: the network is needed, so it runs by hand.

import { join } from "node:path";
import { runOnHost } from "@statewalker/devkit.app.node/hosts";
import { app } from "./build.ts";
import { RT } from "./code-studio.ts";
import { chooseModel, type Next, runIn, serveModel } from "./stand-in.ts";

const APP = "resource://notes/errands";
const API = `${APP}/src/api.ts`;
const USE = "org.statewalker.preview/use-page";
const buy = (text: string) => ({
  command: USE,
  args: {
    project: "errands",
    steps: [
      { do: "type", name: "A new task", text },
      { do: "click", name: "Add" },
    ],
  },
});

/** What it does after `results`, the answers of the commands it ran for this message. */
function next(asked: string, results: string[]): Next {
  const last = results.at(-1) ?? "";
  if (/for ever/.test(asked))
    return last.includes("stopped you")
      ? "You stopped me. I pressed nothing more."
      : { ...buy(`Task ${results.length + 1}`) };
  const steps: (() => Next)[] = [
    () => ({
      command: "org.statewalker.preview/read-page",
      args: { project: "errands", controls: true },
    }),
    () => {
      if (!/"name":\s*"A new task"/.test(last)) throw new Error(`no field told: ${last}`);
      return buy("Buy tea");
    },
    // what the page said is what tells that it does not work
    () => {
      if (/"added":\s*\[[^\]]*"Buy tea"/.test(last))
        return "It worked at once: no error was found.";
      return { command: "system.files/read", args: { uri: API } };
    },
    () => ({
      command: "system.files/write",
      args: { uri: API, text: String(JSON.parse(last).text).replace("{ name: text }", "{ text }") },
    }),
    () => ({ command: "org.statewalker.developer/check", args: { project: "errands" } }),
    () => buy("Buy tea"),
    () => {
      if (!/"added":\s*\[[^\]]*"Buy tea"/.test(last)) return `It still fails: ${last}`;
      return {
        command: USE,
        args: { project: "errands", steps: [{ do: "click", name: "Delete Buy tea" }] },
      };
    },
    () =>
      "The form works now. I filled it in, saw that the server refused the task, corrected `src/api.ts` (it sent `name` in place of `text`) and tried again: the task came to the list. I took it away again. I did not try it on a phone.",
  ];
  return steps[results.length]?.() ?? "Done.";
}

/** Runs it; `shots`: a folder for its pictures. */
export async function usePage(shots?: string) {
  const seen: string[] = [];
  const model = await serveModel(next, seen);
  try {
    await runOnHost(app, "browser", async (h) => {
      if (!h.page) throw new Error("no page");
      const { page } = h.page;
      const shoot = async (name: string) =>
        shots && void (await page.screenshot({ path: join(shots, `${name}.png`) }));
      await page.setViewportSize({ width: 1500, height: 900 });
      await h.page.open(`runtime=${RT}`);
      const run = runIn(page);
      const check = (ok: unknown, what: string) => {
        if (!ok) throw new Error(`${what}\n${seen.join("\n")}`);
        console.log(`ok ${what}`);
      };
      try {
        await chooseModel(h, model.base);
        await run("org.statewalker.build/new-project", {
          uri: "resource://notes",
          name: "errands",
          template: "org.statewalker.build-modules/app",
        });
        const { text } = await run("system.files/read", { uri: API });
        const broken = String(text).replace('"tasks", { text }', '"tasks", { name: text }');
        if (broken === text) throw new Error("the error was not put in");
        await run("system.files/write", { uri: API, text: broken });
        await run("org.statewalker.build/build", { project: "errands" });
        // the preview waits for its icon: using the page brings it to the front
        const site = page.locator('[data-panel^="preview-"]').frameLocator("iframe:visible");

        const { id } = await run("org.statewalker.chat/new", {});
        await run("org.statewalker.chat/open", { id });
        const box = page.getByRole("textbox", { name: /Ask/ }).last();
        const send = async (text: string) => {
          await box.fill(text);
          await box.press("Enter");
        };
        await send("Does the form work? Try it, and correct what is wrong");
        // each command that writes is asked for once in this conversation, the steps in words
        const allow = page.getByRole("button", { name: "Allow in this conversation" });
        await allow.waitFor({ timeout: 30_000 });
        const asks = await page.getByRole("dialog").innerText();
        check(
          asks.includes('1. Type "Buy tea" in "A new task"'),
          "the steps are asked for in words",
        );
        await shoot("use-1-asked");
        await allow.click();
        await page.getByText("The assistant uses this page").waitFor();
        const inside = await box.evaluate((e) => e === document.activeElement);
        check(inside, "the preview is in front, and the keys stay in the chat");
        await shoot("use-2-step");
        await allow.waitFor({ timeout: 30_000 });
        check(
          (await site.locator("[role=alert]").innerText()).length > 0,
          "the page showed the error that was put in",
        );
        await shoot("use-3-error");
        // the write, then the check that builds
        await allow.click();
        await allow.waitFor({ state: "detached" });
        await allow.click({ timeout: 30_000 });
        await page.getByText("The form works now").waitFor({ timeout: 40_000 });
        await site.getByText("Nothing to do yet").waitFor();
        await shoot("use-4-corrected");
        const fixed = (await run("system.files/read", { uri: API })).text;
        check(fixed === text, "it corrected the source and tried again");
        await page.getByRole("button", { name: "Undo", exact: true }).waitFor();

        await send("Go on for ever");
        const stop = page
          .locator('[data-panel^="preview-"]')
          .getByRole("button", { name: "Stop", exact: true });
        await stop.click({ timeout: 30_000 });
        await page.getByText("You stopped me").waitFor({ timeout: 30_000 });
        await page.getByText("it no longer uses this page").waitFor();
        await shoot("use-5-stopped");
        check(true, "the person stopped it");
        console.log(seen.map((x) => `did ${x.slice(0, 160)}`).join("\n"));
      } catch (e) {
        await shoot("use-error");
        console.log(seen.map((x) => `did ${x.slice(0, 400)}`).join("\n"));
        throw e;
      }
    });
  } finally {
    model.close();
  }
}
