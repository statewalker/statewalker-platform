// A model with rules instead of a mind, in place of system.agents: it takes every line of a passage
// that shares a word with the topic for a fact, writes one sentence per fact (and what a test
// plants), and calls a sentence supported when each of its words stands in the texts beside it.
// Every request is kept, so a test counts them.

import { command, defineFragment, provide } from "@statewalker/core.sdk";
import { GetMissingModel, ID, Model, type ModelStep } from "@statewalker/system.agents/api";

interface Planted {
  text: string;
  /** The facts it names; the first one when absent. */
  facts?: number[];
  computed?: object;
}
export const model = {
  ready: true,
  /** The tools answered, in order, each with its topic. */
  asked: [] as string[],
  /** Sentences added to the section of a topic, by its title. */
  plant: {} as Record<string, Planted[]>,
  /** What a sentence that failed is written again as; nothing: left out. */
  again: {} as Record<string, Planted>,
  /** Facts with one of these words are left out of a section, unless a person asked for them. */
  omit: [] as string[],
  /** What each tool was asked of a topic, the last time. */
  told: {} as Record<string, string>,
  /** Leaves them out even then. */
  deaf: false,
  /** Sentences that speak of what was taken out, each with what. */
  leans: {} as Record<string, string>,
  /** Sentences that repeat another, or none that is named. */
  repeat: [] as [string, string?][],
  /** Pairs of sentences that disagree. */
  disagree: [] as [string, string][],
  /** Answers without what was asked for, as an answer cut off does. */
  cut: (_tool: string, _user: string): boolean => false,
  /** The charts a page is given, by its title. */
  charts: {} as Record<string, object[]>,
  /** The steps of the flow a page is given, by its title. */
  flows: {} as Record<string, object[]>,
  /** What a file no topic uses is told to need, by its path. */
  places: {} as Record<string, object>,
  /** Titles of pages that belong together. */
  related: [] as [string, string][],
  /** What a newer passage says in place of a claim, by the claim. */
  newer: {} as Record<string, object>,
  /** Throws for the requests it returns true for. */
  fails: (_tool: string, _user: string): boolean => false,
  /** Every request waits for it. */
  gate: Promise.resolve(),
};
export function reset(): void {
  Object.assign(model, {
    ready: true,
    asked: [],
    plant: {},
    again: {},
    leans: {},
    repeat: [],
    disagree: [],
    omit: [],
    deaf: false,
    told: {},
    charts: {},
    flows: {},
    places: {},
    related: [],
    newer: {},
    fails: () => false,
    cut: () => false,
    gate: Promise.resolve(),
  });
}

const words = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const files = (text: string) =>
  [...text.matchAll(/<file [^>]*>\n([\s\S]*?)\n<\/file>/g)].map((m) => m[1] as string);
/** The headings above the words of a claim, which count as said. */
const heads = (text: string) =>
  [...text.matchAll(/<file [^>]* heading="([^>]*)">/g)].map((m) => m[1] as string);
const topicOf = (user: string) => /^Topic: (.*)$/m.exec(user)?.[1] ?? "";

export function answer(tool: string, user: string): object {
  if (model.cut(tool, user)) return {};
  const topic = topicOf(user);
  model.told[`${tool} ${topic}`] = user;
  if (tool === "facts") {
    const wanted = new Set(words(topic).filter((w) => w.length > 3));
    const facts = files(user).flatMap((passage, i) =>
      passage
        .split("\n")
        .filter((line) => line && !line.startsWith("#") && words(line).some((w) => wanted.has(w)))
        .map((line) => ({ passage: i + 1, statement: line, quote: line })),
    );
    return { facts, missing: [] };
  }
  if (tool === "section") {
    const wanted = /^A person asked for these.*$/m.exec(user)?.[0] ?? "";
    const omitted = (m: RegExpMatchArray) =>
      model.omit.some((w) => m[2]?.includes(w)) &&
      (model.deaf || !new RegExp(`Fact ${m[1]}\\b`).test(wanted));
    const found = [...user.matchAll(/^Fact (\d+): (.*)$/gm)].filter((m) => !omitted(m));
    const facts = found.map((m) => ({
      text: m[2],
      facts: [Number(m[1])],
    }));
    // more does not fit in an answer
    if ((user.match(/^Fact \d+: /gm)?.length ?? 0) > 60) return {};
    const planted = (model.plant[topic] ?? []).map((p) => ({ facts: [1], ...p }));
    return { paragraphs: [{ statements: [...facts, ...planted] }] };
  }
  if (tool === "statements")
    return {
      statements: [...user.matchAll(/^Sentence (\d+): (.*)$/gm)].flatMap((m) => {
        const next = model.again[m[2] as string];
        return next ? [{ sentence: Number(m[1]), facts: [1], ...next }] : [];
      }),
    };
  if (tool === "verdicts")
    return {
      verdicts: user.split(/\n\n(?=Sentence \d+: )/).map((part, i) => {
        const said = words(/^Sentence \d+: (.*)$/m.exec(part)?.[1] ?? "");
        const known = new Set([...files(part), ...heads(part)].flatMap(words));
        const missing = said.filter((w) => !known.has(w));
        return missing.length
          ? { sentence: i + 1, verdict: "silent", reason: `Nothing says ${missing[0]}` }
          : { sentence: i + 1, verdict: "supported", reason: "" };
      }),
    };
  if (tool === "leaning")
    return {
      leaning: [...user.matchAll(/^Sentence (\d+): (.*)$/gm)].flatMap((m) => {
        const reason = model.leans[m[2] as string];
        return reason ? [{ sentence: Number(m[1]), reason }] : [];
      }),
    };
  if (tool === "charts")
    return { charts: model.charts[/^Page: (.*)$/m.exec(user)?.[1] ?? ""] ?? [] };
  if (tool === "flow") return { steps: model.flows[/^Page: (.*)$/m.exec(user)?.[1] ?? ""] ?? [] };
  if (tool === "place")
    return {
      files: [...user.matchAll(/^File (\d+)\n<file path="(.*)">$/gm)].flatMap((m) => {
        const place = model.places[m[2] as string];
        return place ? [{ file: Number(m[1]), topic: 0, ...place }] : [];
      }),
    };
  if (tool === "related")
    return {
      pairs: user
        .split(/\n\n(?=Pair \d+)/)
        .slice(1)
        .flatMap((pair, i) =>
          model.related.some(([a, b]) => pair.includes(`: ${a}\n`) && pair.includes(`: ${b}\n`))
            ? [{ pair: i + 1, reason: "Both tell of the payments" }]
            : [],
        ),
    };
  if (tool === "outdated")
    return {
      claims: [...user.matchAll(/^Claim (\d+): (.*)$/gm)].flatMap((m) => {
        const now = model.newer[m[2] as string];
        return now ? [{ claim: Number(m[1]), reason: "Agreed anew", sources: [], ...now }] : [];
      }),
    };
  if (tool === "conflicts")
    return {
      conflicts: user
        .split("\n\n")
        .flatMap((pair, i) =>
          model.disagree.some(([a, b]) => pair.includes(a) && pair.includes(b))
            ? [{ pair: i + 1, reason: "They differ" }]
            : [],
        ),
    };
  if (tool === "contents")
    return {
      pages: [
        {
          title: "Budget",
          description: "What was agreed",
          sections: [{ title: "Payments", description: "What was paid" }],
        },
      ],
    };
  // every line of a passage is a fact
  if (tool === "everything")
    return {
      facts: files(user).flatMap((passage, i) =>
        passage
          .split("\n")
          .filter((line) => line && !line.startsWith("#"))
          .map((line) => ({ passage: i + 1, statement: line, quote: line })),
      ),
    };
  // the last topic a word of whose title it has
  if (tool === "topics") {
    const topics = [...user.matchAll(/^Topic (\d+): (?:.* > )?(.*)$/gm)];
    return {
      facts: [...user.matchAll(/^Fact (\d+)\n<file [^>]*>\n(.*)$/gm)].map((m) => {
        const said = words(m[2] as string);
        const topic = topics.findLast((t) => words(t[2] as string).some((w) => said.includes(w)));
        return { fact: Number(m[1]), topic: Number(topic?.[1] ?? 0), subject: said[1] };
      }),
    };
  }
  if (tool === "said")
    return {
      facts: [...user.matchAll(/^Fact (\d+): (.*)\n<file>\n([\s\S]*?)\n<\/file>/gm)].map((m) => {
        const sentences = new Set(words(m[3] as string));
        return { fact: Number(m[1]), said: words(m[2] as string).every((w) => sentences.has(w)) };
      }),
    };
  // of two with the same words, the second repeats the first
  const said = new Map(
    [...user.matchAll(/^Sentence (\d+): (.*)$/gm)].map((m) => [m[1], m[2] as string]),
  );
  const same = (n: string | undefined) =>
    words(said.get(String(n)) ?? "")
      .sort()
      .join(" ");
  const numberOf = (text?: string) => Number([...said].find(([, t]) => t === text)?.[0]);
  const planted = model.repeat
    .filter(([a]) => numberOf(a))
    .map(([a, b]) => ({
      sentence: numberOf(a),
      problem: "repeats",
      reason: "Said before",
      ...(b && { other: numberOf(b) }),
    }));
  if (planted.length) return { problems: planted };
  return {
    problems: [...user.matchAll(/^Sentences (\d+) and (\d+)$/gm)].flatMap((m) =>
      same(m[1]) === same(m[2])
        ? [{ sentence: Number(m[2]), other: Number(m[1]), problem: "repeats", reason: "Twice" }]
        : [],
    ),
  };
}

export default defineFragment({
  id: ID,
  contributes: [
    command(GetMissingModel, async () =>
      model.ready
        ? {}
        : {
            missing: { why: "No model is chosen", actions: [{ label: "Choose", command: "x/y" }] },
          },
    ),
    provide(Model, {
      level: "workspace",
      create: () => ({
        ready: async () => model.ready,
        async step({ messages, tools }: ModelStep) {
          const tool = tools?.[0]?.name ?? "";
          const user = messages.find((m) => m.role === "user")?.text ?? "";
          await model.gate;
          model.asked.push([tool, topicOf(user)].filter(Boolean).join(" "));
          if (model.fails(tool, user)) throw new Error("The model is away");
          return { toolCalls: [{ name: tool, args: answer(tool, user) }] };
        },
      }),
    }),
  ],
});
