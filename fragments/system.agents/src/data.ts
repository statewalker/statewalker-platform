// An answer as data (statewalker/statewalker-root#1186): one request whose answer is a call of a tool
// that does nothing but carry it, read and checked against a schema. Over `ModelApi.step`, so it
// takes any model a fragment has, a test's too. Another fragment imports it from this package's
// `/data`.

import { type JsonSchema, validate } from "@statewalker/core.sdk";
import type { ModelApi, ModelStep, ModelStepOptions } from "./api.js";

/** The model answered, but not with the data asked for. */
export class Unanswered extends Error {
  override name = "Unanswered";
}

export interface DataAsked {
  /** What the data is, in a word: the name of the tool that carries it. */
  name: string;
  messages: ModelStep["messages"];
  /** What the answer looks like, told to the model: an object. */
  schema: JsonSchema;
  /** What it must fit to be taken, when that is less than `schema`: a caller that drops the rows it
   * cannot use asks only for the list. `schema` when absent. */
  accepts?: JsonSchema;
}

/** The data `asked` for, by one request. Throws `Unanswered` when what came is not that: nothing to
 * read, cut off by its length, or not of the schema. */
export async function askData<T = Record<string, unknown>>(
  model: Pick<ModelApi, "step">,
  { name, messages, schema, accepts = schema }: DataAsked,
  options: ModelStepOptions = {},
): Promise<T> {
  const how = `Answer with one call of "${name}".`;
  const rules = messages.filter((m) => m.role === "system").map((m) => m.text);
  const rest = messages.filter((m) => m.role !== "system");
  const answer = await model.step(
    {
      messages: [{ role: "system", text: [...rules, how].join("\n\n") }, ...rest],
      // plain JSON: a schema made with builders carries functions too
      tools: [{ name, input: JSON.parse(JSON.stringify(schema)) }],
    },
    options,
  );
  if (answer.cut) throw new Unanswered("The model's answer was too long and was cut off");
  let data = answer.toolCalls?.find((c) => c.name === name)?.args;
  // some models write the call as text
  if (data === undefined) {
    const text = answer.text ?? "";
    data = text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
  }
  if (typeof data === "string")
    try {
      data = JSON.parse(data);
    } catch {
      throw new Unanswered("The model's answer could not be read");
    }
  const [wrong] = validate(accepts, data);
  if (wrong)
    throw new Unanswered(`The model's answer could not be read (${wrong.at}: ${wrong.message})`);
  return data as T;
}
