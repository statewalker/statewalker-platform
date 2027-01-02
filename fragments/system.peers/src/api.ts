// The peers fragment's public contract (statewalker/statewalker-root#834), in the fragment
// declaration API (ADR fragment-declaration-api): which peers of an HTTPeers mesh may reach this
// runtime. The list (peer ids, or `*` for any member of the mesh) is kept in the fragment's server
// part and changed only by its admin commands; the fragment provides the runtime's `Peers`
// adapter from it, and the runtime answers a peer it does not admit with 404. Only the HTTP
// routes under the runtime's prefix cross, at `/peers/<peerId>/runtimes/<user>/<name>/…` on the
// calling peer; the WebSockets never do.

import { declare, s } from "@statewalker/core.sdk/schema";

export const ID = "system.peers";
const { adapter, command } = declare(ID);

/** In the list: every member of the mesh. */
export const ANY_PEER = "*";
/** The longest peer id, in characters (a libp2p peer id is about 52). */
export const MAX_PEER = 200;

const Peer = s.string({
  // a peer id, or `*`; spaces around it are trimmed
  pattern: /^\s*\S+\s*$/,
  maxLength: MAX_PEER,
  description: `A peer id of the mesh, or "${ANY_PEER}" for every member`,
});
const List = s.array(s.string(), {
  description: `The peers that may reach this runtime ("${ANY_PEER}": every member)`,
});

/** Lets peer `peer` (or `*`) reach this runtime; the list after. */
export const Expose = command("expose", {
  title: "Expose to a peer",
  categories: ["Sharing"],
  tags: ["peers.share"],
  access: "admin",
  input: { peer: Peer },
  output: List,
});
/** Takes peer `peer` (or `*`) off the list; the list after. */
export const Unexpose = command("unexpose", {
  title: "Stop exposing to a peer",
  categories: ["Sharing"],
  tags: ["peers.share"],
  access: "admin",
  input: {
    peer: Peer,
    confirm: s.optional(s.boolean({ description: "false: without asking the person" })),
  },
  output: List,
});
/** The peers that may reach this runtime. */
export const ListPeers = command("list", {
  title: "Peers",
  categories: ["Sharing"],
  tags: ["peers.read"],
  access: "read",
  input: {},
  output: List,
});

/** The list, as the fragment's commands reach it: the only part of its runtime half that knows
 * the server part (src/server.ts, checked by `ServerOf<PeerListApi>`). It acts as its caller. */
export interface PeerListApi {
  list(): Promise<string[]>;
  /** Adds `peer`; the list after. */
  expose(peer: string): Promise<string[]>;
  /** Takes `peer` off; the list after. */
  unexpose(peer: string): Promise<string[]>;
}
export const PeerList = adapter<PeerListApi>("peer-list");
