// The versioned documents' test application as a Worker on workerd (tests/workerd.test.ts bundles
// it): the same catalog as tests/app.ts, on @statewalker/core.host.workerd's runtime Worker;
// projects stored in the runtime (`sqlite`), the only files backend there.

import { runtimeWorker } from "@statewalker/core.host.workerd/worker";
import { newCatalog, withServer } from "@statewalker/core.kernel";
import filesRuntime from "@statewalker/system.files";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import versionsRuntime from "../../src/index.js";
import { server as versionsServer } from "../../src/server.js";

// the fragments' halves, built apart, paired as an application's catalog pairs them
const files = withServer(filesRuntime, filesServer);
const versions = withServer(versionsRuntime, versionsServer);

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
