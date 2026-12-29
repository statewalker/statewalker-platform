import { changed, defineServer, type ServerOf } from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import { Changed, type CounterApi } from "./api.js";

const state = { count: s.integer({ default: 0 }) };

export const server = defineServer(
  {
    count: ({ state }) => state.get("count"),
    add: ({ state, emit }) => {
      const count = state.get("count") + 1;
      state.put("count", count);
      emit(changed(Changed, { count }));
      return count;
    },
  } satisfies ServerOf<CounterApi, typeof state>,
  { state },
);
