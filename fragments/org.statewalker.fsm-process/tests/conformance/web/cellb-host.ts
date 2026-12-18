// The browser host (?host=browser): CellB in the page's Dedicated Worker runs the test
// application's Worker (src/hosts/entry-browser.ts, built beside this file as worker.js).
import { serveBrowserHost } from "@statewalker/core.host.browser/worker";

await serveBrowserHost({ name: "fsm-process-conformance" });
