// The peers fragment's public contract (statewalker/statewalker-root#834), in the fragment
// declaration API (ADR fragment-declaration-api): which peers of an HTTPeers mesh may reach this
// runtime. The list (peer ids, or `*` for any member of the mesh) is kept in the fragment's own
// instance and changed only by its admin commands; the fragment provides the runtime's `Peers`
// adapter from it, and the runtime answers a peer it does not admit with 404. Only the HTTP
// routes under the runtime's prefix cross, at `/peers/<peerId>/runtimes/<user>/<name>/…` on the
// calling peer; the WebSockets never do.

import { adapterToken, commandToken } from "@statewalker/core.kernel";
import { toStandardJsonSchema as json } from "@valibot/to-json-schema";
import * as v from "valibot";

export const ID = "system.peers";
/** In the list: every member of the mesh. */
export const ANY_PEER = "*";
/** The longest peer id, in characters (a libp2p peer id is about 52). */
export const MAX_PEER = 200;

const Peer = v.pipe(
  v.string(),
  // a peer id, or `*`; spaces around it are trimmed
  v.regex(/^\s*\S+\s*$/),
  v.maxLength(MAX_PEER),
  v.description(`A peer id of the mesh, or "${ANY_PEER}" for every member`),
);
const List = v.pipe(
  v.array(v.string()),
  v.description(`The peers that may reach this runtime ("${ANY_PEER}": every member)`),
);

/** Lets peer `peer` (or `*`) reach this runtime; the list after. */
export const Expose = commandToken(`${ID}/expose`, {
  title: "Expose to a peer",
  access: "admin",
  input: json(v.strictObject({ peer: Peer })),
  output: json(List),
});
/** Takes peer `peer` (or `*`) off the list; the list after. */
export const Unexpose = commandToken(`${ID}/unexpose`, {
  title: "Stop exposing to a peer",
  access: "admin",
  input: json(v.strictObject({ peer: Peer })),
  output: json(List),
});
/** The peers that may reach this runtime. */
export const ListPeers = commandToken(`${ID}/list`, {
  title: "Peers",
  access: "read",
  input: json(v.strictObject({})),
  output: json(List),
});

/** The list, as the fragment's commands reach it: the only part of its runtime half that knows
 * the server part. It acts as its caller. */
export interface PeerListApi {
  list(): Promise<string[]>;
  /** Adds `peer`; the list after. */
  expose(peer: string): Promise<string[]>;
  /** Takes `peer` off; the list after. */
  unexpose(peer: string): Promise<string[]>;
}
export const PeerList = adapterToken<PeerListApi>(`${ID}/peer-list`);
