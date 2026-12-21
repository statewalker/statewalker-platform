// The todos fragment's server part (its Durable Object, one per app runtime), the package's
// `./server` entry, built and loaded apart from the runtime half: the list, kept in the
// fragment's instance, so it survives its sleep. It announces each change as `TodosChanged`, and
// the views that declare it reload. It knows no view.

import { changed, defineServer, type ServerContext, type ServerOf } from "@statewalker/core.kernel";
import { s } from "@statewalker/core.kernel/schema";
import { type TodosApi, TodosChanged } from "./api.js";

/** Its stored state: the list. */
const state = { items: s.array(s.string(), { default: [] }) };
type Ctx = ServerContext<typeof state>;

const itemsOf = ({ state }: Ctx): string[] => state.get("items");

function save({ state, emit }: Ctx, items: string[]): string[] {
  state.put("items", items);
  emit(changed(TodosChanged, { items }));
  return items;
}

const methods = {
  list: (ctx): string[] => itemsOf(ctx),
  add: (ctx, text: string): string[] => save(ctx, [...itemsOf(ctx), text.trim()]),
  clear: (ctx): string[] => save(ctx, []),
} satisfies ServerOf<TodosApi, typeof state>; // checked against the gateway's interface in api.ts

export const server = defineServer(methods, { state });
