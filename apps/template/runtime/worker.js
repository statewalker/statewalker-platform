// The template app's ingress Worker (statewalker/statewalker-root#736): every request of the host
// reaches it with its URL unchanged (statewalker/cellb.dev#447), and it routes
// `/runtimes/<user>/<name>/…` to the app runtime object `getByName("<user>/<name>")`. Nothing else
// is routed: the hello fragment's instances are reached only by the app runtime, through
// `HelloEntrypoint` (`serveFragment`) behind a service binding.
import { appRuntimeObject, serveIngress } from "@statewalker/kernel-legacy.core/worker";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import * as hello from "../fragments/hello/module/index.js";
import { catalog, HELLO } from "./catalog.js";

/** One object per app runtime: `AppRuntime` over its storage. */
export const AppRuntime = appRuntimeObject({
  catalog,
  modules: { [HELLO]: hello },
  services: { [HELLO]: "HELLO" },
  // The app runtime's own files are in memory for now: the hello fragment keeps none.
  files: () => new MemFilesApi(),
  // Seen here, not from the kernel's package, on CellB.
  globals: { WebSocketPair, Response },
});

export default serveIngress({ binding: "APP_RUNTIME" });
