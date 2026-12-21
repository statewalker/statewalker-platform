// The Standard Schema test fragment's server part: its stored state declared in Valibot (`name`,
// `count`) and in `s.*` (`note`), each `put` checked by its own schema's `validate` in the
// instance, on every host (on Cloudflare, in the fragment's own Worker).

import { defineServer, failed, type ServerOf } from "@statewalker/core.kernel";
import { s } from "@statewalker/core.kernel/schema";
import * as v from "valibot";
import { MAX, type StoreApi } from "./api.ts";

const state = {
  name: v.nullable(v.pipe(v.string(), v.maxLength(10))),
  count: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0, "Not negative")), 0),
  note: s.string({ maxLength: 5, default: "" }),
};

const methods = {
  save: ({ state }, name: string, count: number) => {
    if (count > MAX) return failed("full", { max: MAX });
    state.put("name", name);
    state.put("count", count);
    return { saved: count };
  },
  load: ({ state }) => ({
    name: state.get("name") ?? null,
    count: state.get("count"),
    note: state.get("note"),
  }),
  note: ({ state }, text: string) => {
    state.put("note", text);
    return text;
  },
  force: ({ state }, count: number) => {
    try {
      state.put("count", count);
      return "stored" as const;
    } catch {
      return "refused" as const;
    }
  },
} satisfies ServerOf<StoreApi, typeof state>;

export const server = defineServer(methods, { state });
