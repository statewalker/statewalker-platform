// A scripted stand-in of the platform's model provider, for the FSM process fragment's agent
// tests (statewalker/statewalker-root#789): a test fragment providing system.agents' `Model` token
// in place of system.agents (statewalker/statewalker-root#944), so an agent state running on the
// platform's agent path reaches it as it would reach the owner's model. endpoint.ts serves the
// same script as a model endpoint, for system.agents itself. It plays the agents
// of fsm.process's Summarize/Draft (it reads the run's data, writes `summary.md` for the source's
// audience and finishes with a title) and Triage/Classify (it calls a tool it lacks, asks a person, then classifies);
// every step it is given is kept, for the tests to read (`ModelSteps`). Only the test applications have it: the fragment ships without it.

import { command, commandToken, defineFragment, provide } from "@statewalker/core.kernel";
import {
  Model,
  type ModelStep as Step,
  type ModelStepAnswer as StepAnswer,
} from "@statewalker/system.agents/api";

export const ID = "org.statewalker.fsm-process.model-stand-in";

/** The steps the stand-in was given, in order. */
export const ModelSteps = commandToken(`${ID}/steps`, {
  title: "Model steps",
  input: { type: "object", properties: {}, additionalProperties: false },
  output: { type: "array", description: "Every step it was given, in order" },
});

/** The steps it was given, per runtime (one test application, one runtime at a time). */
const seen: Step[] = [];

const COMPONENT = {
  type: "object",
  properties: { component: { type: "string", enum: ["billing", "search", "login"] } },
  required: ["component"],
};

/** The stand-in's step, by what the conversation holds so far: the agent of Triage/Classify (it
 * may ask) calls a tool it lacks, then asks the reporter which component is affected and classifies with the answer; the
 * agent of Summarize/Draft reads the source, writes the summary and finishes. */
export function standInStep(step: Step): StepAnswer {
  const tools = step.messages.filter((m) => m.role === "tool");
  const offered = new Set((step.tools ?? []).map((t) => t.name));
  if (!offered.has("finish")) return { text: "I have no way to finish." };
  if (offered.has("ask")) {
    // first a tool it does not have (the adapter answers with an error), then the question
    if (tools.length === 0) return { toolCalls: [{ name: "lookup_customer", args: {} }] };
    const asked = tools.find((m) => m.text.startsWith("ask:"));
    if (!asked)
      return {
        toolCalls: [
          { name: "ask", args: { message: "Which component is affected?", schema: COMPONENT } },
        ],
      };
    const component = /billing|search|login/.exec(asked.text)?.[0] ?? "search";
    return {
      toolCalls: [
        {
          name: "finish",
          args: { severity: component === "search" ? "low" : "high", component },
        },
      ],
    };
  }
  if (tools.length === 0)
    return { text: "Reading the source.", toolCalls: [{ name: "read_data" }] };
  if (tools.length === 1) {
    const audience = /managers/.test(tools[0]?.text ?? "") ? "managers" : "engineers";
    return {
      toolCalls: [
        {
          name: "Write",
          args: { path: "summary.md", content: `A summary for ${audience}.\n` },
        },
      ],
    };
  }
  return { text: "Done.", toolCalls: [{ name: "finish", args: { title: "Why the build broke" } }] };
}

export default defineFragment({
  id: ID,
  version: "0.0.0",
  title: "Model stand-in",
  contributes: () => [
    provide(Model, {
      level: "workspace",
      create: () => ({
        ready: async () => true,
        async step(step) {
          seen.push(structuredClone(step));
          return standInStep(step);
        },
      }),
    }),
    command(ModelSteps, async () => structuredClone(seen) as never),
  ],
});

/** Forgets the steps seen (between tests in one process). */
export const forgetSteps = () => {
  seen.length = 0;
};
