// The versioned documents' test application as a Worker on workerd (tests/workerd.test.ts bundles
// it): the same catalog as tests/app.ts, on @statewalker/core.host.workerd's runtime Worker;
// projects stored in the runtime (`sqlite`), the only files backend there.

import { runtimeWorker } from "@statewalker/core.host.workerd/worker";
import { newCatalog } from "@statewalker/core.kernel";
import files from "@statewalker/system.files";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import versions from "../../src/index.js";

const worker = runtimeWorker(
  newCatalog(
    [
      {
        id: "org.statewalker.doc-versions.tests",
        version: "1.0.0",
        title: "Versioned documents (tests)",
        fragments: [l10n.id, workbench.id, files.id, versions.id],
      },
    ],
    [l10n, workbench, files, versions],
  ),
);
export const { AppRuntimeDO, FragmentDO, ProfileDO, RuntimeEntrypoint } = worker;
export default worker.default;
