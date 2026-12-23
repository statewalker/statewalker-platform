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
    // what code of an installed fragment gets when it calls the host's objects itself: each call
    // `[binding, object, method, ...args]`, answered "ok" or with the refusal
    command(
      commandToken(`${ID}/reach`, {
        title: "Reach",
        access: "read",
        input: { type: "object" },
        output: { type: "array", items: { type: "string" } },
      }),
      async (_ctx, input: unknown) => {
        const { calls } = input as { calls: [string, string, string, ...unknown[]][] };
        const module: string = "cloudflare:workers";
        type Stub = { call(name: string, method: string, args: unknown[]): Promise<unknown> };
        const { env } = (await import(module)) as { env: Record<string, Stub | undefined> };
        const out: string[] = [];
        for (const [binding, name, method, ...args] of calls)
          try {
            const stub = env[binding];
            if (!stub) out.push("no binding");
            else {
              await stub.call(name, method, args);
              out.push("ok");
            }
          } catch (e) {
            out.push((e as Error).message);
          }
        return out;
      },
    ),
  ],
});
