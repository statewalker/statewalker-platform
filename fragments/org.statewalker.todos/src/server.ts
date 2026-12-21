// The todos fragment's server part: the list, kept in the fragment's instance (one per app
// runtime), so it survives its sleep. It announces each change as `TodosChanged`, and the views
// that declare it reload.

import { changed, defineServer } from "@statewalker/core.kernel";
import { TodosChanged } from "./api.js";

const itemsOf = (kv: { get<T>(k: string): T | undefined }) => kv.get<string[]>("items") ?? [];

export const server = defineServer({
  list: ({ kv }): string[] => itemsOf(kv),
  add: ({ kv, emit }, text: string): string[] => {
    const items = [...itemsOf(kv), text];
    kv.put("items", items);
    emit(changed(TodosChanged, { items }));
    return items;
  },
  clear: ({ kv, emit }): string[] => {
    kv.put("items", []);
    emit(changed(TodosChanged, { items: [] }));
    return [];
  },
});
