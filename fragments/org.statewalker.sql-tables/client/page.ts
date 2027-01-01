// The page's context (its content route and its commands, as its member), once the page shows its
// runtime.

import type { CommandToken } from "@statewalker/core.sdk";
import type { ClientContext } from "@statewalker/core.sdk/client";
import { askMade } from "@statewalker/fragment.scripts/made";
import { StatFile } from "@statewalker/system.files/api";

let page: ClientContext | undefined;
export const setPage = (context: ClientContext) => {
  page = context;
};
export const run = async <A, R>(command: CommandToken<A, R>, args: A): Promise<R> => {
  if (!page) throw new Error("The page is not ready");
  return (await page.run(command.id, args)) as R;
};
/** The data that a script makes, made now when it is old. */
export const readMade = async (script: { project: string; file: string }) =>
  page?.request && askMade(page.request, script);
export const readFile = async (uri: string) => page?.content.read(uri);
export const writeFile = async (uri: string, bytes: Uint8Array) => page?.content.write(uri, bytes);

/** What tells a file's content now from another's; undefined for one that is not there, or that the
 * member may not read. */
export async function statFile(uri: string): Promise<{ size: number; stamp: string } | undefined> {
  const its = await run(StatFile, { uri }).catch(() => undefined);
  if (!its?.exists || its.kind !== "file") return undefined;
  const { size = 0, mtime = 0 } = its;
  return { size, stamp: `${size}-${mtime}` };
}
