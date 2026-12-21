// The engine's agent states on the platform's agent path (statewalker/statewalker-root#789): the
// agent-adapter port (`AgentAdapter`, fsm.process's agents/port.ts) given in the server half by an
// adapter whose agent is the owner's model, system.agents' `Model` (a one-shot request through the
// harness's model gateway, statewalker/statewalker-root#944). The instance holds no key and reaches
// no provider: the key is in the runtime owner's vault, and only the runtime half steps the model.
// So the agent's loop
// runs here, beside the engine and its tools, and each step of it crosses to the runtime half:
//
//   server half   builds the step (the call's system text and prompt, its tools, the
//                 conversation so far), emits it as an `AgentStepRequest` (`ctx.emit`, which wakes
//                 the app runtime by name) and waits for its answer (`answerStep`), at most
//                 `STEP_TIMEOUT_MS` or until the call's signal aborts;
//   runtime half  (model.ts) checks the run's owner may still write the run, steps the model
//                 through `Model` and answers with what the provider answered, or why not.
//
// The agent's tools are the call's: the engine's (`ask`, `read_data`), `Read` and `Write` on the
// call's files where the state lists them as the agent's own, and `finish`, whose input is the
// state's declared outputs. The adapter resumes (`resumes`): an ask whose form is open ends the
// call's turn, and the next turn goes on from the call's transcript, rendered as the conversation.
// Which adapter an agent state runs on is the application's setting `agents` (`scripted`, the
// bundles' stand-ins, by default; `model`), unless its chart or its run binds one.

import type { Kv, ServerContext } from "@statewalker/core.kernel";
import {
  type AgentAdapter,
  type AgentCall,
  type AgentEvent,
  type AgentResult,
  type AgentTool,
  eventStream,
  type TranscriptEntry,
  utf8Text,
} from "@statewalker/fsm.process";
import type {
  ModelStep as Step,
  ModelStepAnswer as StepAnswer,
} from "@statewalker/system.agents/api";
import type { AgentStepAnswer } from "./api.js";

/** The adapters an application picks the default of (the setting `agents`). */
export const AGENT_ADAPTERS = ["scripted", "model"] as const;
export type AgentDefault = (typeof AGENT_ADAPTERS)[number];
export const isAgentDefault = (name: string): name is AgentDefault =>
  (AGENT_ADAPTERS as readonly string[]).includes(name);

/** The key in the instance's kv naming the default adapter (`useAgents`). */
export const AGENTS_KEY = "agents";

/** What the server half asks the runtime half: one step of the model for a run's agent. */
export type AgentStepRequest = {
  type: "org.statewalker.fsm-process/agent-step";
  id: string;
  /** The run, its process and its owner: the runtime half steps only while the owner may write
   * the run. */
  run: string;
  process: string;
  owner: string;
  step: Step;
};

/** What the runtime half answers: the provider's answer, or why there is none (api.ts). */
export type { AgentStepAnswer };

export const isAgentStepRequest = (event: unknown): event is AgentStepRequest =>
  (event as AgentStepRequest)?.type === "org.statewalker.fsm-process/agent-step";

/** How long a step waits for the runtime half's answer. */
export const STEP_TIMEOUT_MS = 120_000;
/** How many steps a call takes at most before it fails. */
export const MAX_STEPS = 24;
/** The tool that ends a call with its outputs. */
export const FINISH = "finish";

/** The steps waiting for their answers, per awake instance (its kv). */
const waiting = new WeakMap<Kv, Map<string, (answer: AgentStepAnswer) => void>>();
const waitingOf = (kv: Kv) => {
  let map = waiting.get(kv);
  if (!map) {
    map = new Map();
    waiting.set(kv, map);
  }
  return map;
};

/** The runtime half's answer to step `id` (a server method). An answer nobody waits for (it timed
 * out, the instance slept since) is dropped. */
export function answerStep(ctx: ServerContext, id: string, answer: AgentStepAnswer): boolean {
  const resolve = waitingOf(ctx.kv).get(String(id));
  if (!resolve) return false;
  resolve(answer);
  return true;
}

/** One step of the model, through the runtime half: its answer, or throws why there is none. */
async function requestStep(
  ctx: ServerContext,
  request: Omit<AgentStepRequest, "type" | "id">,
  signal: AbortSignal,
  timeout: number,
): Promise<StepAnswer> {
  signal.throwIfAborted();
  const id = crypto.randomUUID();
  const map = waitingOf(ctx.kv);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort = () => {};
  try {
    const answer = await new Promise<AgentStepAnswer>((resolve, reject) => {
      map.set(id, resolve);
      timer = setTimeout(
        () => reject(new Error(`The model provider did not answer in ${timeout / 1000} s`)),
        timeout,
      );
      onAbort = () => reject(signal.reason ?? new Error("aborted"));
      signal.addEventListener("abort", onAbort, { once: true });
      ctx.emit({ type: "org.statewalker.fsm-process/agent-step", id, ...request });
    });
    if ("error" in answer) throw new Error(answer.error);
    return answer.answer;
  } finally {
    map.delete(id);
    clearTimeout(timer);
    signal.removeEventListener("abort", onAbort);
  }
}

const encoder = new TextEncoder();

/** A tool's input or output as the conversation's text. */
const asText = (value: unknown) =>
  typeof value === "string" ? value : (JSON.stringify(value ?? null) ?? "null");

/** `Read` and `Write` on the call's files: the agent's own tools, where its state lists them. */
function ownTools(call: AgentCall): AgentTool[] {
  const tools: AgentTool[] = [];
  if (call.ownTools.includes("Read"))
    tools.push({
      name: "Read",
      description: "Read a file of the agent's files, as text.",
      inputSchema: {
        type: "object",
        properties: { path: { type: "string", description: "The file's path." } },
        required: ["path"],
      },
      run: async ({ path }) => {
        const at = `/${String(path ?? "").replace(/^\/+/, "")}`;
        if (!(await call.files.exists(at))) throw new Error(`No file ${path}`);
        return utf8Text(call.files.read(at));
      },
    });
  if (call.ownTools.includes("Write"))
    tools.push({
      name: "Write",
      description: "Write a file of the agent's files: its whole text.",
      inputSchema: {
        type: "object",
        properties: {
          path: { type: "string", description: "The file's path." },
          content: { type: "string", description: "Its text." },
        },
        required: ["path", "content"],
      },
      run: async ({ path, content }) => {
        const at = `/${String(path ?? "").replace(/^\/+/, "")}`;
        await call.files.write(at, [encoder.encode(String(content ?? ""))]);
        return { written: at.slice(1) };
      },
    });
  return tools;
}

/** What the model is told besides the process's own system prompt. */
export const AGENT_INSTRUCTIONS =
  `You are the agent of a state of a running process. Do the task with the tools given, then ` +
  `call ${FINISH} once with the state's outputs. Call ${FINISH} even when the state declares ` +
  `none.`;

/** A tool call and its answer, as the conversation's two messages. */
const toolMessages = (
  name: string,
  input: unknown,
  answer: { output?: unknown; error?: string },
): Step["messages"] => [
  { role: "agent", text: `${name} ${asText(input)}` },
  {
    role: "tool",
    text: `${name}: ${answer.error !== undefined ? `error: ${answer.error}` : asText(answer.output)}`,
  },
];

/** The earlier turns of a resumed call as the conversation: the agent's text, each tool it called
 * and what that answered (the last, the ask a person answered since). The engine keeps a `call`
 * entry for each call of the tools it gives (`logged`, by name); the adapter's own (`Read`,
 * `Write`, a tool it lacks) are there only as the `tool` events it reported. */
function transcriptMessages(
  entries: TranscriptEntry[] = [],
  logged: ReadonlySet<string>,
): Step["messages"] {
  const messages: Step["messages"] = [];
  for (const e of entries) {
    if (e.type === "text") messages.push({ role: "agent", text: e.text });
    else if (e.type === "call") messages.push(...toolMessages(e.tool, e.input, e));
    else if (e.type === "tool" && !logged.has(e.name))
      messages.push(...toolMessages(e.name, e.input, e));
  }
  return messages;
}

/** The adapter of agent states on the application's model provider. */
export function modelAdapter(
  ctx: ServerContext,
  owner: (run: string) => Promise<string | undefined>,
  options: { timeout?: number; maxSteps?: number } = {},
): AgentAdapter {
  const timeout = options.timeout ?? STEP_TIMEOUT_MS;
  const maxSteps = options.maxSteps ?? MAX_STEPS;
  return {
    resumes: true,
    run(call, { signal }) {
      return eventStream(async (emit, signal): Promise<AgentResult> => {
        const { run, process } = call.source;
        const who = await owner(run);
        if (!who) throw new Error(`No owner of run ${run}`);
        const tools = [...call.tools, ...ownTools(call)];
        const byName = new Map(tools.map((t) => [t.name, t]));
        const offered: Step["tools"] = [
          ...tools.map((t) => ({ name: t.name, description: t.description, input: t.inputSchema })),
          {
            name: FINISH,
            description: "End the task with the state's outputs.",
            input: call.outputs,
          },
        ];
        const messages: Step["messages"] = [
          ...(call.system ? [{ role: "system" as const, text: call.system }] : []),
          { role: "system", text: AGENT_INSTRUCTIONS },
          { role: "user", text: call.prompt },
          ...transcriptMessages(call.transcript, new Set(call.tools.map((t) => t.name))),
        ];
        let said = "";
        for (let n = 0; n < maxSteps; n++) {
          const answer = await requestStep(
            ctx,
            { run, process, owner: who, step: { messages, tools: offered } },
            signal,
            timeout,
          );
          signal.throwIfAborted();
          if (answer.text) {
            said = answer.text;
            emit({ type: "text", text: answer.text });
            messages.push({ role: "agent", text: answer.text });
          }
          const calls = answer.toolCalls ?? [];
          if (calls.length === 0) {
            messages.push({ role: "user", text: `Call ${FINISH} with the state's outputs.` });
            continue;
          }
          for (const c of calls) {
            const input = (c.args ?? {}) as Record<string, unknown>;
            if (c.name === FINISH) return { outputs: input, ...(said ? { summary: said } : {}) };
            messages.push({ role: "agent", text: `${c.name} ${asText(input)}` });
            const tool = byName.get(String(c.name));
            const event: Extract<AgentEvent, { type: "tool" }> = {
              type: "tool",
              name: String(c.name),
              input,
            };
            try {
              if (!tool) throw new Error(`No tool ${c.name}`);
              const output = await tool.run(input, { signal });
              emit({ ...event, output });
              messages.push({ role: "tool", text: `${c.name}: ${asText(output)}` });
            } catch (e) {
              // the call ended (an ask whose form is open, a cancel): no more steps
              signal.throwIfAborted();
              const error = String((e as Error)?.message ?? e);
              emit({ ...event, error });
              messages.push({ role: "tool", text: `${c.name}: error: ${error}` });
            }
          }
        }
        throw new Error(`The agent did not finish in ${maxSteps} steps`);
      }, signal);
    },
  };
}

/** The adapter agent states run on when nothing binds one: the application's choice (`agents`,
 * kept in the instance's kv), read at each call. */
export function defaultAdapter(kv: Kv, adapters: Record<AgentDefault, AgentAdapter>): AgentAdapter {
  const pick = () => {
    const name = kv.get<string>(AGENTS_KEY) ?? "scripted";
    return adapters[isAgentDefault(name) ? name : "scripted"];
  };
  return {
    // both resume from a transcript
    resumes: true,
    run: (call, options) => pick().run(call, options),
    unavailable: () => pick().unavailable?.(),
  };
}

/** Makes the instance's agent states run on `name` by default (the app runtime's `agents`
 * setting). */
export function useAgents(ctx: ServerContext, name: string) {
  if (!isAgentDefault(name)) throw new RangeError(`No agent adapter ${name}`);
  ctx.kv.put(AGENTS_KEY, name);
}
