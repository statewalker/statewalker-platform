// The page's context, once the page shows its runtime: what a tile is asked through.

import type { ClientContext } from "@statewalker/core.sdk/client";

let page: ClientContext | undefined;
export const setPage = (context: ClientContext) => {
  page = context;
};
export const pageOf = () => page;

/** What `path` of the routes of `fragment` answers, as the page's member. */
export async function routed(fragment: string, path: string): Promise<ArrayBuffer> {
  const response = await page?.request?.(fragment, path);
  if (!response?.ok) throw new Error(`${response?.status ?? "No answer"}: ${path}`);
  return response.arrayBuffer();
}
