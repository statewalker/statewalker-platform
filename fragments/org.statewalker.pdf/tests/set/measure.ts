// The set through the application on a host, one step after the other: the files stored, their
// texts extracted, the scanned pages recognized, and the three indexes made; then searched, each
// way. The host starts anew before each, so that the time, the processor time and the peak of
// memory are its own.

import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { HostRun } from "@statewalker/devkit.app.node/hosts";
import { ID as OCR, RECOGNIZE } from "@statewalker/fragment.ocr/api";
import { MEANING, PARTS, ID as SEARCH, Search, Status } from "@statewalker/fragment.search/api";
import { ReadDocument, WriteFile } from "@statewalker/system.files/api";
import { ListJobs } from "@statewalker/system.jobs/api";
import type { Alone } from "./alone.ts";
import { addressOf, driven, PROJECT } from "./app-run.ts";
import { recognizedPages, type Usage, usage, type Volume, volume } from "./meter.ts";
import type { SetFile } from "./prepare.ts";
import { KINDS, type Kind, type Query, queriesFor } from "./queries.ts";
import { type Answer, tally } from "./tally.ts";

const here = fileURLToPath(new URL(".", import.meta.url));

export interface StepReport {
  step: string;
  /** Seconds, by the clock and of one processor. */
  time: number;
  cpu: number;
  /** MB: when the host was idle before, and at most. */
  idle: number;
  peak: number;
  /** What it worked on, and what it made. */
  what: Record<string, number>;
  volume: Volume;
}

export interface SearchReport {
  /** What was on: "words", "words + meaning"… */
  ways: string;
  kind: Kind;
  under: "files" | "scans";
  answer: Answer;
  idle: number;
  peak: number;
}

export interface Report {
  host: string;
  small: boolean;
  steps: StepReport[];
  searches: SearchReport[];
  alone: Alone;
  /** The files by what became of them, for each group of the set. */
  states: Record<string, Record<string, number>>;
  /** The share of the words of the scanned copies that were recognized. */
  recognized: { all: number; median: number };
  /** Of the files read once more with nothing changed. */
  again: { recognized: number };
  wrong: string[];
}

export interface Options {
  host: string;
  /** The set's folder (prepare.ts). */
  set: string;
  small: boolean;
  /** What the command lines of the host's processes hold. */
  mark: string;
  /** Where the host keeps its databases. */
  data: string;
}

const wordsOf = (text: string) => text.toLowerCase().match(/\p{L}{3,}/gu) ?? [];

/** The share of `expected`'s words that `found` holds, each as often. */
function shareOf(expected: string, found: string): number {
  const left = new Map<string, number>();
  for (const w of wordsOf(found)) left.set(w, (left.get(w) ?? 0) + 1);
  const words = wordsOf(expected);
  let hit = 0;
  for (const w of words) {
    const n = left.get(w) ?? 0;
    if (n) {
      hit++;
      left.set(w, n - 1);
    }
  }
  return words.length ? hit / words.length : 1;
}

export async function measure(
  run: HostRun,
  { host, set: folder, small, mark, data }: Options,
): Promise<void> {
  const { command, create, install, turn, heed, states, settled } = driven(run);
  const set = JSON.parse(readFileSync(join(folder, "set.json"), "utf8")) as SetFile[];
  const steps: StepReport[] = [];
  const searches: SearchReport[] = [];

  /** Starts the host anew, and has the runtime there. */
  const fresh = async (): Promise<Usage> => {
    await run.restart();
    await command(ListJobs);
    return usage(mark);
  };
  const step = async (
    name: string,
    work: () => Promise<unknown>,
    what: () => Promise<Record<string, number>>,
    before?: Usage,
  ) => {
    const idle = before ?? (await fresh());
    const from = performance.now();
    await work();
    const time = (performance.now() - from) / 1000;
    const { cpu, peak } = usage(mark);
    steps.push({
      step: name,
      time,
      cpu: cpu - idle.cpu,
      idle: idle.memory,
      peak,
      what: await what(),
      volume: volume(data),
    });
    console.log(`${name}: ${time.toFixed(1)} s, ${JSON.stringify(steps.at(-1)?.what)}`);
  };
  const count = async (...of: string[]) =>
    [...(await states()).values()].filter((s) => of.includes(s)).length;

  // ---- the steps ----

  await create();
  await step(
    "Store the files",
    async () => {
      for (const { path } of set)
        await command(WriteFile, {
          uri: addressOf(path),
          base64: readFileSync(join(folder, path)).toString("base64"),
        });
    },
    async () => ({ files: set.length, bytes: set.reduce((n, f) => n + f.size, 0) }),
    usage(mark),
  );
  await step("Extract the text", settled, async () => ({
    files: (await states()).size,
    read: await count("read"),
    "without text": await count("no-text"),
  }));
  const extracted = await states();
  await turn(`${OCR}/${RECOGNIZE}`, true);
  // those without text, and those with a page that has none
  const pictured = set.filter(
    (f) =>
      extracted.get(f.path) === "no-text" ||
      (f.group === "text" && f.texts.some((text) => text.length < 20)),
  );
  await step(
    "Recognize the scanned pages",
    () => settled(pictured.map((f) => f.path)),
    async () => ({
      files: pictured.length,
      pages: recognizedPages(data),
      "read now":
        (await count("read")) - [...extracted.values()].filter((s) => s === "read").length,
    }),
  );
  const status = async () => (await command(Status, { under: PROJECT })).indexes[0] ?? {};
  const made = async () => {
    const { documents = 0, blocks = 0 } = await status();
    return { documents, blocks };
  };
  await step(
    "Make the full-text index",
    async () => {
      await install(SEARCH);
      await settled();
    },
    made,
  );

  // ---- the searches, each way as soon as its index is there ----

  const queries = {
    files: queriesFor(
      set,
      set.filter((f) => !f.of && f.group === "text"),
    ),
    scans: queriesFor(
      set,
      set.filter((f) => f.of),
    ),
  };
  const search = async (ways: string, ...kinds: Kind[]) => {
    for (const kind of kinds)
      for (const under of ["files", "scans"] as const) {
        const idle = await fresh();
        const answer = await tally(
          queries[under][kind],
          async (query) => {
            const { results } = await command(Search, { query, under: `${PROJECT}/${under}` });
            return results;
          },
          () => usage(mark).cpu,
        );
        searches.push({ ways, kind, under, answer, idle: idle.memory, peak: usage(mark).peak });
        console.log(
          `search ${kind} by ${ways} in ${under}: ${answer.median.toFixed(0)} ms, ${answer.ten} found`,
        );
      }
  };
  await search("words", "text");
  // turned on once the host has started: it would make the index as it wakes, before the clock runs
  await step(
    "Make the vector index",
    async () => {
      await turn(`${SEARCH}/${MEANING}`, true);
      await heed();
      await settled();
    },
    async () => ({ documents: (await status()).meaning ?? 0, blocks: (await made()).blocks }),
  );
  await search("words + meaning", "text", "similarity");
  await turn(`${SEARCH}/${MEANING}`, false);
  await step(
    "Make the n-gram index",
    async () => {
      await turn(`${SEARCH}/${PARTS}`, true);
      await heed();
      await settled();
    },
    made,
  );
  await search("words + parts", "parts", "text");
  await turn(`${SEARCH}/${MEANING}`, true);
  await heed();
  await settled();
  await search("all three", "text", "similarity", "parts");

  // ---- once more, with nothing changed ----

  const pages = recognizedPages(data);
  await step("Read all again, nothing changed", () => settled([""]), made);
  const again = { recognized: recognizedPages(data) - pages };

  // ---- what became of each file ----

  const now = await states();
  const byGroup: Report["states"] = {};
  const wrong: string[] = [];
  /** What each group may end as. */
  const right: Record<string, string[]> = {
    text: ["read"],
    picture: ["read", "no-text"],
    empty: ["read", "no-text"],
    locked: ["protected"],
    damaged: ["damaged", "no-text", "too-large"],
    endless: ["too-large", "no-text", "read"],
  };
  for (const file of set) {
    const group = file.of ? "scanned copy" : file.group;
    const state = now.get(file.path) ?? "missing";
    byGroup[group] ??= {};
    byGroup[group][state] = (byGroup[group][state] ?? 0) + 1;
    if (!(file.of ? ["read"] : (right[file.group] ?? [])).includes(state))
      wrong.push(`${file.path} (${group}): ${state}`);
  }
  const shares: number[] = [];
  let hit = 0;
  let words = 0;
  for (const file of set.filter((f) => f.of)) {
    const read = await command(ReadDocument, { uri: addressOf(file.path) }).catch(() => ({}));
    const expected = file.texts.join("\n");
    const share = shareOf(expected, read.markdown ?? "");
    shares.push(share);
    hit += share * wordsOf(expected).length;
    words += wordsOf(expected).length;
  }
  shares.sort((a, b) => a - b);
  const recognized = { all: hit / words, median: shares[Math.floor(shares.length / 2)] ?? 0 };

  // ---- the indexes by themselves ----

  const asked = join(data, "queries.json");
  writeFileSync(asked, JSON.stringify(queries.files satisfies Record<Kind, Query[]>));
  const alone = JSON.parse(
    execFileSync(process.execPath, [join(here, "alone.ts"), data, asked], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "inherit"],
      maxBuffer: 1 << 26,
    }),
  ) as Alone;
  for (const kind of KINDS)
    console.log(`index alone, ${kind}: ${alone[kind].median.toFixed(1)} ms`);

  const report: Report = {
    host,
    small,
    steps,
    searches,
    alone,
    states: byGroup,
    recognized,
    again,
    wrong,
  };
  mkdirSync(join(here, "reports"), { recursive: true });
  const name = join(here, "reports", `${host}-${small ? "small" : "whole"}`);
  writeFileSync(`${name}.json`, JSON.stringify(report, null, 2));
}
