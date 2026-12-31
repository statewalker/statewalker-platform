// How well the application finds what answers the questions (questions.ts) in the fixed files, and what
// it costs, each way of looking for it beside the others:
//
//   node tests/questions/run.ts                 what a search finds and what the wiki's ask gives its
//                                               model to read; no model is needed
//   MODEL_ENDPOINT=http://…/v1 node tests/questions/run.ts ask chat
//                                               the wiki's answers and a chat's, by a real model (`MODEL`,
//                                               `MODEL_KEY`), each compared with the words it should hold
//
//   MODEL_ENDPOINT=http://…/v1 node tests/questions/run.ts rewrite reorder
//                                               a search whose question a model puts in other words, or
//                                               whose results it orders, before they are cut
//
//   MODEL_ENDPOINT=http://…/v1 node tests/questions/run.ts summaries
//                                               the searches once that model summed up every file, with
//                                               the summaries and without; before `chat`, that is asked
//                                               of an application with summaries
//
// `ONLY=<text>` asks only the questions of that kind, or with that text, and `EACH=1` one of each kind.
// `OUT=<file>` keeps every answer as JSON. `MAX_TOKENS` cuts an answer of a model that repeats itself.
// The search by meaning takes part when the model was shipped (`pnpm model`).

import { writeFile } from "node:fs/promises";
import { NewSession, SendMessage } from "@statewalker/fragment.chat/api";
import { Search } from "@statewalker/fragment.search/api";
import { Status as SummariesStatus, TurnOn } from "@statewalker/fragment.summaries/api";
import { Ask } from "@statewalker/fragment.wiki/api";
import { passage, shares } from "../../../../fragments/org.statewalker.search/src/passages.ts";
import { notingModel } from "./model.ts";
import { QUESTIONS, type Question } from "./questions.ts";
import { answered, found, type Json, named, type Run, tokens, useModel, withFiles } from "./set.ts";

/** What a way of answering did for one question. */
interface Tried {
  /** What was read, all of it. */
  read: string;
  tokens: number;
  requests: number;
  answer?: string;
}
type Way = (run: Run, question: Question) => Promise<Tried>;

const given = (answer: unknown): Tried => {
  const read = JSON.stringify(answer);
  return {
    read: read.replace(/\\n/g, "\n").replace(/\\"/g, '"'),
    tokens: tokens(read),
    requests: 1,
  };
};
const searched =
  (args: object): Way =>
  async (run, { ask }) =>
    given(await run(Search, { query: ask, ...args }));

const SEARCHED: Record<string, object> = {
  "10 places, snippets": {},
  "10 places, whole texts": { text: true },
  "10 places, 4,000 characters": { size: 4000 },
  "10 places, 8,000 characters": { size: 8000 },
  "20 places, 8,000 characters": { limit: 20, size: 8000 },
  "20 places, 12,000 characters": { limit: 20, size: 12_000 },
};
const SEARCHES: Record<string, Way> = Object.fromEntries(
  Object.entries(SEARCHED).map(([name, args]) => [name, searched(args)]),
);
/** The same once every file is summed up, without the summaries and with them. */
const WITH_SUMMARIES: Record<string, Way> = Object.fromEntries(
  Object.entries(SEARCHED).flatMap(([name, args]) => [
    [`${name}, no summaries`, searched({ ...args, summaries: false })],
    [`${name}, summaries`, searched(args)],
  ]),
);

/** What the model at MODEL_ENDPOINT says to one message. */
async function told(content: string): Promise<string> {
  const answer = await fetch(`${process.env.MODEL_ENDPOINT}/chat/completions`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${process.env.MODEL_KEY ?? ""}`,
    },
    body: JSON.stringify({
      model: process.env.MODEL ?? "any",
      max_tokens: 200,
      messages: [{ role: "user", content }],
    }),
  });
  if (!answer.ok) throw new Error(`The model: ${answer.status}`);
  return ((await answer.json()) as Json).choices[0].message.content ?? "";
}
/** `results` with their texts in `size` characters, as the search cuts them. */
const cut = (results: Json[], size: number, query: string) => {
  const share = shares(
    results.map((r) => r.text.length),
    size,
  );
  return results.map((r) => ({ ...r, text: passage(r.text, share, query) }));
};
/** Many lists in one order (reciprocal rank fusion). */
const fused = (lists: Json[][]): Json[] => {
  const all = new Map<string, { hit: Json; score: number }>();
  for (const list of lists)
    for (const [i, hit] of list.entries()) {
      const id = `${hit.uri} ${hit.key}`;
      const one = all.get(id) ?? { hit, score: 0 };
      one.score += 1 / (60 + i);
      all.set(id, one);
    }
  return [...all.values()].sort((a, b) => b.score - a.score).map(({ hit }) => hit);
};
/** What a prompt and the texts then read cost. */
const priced = (prompt: string, results: Json[]): Tried => {
  const read = given({ results });
  return { ...read, tokens: read.tokens + tokens(prompt), requests: 2 };
};

const WITH_MODEL: Record<string, Way> = {
  rewrite: async (run, { ask }) => {
    const prompt = `Someone looks in the files of an office for the answer to this question:\n${ask}\nWrite three short searches, one on each line and nothing else: the main words, the words that the files would use instead, and the main words in the other language (English or French).`;
    const others = (await told(prompt))
      .split("\n")
      .map((l) => l.replace(/^[\s\d.)*-]+/, "").trim());
    const lists: Json[][] = [];
    for (const query of [ask, ...others.filter(Boolean).slice(0, 3)])
      lists.push((await run(Search, { query, limit: 20, text: true })).results);
    return priced(prompt, cut(fused(lists).slice(0, 20), 12_000, [ask, ...others].join(" ")));
  },
  reorder: async (run, { ask }) => {
    const { results } = await run(Search, { query: ask, limit: 20, text: true });
    const list = cut(results, 6000, ask).map(
      (r, i) => `[${i + 1}] ${r.path}, ${r.title}: ${r.text.replace(/\s+/g, " ")}`,
    );
    const prompt = `${list.join("\n")}\n\nQuestion: ${ask}\nWhich of these texts answer the question? Write the numbers of at most eight, the best first, separated by commas, and nothing else.`;
    const best = ((await told(prompt)).match(/\d+/g) ?? [])
      .map((n) => results[Number(n) - 1])
      .filter(Boolean);
    return priced(prompt, cut([...new Set([...best, ...results])].slice(0, 8), 8000, ask));
  },
};

/** Has the model sum up every file, and waits until the search has that. */
async function summedUp(run: Run) {
  const at = Date.now();
  await run(TurnOn, { project: "resource://notes" });
  for (;;) {
    const { projects, working, stopped } = await run(SummariesStatus);
    const [own] = projects.filter((p: Json) => p.on);
    if (stopped) throw new Error(`The summaries stopped: ${stopped}`);
    if (!working && !own.waiting) {
      console.log(
        `${own.files} files summed up in ${Math.round((Date.now() - at) / 1000)} s, ${own.failed} without an answer`,
      );
      break;
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  // until the search has them
  await run(Search, { query: "files" });
  await new Promise((r) => setTimeout(r, 5000));
}

const only = process.env.ONLY;
const wanted = QUESTIONS.filter((q) => !only || q.kind === only || q.ask.includes(only));
const questions = process.env.EACH
  ? wanted.filter((q, i) => wanted.findIndex((o) => o.kind === q.kind) === i)
  : wanted;
const kinds = [...new Set(questions.map((q) => q.kind))];
const kept: object[] = [];

async function report(name: string, way: Way, run: Run) {
  const rows: { q: Question; share: number; right?: boolean; tried: Tried }[] = [];
  for (const q of questions) {
    const at = Date.now();
    const tried = await way(run, q).catch(
      (e): Tried => ({ read: "", tokens: 0, requests: 0, answer: `failed: ${e.message}` }),
    );
    const share = found(q, tried.read);
    const right = tried.answer === undefined ? undefined : answered(q, tried.answer);
    rows.push({ q, share, ...(right === undefined ? {} : { right }), tried });
    const { read: _read, ...told } = tried;
    kept.push({ way: name, ask: q.ask, kind: q.kind, share, right, ms: Date.now() - at, ...told });
    if (process.env.OUT) await writeFile(process.env.OUT, JSON.stringify(kept, null, 1));
  }
  const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
  const percent = (list: typeof rows) => `${Math.round(100 * mean(list.map((r) => r.share)))}%`;
  const told = rows.filter((r) => r.right !== undefined);
  console.log(
    `| ${[
      name,
      percent(rows),
      `${Math.round(100 * mean(rows.map((r) => named(r.q, r.tried.read))))}%`,
      ...kinds.map((k) => percent(rows.filter((r) => r.q.kind === k))),
      Math.round(mean(rows.map((r) => r.tried.tokens))),
      mean(rows.map((r) => r.tried.requests)).toFixed(1),
      told.length ? `${told.filter((r) => r.right).length} of ${told.length}` : "",
      told.length ? `${told.filter((r) => r.tried.answer?.includes("[[")).length}` : "",
    ].join(" | ")} |`,
  );
}

const asked = process.argv.slice(2);
const to = process.env.MODEL_ENDPOINT;
if (["chat", "rewrite", "reorder", "summaries"].some((way) => asked.includes(way)) && !to)
  throw new Error("This way needs a model: MODEL_ENDPOINT");
const model = await notingModel(to, process.env.MODEL_KEY);
/** What the model was given while `work` ran. */
const noting =
  (work: (run: Run, q: Question) => Promise<string>): Way =>
  async (run, q) => {
    model.noted();
    const answer = await work(run, q).catch((e) => `failed: ${e.message}`);
    return { ...model.noted(), ...(to ? { answer } : {}) };
  };
const ANSWERS: Record<string, Way> = {
  ask: noting(async (run, { ask }) => (await run(Ask, { question: ask })).text),
  chat: noting(async (run, { ask }) => {
    const { id } = await run(NewSession);
    const { events } = await run(SendMessage, { id, text: ask });
    return events.filter((e: Json) => e.role === "agent").at(-1)?.text ?? "";
  }),
};

await withFiles(async (run) => {
  await useModel(
    run,
    model.endpoint,
    process.env.MODEL ?? "any",
    process.env.MODEL_KEY ?? "no-real-key-7f3a",
  );
  console.log(
    `| Way | Found | Files | ${kinds.join(" | ")} | Tokens | Requests | Answers right | With a citation |`,
  );
  console.log(`| --- |${" --- |".repeat(kinds.length + 6)}`);
  const summaries = asked.includes("summaries");
  if (summaries) await summedUp(run);
  const others = Object.entries({ ...ANSWERS, ...WITH_MODEL });
  const ways = asked.length
    ? [
        ...(summaries ? Object.entries(WITH_SUMMARIES) : []),
        ...others.filter(([name]) => asked.includes(name)),
      ]
    : [...Object.entries(SEARCHES), ["what `ask` reads", ANSWERS.ask as Way] as const];
  for (const [name, way] of ways) await report(name, way, run);
});
model.close();
