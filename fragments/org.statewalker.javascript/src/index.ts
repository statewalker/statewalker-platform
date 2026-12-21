// PROTOTYPE fragment: JavaScript and TypeScript sources as views (statewalker-root#705). Views
// only, no server half: they run in the app runtime, over the files fragment's text view.

import { defineFragment } from "@statewalker/core.kernel";
import { Text } from "@statewalker/system.files/api";
import { ID } from "./api.js";
import { views } from "./views.js";

export default defineFragment({
  id: ID,
  title: "JavaScript",
  requires: [Text],
  contributes: views(),
});
