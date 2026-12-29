// The files application on its hosts (@statewalker/devkit.app.node/hosts):
//   `node scripts/run.ts node|workerd|cloudflare|cellb|bun|browser`  its part of the cross-host
//            scenario (scripts/scenario.ts: an S3 bucket mounted, when S3_TEST_ENDPOINT or a
//            local RustFS answers); in the browser, first that its page opens on the view of its
//            layout, the explorer (statewalker-platform#340), then its page driven by clicks
//            (scripts/page.ts)
//   `node scripts/run.ts serve [node|cellb|browser] [port]`  its page for a person (the old
//            apps/files' data carried over at its origin: `serve browser 4173`)
//   `node scripts/run.ts screenshots`  its views on the browser host, at deviceScaleFactor 2, into
//            tests/screenshots/ (statewalker-platform#338)

import {
  HOSTS,
  type Host,
  pageScreenshots,
  runOnHost,
  serve,
} from "@statewalker/devkit.app.node/hosts";
import { app } from "./build.ts";
import { changedSite, versionBeside } from "./git.ts";
import { filesScenario } from "./scenario.ts";

// biome-ignore lint/suspicious/noExplicitAny: the page's window
type Json = any;

/** A real PNG, 4 × 2 red pixels. */
const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAIAAADwyuo0AAAAEElEQVR4nGP4z8AARwzIHABvqgf5gNwAKAAAAABJRU5ErkJggg==";

const [command = "serve", kind = "node", port = "8080"] = process.argv.slice(2);
if ((HOSTS as readonly string[]).includes(command)) {
  await runOnHost(app, command as Host, async (run) => {
    if (run.page) {
      console.log("\nThe files application's page opens on the view of its layout (#340)");
      await run.page.open("runtime=layout/files");
      await run.page.page.locator(".dv-tab", { hasText: "Explorer" }).first().waitFor();
      await run.page.page.getByRole("treeitem", { name: "welcome.md" }).first().waitFor();
      console.log("   the explorer, the new runtime's first files in it");
    }
    await filesScenario(run);
    if (run.page) {
      const { filesPageChecks } = await import("./page.ts");
      await filesPageChecks(run.connect, run.page);
    }
  });
  console.log("\nOK: every step passed");
} else if (command === "serve") await serve(app, kind, Number(port));
else if (command === "screenshots") {
  const call = (page: Json, id: string, args: object = {}) =>
    page.evaluate(
      ([id, args]: [string, object]) =>
        (window as Json).pm.call("runtime", "alice/files", "run", id, args),
      [id, args],
    );
  /** The explorer, then the page in Arabic, the right-to-left fixture (statewalker-root#911). */
  const arabic = async (page: Json) => {
    await tree(page);
    await call(page, "system.workbench/set-setting", {
      key: "system.l10n/locale",
      value: "ar",
      scope: "user",
    });
    await page.locator('html[lang="ar"][dir="rtl"]').waitFor({ state: "attached" });
    await page.getByRole("menubar", { name: "شريط القوائم" }).waitFor();
  };
  const tree = (page: Json) => page.getByRole("treeitem", { name: "welcome.md" }).first().waitFor();
  await pageScreenshots(app, [
    // its layout: the explorer, the new runtime's first files
    { name: "1-start", act: tree },
    // in use: a note in the Markdown editor, its properties beside
    {
      name: "2-in-use",
      act: async (page) => {
        await tree(page);
        await call(page, "system.files/open", { uri: "resource://notes/welcome.md" });
        await call(page, "system.explorer/properties", { uri: "resource://notes/welcome.md" });
        await page.getByText("URI: resource://notes/welcome.md").waitFor();
      },
    },
    // an image in its viewer
    {
      name: "3-image",
      act: async (page) => {
        await tree(page);
        await call(page, "system.files/write", { uri: "resource://notes/pic.png", base64: PNG });
        await call(page, "system.files/open", { uri: "resource://notes/pic.png" });
        await page.getByText("PNG image, 4 × 2").waitFor();
      },
    },
    // at phone width: one view at a time
    { name: "4-phone", viewport: { width: 390, height: 800 }, act: tree },
    // the rich-text editor (Portable Text) and its toolbar, the kit's Toolbar (#208)
    {
      name: "5-rich-text",
      act: async (page) => {
        await tree(page);
        await call(page, "system.workbench/set-setting", {
          key: "system.files/markdown-editor",
          value: "org.statewalker.portable-text/editor",
          scope: "workspace",
        });
        await call(page, "system.files/write", {
          uri: "resource://notes/rich.md",
          text: "# Rich text\n\nA paragraph with **bold** and a [link](welcome.md).\n\n- one\n- two\n",
        });
        await call(page, "system.files/open", { uri: "resource://notes/rich.md" });
        await page.getByRole("toolbar", { name: "Formatting" }).waitFor();
      },
    },
    // 2-in-use in Arabic, the right-to-left fixture: the page with dir="rtl" (statewalker-root#911)
    {
      name: "6-arabic-rtl",
      act: async (page) => {
        await tree(page);
        await call(page, "system.files/open", { uri: "resource://notes/welcome.md" });
        await call(page, "system.explorer/properties", { uri: "resource://notes/welcome.md" });
        await call(page, "system.workbench/set-setting", {
          key: "system.l10n/locale",
          value: "ar",
          scope: "user",
        });
        await page.locator('html[lang="ar"][dir="rtl"]').waitFor({ state: "attached" });
        await page.getByRole("menubar", { name: "شريط القوائم" }).waitFor();
      },
    },
    // a note typed in while another writer wrote it: the editor's conflict (statewalker-root#906)
    {
      name: "7-conflict",
      act: async (page) => {
        await tree(page);
        await call(page, "system.files/open", { uri: "resource://notes/welcome.md" });
        const editor = page.locator('[data-panel="editor:resource://notes/welcome.md"]');
        await editor.locator(".cm-content").first().fill("# Mine\n\nTyped in this tab.\n");
        await page.waitForTimeout(250); // sent, not yet saved (autosave waits 500 ms)
        await call(page, "system.files/write", {
          uri: "resource://notes/welcome.md",
          text: "# Theirs\n\nWritten by an agent.\n",
        });
        await editor.getByRole("button", { name: "Take theirs" }).waitFor();
      },
    },
    // two folders kept the same (org.statewalker.folder-sync): the icon on both, and its box
    {
      name: "12-folder-sync",
      act: async (page) => {
        await tree(page);
        const docs = "resource://notes/docs";
        await call(page, "system.files/mount", {
          name: "backup",
          backend: "sqlite",
          root: "backup",
        });
        await call(page, "system.files/write", { uri: `${docs}/plan.md`, text: "# Plan\n" });
        await call(page, "org.statewalker.folder-sync/pair", {
          a: docs,
          b: "resource://backup/docs",
          create: true,
        });
        await page.waitForFunction(async () => {
          const { pairs } = await (window as Json).pm.call(
            "runtime",
            "alice/files",
            "run",
            "org.statewalker.folder-sync/list",
            {},
          );
          return pairs[0].state === "synced";
        });
        await call(page, "system.explorer/reveal", { uri: "resource://backup/docs/plan.md" });
        await page.locator("[data-mark]").first().click();
        await page.getByRole("dialog").waitFor();
      },
    },
    // a folder under git (org.statewalker.git): its state in the explorer, the panel, the editor
    {
      name: "13-git",
      act: async (page) => {
        await tree(page);
        const site = await changedSite((id, args) => call(page, id, args));
        await call(page, "system.files/open", { uri: `${site}/src/main.ts` });
        await call(page, "org.statewalker.git/show", { project: site, panel: true });
        await page.locator(".cm-change").first().waitFor();
        await page.locator('[data-sign="M"]').first().waitFor();
      },
    },
    // a version of a folder under git open beside it (statewalker-platform#831)
    {
      name: "14-git-version",
      act: async (page) => {
        await tree(page);
        const { doc, version } = await versionBeside((id, args) => call(page, id, args));
        await call(page, "system.files/open", { uri: `${version}/guide.md` });
        await call(page, "system.explorer/reveal", { uri: `${version}/guide.md` });
        await call(page, "org.statewalker.git/show", { project: doc, panel: true });
        await page.getByRole("button", { name: /First draft/ }).click();
        await page.getByRole("button", { name: /^Close doc-/ }).waitFor();
      },
    },
    // right-to-left (statewalker-root#914): the explorer's context menu, the File menu, a dialog
    // and the settings in Arabic, all in logical CSS
    {
      name: "8-rtl-menus",
      act: async (page) => {
        await arabic(page);
        await page.getByRole("treeitem", { name: "welcome.md" }).first().click({ button: "right" });
        await page.getByRole("menu").first().waitFor();
      },
    },
    {
      name: "9-rtl-file-menu",
      act: async (page) => {
        await arabic(page);
        await page
          .getByRole("menubar", { name: "شريط القوائم" })
          .getByRole("menuitem", { name: "ملف" })
          .click();
        await page.getByRole("menuitem", { name: "جديد" }).click();
        await page.getByRole("menuitem", { name: "New File…" }).waitFor();
      },
    },
    {
      name: "10-rtl-dialog",
      act: async (page) => {
        await arabic(page);
        await page
          .getByRole("menubar", { name: "شريط القوائم" })
          .getByRole("menuitem", { name: "ملف" })
          .click();
        await page.getByRole("menuitem", { name: "جديد" }).click();
        await page.getByRole("menuitem", { name: "New File…" }).click();
        await page.getByRole("dialog").waitFor();
      },
    },
    {
      name: "11-rtl-settings",
      act: async (page) => {
        await arabic(page);
        await page
          .getByRole("menubar", { name: "شريط القوائم" })
          .getByRole("menuitem", { name: "ملف" })
          .click();
        await page.getByRole("menuitem", { name: "الإعدادات" }).click();
        await page.getByRole("dialog", { name: "الإعدادات" }).waitFor();
      },
    },
  ]);
} else throw new Error(`Unknown command "${command}": ${HOSTS.join(", ")}, serve or screenshots`);
