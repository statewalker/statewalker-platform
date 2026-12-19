// Commands, the model: every command the running fragments contribute (the template application
// with tally and todos added, on CellB in this tab), run as the reader through the runtime's JSON
// API, and the ones exposed to MCP called as an agent would call them: `tools/call` on the
// runtime's MCP server, under the same access check.
import { toolName } from "@statewalker/core.kernel";
import { startComposition } from "./composition-model.ts";
import { MCP_META, mcpHeaders } from "./hello-exchanges.ts";

type Json = Record<string, unknown>;

export interface PaletteEntry {
  id: string;
  /** The fragment that contributes it. */
  source: string;
  title?: string;
  /** Its MCP tool's name, when it is exposed to agents. */
  tool?: string;
  /** Arguments to start from: one example value per required string of its input schema. */
  example: Json;
}

/** Example values for the strings the template's commands take. */
const SAMPLES: Record<string, string> = { name: "Ada", text: "Write the docs" };

function exampleOf(schema: Json | undefined): Json {
  const properties = (schema?.properties ?? {}) as Record<string, { type?: string }>;
  const required = (schema?.required ?? []) as string[];
  return Object.fromEntries(
    required
      .filter((k) => properties[k]?.type === "string")
      .map((k) => [k, SAMPLES[k] ?? "example"]),
  );
}

export async function startCommands() {
  const app = await startComposition();
  await app.install("org.statewalker.tally");
  await app.install("org.statewalker.todos");
  const { host, runtime } = app;
  const commands = (await host.api("runtime", runtime, "commands")) as {
    id: string;
    source: string;
    title?: string;
  }[];
  const tools = (await host.api("runtime", runtime, "tools")) as {
    name: string;
    inputSchema?: Json;
  }[];
  const toolOf = (id: string) => tools.find((t) => t.name === toolName(id));
  const palette: PaletteEntry[] = commands.map((c) => {
    const tool = toolOf(c.id);
    return { ...c, tool: tool?.name, example: exampleOf(tool?.inputSchema) };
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
