import { expect, test } from "vitest";
import { installsAllowed } from "../src/installs-switch.js";

test("a server's process runs installed code only where its operator says so", () => {
  expect(installsAllowed({ process: { env: {} } })).toBe(false);
  expect(installsAllowed({ process: { env: { STATEWALKER_INSTALLS: "1" } } })).toBe(false);
  expect(installsAllowed({ process: { env: { STATEWALKER_INSTALLS: "on" } } })).toBe(true);
  // workerd, Cloudflare, a browser tab
  expect(installsAllowed({ WorkerGlobalScope: class {} })).toBe(true);
});
