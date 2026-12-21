// The git fragment's test application as a Worker on workerd (tests/workerd.test.ts bundles it):
// the same catalog as tests/app.ts, on @statewalker/core.host.workerd's runtime Worker; projects
// stored in the runtime (`sqlite`), the only files backend there.

import { runtimeWorker } from "@statewalker/core.host.workerd/worker";
import { newCatalog, withServer } from "@statewalker/core.kernel";
import filesRuntime from "@statewalker/system.files";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import gitRuntime from "../../src/index.js";
import { server as gitServer } from "../../src/server.js";

// each fragment's halves, built apart, paired as a catalog pairs them
const files = withServer(filesRuntime, filesServer);
const git = withServer(gitRuntime, gitServer);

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
