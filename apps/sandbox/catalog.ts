// What the Sandbox application's hosts can run: the application, every fragment it names (and
// those it offers to add while it runs), with their languages (one translation sidecar per
// fragment, with every locale), bundled with the Worker.

import { newCatalog, withServer } from "@statewalker/core.kernel";
import notes from "@statewalker/fragment.notes";
import notesTexts from "@statewalker/fragment.notes/l10n";
import sandbox from "@statewalker/fragment.sandbox";
import filesRuntime from "@statewalker/system.files";
import filesTexts from "@statewalker/system.files/l10n";
import filesPackage from "@statewalker/system.files/package.json" with { type: "json" };
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import l10nTexts from "@statewalker/system.l10n/l10n";
import workbench from "@statewalker/system.workbench";
import workbenchTexts from "@statewalker/system.workbench/l10n";
import { sandboxApp } from "./application.ts";

// the fragments built in halves (a runtime half, a `./server` entry), paired
const files = withServer(filesRuntime, filesServer, { version: filesPackage.version });

export const catalog = newCatalog(
  [sandboxApp],
  [notes, sandbox, files, l10n, workbench, notesTexts, filesTexts, l10nTexts, workbenchTexts],
);
