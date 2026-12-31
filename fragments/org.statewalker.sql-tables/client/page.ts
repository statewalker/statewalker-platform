// The page's context (its content route, as its member), once the page shows its runtime.

import type { ClientContext } from "@statewalker/core.sdk/client";

let page: ClientContext | undefined;
export const setPage = (context: ClientContext) => {
  page = context;
};
export const readFile = (uri: string) => page?.content.read(uri) ?? Promise.resolve(undefined);
