// A link to the page's runtime under a narrowed token (core.kernel/client `ClientContext.narrow`,
// statewalker/statewalker-root#848): the page's session token with one more Biscuit block,
// written by the page as its holder (core.app-runtime/access `attenuate`). The runtime's authorizer trusts only
// the first block, so the narrowed token never holds more than the page's user does; its checks
// take the rest away. A sandbox's broker runs its grant with one and revokes it when the grant
// changes.

import { attenuate } from "@statewalker/core.app-runtime/access";
import type { NarrowedLink } from "@statewalker/core.kernel/client";

/** How a narrowed link reaches the runtime: the page's session token, and a method of the runtime
 * called with a given token. */
export interface NarrowDeps {
  token(): Promise<string>;
  call(token: string, method: string, ...args: unknown[]): Promise<unknown>;
}

/** `narrow(code, params)` over `deps`. */
export const narrower =
  (deps: NarrowDeps) =>
  async (code: string, params?: Readonly<Record<string, string>>): Promise<NarrowedLink> => {
    const token = attenuate(await deps.token(), code, params);
    return {
      run: (command, args) => deps.call(token, "run", command, args),
      async revoke() {
        // the page's own token revokes: the narrowed one may run nothing but its grant
        await deps.call(await deps.token(), "revoke", token);
      },
    };
  };
