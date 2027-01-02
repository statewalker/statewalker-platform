// The page's context, once it shows its runtime: the commands run as its member.

import type { CommandToken } from "@statewalker/core.sdk";
import type { ClientContext } from "@statewalker/core.sdk/client";

let page: Pick<ClientContext, "run"> | undefined;
export const setPage = (context: Pick<ClientContext, "run">) => {
  page = context;
};
export const run = async <A, R>(command: CommandToken<A, R>, args: A): Promise<R> => {
  if (!page) throw new Error("The page is not ready");
  return (await page.run(command.id, args)) as R;
};

/** Gives the person a file to keep. */
export function save(name: string, bytes: Uint8Array): void {
  const href = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>]));
  Object.assign(document.createElement("a"), { href, download: name }).click();
  URL.revokeObjectURL(href);
}
