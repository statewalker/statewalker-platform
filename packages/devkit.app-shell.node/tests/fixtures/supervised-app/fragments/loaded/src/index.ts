// A fragment for tests/runtime-supervisor.test.ts: a runtime half only, never compiled into the
// host; the test builds it alone and installs it from the archive store.
import { command, commandToken, defineFragment } from "@statewalker/core.kernel";

const ID = "org.example.loaded";
const ANSWER = "loaded v1";

export default defineFragment({
  id: ID,
  title: "Loaded",
  contributes: () => [
    command(
      commandToken<Record<string, never>, string>(`${ID}/hello`, { access: "read" }),
      async () => ANSWER,
      "Hello",
    ),
  ],
});
