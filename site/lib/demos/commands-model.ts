// Commands, the model: the commands of hello, tally and todos (the template application with the
// last two added, on CellB in this tab), run as the reader through the runtime's JSON
// API, and the ones exposed to MCP called as an agent would call them: `tools/call` on the
// runtime's MCP server, under the same access check.
import { toolName } from "@statewalker/core.sdk";
import { startComposition } from "./composition-model.ts";
import { MCP_META, mcpHeaders } from "./hello-exchanges.ts";

type Json = Record<string, unknown>;

export interface PaletteEntry {
  id: string;
  /** The fragment that contributes it. */
  source: string;
  /** The title its contract gives it. */
  title: string;
  /** Its MCP tool's name, when it is exposed to agents. */
  tool?: string;
  /** Arguments it answers as they are. */
  example: Json;
  /** Its answer in one sentence. */
  say: (value: Json) => string;
}

const todos = (v: Json) => {
  const items = v.items as string[];
  return items.length ? `The list has: ${items.join(", ")}.` : "The list is empty.";
};
const tally = (v: Json) => `The count is ${v.count}.`;

/** The commands the demo offers, in this order. The runtime answers more: the ones that open a
 * view or ask on the workbench's page are left out, as the demo does not draw that page. */
const OFFERED: Record<string, Pick<PaletteEntry, "example" | "say">> = {
  "org.statewalker.todos/add": { example: { text: "Write the docs" }, say: todos },
  "org.statewalker.todos/list": { example: {}, say: todos },
  "org.statewalker.todos/clear": { example: { confirm: false }, say: () => "The list is empty." },
  "org.statewalker.tally/increment": { example: {}, say: tally },
  "org.statewalker.tally/count": { example: {}, say: tally },
  "org.statewalker.tally/reset": { example: {}, say: () => "The count is back to 0." },
  "org.statewalker.hello/greet": { example: { name: "Ada" }, say: (v) => String(v.message) },
  "org.statewalker.hello/greetings": {
    example: {},
    say: (v) => (v.count ? `${v.count} so far, the last to ${v.last}.` : "Nobody greeted yet."),
  },
  "org.statewalker.hello/greet-later": {
    example: { name: "Grace", seconds: 3 },
    say: () => "A job has started. Run Greetings when the wait is over: the count is one higher.",
  },
};

export async function startCommands() {
  const app = await startComposition();
  await app.install("org.statewalker.tally");
  await app.install("org.statewalker.todos");
  const { host, runtime } = app;
  const commands = (await host.api("runtime", runtime, "commands")) as {
    id: string;
    source: string;
    title: string;
  }[];
  const tools = (await host.api("runtime", runtime, "tools")) as { name: string }[];
  const toolOf = (id: string) => tools.find((t) => t.name === toolName(id));
  const palette: PaletteEntry[] = Object.entries(OFFERED).map(([id, offered]) => {
    const command = commands.find((c) => c.id === id);
    if (!command) throw new Error(`The runtime has no command "${id}"`);
    return { ...command, ...offered, tool: toolOf(id)?.name };
  });

  let rpc = 0;
  return {
    host,
    runtime,
    palette,
    /** Runs a command as the reader: the JSON API's `api/run`. */
    async run(id: string, args: Json) {
      try {
        return { ok: true as const, value: await host.api("runtime", runtime, "run", id, args) };
      } catch (e) {
        return { ok: false as const, error: String((e as Error).message ?? e) };
      }
    },
    /** Calls the same command as an agent: MCP's `tools/call` on the runtime's MCP server. */
    async agent(id: string, args: Json) {
      const tool = toolOf(id);
      if (!tool) throw new Error(`${id} is not exposed to agents`);
      const request = {
        jsonrpc: "2.0",
        id: ++rpc,
        method: "tools/call",
        params: { name: tool.name, arguments: args, _meta: MCP_META },
      };
      const { json } = await host.request(
        `/runtimes/${runtime}/mcp`,
        request,
        "alice",
        mcpHeaders("tools/call", request.params),
      );
      const result = (json as { result?: { content?: { text: string }[]; isError?: boolean } })
        .result;
      return {
        request,
        response: json,
        ok: !result?.isError,
        text: result?.content?.[0]?.text ?? "",
      };
    },
  };
}
