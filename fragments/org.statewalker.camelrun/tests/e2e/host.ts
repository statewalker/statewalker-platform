// The spike's host (statewalker/statewalker-root#1065): the workbench on `workbench.localhost`, the app
// runtime in this process, and the external applications its fragments declare beside it.
// `node tests/e2e/host.ts [port]` serves it for a person. CamelRun is a checkout with its self-host
// bundle built (cellb.dev's examples/camelrun, `pnpm run checkout`; CAMELRUN_DIR names another).

import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { localHost } from "@statewalker/core.host.node";
import { nodeApplications } from "@statewalker/core.host.node/applications";
import { servePage } from "@statewalker/devkit.app.node/hosts";
import { ID } from "@statewalker/fragment.camelrun/api";
import { app } from "./build.ts";
import { catalog } from "./catalog.ts";

const folder = resolve(
  process.env.CAMELRUN_DIR ??
    new URL("../../../../../cellb.dev/examples/camelrun/.camelrun", import.meta.url).pathname,
);

/** The whole host over `data`: closed and started again over it, everything is still there. */
export async function startHost(data: string, port: number, applicationsPort: number) {
  if (!existsSync(`${folder}/v2/dist/self-host/index.js`))
    throw new Error(
      `No built CamelRun at ${folder}: build its self-host bundle, or set CAMELRUN_DIR`,
    );
  const workbench = `http://workbench.localhost:${port}`;
  const applications = await nodeApplications({
    catalog,
    data: `${data}/applications`,
    folders: { [ID]: folder },
    workbench,
    port: applicationsPort,
  });
  const host = localHost(catalog, { data: `${data}/platform`, bindings: { applications } });
  const server = await servePage(app, port, host.fetch, async (name, kind, token) => {
    const end = (await host.connectWith(token, name, kind)) as MessagePort;
    return { port: end, close: () => end.close() };
  });
  return {
    workbench,
    applications,
    async close() {
      // the runtime first: it ends the pages' WebSockets, which the server would wait for
      await host.close();
      server.closeAllConnections();
      server.close();
      await applications.close();
    },
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await app.buildWeb();
  const port = Number(process.argv[2] ?? 8080);
  const h = await startHost(`${app.root}data/serve`, port, port + 1);
  console.log(`${h.workbench}/`);
  process.once("SIGINT", () => h.close().then(() => process.exit(0)));
}
