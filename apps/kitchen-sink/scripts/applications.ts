// The catalog of a server with three applications side by side: the notes, the code studio and the
// kitchen sink, whose fragments are all in the kitchen sink's own catalog. scripts/build.ts
// (`applicationsApp`) builds the server, scripts/users.ts works in it. What is deployed has the
// kitchen sink alone (catalog.ts).
import { newCatalog } from "@statewalker/core.sdk";
import { codeStudioApp } from "../../code-studio/application.ts";
import { notesApp } from "../../notes/application.ts";
import { kitchenSinkApp } from "../application.ts";
import kitchenSink from "../catalog.ts";

export const catalog = newCatalog(
  [kitchenSinkApp, notesApp, codeStudioApp],
  [...kitchenSink.fragments.values()],
  [...kitchenSink.features.values()],
);

export default catalog;
