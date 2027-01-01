// Every command of our fragments has one category and its tags, from one list of words
// (scripts/command-words.ts, docs/reference/command-tags.md; statewalker/statewalker-platform#1097).
// Tags are to choose the commands of an outside agent's token, so a capability must hold what it says.

import { beforeAll, expect, test } from "vitest";
import { CAPABILITY_ACTIONS, isCapability, VIEW_TAGS } from "../packages/core.sdk/src/index.js";
import { CATEGORIES, CATEGORY_OF, MARKS, PLACING, tagsPage } from "../scripts/command-words.js";
import { readDeclarations } from "./declaration-rules-support.js";

interface Labelled {
  id: string;
  access?: string;
  expose?: readonly string[];
  categories?: readonly string[];
  tags?: readonly string[];
}

/** The broad words of views (`VIEW_TAGS`), each a category's name in small letters. */
const BROAD = new Set<string>(VIEW_TAGS);
/** Each category's name in small letters -> the category. */
const LOWER: Record<string, string> = Object.fromEntries(
  Object.keys(CATEGORIES).map((c) => [c.toLowerCase(), c]),
);
/** Views that stand elsewhere than their category: what waits for a review is activity, of chats. */
const STANDS_APART = ["org.statewalker.chat/reviews"];
/** Open something and need more than "read": an owner's own views, and what moves the page about. */
const OPENS_WITH_MORE = [
  "org.statewalker.fsm-process/open-debugger",
  "org.statewalker.fsm-process/show-debugger",
  "org.statewalker.summaries/show",
  "system.agents/show-usage",
  "system.explorer/show-panes",
  "system.members/show-invitations",
  "system.workbench/move-application",
  "system.workbench/settings",
];

/** What is wrong with a command's words: nothing, for most. */
function problems({ id, access = "write", expose = [], categories = [], tags = [] }: Labelled) {
  const out: string[] = [];
  const own = tags.filter((t) => !(t in MARKS));
  const capabilities = own.filter(isCapability);
  const words = own.filter((t) => !isCapability(t));
  const [category] = categories;
  if (categories.length !== 1 || !category || !(category in CATEGORIES))
    out.push("needs one category of the list");
  if (!own.length) out.push("needs a tag");
  if (capabilities.length > 1) out.push("has two capabilities: each would open it");
  for (const word of words)
    if (word.includes(".")) out.push(`${word}: neither a subject nor a capability`);
  for (const tag of own) {
    if (tag in PLACING || (BROAD.has(tag) && STANDS_APART.includes(id))) continue;
    const subject = tag.split(".")[0] as string;
    const its = CATEGORY_OF.get(subject) ?? (BROAD.has(subject) ? category : undefined);
    if (!its) out.push(`${subject}: not a subject of the list`);
    else if (its !== category) out.push(`${subject} is of ${its}`);
    if (BROAD.has(tag) && tag !== category?.toLowerCase()) out.push(`${tag} is another category`);
  }
  if (capabilities.some((t) => t.split(".")[1] === "read") && access === "write")
    out.push("says read, and may change something");
  if (!capabilities.length) {
    if (expose.some((e) => e !== "agent")) out.push("is exposed, and needs a capability");
    if (access !== "read" && !OPENS_WITH_MORE.includes(id))
      out.push("does more than open something: needs a capability");
  }
  return out.map((p) => `${id}: ${p}`);
}

let commands: Labelled[];
beforeAll(async () => {
  commands = (await readDeclarations()).commands.map((c) => c.value);
}, 120_000);

test("every command has one category and its tags, of the list", () => {
  expect(commands.length).toBeGreaterThan(400);
  expect(commands.flatMap(problems)).toEqual([]);
});

test("the list has no word that no command uses", () => {
  const used = new Set(commands.flatMap((c) => (c.tags ?? []).map((t) => t.split(".")[0])));
  expect([...CATEGORY_OF.keys()].filter((s) => !used.has(s))).toEqual([]);
  const ids = commands.map((c) => c.id);
  expect([...OPENS_WITH_MORE, ...STANDS_APART].filter((id) => !ids.includes(id))).toEqual([]);
  // nor a mark that code looks for and no command has: what reads it would find nothing
  const all = new Set(commands.flatMap((c) => c.tags ?? []));
  expect(Object.keys(MARKS).filter((m) => !all.has(m))).toEqual([]);
  // the words of views are those of the categories
  const names = Object.keys(CATEGORIES).map((c) => c.toLowerCase());
  expect([...BROAD].filter((b) => !names.includes(b))).toEqual([]);
});

test("the list grows by its rules (command-tags.md, Adding a word)", () => {
  // a category or an action more is the decision of the platform's owner: recorded, then changed here
  expect(Object.keys(CATEGORIES)).toEqual([
    "Files",
    "Notes",
    "Assistant",
    "Development",
    "Sharing",
    "Activity",
    "Workspace",
  ]);
  expect(CAPABILITY_ACTIONS).toEqual(["read", "write", "run", "share", "manage"]);
  const subjects = Object.values(CATEGORIES).flatMap((c) => Object.keys(c.subjects));
  expect(subjects.filter((s, i) => subjects.indexOf(s) !== i)).toEqual([]); // in one category
  for (const s of subjects) expect(s).toMatch(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/);
  const actions: readonly string[] = CAPABILITY_ACTIONS;
  expect(subjects.filter((s) => actions.includes(s))).toEqual([]);
  // a category's name as a subject is of that category
  expect([...CATEGORY_OF].filter(([s, c]) => s in LOWER && LOWER[s] !== c)).toEqual([]);
  // one level of detail
  const deep = commands.flatMap((c) => c.tags ?? []).filter((t) => t.split(".").length > 3);
  expect(deep).toEqual([]);
});

test("the page names each capability with its commands (pnpm run docs)", async () => {
  const { now, want } = await tagsPage(`${import.meta.dirname}/..`);
  expect(now).toBe(want);
}, 120_000);

test("each rule is red on a bad command and quiet on a good one", () => {
  const good = { id: "g/log", access: "read", categories: ["Development"], tags: ["git.read"] };
  const of = (o: Partial<Labelled>) => problems({ ...good, ...o }).map((p) => p.slice(7));
  expect(of({})).toEqual([]);
  expect(of({ access: "write", tags: ["git.write.commits", "agents.ask-first"] })).toEqual([]);
  expect(of({ tags: ["git", "development"] })).toEqual([]);
  expect(of({ categories: [] })).toContain("needs one category of the list");
  expect(of({ categories: ["Git"] })).toContain("needs one category of the list");
  expect(of({ tags: undefined })).toContain("needs a tag");
  expect(of({ tags: ["agents.ask-first"] })).toContain("needs a tag");
  expect(of({ tags: ["git.read", "deploy.read"] })).toEqual([
    "has two capabilities: each would open it",
  ]);
  expect(of({ tags: ["git.inspect"] })).toEqual([
    "git.inspect: neither a subject nor a capability",
  ]);
  expect(of({ tags: ["svn.read"] })).toEqual(["svn: not a subject of the list"]);
  expect(of({ tags: ["files.read"] })).toEqual(["files is of Files"]);
  expect(of({ tags: ["git", "sharing"] })).toEqual(["sharing is another category"]);
  expect(of({ access: undefined })).toEqual(["says read, and may change something"]);
  expect(of({ tags: ["git"], expose: ["mcp"] })).toEqual(["is exposed, and needs a capability"]);
  expect(of({ tags: ["git"], access: "write" })).toEqual([
    "does more than open something: needs a capability",
  ]);
});
