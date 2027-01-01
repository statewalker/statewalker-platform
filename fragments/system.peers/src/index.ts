// The peers fragment (statewalker/statewalker-root#834), in the fragment declaration API (ADR
// fragment-declaration-api): a runtime with it installed is reachable by the peers its list
// admits (`*`: every member of the mesh), over HTTPeers, at `/peers/<peerId>/runtimes/<user>/
// <name>/…`; one without it by none. It provides the runtime's `Peers` adapter; the host's
// transport is `./host` (@statewalker/system.peers/mesh).
// The list is kept in the fragment's server part (src/server.ts, the `./server` entry, which this
// half never imports as a value: the host pairs them), written only by its admin commands: never
// a setting, which an editor could change, a profile could supply, or an export carry over.
// A peer's request still needs a token the runtime's authorizer accepts: the owner's grant,
// narrowed to that peer (`check if peer("…")`).

import {
  adapter,
  command,
  defineFragment,
  forward,
  Peers,
  type PeersApi,
  via,
} from "@statewalker/core.sdk";
import { confirmed, offerUndo } from "@statewalker/system.workbench/undo";
import { ANY_PEER, Expose, ID, ListPeers, PeerList, Unexpose } from "./api.js";
import type { server } from "./server.js";

/** The input's schema refuses a peer id with whitespace inside; spaces around it go. */
const trimmed = ({ peer }: { peer: string }): [string] => [peer.trim()];

export default defineFragment({
  id: ID,
  title: "Peers",
  contributes: [
    // the runtime's admission of a peer, before any caller: the runtime's own check
    adapter<PeersApi, typeof server>(Peers, (f) => ({
      admits: async (peer: string) => {
        const list = await f.asRuntime().server.list();
        return list.includes(ANY_PEER) || list.includes(peer);
      },
    })),
    // the list, as the caller (an admin, for the commands that change it)
    adapter(PeerList, forward("list", "expose", "unexpose")),
    command(Expose, via(PeerList, "expose"), { args: trimmed }),
    command(Unexpose, async (ctx, { confirm = true, ...given }) => {
      const [peer] = trimmed(given);
      const list = ctx.get(PeerList);
      const had = (await list.list()).includes(peer);
      if (
        had &&
        confirm &&
        !(await confirmed(ctx, {
          title:
            peer === ANY_PEER
              ? await ctx.t("unexpose.title.any", "Close this workspace to other computers?")
              : await ctx.t("unexpose.title", "Close this workspace to {peer}?", { peer }),
          undo: true,
          yes: await ctx.t("unexpose.yes", "Close"),
        }))
      )
        return list.list();
      const left = await list.unexpose(peer);
      if (had)
        await offerUndo(
          ctx,
          peer === ANY_PEER
            ? await ctx.t("unexposed.any", "Other computers no longer reach this workspace")
            : await ctx.t("unexposed", "{peer} no longer reaches this workspace", { peer }),
          Expose,
          { peer },
        );
      return left;
    }),
    command(ListPeers, via(PeerList, "list")),
  ],
});
