// The TypeScript fragment's test application as a Worker on workerd (tests/workerd.test.ts bundles
// it): this fragment and what it requires, on @statewalker/core.host.workerd's runtime Worker. A
// Worker has no files of its own: TypeScript's libraries are fetched from `__TS_LIBS__`, where the
// test serves them (an application serves them beside its page).

import { runtimeWorker } from "@statewalker/core.host.workerd/worker";
import { newCatalog, withServer } from "@statewalker/core.sdk";
import filesRuntime from "@statewalker/system.files";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import typescriptRuntime from "../../src/index.js";
import { fetchLibs, useTypeScriptLibs, useTypesRegistry } from "../../src/libs.js";
import { server as typescriptServer } from "../../src/server.js";

// the fragments built in halves (a runtime half, a `./server` entry), paired
const files = withServer(filesRuntime, filesServer);
const typescript = withServer(typescriptRuntime, typescriptServer);

declare const __TS_LIBS__: string;
declare const __TYPES_REGISTRY__: string;
useTypeScriptLibs(fetchLibs(__TS_LIBS__));
useTypesRegistry(__TYPES_REGISTRY__);

const worker = runtimeWorker(
  newCatalog(
    [
      {
        id: "org.statewalker.typescript.tests",
        version: "1.0.0",
        title: "TypeScript (tests)",
        fragments: [l10n.id, workbench.id, files.id, typescript.id],
      },
    ],
    [l10n, workbench, files, typescript],
  ),
);
export const { AppRuntimeDO, FragmentDO, ProfileDO, RuntimeEntrypoint } = worker;
export default worker.default;
