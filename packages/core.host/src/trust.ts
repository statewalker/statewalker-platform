// What an open host keeps from a visitor whom no keeper trusts yet (people.ts `trusts`): code that
// people write, which on a server of Node or Bun could read the server's files and keys. And what
// every host keeps for its keepers: the folders of its machine, which hold its own files too.

import { StorageError, type WorkerLoader } from "@statewalker/core.sdk";

export const UNTRUSTED =
  "This is only for people whom a keeper of this server trusts. Ask one to trust you, in Settings > People";

/** Why such a visitor is no owner of somebody else's application. */
export const VISITOR_ROLE =
  "Only people whom a keeper of this server trusts can be owners: a keeper does so in Settings > People";

/** How many app runtimes such a visitor has. */
export const VISITOR_RUNTIMES = 3;

/** Whether the files of a backend are on the machine that runs the host. */
export const isOfHost = (backend: string | undefined): boolean => backend === "node";

export const KEEPERS_ONLY =
  "Only a keeper of this server opens its folders, and only in applications of their own";

/** What opening such a folder fails with: its message reaches whoever asks. */
export const folderRefused = () => new StorageError("untrusted", KEEPERS_ONLY);

/** A loader that loads nothing and says why. Not none at all: a fragment may run the code in the
 * host's own process then. */
export const noLoader = (why: string): WorkerLoader => ({
  get() {
    throw new Error(why);
  },
});

export const CODE_OFF =
  "Code of projects does not run on this server, where it could read the server's files and keys. Its operator turns it on with STATEWALKER_SCRIPTS=on in the server's environment";

interface Realm {
  process?: { env?: Record<string, string | undefined> };
  WorkerGlobalScope?: unknown;
}

/** Whether the operator of a server on Node or Bun says that no code of projects runs there: not
 * the scripts alone, which ask for an `on` themselves, but tests and builds too. */
export const codeIsOff = (realm: Realm = globalThis as Realm): boolean =>
  !realm.WorkerGlobalScope && realm.process?.env?.STATEWALKER_SCRIPTS === "off";
