// The git fragment's test application as a Worker on workerd (tests/workerd.test.ts bundles it):
// the same catalog as tests/app.ts, on @statewalker/core.host.workerd's runtime Worker; projects
// stored in the runtime (`sqlite`), the only files backend there.

import { runtimeWorker } from "@statewalker/core.host.workerd/worker";
import { newCatalog } from "@statewalker/core.kernel";
import files from "@statewalker/system.files";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import git from "../../src/index.js";

const worker = runtimeWorker(
  newCatalog(
    [
      {
        id: "org.statewalker.git.tests",
        version: "1.0.0",
        title: "Git (tests)",
        fragments: [l10n.id, workbench.id, files.id, git.id],
      },
    ],
    [l10n, workbench, files, git],
  ),
);
export const { AppRuntimeDO, FragmentDO, ProfileDO, RuntimeEntrypoint } = worker;
export default worker.default;
