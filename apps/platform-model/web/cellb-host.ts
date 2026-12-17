// The browser host (?host=browser): CellB in the page's Dedicated Worker runs this application's
// Worker (src/hosts/entry-browser.ts, built beside this file as worker.js). Its OPFS pool and files
// are named "platform-model": an application copied from this one renames them, or two applications on one
// origin share their objects.
import { serveBrowserHost } from "@statewalker/core.host.browser/worker";

await serveBrowserHost({ name: "platform-model" });
