import { defineFragment, Views } from "@statewalker/core.kernel";
import { L10n } from "@statewalker/system.l10n/api";
import { ID } from "./api.js";

export default defineFragment({
  id: ID,
  version: "1.0.0",
  title: "Jobs",
  requires: [L10n, Views],
  contributes: () => [],
});
