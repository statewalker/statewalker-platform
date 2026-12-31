// The project a member works in follows the folder they click in the explorer, as it follows the
// file they open: the scripts, the preview or a build they ask for next are of that project.

import { Subscriber } from "@statewalker/core.host/testing";
import { testApplication } from "@statewalker/core.host.node/testing";
import { command, defineFragment, withServer } from "@statewalker/core.sdk";
import { declare, s } from "@statewalker/core.sdk/schema";
import filesRuntime from "@statewalker/system.files";
import { WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { Workbench } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import { ShowExplorer } from "../src/api.js";
import explorer from "../src/index.js";

const WorkedIn = declare("org.example.probe").command("worked-in", {
  title: "Worked in",
  output: s.object({ project: s.string() }),
});
const probe = defineFragment({
  id: "org.example.probe",
  contributes: [
    command(WorkedIn, async (ctx) => {
      const user = ctx.runtime.principal({ caller: ctx.caller as string }).user ?? "";
      return { project: ctx.workspace.require(Workbench).projectOf(user) ?? "" };
    }),
  ],
});

test("a folder clicked in a project makes it the one its member works in", async () => {
  const files = withServer(filesRuntime, filesServer);
  const app = await testApplication([l10n, workbench, files, explorer, probe], { owner: "alice" });
  for (const uri of ["one/.project/manifest.json", "two/.project/manifest.json", "two/src/a.ts"])
    await app.run(WriteFile, { uri: `resource://notes/${uri}`, text: "{}" });
  await app.run(WriteFile, { uri: "resource://notes/plain/b.md", text: "b" });
  const tab = new Subscriber("tab", await app.connect());
  await app.run(ShowExplorer, {});
  await tab.until(() => tab.model("explorer")?.rows);
  const click = (path: string) =>
    tab.act("explorer", "click", { uri: `resource://notes/${path}`, kind: "directory" });
  const at = async () => (await app.run(WorkedIn, {})).project;

  await click("two/src");
  await expect.poll(at).toBe("resource://notes/two");
  await click("plain"); // no project: they stay in the one they were in
  await click("one");
  await expect.poll(at).toBe("resource://notes/one");
}, 60_000);
