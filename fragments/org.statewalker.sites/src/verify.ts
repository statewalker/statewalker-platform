// The checks code makes, without a model: every reference still holds its exact words, every
// number of a statement stands in them, and a total is what its numbers make.

import type { Fact, Statement } from "./page.js";
import { numberOf, numbersIn, unknownNames, unknownNumbers } from "./words.js";

/** What stands above a fact's words, when nothing else knows it. */
const ownHeads = (fact: Fact): readonly string[] => fact.heads ?? [];

/** Why a statement fails, in words for the model that writes it again. */
export function codeCheck(
  statement: Statement,
  facts: ReadonlyMap<string, Fact>,
  /** Whether a fact's file still holds its words. */
  stands: (fact: Fact) => boolean,
  headsOf = ownHeads,
): string | undefined {
  const own = statement.facts.flatMap((id) => facts.get(id) ?? []);
  if (!own.length) return "It names no source.";
  if (own.length < statement.facts.length) return "It names a source that does not exist.";
  const gone = own.find((f) => !stands(f));
  if (gone) return `${gone.path} does not hold the words quoted.`;
  const known = numbersIn(own.map((f) => f.quote).join("\n"));
  const { computed } = statement;
  if (computed) {
    const result = numberOf(computed.result);
    const of = computed.of.map(numberOf);
    if (computed.op !== "count" && unknownNumbers(computed.of.join("\n"), known).length)
      return `The numbers it computes from (${computed.of.join(", ")}) are not all in its sources.`;
    let right: number | undefined;
    if (computed.op === "count") right = own.length;
    else if (of.length > 1 && of.every((n) => n !== undefined)) {
      const [first = 0, ...rest] = of as number[];
      right = rest.reduce((n, m) => (computed.op === "sum" ? n + m : n - m), first);
    }
    if (right === undefined || result === undefined || !same(right, result))
      return `${computed.result} is not what its numbers make${right === undefined ? "" : ` (${right})`}.`;
    for (const n of numbersIn(computed.result)) known.add(n);
  }
  // a date or a name may stand in the heading alone
  for (const n of numbersIn(own.flatMap(headsOf).join("\n"))) known.add(n);
  const unknown = unknownNumbers(statement.text, known);
  if (unknown.length) return `${unknown.join(", ")} does not stand in its sources.`;
  return undefined;
}

/** A difference may be told without its sign ("spent 200 less"). */
const same = (a: number, b: number) => Math.abs(Math.abs(a) - Math.abs(b)) < 1e-6;

/** A statement with the words it rests on, as it is given to whoever judges it. */
export function claimOf(
  statement: Statement,
  facts: ReadonlyMap<string, Fact>,
  headsOf = ownHeads,
) {
  const note = noteOf(statement, facts, headsOf);
  return {
    text: statement.text,
    quotes: statement.facts.flatMap((id) => {
      const fact = facts.get(id);
      return fact ? [quotedOf(fact, headsOf(fact))] : [];
    }),
    ...(note ? { note } : {}),
  };
}

/** Words of a file as `support` takes them. */
export const quotedOf = (
  { path, quote }: Pick<Fact, "path" | "quote">,
  heads: readonly string[],
) => ({ path, text: quote, ...(heads.length && { heads: [...heads] }) });

/** What the model that judges a statement is told to look at. */
export function noteOf(
  statement: Statement,
  facts: ReadonlyMap<string, Fact>,
  headsOf = ownHeads,
): string | undefined {
  const source = statement.facts
    .flatMap((id) => facts.get(id) ?? [])
    .flatMap((fact) => [fact.quote, ...headsOf(fact)])
    .join("\n");
  const names = unknownNames(statement.text, source);
  const notes = [
    ...(names.length
      ? [`These words do not stand in the texts as they are: ${names.join(", ")}.`]
      : []),
    ...(statement.computed && statement.computed.op !== "count"
      ? [
          `${statement.computed.result} was worked out from ${statement.computed.of.join(" and ")}, and the result is right; judge whether adding or comparing them makes sense.`,
        ]
      : statement.computed
        ? ["The number of texts was counted, and is right."]
        : []),
  ];
  return notes.join(" ") || undefined;
}
