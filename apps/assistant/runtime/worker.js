// The assistant app's ingress Worker (statewalker/statewalker-root#736): every request of the host
// reaches it with its URL unchanged (statewalker/cellb.dev#447), and it routes
// `/runtimes/<user>/<name>/…` to the app runtime object `getByName("<user>/<name>")`. Nothing else
// is routed: the fragments' instances are reached only by the app runtime, through their
// entrypoints (`serveFragment`) behind service bindings.
import { appRuntimeObject, serveIngress } from "@statewalker/kernel-legacy.core/worker";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import * as modelProxy from "../fragments/model-proxy/module/index.js";
import * as tally from "../fragments/tally/module/index.js";
import { catalog, MODEL_PROXY, TALLY } from "./catalog.js";

/** One object per app runtime: `AppRuntime` over its storage. */
export const AppRuntime = appRuntimeObject({
  catalog,
  modules: { [TALLY]: tally, [MODEL_PROXY]: modelProxy },
  services: { [TALLY]: "TALLY", [MODEL_PROXY]: "MODEL_PROXY" },
  // The app runtime's own files are in memory for now: no fragment of this app keeps any.
  files: () => new MemFilesApi(),
  // Seen here, not from the kernel's package, on CellB.
  globals: { WebSocketPair, Response },
});

export default serveIngress({ binding: "APP_RUNTIME" });
