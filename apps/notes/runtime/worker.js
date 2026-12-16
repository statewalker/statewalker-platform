// The notes app's ingress Worker (statewalker/statewalker-root#735): every request of the host
// reaches it with its URL unchanged (statewalker/cellb.dev#447), and it routes
// `/runtimes/<user>/<name>/…` to the app runtime object `getByName("<user>/<name>")`. Nothing else
// is routed: a fragment's instances are reached only by the app runtime, through the fragment's
// entrypoint (`serveFragment`) behind a service binding, by method calls or by the requests it
// forwards from `/runtimes/<user>/<name>/fragments/<id>/…` (statewalker/statewalker-root#813).
import { appRuntimeObject, serveIngress } from "@statewalker/kernel-legacy.core/worker";
import * as tasks from "@statewalker/system.tasks/module";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import * as lunora from "../fragments/lunora-todos/module/index.js";
import * as notes from "../fragments/notes/module/index.js";
import * as notesExport from "../fragments/notes-export/module/index.js";
import { catalog, LUNORA, NOTES, NOTES_EXPORT, TASKS } from "./catalog.js";

/** One object per app runtime: `AppRuntime` over its storage. */
export const AppRuntime = appRuntimeObject({
  catalog,
  modules: { [NOTES]: notes, [NOTES_EXPORT]: notesExport, [TASKS]: tasks, [LUNORA]: lunora },
  services: {
    [NOTES]: "NOTES",
    [NOTES_EXPORT]: "NOTES_EXPORT",
    [TASKS]: "TASKS",
    [LUNORA]: "LUNORA",
  },
  // The app runtime's own files are in memory for now: no fragment of this app keeps any.
  files: () => new MemFilesApi(),
  // Seen here, not from the kernel's package, on CellB.
  globals: { WebSocketPair, Response },
});

export default serveIngress({ binding: "APP_RUNTIME" });
