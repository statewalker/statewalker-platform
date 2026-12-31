// A model with rules instead of a mind, in place of system.agents: a text is summed up by its first
// line, a set by the names of what it holds.

import { defineFragment, provide } from "@statewalker/core.sdk";
import {
  ID,
  Model,
  type ModelStep,
  type ModelStepOptions,
  Usage,
} from "@statewalker/system.agents/api";

export const model = {
  ready: true,
  /** What was sent, in order. */
  asked: [] as { rules: string; user: string; options: ModelStepOptions | undefined }[],
  /** Texts it has no answer for, and why it answers nothing at all. */
  dumb: "",
  broken: "",
  /** Texts the provider refuses. */
  refused: "",
  refusals: 0,
  /** The owner's limit, reached or not. */
  used: { month: "2030-01", tokens: 0, lines: [] } as {
    month: string;
    tokens: number;
    limit?: number;
    lines: never[];
  },
  gate: Promise.resolve(),
};
export function reset(): void {
  Object.assign(model, {
    ready: true,
    asked: [],
    dumb: "",
    broken: "",
    refused: "",
    refusals: 0,
    used: { month: "2030-01", tokens: 0, lines: [] },
    gate: Promise.resolve(),
  });
}

export default defineFragment({
  id: ID,
  contributes: [
    provide(Usage, { level: "workspace", create: () => ({ month: async () => model.used }) }),
    provide(Model, {
      level: "workspace",
      create: () => ({
        ready: async () => model.ready,
        async step({ messages }: ModelStep, options?: ModelStepOptions) {
          const said = (role: string) => messages.find((m) => m.role === role)?.text ?? "";
          const user = said("user");
          await model.gate;
          if (model.broken) throw new Error(model.broken);
          if (model.refused && user.includes(model.refused)) {
            model.refusals++;
            throw new Error("400: the text is refused");
          }
          model.asked.push({ rules: said("system"), user, options });
          if (model.dumb && user.includes(model.dumb)) return { text: "I would rather not" };
          const names = [...user.matchAll(/<file path="([^"]+)">/g)].map((m) => m[1]);
          const line = /<file>\n(?:```\w*\n)?#*\s*(.*)/.exec(user)?.[1] ?? "";
          const args = names.length
            ? {
                summary: `A set: ${names.join(", ")}`,
                topics: ["a group"],
                ...(said("system").includes('"questions"')
                  ? { questions: ["What is it?", " ", 7, "Why\nso?"] }
                  : {}),
              }
            : { summary: `About ${line}`, topics: [`${line.split(" ")[0]}ology`] };
          return { toolCalls: [{ name: "description", args }] };
        },
      }),
    }),
  ],
});
