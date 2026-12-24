// The run itself (run.ts) without an application: cut between a page's writing and its state, and
// a page that cannot be written.

import type { ModelApi } from "@statewalker/system.agents/api";
import { beforeEach, expect, test } from "vitest";
import { parseContents } from "../src/contents.js";
import type { Corpus, PassageOf } from "../src/corpus.js";
import { newRun, Writer } from "../src/run.js";
import { emptyState, readState, type SiteState } from "../src/state.js";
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
const writer = (state: SiteState, text: string, save?: () => Promise<void>) =>
  new Writer({
    site: { uri: "resource://w/works", name: "works", project: "resource://w", folder: "works" },
    contents,
    corpus: corpusOf(text),
    state,
    params: { site: "resource://w/works", mode: "write" },
    model: api,
    caller: "alice",
    texts: { sources: "Sources", nothing: "Nothing.", place: () => "" },
    limit: 20,
    read: async (file) => files.get(file),
    save: save ?? (async (file, page) => void files.set(file, page)),
    log: () => {},
  });
const begin = (state: SiteState) => {
  state.run = newRun("job", contents, { site: "resource://w/works", mode: "write" });
};
const go = async (state: SiteState, text: string) => {
  while ((await writer(state, text).step()) !== "done");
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
