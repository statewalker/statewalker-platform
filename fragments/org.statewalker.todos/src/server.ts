// The todos fragment's server part (its Durable Object, one per app runtime), the package's
// `./server` entry, built and loaded apart from the runtime half: the list, kept in the
// fragment's instance, so it survives its sleep. It announces each change as `TodosChanged`, and
// the views that declare it reload. It knows no view.

import {
  changed,
  defineServer,
  failed,
  type ServerContext,
  type ServerOf,
} from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import { MAX_DONE, type TodosApi, TodosChanged } from "./api.js";
import { listOf } from "./lists.js";

/** Its stored state: the todos to do, and the finished ones (a list of its own, so that a list
 * stored before there were any reads as it is). */
const state = {
  items: s.array(s.string(), { default: [] }),
  done: s.array(s.string(), { default: [] }),
};
type Ctx = ServerContext<typeof state>;

const itemsOf = ({ state }: Ctx): string[] => state.get("items");

const doneOf = ({ state }: Ctx): string[] => state.get("done");

function save({ state, emit }: Ctx, items: string[], done?: string[]): string[] {
  state.put("items", items);
  if (done) state.put("done", done.slice(0, MAX_DONE));
  emit(changed(TodosChanged, listOf(items, state.get("done"))));
  return items;
}

const methods = {
  list: (ctx): string[] => itemsOf(ctx),
  add: (ctx, text: string): string[] => save(ctx, [...itemsOf(ctx), text.trim()]),
  finished: (ctx): string[] => doneOf(ctx),
  finish: (ctx, given: string, done: boolean) => {
    const text = given.trim();
    const [from, to] = done ? [itemsOf(ctx), doneOf(ctx)] : [doneOf(ctx), itemsOf(ctx)];
    const at = from.indexOf(text);
    if (at < 0) return failed("no-such-todo", { text });
    const left = from.toSpliced(at, 1);
    return done ? save(ctx, left, [text, ...to]) : save(ctx, [...to, text], left);
  },
  clear: (ctx, finished: boolean) => {
    const items = itemsOf(ctx);
    const gone = { items: finished ? [] : items, done: doneOf(ctx) };
    save(ctx, finished ? items : [], []);
    return gone;
  },
  restore: (ctx, items: string[], done: string[]): string[] =>
    save(ctx, [...items, ...itemsOf(ctx)], [...doneOf(ctx), ...done]),
} satisfies ServerOf<TodosApi, typeof state>; // checked against the gateway's interface in api.ts

export const server = defineServer(methods, { state });
