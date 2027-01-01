// Models with rules instead of a mind: each answers a request by a function, and keeps what it was
// asked.

import type { ModelStep, ModelStepAnswer, ModelStepOptions } from "@statewalker/system.agents/api";
import type { Asked } from "../src/extract.js";

export interface Request {
  /** "tables" for a part of a document, "answers" for single questions. */
  name: string;
  system: string;
  user: string;
  schema: { properties: Record<string, unknown> };
  options: ModelStepOptions | undefined;
}
/** A model that answers by `answer`: data, or "cut", or undefined for words instead of data. */
export function standIn(answer: (request: Request, n: number) => unknown) {
  const asked: Request[] = [];
  const model: Asked = {
    async step({ messages, tools }: ModelStep, options): Promise<ModelStepAnswer> {
      const said = (role: string) => messages.find((m) => m.role === role)?.text ?? "";
      const [tool] = tools ?? [];
      const request: Request = {
        name: tool?.name ?? "",
        system: said("system"),
        user: said("user"),
        schema: tool?.input as Request["schema"],
        options,
      };
      asked.push(request);
      const args = answer(request, asked.length);
      const used = { input: 100, output: 10, cached: 0, requests: 1 };
      if (args === "cut") return { cut: true, used };
      if (args === undefined) return { text: "I would rather not", used };
      return { toolCalls: [{ name: request.name, args }], used };
    },
  };
  return { ...model, asked };
}
/** An answer for one field. */
export const say = (value: unknown, quote: string | null = null) => ({ quote, value });
