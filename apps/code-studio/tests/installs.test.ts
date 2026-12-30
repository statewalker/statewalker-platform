// A fragment written, built and run in the code studio (statewalker/statewalker-root#1102, #966),
// with no tool outside it: the sources of org.statewalker.hello are a project; the fragment builder
// commits what it makes of them to a git repository of its own; the workspace's owner agrees, once,
// to run its builds here, and its command answers; an edit builds again, and the new build answers
// in its place, the data kept, with nobody asked. In a tab, a second fragment has a React view of its
// own, which the page does not run. On workerd, CellB, Cloudflare (`wrangler dev`) and CellB in a browser tab, under the runtime's supervisor.

import { Subscriber } from "@statewalker/core.host/testing";
import { runOnHost } from "@statewalker/devkit.app.node/hosts";
import { RunHere } from "@statewalker/fragment.build-fragment/api";
import { ListFragments, ShowFragments } from "@statewalker/system.fragments/api";
import { expect, test } from "vitest";
import { codeStudioApp } from "../application.ts";
import { app } from "../scripts/build.ts";
import { fragmentProject, helloProject } from "./hello-project.ts";

const RT = "alice/studio";
const ID = "org.statewalker.hello";
/** A fragment with a React view (packages/core.shell.browser's test of installed views). */
const SHOWN = new URL(
  "../../../packages/core.shell.browser/tests/installed/app/fragments/shown",
  import.meta.url,
).pathname;

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
type Json = any;

test.each(["workerd", "cellb", "cloudflare", "browser"] as const)(
  "on %s, hello runs as it is built in the code studio, and an edit replaces what runs",
  { timeout: 240_000 },
  async (host) => {
    await runOnHost(app, host, async (run) => {
      const api = (method: string, ...args: unknown[]) =>
        run.api("runtime", RT, method, ...args) as Promise<Json>;
      const call = (command: { id: string }, args: object = {}) => api("run", command.id, args);
      const greet = () => api("run", `${ID}/greet`, { name: "Ada" });
      const here = async () =>
        (await call(ListFragments)).fragments.find((f: Json) => f.id === ID) as Json;

      await api("create", { id: RT, owner: "alice", application: codeStudioApp.id });
      const hello = await helloProject(call);
      await hello.build();

      // asked for from the project, agreed to in the Fragments view; what the owner agreed to
      const agree = async (project: string) => {
        await call(RunHere, { project });
        const tab = new Subscriber("alice", await run.connect(RT));
        const { surfaceId } = await call(ShowFragments);
        const model = () => tab.model(surfaceId) as Json;
        await tab.until(() => model()?.proposed?.length);
        await tab.act(surfaceId, "accept", model().proposed[0].may[0]);
        await tab.until(() => model().plan.length || model().status);
        expect(model().status).toBe("");
        const [plan] = model().plan;
        await tab.act(surfaceId, "install");
        return plan;
      };
      const plan = await agree("hello");
      expect(plan.development).toMatch(/each new build replaces it without asking/);
      expect(plan.releases[0].page).toBe("");
      await expect.poll(here, { timeout: 30_000 }).toMatchObject({
        repository: hello.builds,
        development: true,
      });
      expect(await greet()).toEqual({ message: "Hello, Ada!", count: 1 });

      // both halves edited: the new build answers with them, over the count the first one kept
      await hello.edit("server.ts", 'state.get("count") + 1', 'state.get("count") + 10');
      await hello.edit("index.ts", '"greeting")}', '"greeting")} again');
      await hello.build();
      await expect
        .poll(async () => (await greet()).message, { timeout: 30_000 })
        .toBe("Hello again, Ada!");
      expect((await greet()).count).toBeGreaterThan(20);
      // the build before it is gone from the host too
      expect((await here()).previous).toBeUndefined();
      expect(await api("archives")).toHaveLength(1);

      // a React view of its own is code that would run in the page: the page says why it is not shown
      if (!run.page) return;
      const shown = await fragmentProject(call, "shown", SHOWN);
      await shown.build();
      expect((await agree("shown")).releases[0].page).toMatch(/run in your page as you/);
      const { page, open } = run.page;
      await expect
        .poll(async () => (await call(ListFragments)).fragments, { timeout: 30_000 })
        .toContainEqual(expect.objectContaining({ id: "org.example.shown", development: true }));
      await open(`runtime=${RT}`);
      await api("run", "org.example.shown/show", {});
      await page
        .getByText(
          "This application doesn't run the views of installed fragments (org.example.shown).",
        )
        .waitFor();
      expect(await page.getByRole("button", { name: "Clicked 0" }).count()).toBe(0);
    });
  },
);
