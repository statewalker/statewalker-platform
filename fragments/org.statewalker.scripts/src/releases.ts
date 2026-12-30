// The scripts of a release (statewalker/statewalker-root#1164): what the fragment that deploys
// projects takes of one, puts in another, and erases with it.

import { type Ctx, Vault, type Workspace } from "@statewalker/core.sdk";
import type { ReleasesApi } from "./api.js";
import { nowOf } from "./following.js";
import { secretKey } from "./platform.js";
import { Building } from "./scripts.js";

export const releases = (workspace: Workspace): ReleasesApi => {
  const building = () => workspace.requireFor(Building, undefined);
  return {
    take: (uri) => building().take(uri),
    put: async (uri, bundle, by) =>
      building().install(uri, bundle, await nowOf(workspace, uri), by),
    kept: (uri) => building().kept(uri),
    erase: async (uri, options = {}) => {
      const at: Pick<Ctx, "workspace"> = { workspace };
      for (const name of await building().secrets(uri))
        await workspace.require(Vault).remove(await secretKey(at, uri, name), options);
      await building().erase(uri);
    },
  };
};
