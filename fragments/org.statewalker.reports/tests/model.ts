// A model with rules instead of a mind, in place of system.agents: every line of a passage is a
// fact; a report is what the test plants, or one unit for each fact; a statement is supported when
// each of its words stands in the texts beside it.

import { defineFragment, provide } from "@statewalker/core.sdk";
import { ID, Model, type ModelStep, type ModelStepOptions } from "@statewalker/system.agents/api";

export const model = {
  ready: true,
  /** The requests, in order: the tool, and what was sent. */
  asked: [] as { tool: string; user: string; options: ModelStepOptions | undefined }[],
  /** What the report is, from the lines of the facts. */
  report: (_facts: string[]): object => ({}),
  /** Facts given that are in no passage. */
  invented: [] as string[],
  /** Every request waits for it. */
  gate: Promise.resolve(),
};
export function reset(): void {
  Object.assign(model, {
    ready: true,
    asked: [],
    invented: [],
    gate: Promise.resolve(),
    // one section with a sentence for each fact
    report: (facts: string[]) => ({
      sections: [
        {
          title: "All",
          paragraphs: [{ statements: facts.map((text, i) => ({ text, facts: [i + 1] })) }],
        },
      ],
    }),
  });
}
reset();

const words = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const files = (text: string) =>
  [...text.matchAll(/<file [^>]*>\n([\s\S]*?)\n<\/file>/g)].map((m) => m[1] as string);
/** The headings above the words of a claim, which count as said. */
const heads = (text: string) =>
  [...text.matchAll(/<file [^>]* heading="([^>]*)">/g)].map((m) => m[1] as string);
/** What the prompt says around a claim is not judged. */
const FRAME = new Set(words("The texts speak of: So of the right answer is and these are wrong"));

function answer(tool: string, user: string): object {
  if (tool === "facts")
    return {
      facts: [
        ...files(user).flatMap((passage, i) =>
          passage
            .split("\n")
            .filter((line) => line && !/^(#|```)/.test(line))
            .map((line) => ({ passage: i + 1, statement: line, quote: line })),
        ),
        ...model.invented.map((line) => ({ passage: 1, statement: line, quote: line })),
      ],
    };
  if (tool === "report")
    return model.report([...user.matchAll(/^Fact \d+: (.*)$/gm)].map((m) => m[1] as string));
  return {
    verdicts: user.split(/\n\n(?=Sentence \d+: )/).map((part, i) => {
      const said = words(/^Sentence \d+: (.*)$/m.exec(part)?.[1] ?? "");
      const known = new Set([...files(part), ...heads(part)].flatMap(words));
      const ok = said.every((w) => known.has(w) || FRAME.has(w));
      return {
        sentence: i + 1,
        verdict: ok ? "supported" : "silent",
        reason: ok ? "" : "The texts do not say it",
      };
    }),
  };
}

export default defineFragment({
  id: ID,
  contributes: [
    provide(Model, {
      level: "workspace",
      create: () => ({
        ready: async () => model.ready,
        async step({ messages, tools }: ModelStep, options?: ModelStepOptions) {
          const tool = tools?.[0]?.name ?? "";
          const user = messages.find((m) => m.role === "user")?.text ?? "";
          await model.gate;
          model.asked.push({ tool, user, options });
          return { toolCalls: [{ name: tool, args: answer(tool, user) }] };
        },
      }),
    }),
  ],
});
