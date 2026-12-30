// Whether scripts run on this host (statewalker/statewalker-root#1143, point 21). workerd,
// Cloudflare and a browser tab give a loaded Worker an isolate that reaches nothing of the server.
// CellB on Node or Bun does not: a script there reads the server's files and its environment, the
// keys it signs sessions with among them. So on such a server scripts are off until its operator, who
// alone sets its environment, turns them on.

import type { WorkerLoader } from "@statewalker/core.sdk";
import type { ScriptsHost } from "./api.js";

/** Set to `on` in the environment of a server on Node or Bun, scripts run there. */
export const OPERATOR_SWITCH = "STATEWALKER_SCRIPTS";

interface Realm {
  process?: { env?: Record<string, string | undefined> };
  WorkerGlobalScope?: unknown;
}

/** `loader`: the host's, if it has one. A realm that is no Worker's by its own word is a server's
 * process: CellB on Node or Bun, or a host not known yet. */
export function scriptsHost(
  loader: WorkerLoader | undefined,
  realm: Realm = globalThis as Realm,
): ScriptsHost {
  if (!loader) return "none";
  if (realm.WorkerGlobalScope) return "on";
  return realm.process?.env?.[OPERATOR_SWITCH] === "on" ? "on" : "off";
}
