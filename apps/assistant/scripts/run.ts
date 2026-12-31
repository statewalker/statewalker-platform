// The assistant application on its hosts (@statewalker/devkit.app.node/hosts):
//   `node scripts/run.ts browser`  its page on the browser host opens on its layout's views: the
//            chat, with the todos and the tally aside, right of it (statewalker-platform#340), its
//            tabs named by the views' titles; at phone width the chat is in front (#342)
//   `node scripts/run.ts serve [node|cellb|browser] [port]`  its page for a person
//   `node scripts/run.ts screenshots`  its views on the browser host, at deviceScaleFactor 2, into
//            tests/screenshots/ (statewalker-platform#338)

import { pageScreenshots, runOnHost, serve } from "@statewalker/devkit.app.node/hosts";
import { app } from "./build.ts";

// biome-ignore lint/suspicious/noExplicitAny: the page's window
type Json = any;

const [command = "serve", kind = "node", port = "8080"] = process.argv.slice(2);
if (command === "serve") await serve(app, kind, Number(port));
else if (command === "browser") {
  await runOnHost(app, "browser", async ({ page: host }) => {
    if (!host) throw new Error("no page");
    console.log("\nThe assistant's page opens on the views of its layout (#340)");
    await host.open("runtime=alice/assistant");
    // the exact title: a tab named by the surface's id ("tally") would not match
    const tab = (title: string) =>
      host.page
        .locator(".dv-tab")
        .filter({ hasText: new RegExp(`^${title}$`) })
        .first();
    const page = host.page;
    const start = page.locator('[data-chat-start="new"]');
    await start.waitFor();
    // the todos and the tally wait at the end, a name each in the column
    for (const title of ["Todos", "Tally"]) {
      await host.page.getByRole("button", { name: title, exact: true }).click();
      await tab(title).waitFor();
    }
    const x = async (title: string) => (await tab(title).boundingBox())?.x ?? 0;
    const chat = (await start.boundingBox())?.x ?? 0;
    if (!((await x("Tally")) > chat))
      throw new Error("the todos and the tally are not aside, right of the chat");
    console.log(
      "   a new chat in the middle, the todos and the tally aside from the column, each by its name",
    );
    // at phone width, one view at a time: the layout's first, the chat, in front
    await host.page.setViewportSize({ width: 390, height: 800 });
    const front = host.page.locator("nav[aria-label='Views'] button[aria-current]");
    await front.waitFor();
    const shown = (await front.textContent())?.trim();
    if (shown !== "New chat") throw new Error(`at phone width ${shown} is in front, not the chat`);
    console.log("   at phone width, the chat in front");
  });
  console.log("\nOK: every step passed");
} else if (command === "screenshots")
  await pageScreenshots(app, [
    // its layout: the column of names and a new chat
    { name: "1-start" },
    // in use: two todos beside the chat, the tally at 2
    {
      name: "2-in-use",
      act: async (page) => {
        const run = (id: string, args: object = {}) =>
          page.evaluate(
            ([id, args]) => (window as Json).pm.call("runtime", "alice/assistant", "run", id, args),
            [id, args] as const,
          );
        await run("org.statewalker.todos/add", { text: "Buy milk" });
        await run("org.statewalker.todos/add", { text: "Write the report" });
        await run("org.statewalker.tally/increment");
        await run("org.statewalker.tally/increment");
        await page.getByRole("button", { name: "Todos", exact: true }).click();
      },
    },
    // at phone width: one view at a time
    { name: "3-phone", viewport: { width: 390, height: 800 } },
  ]);
else throw new Error(`Unknown command "${command}": browser, serve or screenshots`);
