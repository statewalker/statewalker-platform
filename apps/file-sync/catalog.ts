// What the file-sync application's hosts can run: the application, every fragment it names, with
// their languages (one translation sidecar per fragment, with every locale), bundled with the
// Worker. `catalogWith(fileSync)` puts another file-sync fragment in it (`fileSync({ mesh })`:
// several machines in one process, each on its own side of a mesh); the default one uses the
// mesh the host's entry joined (@statewalker/fragment.file-sync/host).
import { type AnyFragment, newCatalog, withServer } from "@statewalker/core.sdk";
import compare from "@statewalker/fragment.compare";
import compareTexts from "@statewalker/fragment.compare/l10n";
import fileSync from "@statewalker/fragment.file-sync";
import fileSyncTexts from "@statewalker/fragment.file-sync/l10n";
import fileSyncPackage from "@statewalker/fragment.file-sync/package.json" with { type: "json" };
import { server as fileSyncServer } from "@statewalker/fragment.file-sync/server";
import gitRuntime from "@statewalker/fragment.git";
import gitTexts from "@statewalker/fragment.git/l10n";
import gitPackage from "@statewalker/fragment.git/package.json" with { type: "json" };
import { server as gitServer } from "@statewalker/fragment.git/server";
import peershareRuntime from "@statewalker/fragment.peershare";
import peershareTexts from "@statewalker/fragment.peershare/l10n";
import peersharePackage from "@statewalker/fragment.peershare/package.json" with { type: "json" };
import { server as peershareServer } from "@statewalker/fragment.peershare/server";
import explorer from "@statewalker/system.explorer";
import explorerTexts from "@statewalker/system.explorer/l10n";
import filesRuntime from "@statewalker/system.files";
import filesTexts from "@statewalker/system.files/l10n";
import filesPackage from "@statewalker/system.files/package.json" with { type: "json" };
import { server as filesServer } from "@statewalker/system.files/server";
import helpRuntime from "@statewalker/system.help";
import helpTexts from "@statewalker/system.help/l10n";
import helpPackage from "@statewalker/system.help/package.json" with { type: "json" };
import { server as helpServer } from "@statewalker/system.help/server";
import l10n from "@statewalker/system.l10n";
import l10nTexts from "@statewalker/system.l10n/l10n";
import peersRuntime from "@statewalker/system.peers";
import peersTexts from "@statewalker/system.peers/l10n";
import peersPackage from "@statewalker/system.peers/package.json" with { type: "json" };
import { server as peersServer } from "@statewalker/system.peers/server";
import workbench from "@statewalker/system.workbench";
import workbenchTexts from "@statewalker/system.workbench/l10n";
import { fileSyncApp } from "./application.ts";

// the fragments built in halves (a runtime half, a `./server` entry), paired
const files = withServer(filesRuntime, filesServer, { version: filesPackage.version });
const git = withServer(gitRuntime, gitServer, { version: gitPackage.version });

/** The catalog with file-sync's runtime half `sync` (`fileSync({ mesh })`), paired with its
 * server part. */
// PeerShare's halves are built apart: its runtime half, its server part, its version
const peershare = withServer(peershareRuntime, peershareServer, {
  version: peersharePackage.version,
});
// system.peers' halves are built apart: its runtime half, its server part, its version
const peers = withServer(peersRuntime, peersServer, { version: peersPackage.version });
// so are the help's
const help = withServer(helpRuntime, helpServer, { version: helpPackage.version });

export const catalogWith = (sync: AnyFragment) =>
  newCatalog(
    [fileSyncApp],
    [
      withServer(sync, fileSyncServer, { version: fileSyncPackage.version }),
      git,
      compare,
      peershare,
      peers,
      peersTexts,
      explorer,
      files,
      l10n,
      workbench,
      help,
      fileSyncTexts,
      gitTexts,
      compareTexts,
      peershareTexts,
      explorerTexts,
      filesTexts,
      l10nTexts,
      workbenchTexts,
      helpTexts,
    ],
  );

export const catalog = catalogWith(fileSync);
