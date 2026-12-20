// CellB's browser host for the prototype: CellB in the page's Dedicated Worker runs the supervisor
// Worker (dist/web/worker.js, by cellb's bundleWorkerForBrowser), as an application's
// web/cellb-host.ts does. Its OPFS pool is "fragment-do".
import { serveBrowserHost } from "@statewalker/core.host.browser/worker";

await serveBrowserHost({ name: "fragment-do" });
