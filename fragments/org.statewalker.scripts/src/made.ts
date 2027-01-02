// The data files that scripts make, in a page (statewalker/statewalker-root#1228): what another
// fragment's client half asks this fragment's route, as the page's member.

import { childUri } from "@statewalker/core.sdk";
import { askPage } from "@statewalker/fragment.preview/pages";
import { ID } from "./api.js";

/** The page's requests to a fragment's routes (`ClientContext.request`). */
type Ask = (
  fragment: string,
  path: string,
  init?: { method?: string; headers?: Record<string, string>; body?: Uint8Array },
) => Promise<Response>;

/** The data that the script `file` of the project at `project` makes, made now when it is old;
 * undefined for a member who may not read them. `refused`: why there is none; `failed`: why the script
 * failed since, and this is the data before. `why`: "not-built" when its project was never built,
 * "not-used" when no version of it is in use. */
export async function askMade(
  ask: Ask,
  { project, file }: { project: string; file: string },
): Promise<
  { at: number; bytes: Uint8Array; failed?: string } | { refused: string; why?: string } | undefined
> {
  // its address is not asked: the script is named beside it
  const request = new Request("http://made.localhost/");
  const page = { project, file: childUri(project, file) };
  const answer = await askPage((path, init) => ask(ID, path, init), page, request);
  if (answer.status === 403 || answer.status === 404) return undefined;
  if (!answer.ok) {
    const why = answer.headers.get("x-why");
    const refused = (await answer.text()) || String(answer.status);
    return { refused, ...(why && { why }) };
  }
  const failed = decodeURIComponent(answer.headers.get("x-failed") ?? "");
  return {
    at: Number(answer.headers.get("x-made")),
    bytes: new Uint8Array(await answer.arrayBuffer()),
    ...(failed && { failed }),
  };
}
