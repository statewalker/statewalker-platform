// A link to the page's runtime under a narrowed token (core.sdk/client `ClientContext.narrow`,
// statewalker/statewalker-root#848): the page's session token with one more Biscuit block,
// written by the page as its holder (core.sdk/access `attenuate`). The runtime's authorizer trusts only
// the first block, so the narrowed token never holds more than the page's user does; its checks
// take the rest away. A sandbox's broker runs its grant with one and revokes it when the grant
// changes.

import { attenuate } from "@statewalker/core.sdk/access/tokens";
import type { NarrowedLink } from "@statewalker/core.sdk/client";

/** How a narrowed link reaches the runtime: the page's session token, and a method of the runtime
 * called with a given token. */
export interface NarrowDeps {
  token(): Promise<string>;
  call(token: string, method: string, ...args: unknown[]): Promise<unknown>;
}

/** `narrow(code, params)` over `deps`. The link lasts longer than the page's session: once the page
 * has another token, that one is narrowed, unless the link was revoked. */
export const narrower =
  (deps: NarrowDeps) =>
  async (code: string, params?: Readonly<Record<string, string>>): Promise<NarrowedLink> => {
    let from = await deps.token();
    /** Every token this link ran with: the last is in use, one before it may still hold. */
    const narrowed = [attenuate(from, code, params)];
    let revoked = false;
    return {
      async run(command, args) {
        const own = await deps.token();
        if (own !== from && !revoked) {
          from = own;
          narrowed.push(attenuate(own, code, params));
        }
        return deps.call(narrowed.at(-1) as string, "run", command, args);
      },
      async revoke() {
        revoked = true;
        // the page's own token revokes: the narrowed one may run nothing but its grant
        const own = await deps.token();
        // the one before it too, which may still hold: an older one has expired
        for (const token of narrowed.slice(-2))
          await deps.call(own, "revoke", token).catch((e) => {
            // refused as no token: it expired, or the server has new keys. It opens nothing, nor
            // does one narrowed from a token older than the page's when it is the page's that did
            if ((e as { status?: number }).status !== 401) throw e;
          });
      },
    };
  };
