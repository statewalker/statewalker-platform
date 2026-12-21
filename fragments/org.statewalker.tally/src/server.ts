// The tally fragment's server part (its Durable Object, one per app runtime), the package's
// `./server` entry, built and loaded apart from the runtime half: the count, kept in the
// fragment's instance, so it survives its sleep. It announces each change as `TallyChanged`, and
// the views that declare it reload. It knows no view.

import { changed, defineServer, type ServerContext, type ServerOf } from "@statewalker/core.kernel";
import { s } from "@statewalker/core.kernel/schema";
import { type TallyApi, TallyChanged } from "./api.js";

/** Its stored state: the count. */
const state = { count: s.integer({ default: 0 }) };
type Ctx = ServerContext<typeof state>;

function save({ state, emit }: Ctx, count: number): number {
  state.put("count", count);
  emit(changed(TallyChanged, { count }));
  return count;
}

const methods = {
  count: ({ state }): number => state.get("count"),
  add: (ctx, n: number): number => save(ctx, ctx.state.get("count") + n),
  reset: (ctx): number => save(ctx, 0),
} satisfies ServerOf<TallyApi, typeof state>; // checked against the gateway's interface in api.ts

export const server = defineServer(methods, { state });
