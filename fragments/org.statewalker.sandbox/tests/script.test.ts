// A run of a user's script: its one binding, a refusal's code, and an exception of its own.
import type { WorkerModule } from "@statewalker/cellb";
import { expect, it } from "vitest";
import type { BrokerClient } from "../client/broker-client.js";
import { BrokerError } from "../client/protocol.js";
import { runScript } from "../client/script.js";

const broker = {
  call: async (command: string, input: unknown) => {
    if (command === "refused") throw new BrokerError({ code: "forbidden", message: "not granted" });
    return { command, input };
  },
  listFiles: async (path: string) => [path],
} as unknown as BrokerClient;

interface Env {
  BROKER: BrokerClient & { listFiles(path?: string): Promise<unknown> };
}
const run = async (fetch: (request: Request, env: Env) => unknown) => {
  const { status, body } = await runScript(broker, {
    default: { fetch },
  } as unknown as WorkerModule);
  return { status, body };
};

it("gives the script one binding, the broker's", async () => {
  const answer = await run(async (_request, env) =>
    Response.json({
      env: Object.keys(env),
      call: await env.BROKER.call("list", { a: 1 }),
      files: await env.BROKER.listFiles(),
    }),
  );
  expect(answer).toEqual({
    status: 200,
    body: { env: ["BROKER"], call: { command: "list", input: { a: 1 } }, files: ["/"] },
  });
});

it("rejects a refused call with its code", async () => {
  const answer = await run(async (_request, env) => {
    try {
      return Response.json(await env.BROKER.call("refused"));
    } catch (error) {
      const { code, message } = error as BrokerError;
      return Response.json({ code, message });
    }
  });
  expect(answer.body).toEqual({ code: "forbidden", message: "not granted" });
});

it("answers with what the script throws, and refuses a module with no fetch", async () => {
  const thrown = await run(() => {
    throw new TypeError("boom");
  });
  expect(thrown).toEqual({ status: 500, body: "TypeError: boom" });
  await expect(runScript(broker, { default: {} } as unknown as WorkerModule)).rejects.toThrow(
    "has no fetch",
  );
});
