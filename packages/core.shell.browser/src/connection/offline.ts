// The page and its code kept in this browser, so that an application of this tab opens without a
// network (@statewalker/core.host.browser/offline, statewalker/statewalker-root#1224), and its data
// kept from being cleared.

import { TAKE_OVER } from "@statewalker/core.host.browser/offline";
import { BASE, HOST } from "./platform.js";

/** How this page is kept: `no` where the browser or the web server lets no page be. */
export type Kept = "keeping" | "yes" | "no";

/** The longest a page waits for its new version to take over, before it starts on the old one. */
const TAKE_OVER_MS = 5_000;

const workers = () => globalThis.navigator?.serviceWorker as ServiceWorkerContainer | undefined;
const pageOf = () => new URL(".", location.href).href;
const registration = () => workers()?.getRegistration(pageOf());

export const offline = {
  /** Before the application starts: when a new version of the page waits and no other tab uses the
   * old one, the page starts again on it. True: it is about to. */
  async renewed(): Promise<boolean> {
    if (HOST !== "browser") return false;
    const waiting = (await registration()?.catch(() => undefined))?.waiting;
    if (!waiting) return false;
    const over = new Promise<boolean>((resolve) => {
      workers()?.addEventListener("controllerchange", () => resolve(true), { once: true });
      setTimeout(() => resolve(false), TAKE_OVER_MS);
      // refused at once when another tab is open: nothing answers, so ask how it went
      const asked = () => waiting.state !== "installed" || resolve(false);
      setTimeout(asked, 300);
    });
    waiting.postMessage(TAKE_OVER);
    if (!(await over)) return false;
    location.reload();
    return true;
  },
  /** Keeps this version of the page, or looks for a new one. A page under test (`?debug=1`) is not
   * kept. */
  async keep(): Promise<void> {
    if (HOST !== "browser" || new URLSearchParams(location.search).get("debug") === "1") return;
    await workers()
      ?.register(new URL("offline.js", BASE), { scope: pageOf(), updateViaCache: "none" })
      .catch(() => {}); // no network, or a server that does not allow it: `kept` tells
  },
  /** Whether it opens without a network; `keeping` settles by `whenKept`. */
  async kept(): Promise<Kept> {
    const found = await registration()?.catch(() => undefined);
    if (found?.active) return "yes";
    return found?.installing || found?.waiting ? "keeping" : "no";
  },
  /** Once the page being kept is, or could not be. */
  async whenKept(): Promise<Kept> {
    const found = await registration()?.catch(() => undefined);
    const worker = found?.installing ?? found?.waiting;
    if (worker && !found?.active)
      await new Promise<void>((resolve) => {
        worker.addEventListener("statechange", () => {
          if (worker.state === "activated" || worker.state === "redundant") resolve();
        });
      });
    return offline.kept();
  },
};
