// The tests of a platform fragment as its repository has them, run in the code studio where there is no
// Node (statewalker/statewalker-platform#829): those of org.statewalker.hello, on a test application
// of their own inside the Worker each file gets.

import { readdirSync, readFileSync } from "node:fs";
import { runOnHost } from "@statewalker/devkit.app.node/hosts";
import { expect, test } from "vitest";
import { codeStudioApp } from "../application.ts";
import { app } from "../scripts/build.ts";

const HELLO = new URL("../../../fragments/org.statewalker.hello/", import.meta.url).pathname;
const RT = "alice/studio";

/** The fragment's files, by path: its package, sources and tests. */
const files = (): Record<string, string> =>
  Object.fromEntries(
    [
      "package.json",
      "tsconfig.json",
      ...["src", "tests"].flatMap((folder) =>
        readdirSync(`${HELLO}${folder}`, { recursive: true, withFileTypes: true })
          .filter((entry) => entry.isFile())
          .map((entry) => `${entry.parentPath}/${entry.name}`.slice(HELLO.length)),
      ),
    ].map((path) => [path, readFileSync(`${HELLO}${path}`, "utf8")]),
  );

test.each(["workerd", "cellb", "browser"] as const)(
  "on %s, a fragment's own tests run",
  { timeout: 180_000 },
  async (host) => {
    await runOnHost(app, host, async (run) => {
      const api = (method: string, ...args: unknown[]) => run.api("runtime", RT, method, ...args);
      await api("create", { id: RT, owner: "alice", application: codeStudioApp.id });
      const write = (path: string, text: string) =>
        api("run", "system.files/write", { uri: `resource://notes/hello/${path}`, text });
      await write(".project/manifest.json", JSON.stringify({ name: "hello" }));
      for (const [path, text] of Object.entries(files())) await write(path, text);

      const { files: ran } = (await api("run", "org.statewalker.build-tests/run", {
        project: "hello",
      })) as { files: { path: string; state: string; tests: { state: string }[] }[] };
      const failed = ran.flatMap((f) =>
        f.tests.filter((t) => t.state === "fail").map((t) => ({ path: f.path, ...t })),
      );
      expect(failed).toEqual([]);
      expect(ran.map((f) => f.state)).toEqual(Array(8).fill("pass"));
    });
  },
);
