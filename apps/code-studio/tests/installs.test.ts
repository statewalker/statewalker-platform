// A fragment written, built and run in the code studio (statewalker/statewalker-root#1102, #966),
// with no tool outside it: the sources of org.statewalker.hello are a project; the fragment builder
// commits what it makes of them to a git repository of its own; the workspace's owner agrees, once,
// to run its builds here, and its command answers; an edit builds again, and the new build answers
// in its place, the data kept, with nobody asked. On workerd and CellB, under the runtime's
// supervisor.

import { Subscriber } from "@statewalker/core.host/testing";
import { runOnHost } from "@statewalker/devkit.app.node/hosts";
import { RunHere } from "@statewalker/fragment.build-fragment/api";
import { ListFragments, ShowFragments } from "@statewalker/system.fragments/api";
import { expect, test } from "vitest";
import { codeStudioApp } from "../application.ts";
import { helloProject } from "./hello-project.ts";
import { installsApp, prepareInstalls } from "./installs-app.ts";

const RT = "alice/studio";
const ID = "org.statewalker.hello";

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
type Json = any;

test.each(["workerd", "cellb"] as const)(
  "on %s, hello runs as it is built in the code studio, and an edit replaces what runs",
  { timeout: 240_000 },
  async (host) => {
    await prepareInstalls();
    await runOnHost(installsApp, host, async (run) => {
      const api = (method: string, ...args: unknown[]) =>
        run.api("runtime", RT, method, ...args) as Promise<Json>;
      const call = (command: { id: string }, args: object = {}) => api("run", command.id, args);
      const greet = () => api("run", `${ID}/greet`, { name: "Ada" });
      const here = async () =>
        (await call(ListFragments)).fragments.find((f: Json) => f.id === ID) as Json;

      await api("create", { id: RT, owner: "alice", application: codeStudioApp.id });
      const hello = await helloProject(call);
      await hello.build();

      // asked for from the project, agreed to in the Fragments view
      await call(RunHere, { project: "hello" });
      const tab = new Subscriber("alice", await run.connect(RT));
      const { surfaceId } = await call(ShowFragments);
      const model = () => tab.model(surfaceId) as Json;
      await tab.until(() => model()?.proposed?.length);
      await tab.act(surfaceId, "accept", model().proposed[0].may[0]);
      await tab.until(() => model().plan.length || model().status);
      expect(model().status).toBe("");
      expect(model().plan[0].development).toMatch(/each new build replaces it without asking/);
      await tab.act(surfaceId, "install");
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
    });
  },
);
