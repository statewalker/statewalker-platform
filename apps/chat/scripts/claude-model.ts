// The Claude CLI as a model: an OpenAI-compatible endpoint on this machine that hands each request
// to `claude -p`, so that the application's own code asks a real model without a provider's key.
// For tests and trials only: it runs under the sign-in of whoever starts it, and is theirs alone.
//
//   node scripts/claude-model.ts [port] [model] [dollars]     then, in the application's settings:
//   provider "openai", endpoint "http://127.0.0.1:<port>/v1", any key, any model name

import { spawn } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export interface ClaudeOptions {
  /** The program and its first arguments (`["claude"]`). */
  command?: string[];
  /** The CLI's `--model` ("sonnet"). */
  model?: string;
  port?: number;
  /** Requests are refused once the CLI's own estimates add up to this many dollars (2). */
  budget?: number;
  /** How many CLIs run at once (3). */
  atOnce?: number;
}
export interface ClaudeModel {
  /** Its address, with the "/v1". */
  base: string;
  /** What it was asked, and what that cost by the CLI's estimate. */
  spent: { requests: number; dollars: number };
  close(): void;
}

interface Message {
  role: string;
  content?: string | { text?: string }[] | null;
  tool_calls?: { function: { name: string; arguments: string } }[];
}
interface Asked {
  model?: string;
  stream?: boolean;
  messages: Message[];
  tools?: { function: { name: string; description?: string; parameters?: object } }[];
}
interface Reply {
  is_error?: boolean;
  api_error_status?: number | null;
  result?: string;
  structured_output?: { answer?: { tool?: string; arguments?: object; text?: string } };
  total_cost_usd?: number;
  usage?: { input_tokens?: number; output_tokens?: number };
}
class Refused extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

const isSystem = (m: Message) => m.role === "system" || m.role === "developer";
const textOf = ({ content }: Message) =>
  typeof content === "string" ? content : (content ?? []).map((c) => c.text ?? "").join("");

/** The conversation as one prompt: `claude -p` takes a text, not messages. */
function promptOf(messages: Message[]): string {
  const said = messages.filter((m) => !isSystem(m));
  // a prompt that starts with "/" is a command to the CLI
  if (said.length === 1 && said[0] && !/^\s*\//.test(textOf(said[0]))) return textOf(said[0]);
  const lines = said.map((m) =>
    [
      `<${m.role}>`,
      textOf(m),
      ...(m.tool_calls ?? []).map((c) => `Called ${c.function.name} ${c.function.arguments}`),
      `</${m.role}>`,
    ]
      .filter(Boolean)
      .join("\n"),
  );
  return `The conversation so far:\n\n${lines.join("\n")}\n\nGive the assistant's next answer.`;
}

/** The schema of an answer: a call of one of the tools, or a text. */
function schemaOf(tools: NonNullable<Asked["tools"]>): object {
  const object = (properties: object) => ({
    type: "object",
    properties,
    required: Object.keys(properties),
  });
  return object({
    answer: {
      anyOf: [
        ...tools.map(({ function: f }) => ({
          ...object({
            tool: { const: f.name },
            arguments: f.parameters ?? { type: "object" },
          }),
          description: f.description ?? "",
        })),
        object({ text: { type: "string" } }),
      ],
    },
  });
}

/** Runs the CLI in a folder of its own, with none of its tools and nobody's settings. */
async function ask(
  command: string[],
  model: string,
  asked: Asked,
  folder: string,
  slot: number,
): Promise<Reply> {
  const tools = asked.tools ?? [];
  const system = asked.messages.filter(isSystem).map(textOf);
  if (tools.length)
    system.push('To call a tool, answer with its name as "tool" and its "arguments".');
  const file = join(folder, `system-${slot}.txt`);
  await writeFile(file, system.join("\n\n") || "Answer the question.");
  const [program = "claude", ...first] = command;
  const child = spawn(
    program,
    [
      ...first,
      ...["-p", "--output-format", "json", "--model", model, "--tools", ""],
      ...["--system-prompt-file", file, "--no-session-persistence"],
      ...["--strict-mcp-config", "--setting-sources", "", "--restricted"],
      ...(tools.length ? ["--json-schema", JSON.stringify(schemaOf(tools))] : []),
    ],
    {
      cwd: folder,
      // else an "@/path" anywhere in a prompt sends that file of this machine to the model
      env: { ...process.env, CLAUDE_CODE_DISABLE_ATTACHMENTS: "1" },
      stdio: ["pipe", "pipe", "pipe"],
      timeout: 5 * 60_000,
    },
  );
  let out = "";
  let err = "";
  child.stdout.setEncoding("utf8").on("data", (d) => {
    out += d;
  });
  child.stderr.setEncoding("utf8").on("data", (d) => {
    err += d;
  });
  child.stdin.on("error", () => {}); // it ended without reading: what it printed tells why
  child.stdin.end(promptOf(asked.messages));
  await new Promise<void>((done, failed) => {
    child.on("error", (e) => failed(new Refused(`${program} did not start: ${e.message}`)));
    child.on("close", () => done());
  });
  try {
    return JSON.parse(out);
  } catch {
    throw new Refused(`${program} gave no answer: ${(err || out).trim().slice(0, 500)}`);
  }
}

export async function serveClaude(options: ClaudeOptions = {}): Promise<ClaudeModel> {
  const { command = ["claude"], model = "sonnet", budget = 2, atOnce = 3 } = options;
  const folder = await mkdtemp(join(tmpdir(), "claude-model-"));
  const spent = { requests: 0, dollars: 0 };
  const free = Array.from({ length: atOnce }, (_, i) => i);
  const waiting: ((slot: number) => void)[] = [];

  async function answer(asked: Asked): Promise<Reply> {
    const slot = free.pop() ?? (await new Promise<number>((r) => waiting.push(r)));
    try {
      if (spent.dollars >= budget) throw new Refused(`The budget of $${budget} is spent`);
      spent.requests++;
      const reply = await ask(command, model, asked, folder, slot);
      spent.dollars += reply.total_cost_usd ?? 0;
      if (reply.is_error) throw new Refused(reply.result ?? "", reply.api_error_status ?? 400);
      return reply;
    } finally {
      const next = waiting.shift();
      if (next) next(slot);
      else free.push(slot);
    }
  }

  let count = 0;
  const server = createServer(async (req, res) => {
    const json = (status: number, body: object) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    try {
      // a web page open in this machine's browser reaches this port too: it is not to spend here
      if (req.headers.origin || !/^(127\.0\.0\.1|localhost):\d+$/.test(req.headers.host ?? ""))
        throw new Refused("Not for web pages", 403);
      if (req.method === "GET" && req.url?.endsWith("/models"))
        return json(200, { object: "list", data: [{ id: model, object: "model" }] });
      if (req.method !== "POST" || !req.url?.endsWith("/chat/completions"))
        throw new Refused(`There is no ${req.url}`, 404);
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const asked = JSON.parse(Buffer.concat(chunks).toString()) as Asked;
      const reply = await answer(asked);
      const said = reply.structured_output?.answer;
      const id = `claude-${++count}`;
      const call = said?.tool && {
        index: 0,
        id: `call-${id}-${Date.now()}`,
        type: "function",
        function: { name: said.tool, arguments: JSON.stringify(said.arguments ?? {}) },
      };
      const message = call
        ? { role: "assistant", content: null, tool_calls: [call] }
        : { role: "assistant", content: said?.text ?? reply.result ?? "" };
      const finish_reason = call ? "tool_calls" : "stop";
      const input = reply.usage?.input_tokens ?? 0;
      const output = reply.usage?.output_tokens ?? 0;
      const usage = {
        prompt_tokens: input,
        completion_tokens: output,
        total_tokens: input + output,
      };
      const base = { id, created: Math.floor(Date.now() / 1000), model: asked.model ?? model };
      if (!asked.stream)
        return json(200, {
          ...base,
          object: "chat.completion",
          choices: [{ index: 0, message, finish_reason }],
          usage,
        });
      // the whole answer in one piece: the CLI is asked for its end, not its words as they come
      const chunk = (more: object) =>
        res.write(
          `data: ${JSON.stringify({ ...base, object: "chat.completion.chunk", ...more })}\n\n`,
        );
      res.writeHead(200, { "content-type": "text/event-stream" });
      chunk({ choices: [{ index: 0, delta: message, finish_reason: null }] });
      chunk({ choices: [{ index: 0, delta: {}, finish_reason }], usage });
      res.end("data: [DONE]\n\n");
    } catch (e) {
      json(e instanceof Refused ? e.status : 400, { error: { message: (e as Error).message } });
    }
  });
  await new Promise<void>((done, failed) => {
    server.once("error", failed);
    server.listen(options.port ?? 0, "127.0.0.1", done);
  });
  return {
    base: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
    spent,
    close: () => void server.close(),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [port = "8790", model = "sonnet", dollars = "5"] = process.argv.slice(2);
  const budget = Number(dollars);
  if (!(budget > 0)) throw new Error(`Not an amount of dollars: ${dollars}`);
  const { base } = await serveClaude({ port: Number(port), model, budget });
  console.log(`The Claude CLI (${model}) answers at ${base}, until it has spent about $${budget}`);
}
