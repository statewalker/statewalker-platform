// The storage backends this application enables beside each host's own: here, one of a name only.
import { registerFilesBackend } from "@statewalker/core.sdk/files";

registerFilesBackend("fixture", () => {
  throw new Error("The fixture's backend opens nothing");
});
