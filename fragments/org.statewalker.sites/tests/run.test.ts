// The run itself (run.ts) without an application: stopped around a page's writing, with the page or
// its files changed meanwhile, a page that cannot be written, and one that is a person's.

import type { ModelApi } from "@statewalker/system.agents/api";
import { beforeEach, expect, test } from "vitest";
import type { WriteParams } from "../src/api.js";
import { parseContents } from "../src/contents.js";
import type { Corpus, PassageOf } from "../src/corpus.js";
import { newRun, Writer } from "../src/run.js";
import { emptyState, readState, type SiteState, takeBack } from "../src/state.js";
import { Finder, plain } from "../src/words.js";
import { answer, model, reset } from "./model.js";

beforeEach(reset);

const contents = parseContents("---\nsources: [a.md]\n---\n# Works\n\n- [Budget](budget.md)\n");
const api: ModelApi = {
  ready: async () => true,
  async step({ messages, tools }) {
    const name = tools?.[0]?.name ?? "";
    model.asked.push(name);
    return { toolCalls: [{ name, args: answer(name, messages[1]?.text ?? "") }] };
  },
};
function corpusOf(text: string): Corpus {
  const piece = { section: "", part: 0, title: "", place: {}, text };
  const passages: PassageOf[] = [{ path: "a.md", piece, hash: text }];
  return {
    key: text,
    files: ["a.md"],
    unread: [],
    has: (hash) => hash === text,
    finder: new Finder(passages, (p) => p.piece.text),
    stands: ({ quote }) => plain(text).includes(plain(quote)),
  };
}
const files = new Map<string, string>();
const WRITE: WriteParams = { site: "resource://w/works", mode: "write" };
const writer = (state: SiteState, text: string, save?: () => Promise<void>, params = WRITE) =>
  new Writer({
    site: { uri: "resource://w/works", name: "works", project: "resource://w", folder: "works" },
    contents,
    corpus: corpusOf(text),
    state,
    params,
    model: api,
    caller: "alice",
    texts: { sources: "Sources", nothing: "Nothing.", place: () => "" },
    limit: 20,
    read: async (file) => files.get(file),
    save: save ?? (async (file, page) => void files.set(file, page)),
    log: () => {},
  });
const begin = (state: SiteState) => {
  state.run = newRun("job", contents, WRITE);
};
const go = async (state: SiteState, text: string, params = WRITE) => {
  while ((await writer(state, text, undefined, params).step()) !== "done");
};
const copy = (state: SiteState) => readState(JSON.stringify(state));

test("cut after a page is written, before its state is kept: its text is not a person's", async () => {
  files.clear();
  let state = emptyState();
  begin(state);
  await go(state, "The budget is 1200 euros.");
  expect(files.get("budget.md")).toContain("1200");

  const text = "The budget is 1500 euros.";
  begin(state);
  while (state.run?.phase !== "put") await writer(state, text).step();
  // the state as it was kept last; the page is written, and the host stops
  const kept = copy(state);
  await writer(state, text).step();
  const page = files.get("budget.md");
  expect(page).toContain("1500");
  state = kept;
  await go(state, text);
  expect(files.get("budget.md")).toBe(page);
  expect(page).not.toContain("1200");
  expect(state.pages["budget.md"]?.unsupported).toEqual([]);
});

test("a page that cannot be written is failed, and what was saved stays known", async () => {
  files.clear();
  const state = emptyState();
  begin(state);
  await go(state, "The budget is 1200 euros.");
  const saved = state.pages["budget.md"]?.saved;
  begin(state);
  const no = async () => {
    throw new Error("Read only");
  };
  while (state.pages["budget.md"]?.mark !== "failed")
    await writer(state, "The budget is 1500 euros.", no).step();
  expect(state.pages["budget.md"]).toMatchObject({ saved, error: "Read only" });
});

/** A page written from 1200 euros, then a run stopped before it writes 1500. */
async function stopped() {
  files.clear();
  const state = emptyState();
  begin(state);
  await go(state, "The budget is 1200 euros.");
  begin(state);
  while (state.run?.phase !== "put") await writer(state, "The budget is 1500 euros.").step();
  return state;
}

test("a run given up before its page is written: the next one writes it", async () => {
  const state = await stopped();
  takeBack(state, files.get("budget.md"));
  expect(state.run?.written).toEqual([]);
  begin(state);
  await go(state, "The budget is 1500 euros.");
  expect(files.get("budget.md")).toContain("1500");
  expect(files.get("budget.md")).not.toContain("1200");
});

test("a page changed while the host was down keeps what the person wrote", async () => {
  const state = await stopped();
  files.set("budget.md", `${files.get("budget.md")}\nCall the bank.\n`);
  await go(copy(state), "The budget is 1500 euros.");
  const page = files.get("budget.md") ?? "";
  expect(page).toContain("1500");
  expect(page).not.toContain("1200");
  expect(page.match(/Call the bank/g)).toHaveLength(1);
});

test("changed after it was written, its state not kept: no text is doubled or lost", async () => {
  const state = await stopped();
  const kept = copy(state);
  await writer(state, "The budget is 1500 euros.").step();
  files.set("budget.md", `${files.get("budget.md")}\nCall the bank.\n`);
  await go(kept, "The budget is 1500 euros.");
  const page = files.get("budget.md") ?? "";
  expect(page.match(/The budget is 1500 euros\. \[1\]/g)).toHaveLength(1);
  expect(page.match(/Call the bank/g)).toHaveLength(1);
});

test("what no longer stands when the page is written is left out, and the page is out of date", async () => {
  const state = await stopped();
  await go(state, "Nothing of it.");
  expect(files.get("budget.md")).not.toMatch(/1200|1500/);
  expect(state.pages["budget.md"]?.mark).toBe("outdated");
});

test("a page that stood there before is a person's, until it is asked for by itself", async () => {
  files.clear();
  const own = "---\na: 1\n---\n# My budget\n\n## Income\n\nMine.\n\n## Sources\n\nMy ledger.\n";
  files.set("budget.md", own);
  const state = emptyState();
  begin(state);
  await go(state, "The budget is 1200 euros.");
  expect(files.get("budget.md")).toBe(own);
  const params = { ...WRITE, only: "budget.md" };
  state.run = newRun("job", contents, params);
  await go(state, "The budget is 1200 euros.", params);
  const page = files.get("budget.md") ?? "";
  for (const part of ["1200", "a: 1", "# My budget", "## Income", "Mine.", "My ledger."])
    expect(page).toContain(part);
});
