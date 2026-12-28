// The sharer's side (statewalker/statewalker-root#861): a share's repository served to its peer
// as git's smart HTTP, one exchange per serve command. org.statewalker.git answers (`GitServer`).
//
// Who: the caller must hold the very grant the share was made with (its hash is the share's), so
// another share's grant, the owner's own token or a stolen link on another machine (the grant is
// bound to its peer by the runtime's authorizer) reach nothing. What: a read share answers
// upload-pack only. `GitServer` acts as the caller, the grant: the project and its `.git` must be
// the grant's to read (or write) under the path rules, checked at every exchange, since they
// change.

import type { Ctx } from "@statewalker/core.sdk";
import { AuthError } from "@statewalker/core.sdk/access";
import { GitServer } from "@statewalker/fragment.git/api";
import type { ServeRequest, ServeResponse } from "./api.js";
import { fromBase64, toBase64 } from "./bytes.js";
import { SyncStore } from "./store.js";

export async function serve(
  ctx: Ctx,
  { share: id, body, ...request }: ServeRequest,
  write: boolean,
): Promise<ServeResponse> {
  // the share it names, if the caller holds its grant
  const share = await ctx.get(SyncStore).granted(id);
  if (!share) throw new AuthError(404, `No share "${String(id)}"`);
  const answer = await ctx
    .get(GitServer)
    .serve(
      share.project,
      { ...request, ...(body ? { body: fromBase64(body) } : {}) },
      { push: write && share.mode === "write" },
    );
  return { ...answer, body: toBase64(answer.body) };
}
