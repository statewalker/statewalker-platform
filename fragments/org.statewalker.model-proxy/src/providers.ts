// The providers a step can go to (statewalker-platform#389): the session's own step format at
// any endpoint, the Claude API (Anthropic Messages, through the official SDK) and any
// OpenAI-compatible chat completions endpoint. Each turns a `Step` into its provider's request and
// the provider's answer back into a `StepAnswer`. The session's events are plain text, so the
// transcript is rebuilt from them: a `tool` message (`<command id> <json arguments>`, the agent's
// call) followed by a `result` message becomes the provider's own tool call and its result, with
// ids made up for the request; a result without its call stays text. Tool names are the
// provider's (`[a-zA-Z0-9_-]{1,64}`): each command id gets one for the request, and the answer's
// calls are named back by the same table.

import Anthropic from "@anthropic-ai/sdk";
import type { Step, StepAnswer } from "./api.js";

/** The kinds of provider an endpoint speaks. */
export const PROVIDERS = ["step", "anthropic", "openai"] as const;
export type ProviderKind = (typeof PROVIDERS)[number];
export const isProvider = (v: unknown): v is ProviderKind =>
  typeof v === "string" && (PROVIDERS as readonly string[]).includes(v);

/** Where a kind's steps go when no endpoint is set (the step format has no default). */
export const DEFAULT_ENDPOINTS: Partial<Record<ProviderKind, string>> = {
  anthropic: "https://api.anthropic.com",
  openai: "https://api.openai.com/v1/chat/completions",
};
/** The model a kind uses when none is set (an OpenAI-compatible endpoint needs one named). */
export const DEFAULT_MODELS: Partial<Record<ProviderKind, string>> = {
  anthropic: "claude-opus-5-5",
};

/** A provider's request, made from the user's settings and key. */
export interface ProviderCall {
  kind: ProviderKind;
  endpoint: string;
  model: string;
  key: string;
}

/** A failure reported by its status alone: the provider's body never reaches the session. */
export class ProviderError extends Error {}

const failed = (status?: number) =>
  new ProviderError(
    status ? `The model provider answered ${status}` : "The model provider could not be reached",
  );

/** No redirect is followed (a 3xx is a failure): the key goes to the endpoint the owner set only. */
const noRedirects: typeof fetch = (input, init) => fetch(input, { ...init, redirect: "manual" });

// ---- names ------------------------------------------------------------------------------------

/** Provider-safe tool names for command ids, unique within the step, and the way back. */
export function toolNames(ids: string[]) {
  const toName = new Map<string, string>();
  const toId = new Map<string, string>();
  const nameOf = (id: string) => {
    const known = toName.get(id);
    if (known) return known;
    const base = id.replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 60) || "tool";
    let name = base;
    for (let i = 2; toId.has(name); i++) name = `${base.slice(0, 60 - String(i).length)}_${i}`;
    toName.set(id, name);
    toId.set(name, id);
    return name;
  };
  for (const id of ids) nameOf(id);
  return { nameOf, idOf: (name: string) => toId.get(name) ?? name };
}

// ---- the transcript ---------------------------------------------------------------------------

type Block =
  | { type: "text"; text: string }
  | { type: "call"; id: string; name: string; args: unknown }
  | { type: "result"; id: string; text: string };
interface Turn {
  role: "user" | "assistant";
  blocks: Block[];
}

/** A tool message's command id and arguments (`<id> <json>`, as the session writes it). */
function parseCall(text: string): { id: string; args: unknown } {
  const at = text.indexOf(" ");
  const id = at < 0 ? text : text.slice(0, at);
  try {
    return { id, args: at < 0 ? {} : JSON.parse(text.slice(at + 1)) };
  } catch {
    return { id, args: {} };
  }
}

/** The step as the system's text and turns that alternate, the user's first and last. */
export function transcript(step: Step, nameOf: (id: string) => string) {
  const system = step.messages
    .filter((m) => m.role === "system")
    .map((m) => m.text)
    .join("\n\n");
  const rest = step.messages.filter((m) => m.role !== "system");
  const turns: Turn[] = [];
  const add = (role: Turn["role"], block: Block) => {
    const last = turns.at(-1);
    if (last?.role === role) last.blocks.push(block);
    else turns.push({ role, blocks: [block] });
  };
  let calls = 0;
  for (let i = 0; i < rest.length; i++) {
    const m = rest[i];
    if (!m) continue;
    const next = rest[i + 1];
    if (m.role === "tool" && next?.role === "result") {
      const id = `call_${++calls}`;
      const call = parseCall(m.text);
      add("assistant", { type: "call", id, name: nameOf(call.id), args: call.args });
      add("user", { type: "result", id, text: next.text });
      i++;
    } else if (m.role === "user" || m.role === "result")
      add("user", { type: "text", text: m.text });
    else
      add("assistant", { type: "text", text: m.role === "tool" ? `(called ${m.text})` : m.text });
  }
  if (turns[0]?.role !== "user")
    turns.unshift({ role: "user", blocks: [{ type: "text", text: "(the conversation so far)" }] });
  if (turns.at(-1)?.role !== "user")
    turns.push({ role: "user", blocks: [{ type: "text", text: "(continue)" }] });
  return { system, turns };
}

const asObject = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const schemaOf = (input: unknown) =>
  input && typeof input === "object"
    ? (input as Record<string, unknown>)
    : { type: "object", properties: {} };

// ---- the Claude API ---------------------------------------------------------------------------

/** The models that take the server-side refusal fallback (`fallbacks: "default"`). */
const FALLBACK_MODELS = [
  "claude-fable-5-2",
  "claude-fable-5-1",
  "claude-opus-5-5",
  "claude-opus-5",
  "claude-sonnet-5-5",
];

async function anthropicStep(call: ProviderCall, step: Step): Promise<StepAnswer> {
  const names = toolNames(step.tools.map((t) => t.name));
  const { system, turns } = transcript(step, names.nameOf);
  const client = new Anthropic({
    apiKey: call.key,
    baseURL: call.endpoint,
    fetch: noRedirects,
    // one step is one request: a failure is the session's to report, not to repeat
    maxRetries: 0,
    // the runtime may run in a page (CellB in the browser): the key is the user's own there
    dangerouslyAllowBrowser: true,
  });
  const messages: Anthropic.Beta.BetaMessageParam[] = turns.map((t) => ({
    role: t.role,
    content: [
      // a user turn's results come before its text
      ...t.blocks.filter((b) => b.type === "result"),
      ...t.blocks.filter((b) => b.type !== "result"),
    ].map((b): Anthropic.Beta.BetaContentBlockParam => {
      if (b.type === "call")
        return { type: "tool_use", id: b.id, name: b.name, input: asObject(b.args) };
      if (b.type === "result") return { type: "tool_result", tool_use_id: b.id, content: b.text };
      return { type: "text", text: b.text };
    }),
  }));
  let message: Anthropic.Beta.BetaMessage;
  try {
    message = await client.beta.messages.create({
      model: call.model,
      max_tokens: 16000,
      ...(system ? { system } : {}),
      messages,
      ...(step.tools.length
        ? {
            tools: step.tools.map((t) => ({
              name: names.nameOf(t.name),
              ...(t.description ? { description: t.description } : {}),
              input_schema: schemaOf(t.input) as Anthropic.Beta.BetaTool.InputSchema,
            })),
          }
        : {}),
      // a declined request is re-run on the fallback model the API picks, where the model takes one
      ...(FALLBACK_MODELS.includes(call.model)
        ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }
        : {}),
    });
  } catch (e) {
    throw failed(e instanceof Anthropic.APIError ? e.status : undefined);
  }
  if (message.stop_reason === "refusal") return { text: "The model declined to answer." };
  const text = message.content
    .flatMap((b) => (b.type === "text" ? [b.text] : []))
    .join("\n\n")
    .trim();
  const toolCalls = message.content.flatMap((b) =>
    b.type === "tool_use" ? [{ name: names.idOf(b.name), args: b.input }] : [],
  );
  if (message.stop_reason === "max_tokens" && !toolCalls.length)
    return { text: `${text}\n\n(The answer was cut at the model's output limit.)`.trim() };
  return { ...(text ? { text } : {}), ...(toolCalls.length ? { toolCalls } : {}) };
}

// ---- OpenAI-compatible chat completions -------------------------------------------------------

async function openaiStep(call: ProviderCall, step: Step): Promise<StepAnswer> {
  const names = toolNames(step.tools.map((t) => t.name));
  const { system, turns } = transcript(step, names.nameOf);
  const messages: unknown[] = system ? [{ role: "system", content: system }] : [];
  for (const t of turns) {
    const texts = t.blocks.flatMap((b) => (b.type === "text" ? [b.text] : []));
    if (t.role === "assistant") {
      const calls = t.blocks.flatMap((b) => (b.type === "call" ? [b] : []));
      messages.push({
        role: "assistant",
        content: texts.length ? texts.join("\n\n") : null,
        ...(calls.length
          ? {
              tool_calls: calls.map((c) => ({
                id: c.id,
                type: "function",
                function: { name: c.name, arguments: JSON.stringify(c.args ?? {}) },
              })),
            }
          : {}),
      });
    } else {
      for (const b of t.blocks)
        if (b.type === "result")
          messages.push({ role: "tool", tool_call_id: b.id, content: b.text });
      if (texts.length) messages.push({ role: "user", content: texts.join("\n\n") });
    }
  }
  let res: Response;
  try {
    res = await noRedirects(call.endpoint, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${call.key}` },
      body: JSON.stringify({
        model: call.model,
        messages,
        ...(step.tools.length
          ? {
              tools: step.tools.map((t) => ({
                type: "function",
                function: {
                  name: names.nameOf(t.name),
                  ...(t.description ? { description: t.description } : {}),
                  parameters: schemaOf(t.input),
                },
              })),
            }
          : {}),
      }),
    });
  } catch {
    throw failed();
  }
  if (!res.ok) throw failed(res.status);
  let body: unknown;
  try {
    body = JSON.parse(await res.text());
  } catch {
    throw new ProviderError("The model provider's answer is not JSON");
  }
  const choice = asObject((asObject(body).choices as unknown[] | undefined)?.[0]);
  const message = asObject(choice.message);
  const text = typeof message.content === "string" ? message.content.trim() : "";
  const toolCalls = (Array.isArray(message.tool_calls) ? message.tool_calls : []).flatMap((c) => {
    const fn = asObject(asObject(c).function);
    if (typeof fn.name !== "string") return [];
    let args: unknown = {};
    try {
      args = typeof fn.arguments === "string" && fn.arguments ? JSON.parse(fn.arguments) : {};
    } catch {
      args = {};
    }
    return [{ name: names.idOf(fn.name), args }];
  });
  return { ...(text ? { text } : {}), ...(toolCalls.length ? { toolCalls } : {}) };
}

// ---- the session's own step format ------------------------------------------------------------

async function ownStep(call: ProviderCall, step: Step): Promise<StepAnswer> {
  let res: Response;
  try {
    res = await noRedirects(call.endpoint, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${call.key}` },
      body: JSON.stringify({ messages: step.messages, tools: step.tools }),
    });
  } catch {
    throw failed();
  }
  if (!res.ok) throw failed(res.status);
  let answer: StepAnswer;
  try {
    answer = JSON.parse(await res.text()) as StepAnswer;
  } catch {
    // never the body itself: it may hold anything, the key among it
    throw new ProviderError("The model provider's answer is not JSON");
  }
  return {
    ...(typeof answer?.text === "string" ? { text: answer.text } : {}),
    ...(Array.isArray(answer?.toolCalls) ? { toolCalls: answer.toolCalls } : {}),
  };
}

/** One step at the provider the call names. */
export function providerStep(call: ProviderCall, step: Step): Promise<StepAnswer> {
  if (call.kind === "anthropic") return anthropicStep(call, step);
  if (call.kind === "openai") return openaiStep(call, step);
  return ownStep(call, step);
}
