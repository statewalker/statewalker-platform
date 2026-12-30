// The fragment on its own test application, with the assistant (whose policy and turns its tools
// are for) and the search (which finds commands). Its server part may reach this machine: the
// outside servers of the tests are here.

import { servePageFiles } from "@statewalker/core.host/page";
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import { commandsOf, withServer } from "@statewalker/core.sdk";
import { createVault, vaultAgent } from "@statewalker/core.shell.browser/vault";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import * as api from "../src/api.js";
import runtimeHalf from "../src/index.js";
import { mcpServersServer } from "../src/server.js";

const search = await fragmentPackage(new URL("../../org.statewalker.search/", import.meta.url));
const build = await fragmentPackage(new URL("../../org.statewalker.build/", import.meta.url));
const jobs = await fragmentPackage(new URL("../../system.jobs/", import.meta.url));
const files = await fragmentPackage(new URL("../../system.files/", import.meta.url));

export async function serversApp({ inside = true }: { inside?: boolean } = {}) {
  const servers = withServer(
    runtimeHalf,
    mcpServersServer(inside ? { internalHosts: ["127.0.0.1"] } : {}),
    { version: "0.0.0" },
  );
  const app = await testApplication([l10n, workbench, files, jobs, build, search, servers], {
    owner: "alice",
  });
  await app.call("share", "bob", "write");
  await app.call("share", "carol", "read");
  return { app, m: commandsOf(app, api) };
}

/** Alice's vault, open on a page of hers. */
export async function openVault(app: Awaited<ReturnType<typeof serversApp>>["app"]) {
  const { header } = await createVault("correct horse");
  await app.host.api("profile", "alice", "vaultCreate", header);
  const page = () =>
    servePageFiles(
      app.host.connect(app.runtime, "storage") as never,
      async () => {
        throw new Error("no storages here");
      },
      vaultAgent(async () => "correct horse"),
    );
  page();
  return page;
}
