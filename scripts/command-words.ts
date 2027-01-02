// The words the commands of our fragments are grouped by, in one place: the categories and, in each,
// the subjects its commands' tags begin with. docs/reference/command-tags.md says how they are used;
// its tables are made from this and from the fragments (`pnpm run docs`), and
// tests/command-words.test.ts holds every command to it.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/** category -> what it is about, and its subjects -> what each is about. */
export const CATEGORIES: Record<string, { about: string; subjects: Record<string, string> }> = {
  Files: {
    about: "files, and what is found and read in them",
    subjects: {
      charts: "charts made of tables",
      drawings: "drawings of shapes, texts and arrows",
      maps: "maps, and the base maps they are drawn on",
      extractions: "tables filled from files by a model",
      files: "files and folders",
      indexes: "the indexes that searches use",
      links: "links, mentions and tags between notes",
      projects: "projects, their kinds and templates",
      search: "searches in files",
      storages: "storages where folders are kept",
      summaries: "summaries of folders",
      tables: "data files and databases asked in SQL",
      trash: "deleted files, until they are gone for good",
      versions: "versions of documents, and comparisons",
    },
  },
  Notes: {
    about: "what a person writes down",
    subjects: { notes: "notes", todos: "todos" },
  },
  Assistant: {
    about: "the assistant, and what it makes from documents",
    subjects: {
      assistant: "the assistant's session and its approvals",
      chats: "chats",
      collections: "collections of documents that a chat rests on",
      commands: "the commands themselves, and skills",
      models: "the model, its key and its usage",
      reports: "reports",
      servers: "outside servers that bring tools",
      sites: "sites written from files",
      wikis: "wikis, and answers from them",
    },
  },
  Development: {
    about: "making programs",
    subjects: {
      build: "builders, builds and their problems",
      code: "source code as its language sees it",
      deploy: "deployments and their releases",
      git: "git repositories",
      preview: "the page of a project, running",
      scripts: "scripts, their runs, data and rights",
      tests: "tests of a project",
      workers: "the Worker of a project",
    },
  },
  Sharing: {
    about: "other people and other places",
    subjects: {
      messages: "rooms and messages",
      members: "the people of the workspace",
      peers: "the peers that reach the runtime",
      peershare: "services shared with guests",
      sync: "folders kept the same in two places",
    },
  },
  Activity: {
    about: "what goes on",
    subjects: {
      jobs: "work in the background",
      processes: "processes, their runs and requests",
    },
  },
  Workspace: {
    about: "the application itself",
    subjects: {
      fragments: "the fragments installed",
      help: "the help",
      settings: "settings, language and look",
      workbench: "the page: its views, tabs and notices",
    },
  },
};

/** subject -> its category. */
export const CATEGORY_OF = new Map(
  Object.entries(CATEGORIES).flatMap(([name, { subjects }]) =>
    Object.keys(subjects).map((s) => [s, name] as const),
  ),
);

/** Words that only place a view, beside the six broad ones (`VIEW_TAGS` of core.sdk): a place may take
 * them, and they say nothing of a category. */
export const PLACING: Record<string, string> = {
  about: "tells of the file in front",
};

/** Tags that tell the code something, and group nothing: any command may have them beside its own. */
export const MARKS: Record<string, string> = {
  "agents.ask-first": "an agent's call asks its person first, though writing is allowed",
  "agents.sends-out":
    "what it is given may leave the application: once its agent read restricted data, a call asks its person first",
  "code.fix": "offered beside a build with errors",
  "code.problems": "asked by the Problems view about each file open in an editor",
};

/** Examples and trials: their words are their own. */
export const EXAMPLES = ["hello", "tally", "planner", "sandbox"].map((n) => `org.statewalker.${n}`);

interface Command {
  kind: string;
  id: string;
  access?: string;
  expose?: readonly string[];
  tags?: readonly string[];
}

export const TAGS_PAGE = "docs/reference/command-tags.md";
const BEGIN = (part: string) => `<!-- generated:${part}, by pnpm run docs -->`;
const END = (part: string) => `<!-- /generated:${part} -->`;

const table = (head: string[], rows: string[][]) =>
  [head, head.map(() => "---"), ...rows].map((r) => `| ${r.join(" | ")} |`).join("\n");

const wordsPart = () =>
  table(
    ["Category", "About", "Subjects"],
    Object.entries(CATEGORIES).map(([name, { about, subjects }]) => [
      `**${name}**`,
      about,
      Object.entries(subjects)
        .map(([s, what]) => `\`${s}\`: ${what}`)
        .join("<br>"),
    ]),
  );

/** Each capability with its commands: those that an outside caller reaches (`expose`) apart. */
function capabilitiesPart(commands: readonly Command[], isCapability: (tag: string) => boolean) {
  const by = new Map<string, Command[]>();
  for (const c of commands)
    for (const tag of c.tags ?? []) if (isCapability(tag)) by.set(tag, [...(by.get(tag) ?? []), c]);
  const list = (of: Command[]) =>
    of
      .map((c) => `\`${c.id}\`${c.access === "admin" ? " (admin)" : ""}`)
      .sort()
      .join("<br>");
  return table(
    ["Capability", "Exposed to agents or programs", "For people and code only"],
    [...by]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([tag, its]) => [
        `\`${tag}\``,
        list(its.filter((c) => c.expose?.length)),
        list(its.filter((c) => !c.expose?.length)),
      ]),
  );
}

/** The page as it should be, and as it is. */
export async function tagsPage(root: string): Promise<{ path: string; now: string; want: string }> {
  const { isCapability } = await import(
    pathToFileURL(join(root, "packages/core.sdk/src/tokens.ts")).href
  );
  const commands: Command[] = [];
  for (const name of readdirSync(join(root, "fragments")).sort()) {
    const entry = join(root, "fragments", name, "src/index.ts");
    if (EXAMPLES.includes(name) || !existsSync(entry)) continue;
    const mod = await import(pathToFileURL(entry).href);
    for (const c of (mod.default?.contributes ?? []) as Command[])
      if (c.kind === "command") commands.push(c);
  }
  const path = join(root, TAGS_PAGE);
  const now = readFileSync(path, "utf8");
  let want = now;
  for (const [part, content] of [
    ["words", wordsPart()],
    ["capabilities", capabilitiesPart(commands, isCapability)],
  ] as const) {
    const from = want.indexOf(BEGIN(part));
    const to = want.indexOf(END(part));
    if (from < 0 || to < from) throw new Error(`${TAGS_PAGE}: no "${part}" part`);
    want = `${want.slice(0, from)}${BEGIN(part)}\n\n${content}\n\n${want.slice(to)}`;
  }
  return { path, now, want };
}
