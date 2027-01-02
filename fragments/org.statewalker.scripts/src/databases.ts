// The databases of a project for other fragments (statewalker/statewalker-root#1273): asked as a
// script's source is, with the key that is in the owner's vault and told to nobody.

import type { Workspace } from "@statewalker/core.sdk";
import { type ProjectDatabasesApi, Scripts } from "./api.js";
import { secretsOf } from "./platform.js";
import { askTransaction, notConnected, notOf } from "./sources.js";

export const projectDatabases = (workspace: Workspace): ProjectDatabasesApi => ({
  async of(uri, name) {
    const its = await workspace.requireFor(Scripts, undefined).of(uri);
    const to = (await its.sources())[name];
    if (!to) return { refused: notConnected(name).message };
    if (to.kind !== "database") return { refused: notOf(name, to.kind, "sql").message };
    return {
      dialect: to.protocol === "postgres" ? "postgres" : "sqlite",
      async transaction(statements) {
        let key: string | undefined;
        if (to.key) {
          const secrets = await secretsOf({ workspace }, uri, [name], true);
          if ("locked" in secrets) throw new Error(`The source "${name}": ${secrets.locked}`);
          key = secrets.values[name];
        }
        return askTransaction(name, to, key, statements);
      },
    };
  },
});
