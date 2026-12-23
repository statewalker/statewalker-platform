// The spike's host (statewalker/statewalker-root#1066): the workbench on `workbench.localhost`, the app
// runtime in this process, and beside it the homeserver the Matrix fragment declares, from
// cellb.dev's apps/matrix (MATRIX_APP), built with `cellb build`. managed.ts drives it.

import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { localHost } from "@statewalker/core.host.node";
import { nodeApplications } from "@statewalker/core.host.node/applications";
import { servePage } from "@statewalker/devkit.app.node/hosts";
import { ID } from "@statewalker/fragment.matrix/api";
import { app } from "./build.ts";
import { catalog } from "./catalog.ts";

export const folder = resolve(
  process.env.MATRIX_APP ??
    new URL("../../../../../cellb.dev/apps/matrix", import.meta.url).pathname,
);

/** The whole host over `data`: closed and started again over it, everything is still there. */
export async function startHost(data: string, port: number, applicationsPort: number) {
  if (!existsSync(`${folder}/dist/cellb/wrangler.json`))
    throw new Error(`No built apps/matrix at ${folder}: run cellb build there, or set MATRIX_APP`);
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
