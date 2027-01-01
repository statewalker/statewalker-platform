// A stand-in for a model in a scenario on the browser host: what it answers is the scenario's.

import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { servePageFiles } from "@statewalker/core.host/page";
import { createVault, vaultAgent } from "@statewalker/core.shell.browser/vault";
import type { HostRun } from "@statewalker/devkit.app.node/hosts";
import { RT } from "./code-studio.ts";

// biome-ignore lint/suspicious/noExplicitAny: a command's answer
type Json = any;
type Message = { role: string; content?: unknown };
/** What the model does next: a command to run, or its last words. */
export type Next = { command: string; args: object } | string;

/** The model, as an OpenAI-compatible endpoint: `next` says what it does after `results`, the answers
 * of the commands it ran for the message `asked`; `seen` takes each. */
export async function serveModel(next: (asked: string, results: string[]) => Next, seen: string[]) {
  const headers = {
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "*",
    "access-control-allow-methods": "GET, POST, OPTIONS",
  };
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    if (req.method !== "POST") {
      res.writeHead(200, { ...headers, "content-type": "application/json" });
      res.end(JSON.stringify({ object: "list", data: [{ id: "stand-in", object: "model" }] }));
      return;
    }
    const { messages } = JSON.parse(String(Buffer.concat(chunks))) as { messages: Message[] };
    const text = ({ content }: Message) =>
      typeof content === "string"
        ? content
        : ((content ?? []) as { text?: string }[]).map((x) => x.text ?? "").join("");
    const from = messages.findLastIndex((x) => x.role === "user" && !text(x).startsWith(APPROVED));
    // what a call answers that waited for the person comes as theirs, after its tool said that it waits
    const results = messages
      .slice(from)
      .map(text)
      .filter((x, i) => messages[from + i]?.role === "tool" || x.startsWith(APPROVED))
      .filter((x) => !x.startsWith("waiting on"))
      .map((x) => x.replace(APPROVED, ""));
    let does: Next;
    try {
      does = next(text(messages[from] ?? { role: "user" }), results);
    } catch (e) {
      does = String(e);
    }
    seen.push(typeof does === "string" ? does : `${does.command} ${JSON.stringify(does.args)}`);
    const delta =
      typeof does === "string"
        ? { role: "assistant", content: does }
        : {
            role: "assistant",
            tool_calls: [
              {
                index: 0,
                id: `call-${seen.length}`,
                type: "function",
                function: { name: "run_command", arguments: JSON.stringify(does) },
              },
            ],
          };
    const chunk = (delta: object, finish_reason: string | null) =>
      `data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 0, model: "stand-in", choices: [{ index: 0, delta, finish_reason }] })}\n\n`;
    res.writeHead(200, { ...headers, "content-type": "text/event-stream" });
    res.end(
      `${chunk(delta, null)}${chunk({}, typeof does === "string" ? "stop" : "tool_calls")}data: [DONE]\n\n`,
    );
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as AddressInfo;
  return { base: `http://127.0.0.1:${port}/v1`, close: () => server.close() };
}

const APPROVED = "[Result of an approved action] ";
const PASSWORD = "correct horse";

/** Runs commands as the page's own person. */
export const runIn =
  (page: NonNullable<HostRun["page"]>["page"]) =>
  (id: string, args: object = {}) =>
    page.evaluate(([rt, id, args]) => (window as Json).pm.call("runtime", rt, "run", id, args), [
      RT,
      id,
      args,
    ] as const) as Promise<Json>;

/** Gives the owner's key and chooses the model served at `base`. */
export async function chooseModel(h: HostRun, base: string): Promise<void> {
  if (!h.page) throw new Error("no page");
  const run = runIn(h.page.page);
  const { header } = await createVault(PASSWORD);
  await h.api("profile", "alice", "vaultCreate", header);
  servePageFiles(
    (await h.connect(RT, "storage")) as never,
    async () => {
      throw new Error("no storages here");
    },
    vaultAgent(async () => PASSWORD),
  );
  await run("system.agents/set-key", { key: "stand-in" });
  for (const [key, value] of Object.entries({
    provider: "openai",
    endpoint: base,
    model: "stand-in",
  }))
    await run("system.workbench/set-setting", {
      key: `system.agents/${key}`,
      value,
      scope: "user",
    });
}
