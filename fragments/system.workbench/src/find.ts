// What a person made, found by its name or its words wherever a fragment keeps it: each fragment
// that keeps something tells about it (`Findable` of api.ts), and the search and Ctrl+P ask here.

import { command } from "@statewalker/core.sdk";
import { L10n } from "@statewalker/system.l10n/api";
import { Findable, type FindableApi, type FindScope, FindThings } from "./api.js";

/** How many of each fragment's. */
const LIMIT = 20;

export const findCommand = () =>
  command(FindThings, async (ctx, { query, without = [] }) => {
    const { workspace } = ctx;
    const scope: FindScope = {
      run: (token, args) => ctx.runtime.run(token, args),
      ...(ctx.caller !== undefined && { caller: ctx.caller }),
      texts: (fragment) => workspace.require(L10n).translator(fragment),
    };
    const found = await Promise.all(
      workspace.registry.match(workspace, Findable.id).map(async (provider) => {
        const api = provider.create(workspace) as FindableApi;
        if (without.includes(api.id)) return [];
        try {
          return (await api.find(scope, query.trim(), LIMIT)).slice(0, LIMIT);
        } catch (e) {
          // one that can't answer hides nothing the others found
          console.warn(`${api.id}: not searched`, e);
          return [];
        }
      }),
    );
    return { found: found.flat() };
  });
