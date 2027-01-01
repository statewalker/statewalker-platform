// What the SQL fragment's host-run test application runs: this fragment and what it requires, from
// the packages' dist/ (node runs this folder's scripts).

import { type Application, newCatalog, withServer } from "@statewalker/core.sdk";
import sqlRuntime from "@statewalker/fragment.sql-tables";
import { server as sqlServer } from "@statewalker/fragment.sql-tables/server";
import filesRuntime from "@statewalker/system.files";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";

const files = withServer(filesRuntime, filesServer);
const sql = withServer(sqlRuntime, sqlServer);
const fragments = [l10n, workbench, files, sql];

/** The runtime the scenario creates. */
export const RT = "alice/sql";

export const sqlApp: Application = {
  id: "org.statewalker.sql-tables.on-hosts",
  version: "1.0.0",
  title: "SQL on hosts (tests)",
  fragments: fragments.map((f) => f.id),
  hosting: { crossOriginIsolated: true },
};

export const catalog = newCatalog([sqlApp], fragments);
