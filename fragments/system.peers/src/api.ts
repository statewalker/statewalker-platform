// The peers fragment's public contract (statewalker/statewalker-root#834): which peers of an
// HTTPeers mesh may reach this runtime. The list (peer ids, or `*` for any member of the mesh) is
// kept in the fragment's own instance and changed only by its admin commands; the fragment
// provides the runtime's `Peers` adapter from it, and the runtime answers a peer it does not admit with 404. Only the HTTP
// routes under the runtime's prefix cross, at `/peers/<peerId>/runtimes/<user>/<name>/…` on the
// calling peer; the WebSockets never do.

import { commandToken } from "@statewalker/core.kernel";

export const ID = "system.peers";
/** In the list: every member of the mesh. */
export const ANY_PEER = "*";

/** Lets peer `peer` (or `*`) reach this runtime; the list after. */
export const Expose = commandToken<{ peer: string }, string[]>(`${ID}/expose`, {
  access: "admin",
  input: {
    type: "object",
    properties: { peer: { type: "string" } },
    required: ["peer"],
  },
});
/** Takes peer `peer` (or `*`) off the list; the list after. */
export const Unexpose = commandToken<{ peer: string }, string[]>(`${ID}/unexpose`, {
  access: "admin",
  input: {
    type: "object",
    properties: { peer: { type: "string" } },
    required: ["peer"],
  },
});
/** The peers that may reach this runtime. */
export const ListPeers = commandToken<object, string[]>(`${ID}/list`, { access: "read" });
