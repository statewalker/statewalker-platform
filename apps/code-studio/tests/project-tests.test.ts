// A project's tests (org.statewalker.build-tests) in the code studio's supervised Worker, on the hosts
// its browser scenario doesn't reach: each file runs in a Worker of its own, loaded from the
// fragment's own server part.

import { runOnHost } from "@statewalker/devkit.app.node/hosts";
import { expect, test } from "vitest";
import { codeStudioApp } from "../application.ts";
import { app } from "../scripts/build.ts";
import { FILES, PROJECT, RT, TESTS } from "../scripts/code-studio.ts";

test.each(["workerd", "cellb"] as const)(
  "on %s, a project's tests run and tell what failed",
  { timeout: 120_000 },
  async (host) => {
    await runOnHost(app, host, async (run) => {
      const api = (method: string, ...args: unknown[]) => run.api("runtime", RT, method, ...args);
      const tests = async () =>
        (await api("run", "org.statewalker.build-tests/run", { project: "web" })) as object;
      const write = (path: string, text = "") =>
        api("run", "system.files/write", { uri: `${PROJECT}/${path}`, text });

      await api("create", { id: RT, owner: "alice", application: codeStudioApp.id });
      for (const [path, text] of Object.entries({ ...FILES, ...TESTS })) await write(path, text);
      expect(await tests()).toMatchObject({ passed: 4, failed: 0 });

      await write("src/greet.ts", FILES["src/greet.ts"]?.replace("Hello", "Hey"));
      expect(await tests()).toMatchObject({ passed: 3, failed: 1 });
    });
  },
);
