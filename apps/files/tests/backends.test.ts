// The storage backends the app enables on the in-process host (scripts/run.ts node and serve
// node through devkit's hosts, test/scenario.test.ts): the host's own and the app's (src/hosts/backends.ts: S3, Azure, Google Drive). The
// gate of statewalker/statewalker-platform#284 found the in-process host without S3 once the host
// package stopped importing it.
// the runtime, which every host loads, brings `sqlite`
import "@statewalker/core.host";
import "@statewalker/core.host.node/backends";
import "../src/hosts/backends.ts";
import { readFileSync } from "node:fs";
import { filesBackends } from "@statewalker/core.sdk/files";
import { expect, test } from "vitest";

test("the in-process host has the node backend and the app's s3, azure-blob and google-drive", () => {
  expect(filesBackends()).toEqual(
    expect.arrayContaining(["sqlite", "node", "s3", "azure-blob", "google-drive"]),
  );
});

test("the runner gives the hosts the app's backends; the scenario test imports them", () => {
  // @statewalker/devkit.app.node/hosts imports the host's own and then `backends` on every
  // in-process path (node, serve node)
  const build = readFileSync(new URL("../scripts/build.ts", import.meta.url), "utf8");
  expect(build).toContain('backends: () => import("../src/hosts/backends.ts")');
  const scenario = readFileSync(new URL("./scenario.test.ts", import.meta.url), "utf8");
  expect(scenario).toContain('import "../src/hosts/backends.ts";');
});
