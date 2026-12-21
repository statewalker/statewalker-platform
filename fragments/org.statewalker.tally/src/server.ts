// The tally fragment's server part: the count, kept in the fragment's instance, so it survives
// its sleep. It announces each change as `TallyChanged`, and the views that declare it reload.

import { changed, defineServer } from "@statewalker/core.kernel";
import { TallyChanged } from "./api.js";

export const server = defineServer({
  count: ({ kv }): number => kv.get<number>("count") ?? 0,
  add: ({ kv, emit }, n: number): number => {
    const count = (kv.get<number>("count") ?? 0) + n;
    kv.put("count", count);
    emit(changed(TallyChanged, { count }));
    return count;
  },
  reset: ({ kv, emit }): number => {
    kv.put("count", 0);
    emit(changed(TallyChanged, { count: 0 }));
    return 0;
  },
});
