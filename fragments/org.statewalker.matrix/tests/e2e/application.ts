// The Matrix launcher's test application: the fragment and what it requires (system.l10n,
// system.workbench), its layout opening the Matrix view. Host-free: tests/e2e/ serves it.

import { type AnyFragment, type Application, withServer } from "@statewalker/core.sdk";
// by its package name: node runs tests/e2e/ without a TypeScript resolver (its build, dist/)
import matrixRuntime from "@statewalker/fragment.matrix";
import { ShowMatrix } from "@statewalker/fragment.matrix/api";
import { server } from "@statewalker/fragment.matrix/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";

const matrix = withServer(matrixRuntime, server);

export const matrixTestApp: Application = {
  id: "org.statewalker.matrix.tests",
  version: "1.0.0",
  title: "Matrix (tests)",
  fragments: [l10n.id, workbench.id, matrix.id],
  layout: [{ command: ShowMatrix.id }],
};

export const fragments: AnyFragment[] = [l10n, workbench, matrix];
