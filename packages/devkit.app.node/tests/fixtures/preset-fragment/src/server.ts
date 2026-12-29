import { changed, defineServer, type ServerOf } from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import { Changed, type CounterApi } from "./api.js";

const state = { count: s.integer({ default: 0 }) };

/** Data a fragment must not keep so: gone with the code. */
let uses = 0;

export const server = defineServer(
  {
    count: ({ state }) => state.get("count"),
    uses: () => uses,
    add: ({ state, emit }) => {
      uses += 1;
      const count = state.get("count") + 1;
      state.put("count", count);
      emit(changed(Changed, { count }));
      return count;
    },
  } satisfies ServerOf<CounterApi, typeof state>,
  { state },
);
