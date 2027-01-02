// The sums a sentence makes of its facts' numbers: how the model gives them, and code working them
// out again. One may take steps ("21,400, and 10 percent of it").

import type { JsonSchema } from "@statewalker/core.sdk";
import { numberOf, numbersIn, unknownNumbers } from "./words.js";

const OPS = ["sum", "difference", "product", "percent", "count"] as const;

/** One calculation. */
export interface Step {
  op: (typeof OPS)[number];
  of: string[];
  result: string;
}

/** A number that stands in no file: code works it out again. */
export interface Computed extends Step {
  /** What was worked out before it, in order; its numbers may be theirs. */
  steps?: Step[];
}

const list = (items: JsonSchema) => ({ type: "array" as const, items });
const str = { type: "string" } as const;
const step = {
  op: { enum: [...OPS] },
  of: list(str),
  result: str,
};
const required = ["op", "of", "result"];

/** What the model gives beside a number that no fact states. */
export const COMPUTED = {
  type: "object" as const,
  properties: {
    ...step,
    steps: {
      ...list({ type: "object" as const, properties: step, required }),
      description: "What has to be worked out before, in order, when one calculation is not enough",
    },
  },
  required,
  description:
    'For a number that no fact states. "of": the numbers it is made of, as the facts write them or ' +
    'as the result of one of the "steps" writes it. "result": as the text writes it. "percent": ' +
    'that many percent (the first number) of the second. "count": the number of facts named',
};

const stepOf = (value: unknown): Step | undefined => {
  const { op, of, result } = (value ?? {}) as Record<string, unknown>;
  const known = OPS.find((o) => o === op);
  if (!known) return undefined;
  const texts = (Array.isArray(of) ? of : []).filter((n) => typeof n === "string");
  return {
    op: known,
    of: texts.map((n) => n.trim()),
    result: typeof result === "string" ? result.trim() : "",
  };
};

/** The model's answer, read. */
export function computedOf(value: unknown): Computed | undefined {
  const last = stepOf(value);
  const before = (value as { steps?: unknown } | undefined)?.steps;
  const steps = (Array.isArray(before) ? before : []).flatMap((s) => stepOf(s) ?? []);
  return last && { ...last, ...(steps.length && { steps }) };
}

/** All of a sentence's calculations, in order. */
export const stepsOf = ({ steps, ...last }: Computed): Step[] => [...(steps ?? []), last];

/** What is wrong with a sentence's calculations; adds their results to `known`, the numbers that
 * its facts hold. `count`: how many facts it names. */
export function checkComputed(
  computed: Computed,
  known: Set<string>,
  count: number,
): string | undefined {
  for (const { op, of, result } of stepsOf(computed)) {
    if (op !== "count" && unknownNumbers(of.join("\n"), known).length)
      return `The numbers it computes from (${of.join(", ")}) are not all in its sources.`;
    const right = op === "count" ? count : resultOf(op, of.map(numberOf));
    const told = numberOf(result);
    if (right === undefined || told === undefined || !same(right, told))
      return `${result} is not what its numbers make${right === undefined ? "" : ` (${right})`}.`;
    for (const n of numbersIn(result)) known.add(n);
  }
  return undefined;
}

function resultOf(
  op: Exclude<Step["op"], "count">,
  of: readonly (number | undefined)[],
): number | undefined {
  const numbers = of.filter((n) => n !== undefined);
  const [first, ...rest] = numbers;
  if (first === undefined || !rest.length || numbers.length < of.length) return undefined;
  if (op === "sum") return rest.reduce((n, m) => n + m, first);
  if (op === "difference") return rest.reduce((n, m) => n - m, first);
  const product = rest.reduce((n, m) => n * m, first);
  // money has cents
  if (op === "product") return Math.round(product * 100) / 100;
  return rest.length === 1 ? Math.round(product) / 100 : undefined;
}

/** A difference may be told without its sign ("spent 200 less"). */
const same = (a: number, b: number) => Math.abs(Math.abs(a) - Math.abs(b)) < 1e-6;
