// What an open host keeps from a visitor whom no keeper trusts yet (people.ts `trusts`): code that
// people write, which on a server of Node or Bun could read the server's files and keys, and the
// folders of its machine.

import { StorageError, type WorkerLoader } from "@statewalker/core.sdk";

export const UNTRUSTED =
  "This is only for people whom a keeper of this server trusts. Ask one to trust you, in Settings > People";

/** How many app runtimes such a visitor has. */
export const VISITOR_RUNTIMES = 3;

/** Whether the files of a backend are on the machine that runs the host. */
export const isOfHost = (backend: string | undefined): boolean => backend === "node";

/** What opening such a folder fails with: its message reaches whoever asks. */
export const folderRefused = () => new StorageError("untrusted", UNTRUSTED);

/** A loader that loads nothing and says why. Not none at all: a fragment may run the code in the
 * host's own process then. */
export const noLoader: WorkerLoader = {
  get() {
    throw new Error(UNTRUSTED);
  },
};
