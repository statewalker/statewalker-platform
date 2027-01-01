// The request a step of the owner's model makes (statewalker/statewalker-root#944), in the fragment's
// own server part, where the provider clients live: through the harness's model gateway
// (statewalker-ai's `ModelGateway`), the owner's key bound to the gateway and the endpoint's host
// alone, and cut out of the answer and of any error. The runtime half says which model and gives the
// key for the one request (model.ts); nothing of either is kept here. The step's messages are text,
// so a tool call and its result reach the model as the conversation's text (the agent's, then the
// user's side).

import type { ModelMessage, ResolvedSecret } from "@statewalker/ai-environment";
import {
  ANSWER_TOKENS,
  ID,
  MAX_ANSWER_TOKENS,
  type ModelStep,
  type ModelStepAnswer,
  type ModelUse,
} from "./api.js";
import { SECRET } from "./vars.js";

/** The provider's id in the request's catalog. */
const PROVIDER = "owner";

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
export function answerOf(
  message: ModelMessage,
  cut: (text: string) => string = (text) => text,
): ModelStepAnswer {
  if (message.stopReason === "error" || message.stopReason === "aborted")
    throw new Error(cut(message.errorMessage || "the model did not answer"));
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
  return {
    ...(text ? { text } : {}),
    ...(toolCalls.length ? { toolCalls } : {}),
    ...(message.stopReason === "length" ? { cut: true as const } : {}),
  };
}

/** The owner's model a step is sent to, the key for this one request, and who it is for. */
export interface ModelTarget {
  api: "anthropic-messages" | "openai-completions";
  endpoint: string;
  /** The endpoint's host, the only one the key may go to. */
  host: string;
  model: string;
  key: string;
  user: string;
  /** The most tokens the answer may have. */
  maxTokens?: number;
}

/** The tokens of one request: what it read (from the provider's cache too) and what it wrote. */
function useOf({ usage }: ModelMessage): ModelUse {
  const { input = 0, output = 0, cacheRead = 0, cacheWrite = 0 } = usage ?? {};
  return { input: input + cacheRead + cacheWrite, output, cached: cacheRead, requests: 1 };
}

/** One request of the owner's model; `used` gets its tokens, also when its answer is a failure. */
export async function requestModel(
  target: ModelTarget,
  step: ModelStep,
  used: (use: ModelUse) => void,
): Promise<ModelStepAnswer> {
  // loaded on the first step: an instance that only keeps sessions does without them
  const { MODEL_GATEWAY_PLUGIN, ModelGateway, redactSecrets, resolveModels } = await import(
    "@statewalker/ai-environment"
  );
  const id = `${PROVIDER}/${target.model}`;
  const asked = Math.floor(target.maxTokens ?? 0);
  const maxTokens = asked > 0 ? Math.min(asked, MAX_ANSWER_TOKENS) : ANSWER_TOKENS;
  const { catalog, problems } = resolveModels([
    {
      level: "user",
      config: {
        providers: [{ id: PROVIDER, api: target.api, baseUrl: target.endpoint, secret: SECRET }],
        models: [{ id, maxTokens }],
        default: id,
      },
    },
  ]);
  if (!catalog.models[id]) throw new Error(problems.join("; ") || `no model ${id}`);
  const secret: ResolvedSecret = {
    name: SECRET,
    level: "user",
    value: target.key,
    bindings: { plugins: [MODEL_GATEWAY_PLUGIN], hosts: [target.host] },
  };
  const gateway = new ModelGateway({
    secrets: async (name) => (name === SECRET ? secret : undefined),
    meter: { record: () => undefined },
  });
  const { message } = await gateway.request(
    { catalog, model: id, fallbacks: [] },
    { context: contextOf(step, target.model), maxTokens },
    () => true,
    { session: ID, user: target.user, project: "" },
  );
  const use = useOf(message);
  used(use);
  // the key never goes back, even when the provider echoes it (in the text or a call's args)
  const cut = (text: string) => redactSecrets(text, [secret]);
  const answer = answerOf(message, cut);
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
    ...(answer.cut ? { cut: answer.cut } : {}),
    used: use,
  };
}
