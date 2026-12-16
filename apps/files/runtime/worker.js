// The files app's ingress Worker (statewalker/statewalker-root#736): every request of the host
// reaches it with its URL unchanged (statewalker/cellb.dev#447), and it routes
// `/runtimes/<user>/<name>/…` to the app runtime object `getByName("<user>/<name>")`. Nothing else
// is routed: the S3 fragment's instances are reached only by the app runtime, through
// `S3Entrypoint` (`serveFragment`) behind a service binding, by the requests it forwards from
// `/runtimes/<user>/<name>/fragments/org.statewalker.fragment-s3/…` (statewalker/statewalker-root#813).
import { appRuntimeObject, serveIngress } from "@statewalker/kernel-legacy.core/worker";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import * as s3 from "../fragments/s3/module/index.js";
import { catalog, FILES, S3 } from "./catalog.js";

/** One object per app runtime: `AppRuntime` over its storage. */
export const AppRuntime = appRuntimeObject({
  catalog,
  // The files fragment's in-process half is its client's for now: nothing runs here.
  modules: { [FILES]: { init() {} }, [S3]: s3 },
  services: { [S3]: "S3" },
  // The app runtime's own files are in memory for now.
  files: () => new MemFilesApi(),
  // Seen here, not from the kernel's package, on CellB.
  globals: { WebSocketPair, Response },
});

export default serveIngress({ binding: "APP_RUNTIME" });
