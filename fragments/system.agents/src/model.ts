// One-shot requests of the owner's model (statewalker/statewalker-root#944): the `Model` adapter a
// fragment running its own loop steps (the wiki's ask, fsm-process's agent states). Each request
// goes through the harness's model gateway (statewalker-ai's `ModelGateway`), in this runtime: the
// owner's provider, endpoint and model from their own settings, their key from their vault, bound
// to the gateway and the endpoint's host alone, and cut out of any error the provider answers. No
// harness session and none of its tools: the fragment's tools go to the model as tool definitions,
// and the fragment runs what the model calls. The step's messages are text, so a tool call and its
// result reach the model as the conversation's text (the agent's, then the user's side).

import type { ModelMessage, ResolvedSecret } from "@statewalker/ai-environment";
import type { Workspace } from "@statewalker/core.kernel";
import { hasOwnerKey, ownerKey, ownerModel, SECRET } from "./agents.js";
import { ID, type ModelApi, type ModelStep, type ModelStepAnswer } from "./api.js";

/** The provider's id in the request's catalog. */
const PROVIDER = "owner";
/** The most a one-shot answer may take. */
const MAX_TOKENS = 4096;

const EMPTY_USAGE = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};

type Text = { type: "text"; text: string };
type Turn =
  | { role: "user"; content: Text[]; timestamp: number }
  | (Omit<ModelMessage, "content"> & { content: Text[] });

/** The step as pi-ai's context: its system messages and tools as the leading system message, the
 * rest as user and assistant turns (consecutive messages of one side joined, as providers want
 * them alternating); a tool's result is the user's side. */
export function contextOf(step: ModelStep, model: string): { messages: unknown[] } {
  const system = step.messages
    .filter((m) => m.role === "system")
    .map((m) => m.text)
    .join("\n\n");
  const tools = (step.tools ?? []).map((t) => ({
    name: t.name,
    description: t.description ?? "",
    parameters: (t.input as object | undefined) ?? { type: "object", properties: {} },
  }));
  const turns: Turn[] = [];
  for (const m of step.messages) {
    if (m.role === "system") continue;
    const text = m.role === "tool" ? `Tool result: ${m.text}` : m.text;
    const role = m.role === "agent" ? "assistant" : "user";
    const last = turns.at(-1);
    if (last?.role === role) {
      (last.content[0] as Text).text += `\n\n${text}`;
      continue;
    }
    turns.push(
      role === "user"
        ? { role, content: [{ type: "text", text }], timestamp: 0 }
        : {
            role,
            content: [{ type: "text", text }],
            api: "",
            provider: PROVIDER,
            model,
            usage: EMPTY_USAGE,
            stopReason: "stop",
            timestamp: 0,
          },
    );
  }
  const head =
    system || tools.length
      ? [
          {
            role: "system",
            content: system,
            ...(tools.length ? { toolsAdded: tools } : {}),
            timestamp: 0,
          },
        ]
      : [];
  return { messages: [...head, ...turns] };
}

/** The model's message as the step's answer. */
export function answerOf(message: ModelMessage): ModelStepAnswer {
  if (message.stopReason === "error" || message.stopReason === "aborted")
    throw new Error(message.errorMessage || "the model did not answer");
  const parts = (message.content ?? []) as {
    type?: string;
    text?: string;
    name?: string;
    arguments?: unknown;
  }[];
  const text = parts
    .filter((p) => p.type === "text" && typeof p.text === "string")
    .map((p) => p.text)
    .join("");
  const toolCalls = parts
    .filter((p) => p.type === "toolCall" && typeof p.name === "string")
    .map((p) => ({
      name: String(p.name),
      ...(p.arguments !== undefined ? { args: p.arguments } : {}),
    }));
  return { ...(text ? { text } : {}), ...(toolCalls.length ? { toolCalls } : {}) };
}

export function model(workspace: Workspace): ModelApi {
  return {
    async ready() {
      return !!(await ownerModel(workspace)) && (await hasOwnerKey(workspace));
    },

    async step(step, options) {
      const chosen = await ownerModel(workspace);
      if (!chosen) throw new Error("The owner has not chosen a model provider");
      const key = await ownerKey(workspace);
      if (!key) throw new Error("The owner has not set the model provider's key");
      // loaded on the first step: the gateway and its provider clients stay out of the runtime
      // until a fragment asks the model
      const { MODEL_GATEWAY_PLUGIN, ModelGateway, redactSecrets, resolveModels } = await import(
        "@statewalker/ai-environment"
      );
      const id = `${PROVIDER}/${chosen.model}`;
      const { catalog, problems } = resolveModels([
        {
          level: "user",
          config: {
            providers: [
              { id: PROVIDER, api: chosen.api, baseUrl: chosen.endpoint, secret: SECRET },
            ],
            models: [{ id, maxTokens: MAX_TOKENS }],
            default: id,
          },
        },
      ]);
      if (!catalog.models[id]) throw new Error(problems.join("; ") || `no model ${id}`);
      const secret: ResolvedSecret = {
        name: SECRET,
        level: "user",
        value: key,
        bindings: { plugins: [MODEL_GATEWAY_PLUGIN], hosts: [chosen.host] },
      };
      const gateway = new ModelGateway({
        secrets: async (name) => (name === SECRET ? secret : undefined),
        meter: { record: () => undefined },
      });
      const { message } = await gateway.request(
        { catalog, model: id, fallbacks: [] },
        { context: contextOf(step, chosen.model), maxTokens: MAX_TOKENS },
        () => true,
        { session: ID, user: options?.caller ?? "", project: "" },
      );
      // the key never goes back, even when the provider echoes it (in the text or a call's args)
      const answer = answerOf(message);
      const cut = (text: string) => redactSecrets(text, [secret]);
      return {
        ...(answer.text !== undefined ? { text: cut(answer.text) } : {}),
        ...(answer.toolCalls
          ? {
              toolCalls: answer.toolCalls.map((c) => ({
                name: cut(c.name),
                ...(c.args !== undefined ? { args: JSON.parse(cut(JSON.stringify(c.args))) } : {}),
              })),
            }
          : {}),
      };
    },
  };
}
