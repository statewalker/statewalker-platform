// A model with rules instead of a mind, in place of system.agents: it answers each piece in capitals,
// and can be told to fail.

import { defineFragment, provide } from "@statewalker/core.sdk";
import { ID, Model, type ModelStep, type ModelStepOptions } from "@statewalker/system.agents/api";

interface Sent {
  n: number;
  text: string;
  under?: string;
  before?: string;
  wrong?: string;
  terms?: Record<string, string>;
  earlier?: string;
}
export const loud = (text: string) =>
  text.replace(/<\/?\d+\/?>|&lt;|[^<&]+|[<&]/g, (its) =>
    /^(?:<\/?\d|&lt;)/.test(its) ? its : its.toUpperCase(),
  );

const fresh = () => ({
  ready: true,
  asked: [] as { rules: string; pieces: Sent[]; options: ModelStepOptions | undefined }[],
  /** What it answers to a piece; `undefined`: it leaves it out. */
  says: (piece: Sent): string | undefined => loud(piece.text),
  /** Why it answers nothing at all, asked before each request. */
  broken: (_pieces: Sent[]): string | undefined => undefined,
  /** The most pieces it has room to answer. */
  room: 1000,
  gate: Promise.resolve(),
});
export const model = fresh();
export const reset = () => Object.assign(model, fresh());

export default defineFragment({
  id: ID,
  contributes: [
    provide(Model, {
      level: "workspace",
      create: () => ({
        ready: async () => model.ready,
        async step({ messages }: ModelStep, options?: ModelStepOptions) {
          const said = (role: string) => messages.find((m) => m.role === role)?.text ?? "";
          const { pieces } = JSON.parse(said("user")) as { pieces: Sent[] };
          await model.gate;
          const why = model.broken(pieces);
          if (why) throw new Error(why);
          model.asked.push({ rules: said("system"), pieces, options });
          if (pieces.length > model.room) return { cut: true, text: "" };
          const translations = pieces.flatMap((piece) => {
            const text = model.says(piece);
            return text === undefined ? [] : [{ n: piece.n, text }];
          });
          return { toolCalls: [{ name: "translations", args: { translations } }] };
        },
      }),
    }),
  ],
});
