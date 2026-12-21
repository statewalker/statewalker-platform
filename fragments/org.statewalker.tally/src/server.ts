// The tally fragment's server part (its Durable Object, one per app runtime), the package's
// `./server` entry, built and loaded apart from the runtime half: the count, kept in the
// fragment's instance, so it survives its sleep. It announces each change as `TallyChanged`, and
// the views that declare it reload. It knows no view.

import { changed, defineServer, type ServerContext, type ServerOf } from "@statewalker/core.kernel";
import { type TallyApi, TallyChanged } from "./api.js";

function save({ kv, emit }: ServerContext, count: number): number {
  kv.put("count", count);
  emit(changed(TallyChanged, { count }));
  return count;
}

const methods = {
  count: ({ kv }): number => kv.get<number>("count") ?? 0,
  add: (ctx, n: number): number => save(ctx, (ctx.kv.get<number>("count") ?? 0) + n),
  reset: (ctx): number => save(ctx, 0),
} satisfies ServerOf<TallyApi>; // checked against the gateway's interface in api.ts

export const server = defineServer(methods);
