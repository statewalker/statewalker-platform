// How well the application finds what answers the questions (questions.ts) in the fixed files, and what
// it costs, each way of looking for it beside the others:
//
//   node tests/questions/run.ts                 what a search finds and what the wiki's ask gives its
//                                               model to read; no model is needed
//   MODEL_ENDPOINT=http://…/v1 node tests/questions/run.ts ask chat
//                                               the wiki's answers and a chat's, by a real model (`MODEL`,
//                                               `MODEL_KEY`), each compared with the words it should hold
//
// `ONLY=<text>` asks only the questions of that kind, or with that text, and `EACH=1` one of each kind. `OUT=<file>` keeps every answer as JSON.
// The search by meaning takes part when the model was shipped (`pnpm model`).

import { writeFile } from "node:fs/promises";
import { NewSession, SendMessage } from "@statewalker/fragment.chat/api";
import { GetBlock, Search } from "@statewalker/fragment.search/api";
import { Ask } from "@statewalker/fragment.wiki/api";
import { ReadDocument } from "@statewalker/system.files/api";
import { notingModel } from "./model.ts";
import { QUESTIONS, type Question } from "./questions.ts";
import { answered, found, type Json, type Run, tokens, useModel, withFiles } from "./set.ts";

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

/** The sections beside the first five places found, read too. */
const beside: Way = async (run, { ask }) => {
  const first = given(await run(Search, { query: ask, size: 8000 }));
  const { results } = await run(Search, { query: ask, size: 8000 });
  const seen = new Set(results.map((r: Json) => `${r.uri} ${r.key}`));
  for (const { uri, key } of results.slice(0, 5)) {
    const { sections } = await run(ReadDocument, { uri, section: key });
    const at = sections.findIndex((s: Json) => s.key === key);
    for (const s of [sections[at - 1], sections[at + 1]]) {
      if (!s || seen.has(`${uri} ${s.key}`)) continue;
      seen.add(`${uri} ${s.key}`);
      const { read, tokens } = given(await run(GetBlock, { uri, key: s.key }));
      first.read += read;
      first.tokens += tokens;
      first.requests++;
    }
  }
  return first;
};

const SEARCHES: Record<string, Way> = {
  "10 places, snippets": searched({}),
  "10 places, whole texts": searched({ text: true }),
  "10 places, 4,000 characters": searched({ size: 4000 }),
  "10 places, 8,000 characters": searched({ size: 8000 }),
  "20 places, 8,000 characters": searched({ limit: 20, size: 8000 }),
  "20 places, 12,000 characters": searched({ limit: 20, size: 12_000 }),
  "10 places, 8,000 characters, and the sections beside": beside,
};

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
      ...kinds.map((k) => percent(rows.filter((r) => r.q.kind === k))),
      Math.round(mean(rows.map((r) => r.tried.tokens))),
      mean(rows.map((r) => r.tried.requests)).toFixed(1),
      told.length ? `${told.filter((r) => r.right).length} of ${told.length}` : "",
    ].join(" | ")} |`,
  );
}

const asked = process.argv.slice(2);
const to = process.env.MODEL_ENDPOINT;
if (asked.includes("chat") && !to) throw new Error("A chat needs a model: MODEL_ENDPOINT");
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
  console.log(`| Way | Found | ${kinds.join(" | ")} | Tokens | Requests | Answers right |`);
  console.log(`| --- |${" --- |".repeat(kinds.length + 4)}`);
  const ways = asked.length
    ? Object.entries(ANSWERS).filter(([name]) => asked.includes(name))
    : [...Object.entries(SEARCHES), ["what `ask` reads", ANSWERS.ask as Way] as const];
  for (const [name, way] of ways) await report(name, way, run);
});
model.close();
