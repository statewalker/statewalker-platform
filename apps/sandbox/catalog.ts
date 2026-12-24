// What the Sandbox application's hosts can run: the application, every fragment it names (and
// those it offers to add while it runs), with their languages (one translation sidecar per
// fragment, with every locale), bundled with the Worker.
import { newCatalog, withServer } from "@statewalker/core.sdk";
import notesRuntime from "@statewalker/fragment.notes";
import notesTexts from "@statewalker/fragment.notes/l10n";
import notesPackage from "@statewalker/fragment.notes/package.json" with { type: "json" };
import { server as notesServer } from "@statewalker/fragment.notes/server";
import sandboxRuntime from "@statewalker/fragment.sandbox";
import sandboxPackage from "@statewalker/fragment.sandbox/package.json" with { type: "json" };
import { server as sandboxServer } from "@statewalker/fragment.sandbox/server";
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
import workbench from "@statewalker/system.workbench";
import workbenchTexts from "@statewalker/system.workbench/l10n";
import { sandboxApp } from "./application.ts";

// the fragments built in halves (a runtime half, a `./server` entry), paired
const files = withServer(filesRuntime, filesServer, { version: filesPackage.version });
// the notes fragment's halves are built apart: its runtime half, its server part, its version
const notes = withServer(notesRuntime, notesServer, { version: notesPackage.version });

// the sandbox's halves are built apart: its runtime half, its server part, its version
const sandbox = withServer(sandboxRuntime, sandboxServer, { version: sandboxPackage.version });
// so are the help's
const help = withServer(helpRuntime, helpServer, { version: helpPackage.version });

export const catalog = newCatalog(
  [sandboxApp],
  [
    notes,
    sandbox,
    files,
    l10n,
    workbench,
    help,
    notesTexts,
    filesTexts,
    l10nTexts,
    workbenchTexts,
    helpTexts,
  ],
);
