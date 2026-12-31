// The Matrix launcher's test application: the fragment and what it requires (system.l10n,
// system.workbench), its layout opening the Matrix view. Host-free: tests/e2e/ serves it.

import type { AnyFragment, Application } from "@statewalker/core.sdk";
// by its package name: node runs tests/e2e/ without a TypeScript resolver (its build, dist/)
import matrix from "@statewalker/fragment.matrix";
import {
  CLIENT_SETTING,
  DEFAULT_CLIENT,
  DEFAULT_HOMESERVER,
  HOMESERVER_SETTING,
  ShowMatrix,
} from "@statewalker/fragment.matrix/api";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";

export const matrixTestApp: Application = {
  id: "org.statewalker.matrix.tests",
  version: "1.0.0",
  title: "Matrix (tests)",
  fragments: [l10n.id, workbench.id, matrix.id],
  // where `pnpm matrix node` puts the client and the homeserver
  settings: {
    [`${matrix.id}/${CLIENT_SETTING}`]: DEFAULT_CLIENT,
    [`${matrix.id}/${HOMESERVER_SETTING}`]: DEFAULT_HOMESERVER,
  },
  layout: [{ command: ShowMatrix.id }],
};

export const fragments: AnyFragment[] = [l10n, workbench, matrix];
