// The conformance test application (statewalker/statewalker-root#790): the conformance test
// fragment alone, whose instance runs the engine's scenarios on the fragment's ports
// (fragment.ts). Its hosts (src/hosts/, wrangler.jsonc, web/) are the platform's, as an
// application of apps/ has them; `node tests/conformance/run.ts <host>` runs the suite there.

import type { Application } from "@statewalker/core.kernel";
import conformance from "./fragment.ts";

export const conformanceApp: Application = {
  id: "org.statewalker.fsm-process.conformance.app",
  version: "0.0.0",
  title: "FSM process conformance",
  fragments: [conformance.id],
};
