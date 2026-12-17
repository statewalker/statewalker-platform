// The fragment's server half as its views and commands reach it (statewalker-root#792): the
// instance first learns which library set its app runtime runs (the fragment's setting `library`,
// which an application sets: "apps" by default, "examples" in the examples application), once per
// workspace, then serves every call with that set's processes.

import type { Workspace } from "@statewalker/core.kernel";
import type { Link } from "./server.js";

const told = new WeakMap<Workspace, Promise<unknown>>();

/** The server, once the instance knows the workspace's library set. */
export async function serverOf(f: Link, workspace: Workspace): Promise<Link["server"]> {
  let telling = told.get(workspace);
  if (!telling) {
    telling = f
      .setting(workspace, "library")
      .then((library) => f.server.useLibrary(String(library ?? "apps")));
    telling.catch(() => told.delete(workspace));
    told.set(workspace, telling);
  }
  await telling;
  // not the RPC link itself: an `await` would take its `then` for a server method
  return new Proxy({} as Link["server"], {
    get: (_, method) => (method === "then" ? undefined : Reflect.get(f.server, method)),
  });
}
