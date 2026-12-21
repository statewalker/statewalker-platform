// The Valibot-only fragment's server part: its stored total, declared in Valibot.

import { defineServer, type ServerOf } from "@statewalker/core.kernel";
import * as v from "valibot";
import type { TotalApi } from "./api.ts";

const state = { total: v.optional(v.pipe(v.number(), v.integer()), 0) };

const methods = {
  add: ({ state }, by: number) => {
    state.put("total", state.get("total") + by);
    return { total: state.get("total") };
  },
} satisfies ServerOf<TotalApi, typeof state>;

export const server = defineServer(methods, { state });
