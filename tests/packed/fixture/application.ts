// The probe application: the probe fragment beside a core fragment from its tarball.

import type { Application } from "@statewalker/core.sdk";
import { ID as L10N } from "@statewalker/system.l10n/api";
import { ID as PROBE } from "./fragment/src/api.ts";

export const probeApp: Application = {
  id: "org.example.app.packed-probe",
  version: "1.0.0",
  title: "Packed probe",
  fragments: [L10N, PROBE],
  settings: {},
};
