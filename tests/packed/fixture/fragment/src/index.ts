// The probe fragment's runtime half: what a fragment outside the platform's workspace writes, built
// and booted against the packed first-publish set only (statewalker/statewalker-root#953).
// `./extra.ts` is where tests/packed/run.ts puts an import the published set must refuse.

import { command, defineFragment } from "@statewalker/core.sdk";
import { Echo, ID } from "./api.ts";
import { EXTRA } from "./extra.ts";

export default defineFragment({
  id: ID,
  title: "Packed probe",
  contributes: [command(Echo, async (_ctx, { text }) => ({ text: `${EXTRA}${text}` }))],
});
