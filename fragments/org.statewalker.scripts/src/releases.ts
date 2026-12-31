// The scripts of a release (statewalker/statewalker-root#1164): what the fragment that deploys
// projects takes of one, puts in another, and erases with it.

import { type Ctx, Projects, Vault, type Workspace } from "@statewalker/core.sdk";
import type { ReleasesApi } from "./api.js";
import { hasScripts } from "./commands.js";
import { nowOf, visited } from "./following.js";
import { secretKey } from "./platform.js";
import { Building } from "./scripts.js";
import { standalone } from "./standalone/index.js";

const manifestNow = async (workspace: Workspace, uri: string) =>
  (await workspace.requireFor(Projects, undefined).of(uri))?.manifest;

export const releases = (workspace: Workspace): ReleasesApi => {
  const building = () => workspace.requireFor(Building, undefined);
  return {
    // one that had scripts and is no project of scripts now has none
    take: async (uri) => {
      const project = await workspace.requireFor(Projects, undefined).of(uri);
      return project && hasScripts(project) ? building().take(uri) : undefined;
    },
    put: async (uri, bundle, by) =>
      building().install(uri, bundle, await nowOf(workspace, uri), by),
    standalone: async (uri, options) =>
      standalone(
        building(),
        uri,
        await manifestNow(workspace, uri),
        await nowOf(workspace, uri),
        options,
      ),
    answer: (uri, request) => visited(workspace, uri, request),
    kept: (uri) => building().kept(uri),
    erase: async (uri, options = {}) => {
      const at: Pick<Ctx, "workspace"> = { workspace };
      for (const name of await building().secrets(uri))
        await workspace.require(Vault).remove(await secretKey(at, uri, name), options);
      await building().erase(uri);
    },
  };
};
