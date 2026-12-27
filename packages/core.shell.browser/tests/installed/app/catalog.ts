// A supervised application with a page (tests/installed-views.test.ts,
// statewalker/statewalker-platform#724): the workbench and nothing else. The fragment with the view
// is found only in the archive store. This module is also the host release's catalog.
import { type Application, newCatalog } from "@statewalker/core.sdk";
import l10n from "@statewalker/system.l10n";
import { ID as L10N } from "@statewalker/system.l10n/api";
import workbench from "@statewalker/system.workbench";
import { ID as WORKBENCH } from "@statewalker/system.workbench/api";

export const pageApp: Application = {
  id: "org.example.page.app",
  version: "0.0.0",
  title: "Page",
  fragments: [L10N, WORKBENCH],
};

export const catalog = newCatalog([pageApp], [l10n, workbench]);
export default catalog;
