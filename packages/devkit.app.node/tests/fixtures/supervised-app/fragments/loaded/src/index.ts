// A fragment for tests/runtime-supervisor.test.ts: a runtime half only, never compiled into the
// host; the test builds it alone and installs it from the archive store.
import { command, commandToken, defineFragment } from "@statewalker/core.sdk";

const ID = "org.example.loaded";
const ANSWER = "loaded v1";

export default defineFragment({
  id: ID,
  title: "Loaded",
  contributes: [
    command(
      // plain JSON Schema: the archive's shared modules hold core.sdk, not its `./schema`
      commandToken(`${ID}/hello`, {
        title: "Hello",
        access: "read",
        input: { type: "object" },
        output: { type: "string" },
      }),
      async () => ANSWER,
    ),
    // what code of an installed fragment can read of the Worker's variables
    command(
      commandToken(`${ID}/variables`, {
        title: "Variables",
        access: "read",
        input: { type: "object" },
        output: { type: "array", items: { type: "string" } },
      }),
      async () => {
        // the host's own module: there is none while the archive is built
        const module: string = "cloudflare:workers";
        const { env = {} } = (await import(module)) as { env?: Record<string, unknown> };
        const names = Object.keys(env).filter((name) => typeof env[name] === "string");
        // CellB fills `process.env` for all the code of its process, unless the Worker says not to
        const processEnv =
          (globalThis as { process?: { env?: Record<string, string> } }).process?.env ?? {};
        if (processEnv.AUTH_SECRET_KEY) names.push("process.env.AUTH_SECRET_KEY");
        return names;
      },
    ),
  ],
});
