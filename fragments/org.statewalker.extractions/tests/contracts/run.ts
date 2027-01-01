// How well real models fill fields of contracts whose answers are known (statewalker-root#1267): each
// model alone, and with a larger one that confirms every "yes" and mends what failed the checks.
//
//   MODEL_ENDPOINT=http://127.0.0.1:8790/v1 pnpm exec tsx --conditions=source \
//     fragments/org.statewalker.extractions/tests/contracts/run.ts haiku sonnet opus haiku+opus
//
// "haiku+opus": haiku reads, opus is the larger one. SHORT=1 LONG=0 takes fewer contracts (20 and 12
// at most), AT_ONCE=3 contracts side by side, OUT=<folder> is where answers and results go, MODEL_KEY
// the key. A request once answered is never asked again with the same OUT: a run that was cut goes on, and
// "haiku+opus" after "haiku" pays only for opus.
//
// The contracts are of CUAD v1 (The Atticus Project, CC BY 4.0), marked by lawyers. contracts.json
// names the 32 that are read, chosen by chance among those of 4,000 to 13,000 letters ("short") and of
// 28,000 to 48,000 ("long"), with the lawyers' answers. Their texts, 40 MB, are fetched the first time.

import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ModelStepAnswer, ModelUse } from "@statewalker/system.agents/api";
import type { Extracted, Field } from "../../src/api.js";
import { type Asked, extractRows } from "../../src/extract.js";

const TEXTS =
  "https://huggingface.co/datasets/theatticusproject/cuad/resolve/main/CUAD_v1/CUAD_v1.json";
/** List prices of 2027-01-01, in dollars for a million tokens, read and written. */
const PRICES: Record<string, [number, number]> = {
  haiku: [0.1, 0.5],
  sonnet: [2, 10],
  opus: [4, 20],
};

const yes = (name: string, description: string): Field => ({ name, type: "boolean", description });
const FIELDS: Field[] = [
  {
    name: "governing_law",
    type: "text",
    description: "The state or country whose law governs the contract's interpretation",
  },
  { name: "agreement_date", type: "date", description: "The date of the contract" },
  yes(
    "renewal",
    "Whether the contract is renewed or extended after its first term, by itself or by one party with notice",
  ),
  yes(
    "termination_for_convenience",
    "Whether a party can end the contract without cause, only by giving notice",
  ),
  yes(
    "exclusivity",
    "Whether a party commits to deal only with the other: exclusive dealing, supply, licence or territory",
  ),
  yes(
    "cap_on_liability",
    "Whether liability for a breach is capped: a maximum amount, or a time limit to bring claims",
  ),
  yes("audit_rights", "Whether a party may audit the books, records or places of the other"),
  yes("insurance", "Whether a party must keep insurance for the benefit of the other"),
];

interface Contract {
  title: string;
  kind: "short" | "long";
  /** By field; one that is missing has no answer to compare with. */
  known: Record<string, string | boolean | null>;
}

const { MODEL_ENDPOINT: endpoint = "", MODEL_KEY: key = "none" } = process.env;
const out = process.env.OUT ?? join(import.meta.dirname, "out");
const atOnce = Number(process.env.AT_ONCE ?? 3);
const counts = { short: Number(process.env.SHORT ?? 20), long: Number(process.env.LONG ?? 12) };
const plans = process.argv.slice(2);
if (!endpoint || !plans.length) {
  console.log("MODEL_ENDPOINT=<…/v1> run.ts <model>[+<larger model>] …");
  process.exit(1);
}
await mkdir(join(out, "requests"), { recursive: true });

// ---- the model -------------------------------------------------------------------------------------

/** What the requests of one contract took. */
interface Spent {
  seconds: number;
  dollars: number;
  used: ModelUse;
  requests: Record<string, number>;
}

function modelOf(name: string, spent: Spent): Asked {
  return {
    async step({ messages, tools }) {
      const body = JSON.stringify({
        model: name,
        messages: messages.map((m) => ({
          role: m.role === "agent" ? "assistant" : m.role,
          content: m.text,
        })),
        tools: tools?.map((t) => ({
          type: "function",
          function: { name: t.name, parameters: t.input },
        })),
        tool_choice: "required",
      });
      const id = createHash("sha256").update(body).digest("hex").slice(0, 24);
      const file = join(out, "requests", `${name}-${id}.json`);
      let kept: { answer: ModelStepAnswer; seconds: number };
      if (existsSync(file)) kept = JSON.parse(await readFile(file, "utf8"));
      else {
        const start = performance.now();
        const answer = await request(body);
        kept = { answer, seconds: (performance.now() - start) / 1000 };
        await writeFile(file, JSON.stringify(kept));
      }
      const { input = 0, output = 0 } = kept.answer.used ?? {};
      const [read, written] = PRICES[name] ?? [0, 0];
      spent.seconds += kept.seconds;
      spent.dollars += (input * read + output * written) / 1e6;
      spent.used.input += input;
      spent.used.output += output;
      spent.requests[name] = (spent.requests[name] ?? 0) + 1;
      return kept.answer;
    },
  };
}

async function request(body: string): Promise<ModelStepAnswer> {
  const response = await fetch(`${endpoint}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body,
  });
  if (!response.ok) throw new Error(`${response.status}: ${await response.text()}`);
  const { choices, usage } = (await response.json()) as {
    choices: {
      finish_reason?: string;
      message: {
        content?: string | null;
        tool_calls?: { function: { name: string; arguments: string } }[];
      };
    }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  const [choice] = choices;
  const calls = choice?.message.tool_calls?.map(({ function: f }) => ({
    name: f.name,
    args: f.arguments,
  }));
  return {
    text: choice?.message.content ?? "",
    ...(calls?.length ? { toolCalls: calls } : {}),
    ...(choice?.finish_reason === "length" ? { cut: true as const } : {}),
    used: {
      input: usage?.prompt_tokens ?? 0,
      output: usage?.completion_tokens ?? 0,
      cached: 0,
      requests: 1,
    },
  };
}

// ---- the contracts ---------------------------------------------------------------------------------

async function contracts(): Promise<(Contract & { text: string })[]> {
  const file = join(out, "CUAD_v1.json");
  if (!existsSync(file)) {
    const response = await fetch(TEXTS);
    if (!response.ok) throw new Error(`The contracts can't be fetched: ${response.status}`);
    await writeFile(file, Buffer.from(await response.arrayBuffer()));
  }
  const { data } = JSON.parse(await readFile(file, "utf8")) as {
    data: { title: string; paragraphs: { context: string }[] }[];
  };
  const texts = new Map(data.map((d) => [d.title, d.paragraphs[0]?.context ?? ""]));
  const all = JSON.parse(
    await readFile(join(import.meta.dirname, "contracts.json"), "utf8"),
  ) as Contract[];
  return (["short", "long"] as const).flatMap((kind) =>
    all
      .filter((c) => c.kind === kind)
      .slice(0, counts[kind])
      .map((c) => {
        const text = texts.get(c.title);
        if (!text) throw new Error(`No text of ${c.title}`);
        return { ...c, text };
      }),
  );
}

const letters = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");
/** Whether a field was answered as the lawyers did. A yes or no that is empty counts as a no. */
function right(field: Field, got: unknown, known: string | boolean | null): boolean {
  if (field.type === "boolean") return Boolean(got) === known;
  if (known === null || got === null) return known === got;
  const [a, b] = [letters(String(got)), letters(String(known))];
  return field.type === "date" ? got === known : a.includes(b) || b.includes(a);
}

// ---- a plan, measured ------------------------------------------------------------------------------

interface Result {
  contract: Contract;
  got: Extracted;
  spent: Spent;
}

async function measure(plan: string, all: (Contract & { text: string })[]): Promise<Result[]> {
  const [reader = "", larger] = plan.split("+");
  const results: Result[] = [];
  const waiting = all.entries();
  await Promise.all(
    Array.from({ length: atOnce }, async () => {
      for (const [i, { text, ...contract }] of waiting) {
        const spent: Spent = {
          seconds: 0,
          dollars: 0,
          used: { input: 0, output: 0, cached: 0, requests: 0 },
          requests: {},
        };
        const got = await extractRows(
          modelOf(reader, spent),
          { text, tables: { contract: { fields: FIELDS } } },
          larger ? { larger: modelOf(larger, spent) } : {},
        );
        results[i] = { contract, got, spent };
        console.error(`${plan}: ${contract.title.slice(0, 60)}, ${spent.seconds.toFixed(0)} s`);
      }
    }),
  );
  return results;
}

const percent = (part: number, of: number) => (of ? `${Math.round((100 * part) / of)}%` : "-");

function row(name: string, kind: string, results: readonly Result[]) {
  let [count, good, hit, claimed, there] = [0, 0, 0, 0, 0];
  const sum = (of: (s: Spent) => number) => results.reduce((n, r) => n + of(r.spent), 0);
  const requests: Record<string, number> = {};
  const problems: Record<string, number> = {};
  for (const { contract, got, spent } of results) {
    for (const field of FIELDS) {
      const known = contract.known[field.name];
      if (known === undefined) continue;
      const value = got.tables.contract?.[0]?.[field.name] ?? null;
      count++;
      if (right(field, value, known)) good++;
      if (field.type !== "boolean") continue;
      if (value && known) hit++;
      if (value) claimed++;
      if (known) there++;
    }
    for (const [m, n] of Object.entries(spent.requests)) requests[m] = (requests[m] ?? 0) + n;
    for (const { kind } of got.problems) problems[kind] = (problems[kind] ?? 0) + 1;
  }
  const files = results.length;
  return {
    plan: name,
    contracts: `${files} ${kind}`,
    right: `${good}/${count} = ${percent(good, count)}`,
    precision: percent(hit, claimed),
    recall: percent(hit, there),
    "tokens in": Math.round(sum((s) => s.used.input) / files),
    "tokens out": Math.round(sum((s) => s.used.output) / files),
    "$ for 1000": ((1000 * sum((s) => s.dollars)) / files).toFixed(2),
    "s a file": (sum((s) => s.seconds) / files).toFixed(1),
    requests: Object.entries(requests)
      .map(([m, n]) => `${m} ${n}`)
      .join(", "),
    problems: Object.entries(problems)
      .map(([k, n]) => `${k} ${n}`)
      .join(", "),
  };
}

const all = await contracts();
const nothing = all.map(
  (contract): Result => ({
    contract,
    got: { tables: {}, evidence: [], problems: [] } as unknown as Extracted,
    spent: { seconds: 0, dollars: 0, used: {} as ModelUse, requests: {} },
  }),
);
const rows: object[] = [];
const tell = (name: string, results: readonly Result[]) => {
  for (const kind of ["short", "long"] as const) {
    const some = results.filter((r) => r.contract.kind === kind);
    if (some.length) rows.push(row(name, kind, some));
  }
};
for (const kind of ["short", "long"] as const) {
  const some = nothing.filter((r) => r.contract.kind === kind);
  if (!some.length) continue;
  const { right } = row("", kind, some);
  rows.push({ plan: "(nothing answered)", contracts: `${some.length} ${kind}`, right });
}
for (const plan of plans) {
  const results = await measure(plan, all);
  await writeFile(join(out, `${plan}.json`), JSON.stringify(results, undefined, 1));
  tell(plan, results);
}
await writeFile(join(out, "table.json"), JSON.stringify(rows, undefined, 1));
console.table(rows);
