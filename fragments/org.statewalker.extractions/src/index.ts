// The extractions fragment (statewalker/statewalker-root#1266). Now it only names the package: what
// it has is a function other code calls (./extract). Its commands, its job and its tables come with
// statewalker/statewalker-root#1268.

import { defineFragment } from "@statewalker/core.sdk";
import { ID } from "./api.js";

export default defineFragment({
  id: ID,
  title: "Extractions",
  contributes: [],
});
