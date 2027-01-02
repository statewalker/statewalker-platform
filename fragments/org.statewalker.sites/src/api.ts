// The sites fragment's public contract: a site is a folder of Markdown pages the assistant writes
// from the files a person chose, following a tree of topics (its `contents.md`). Every statement
// comes from those files, links its source, and is verified before its page is saved.

import { declare, type Infer, s } from "@statewalker/core.sdk/schema";

export const ID = "org.statewalker.sites";
const { command, adapter, change, key } = declare(ID);

/** Where a page of a site stands. */
export const PAGE_STATES = [
  /** In the contents, with no text yet. */
  "planned",
  /** Searched, written or verified now. */
  "writing",
  "current",
  /** Its evidence or its topics changed, and it is not written again yet. */
  "outdated",
  /** The sources say nothing about its topics. */
  "nothing",
  /** A person changed its text: it is never written again by itself. */
  "edited",
  /** The model did not answer. */
  "failed",
  /** No longer in the contents: kept until a person deletes it. */
  "left",
] as const;
export type PageState = (typeof PAGE_STATES)[number];

const Site = s.string({
  description: "The site: its folder's URI, or that of its contents page or of one of its pages",
});
const NoSite = s.object({ uri: s.string() }, { description: "{uri} is no site" });
const ReadOnly = s.object({ uri: s.string() }, { description: "You may not change {uri}" });
/** As system.agents' `NoModel`, written here: the packages these tests run on need this one built
 * before that one, and its types would be missing then. */
const NoModel = s.object(
  {
    why: s.string({ description: "What is missing, in the language of whoever asks" }),
    actions: s.optional(
      s.array(
        s.object({
          label: s.string(),
          command: s.string(),
          args: s.optional(s.record(s.unknown())),
        }),
      ),
    ),
  },
  { description: "{why}" },
);
const Busy = s.object({ job: s.string() }, { description: "This site is being written already" });

export const PageInfo = s.object({
  uri: s.string(),
  title: s.string(),
  state: s.enum(PAGE_STATES),
  /** How many statements it holds, each verified, and from how many files. */
  statements: s.integer(),
  files: s.integer(),
  error: s.optional(s.string()),
});

/** Asks for a name and the sources, proposes the contents and writes the contents page. */
export const NewSite = command("new", {
  title: "Write a Site from Files…",
  description: "Makes a new site: proposes its contents from the files it is to be written from.",
  categories: ["Assistant"],
  tags: ["sites.write"],
  keywords: ["website", "wiki", "create", "generate", "documentation"],
  expose: ["agent", "mcp"],
  input: s.strict({
    from: s.optional(
      s.string({
        description:
          "The folder the first source is, by its URI; when absent, the only project the caller may write to. With several, needed when `name` is given, else asked for in a dialog",
      }),
    ),
    name: s.optional(
      s.string({ description: "Its name, and its folder's; asked in a dialog when absent" }),
    ),
    sources: s.optional(
      s.array(s.string(), {
        description:
          'Paths and masks in the project, such as "clients/dupont/**"; "!" first leaves files out',
      }),
    ),
    write: s.optional(
      s.boolean({
        description: "Whether to write the pages at once; asked in a dialog when absent",
      }),
    ),
  }),
  output: s.union([
    s.object({
      uri: s.string({ description: "Its contents page" }),
      pages: s.integer(),
      files: s.integer({ description: "The files it reads" }),
      unread: s.array(s.string(), { description: "Those chosen that cannot be read" }),
      job: s.optional(s.string({ description: "The job that writes it" })),
    }),
    s.object({ cancelled: s.literal(true) }),
  ]),
  errors: {
    "no-folder": s.object({}, { description: "Name the folder, or a file in the project" }),
    "no-files": s.object({}, { description: "These sources hold no file that can be read" }),
    "not-a-name": s.object({ name: s.string() }, { description: '"{name}" cannot name a folder' }),
    exists: s.object({ uri: s.string() }, { description: "{uri} exists already" }),
    "read-only": ReadOnly,
    "no-model": NoModel,
    unanswered: s.object(
      { reason: s.string() },
      { description: "The model did not propose the contents. Try again. ({reason})" },
    ),
  },
});

/** Writes what is not current: every page, or one. */
export const WriteSite = command("write", {
  title: "Write the Site",
  description: "Writes the pages of a site that are not up to date, from its files.",
  categories: ["Assistant"],
  tags: ["sites.write"],
  keywords: ["website", "wiki", "generate", "update", "regenerate"],
  expose: ["agent", "mcp"],
  input: s.strict({
    uri: Site,
    page: s.optional(
      s.boolean({ description: "Only the page `uri` names, even when it is current" }),
    ),
    remark: s.optional(s.string({ description: "What to do otherwise, for that page" })),
  }),
  output: s.object({ job: s.string({ description: "The job that writes it" }) }),
  errors: { "no-site": NoSite, "read-only": ReadOnly, "no-model": NoModel, busy: Busy },
});

/** Asks for a remark, then writes the page again with it. */
export const RewritePage = command("rewrite", {
  title: "Rewrite with a Remark…",
  categories: ["Assistant"],
  tags: ["sites.write"],
  input: s.strict({ uri: Site }),
  output: s.union([s.object({ job: s.string() }), s.object({ cancelled: s.literal(true) })]),
  errors: { "no-site": NoSite, "read-only": ReadOnly, "no-model": NoModel, busy: Busy },
});

/** Asks whether to, then reads every file of the site for its facts, and tells in the site's
 * `coverage-report.md` which of them it uses, and which of its statements they support. */
export const MeasureSite = command("measure", {
  title: "Measure What It Uses of Its Files…",
  categories: ["Assistant"],
  tags: ["sites.write"],
  input: s.strict({ uri: Site }),
  output: s.union([s.object({ job: s.string() }), s.object({ cancelled: s.literal(true) })]),
  errors: { "no-site": NoSite, "read-only": ReadOnly, "no-model": NoModel, busy: Busy },
});

/** Writes the pages again with the facts the last measurement found left out, but those ticked in
 * its report. */
export const AddFacts = command("add-facts", {
  title: "Add the Facts Left Out",
  categories: ["Assistant"],
  tags: ["sites.write"],
  input: s.strict({ uri: Site }),
  output: s.object({ job: s.string({ description: "The job that writes them" }) }),
  errors: {
    "no-site": NoSite,
    "read-only": ReadOnly,
    "no-model": NoModel,
    busy: Busy,
    "nothing-left": s.object(
      {},
      {
        description:
          "No fact can be added: none is left out, all are ticked, or their topics are full",
      },
    ),
  },
});

/** Looks for what the site could have and lacks: a topic for files nothing in it rests on, links
 * between pages about the same things, statements a newer file contradicts. */
export const CheckSite = command("check", {
  title: "Check the Health of a Site",
  description:
    "Looks for what a site (a wiki) lacks and proposes it: new topics for files it does not use, links between its pages, statements a newer file contradicts. Changes no page: `status` lists the proposals, `decide` settles them.",
  categories: ["Assistant"],
  tags: ["sites.write"],
  keywords: ["website", "wiki", "health", "lint", "orphan", "stale", "contradiction", "maintain"],
  expose: ["agent", "mcp"],
  input: s.strict({ uri: Site }),
  output: s.object({ job: s.string({ description: "The job that checks it" }) }),
  errors: { "no-site": NoSite, "read-only": ReadOnly, "no-model": NoModel, busy: Busy },
});

const Ids = (description: string) => s.optional(s.array(s.string(), { description }));
/** Does what is accepted of the proposals, and never proposes again what is refused. With neither,
 * those ticked in `_health.md` are accepted once the person agrees. */
export const DecideProposals = command("decide", {
  title: "Decide on the Proposals for a Site",
  description:
    "Does the proposals of a site's health check that are accepted: adds the topic, links the pages, or writes the page again. Those refused are not proposed again.",
  categories: ["Assistant"],
  tags: ["sites.write"],
  keywords: ["website", "wiki", "accept", "refuse", "proposal", "topic", "link"],
  expose: ["agent", "mcp"],
  input: s.strict({
    uri: Site,
    accept: Ids("The proposals to do, by the `id` that `status` gives them"),
    refuse: Ids("Those not to do, now or later"),
  }),
  output: s.object({
    cancelled: s.optional(s.literal(true)),
    job: s.optional(s.string({ description: "The job that writes the pages that need it" })),
  }),
  errors: {
    "no-site": NoSite,
    "read-only": ReadOnly,
    none: s.object({}, { description: "Nothing is proposed for this site" }),
    gone: s.object(
      { id: s.string() },
      { description: "{id} is no proposal, or no longer: read the status again" },
    ),
    many: s.object({}, { description: "The site has as many topics as it can" }),
  },
});

/** Makes the site a project of notebooks, or follows its contents, and builds it. */
export const BuildSite = command("build", {
  title: "Build as a Notebook Site",
  description:
    "Builds a site as a project of notebooks of its own: pages with a menu and a search, to preview and deploy. From then on it is built as its pages change.",
  categories: ["Assistant"],
  tags: ["sites.write"],
  keywords: ["website", "wiki", "notebook", "publish", "deploy", "preview"],
  expose: ["agent", "mcp"],
  input: s.strict({
    uri: Site,
    show: s.optional(s.boolean({ description: "Open it in the preview" })),
  }),
  output: s.object({
    project: s.string({ description: "The project's folder, by which others name it" }),
    ok: s.boolean({ description: "Whether it was built with no error" }),
  }),
  errors: {
    "no-site": NoSite,
    "read-only": ReadOnly,
    "in-project": s.object(
      { uri: s.string(), project: s.string() },
      {
        description:
          "{uri} is in the project {project}, and a project holds no other. Write the site in a folder beside that project",
      },
    ),
    busy: Busy,
    "no-builder": s.object({}, { description: "Nothing here builds notebooks" }),
    "bad-manifest": s.object(
      { uri: s.string() },
      { description: "{uri} is damaged: it is to be put right by hand" },
    ),
  },
});

/** A site's pages, and where each stands. */
export const SiteStatus = command("status", {
  title: "Site Status",
  description: "Lists the pages of a site and tells which are written, out of date or failed.",
  categories: ["Assistant"],
  tags: ["sites.read"],
  keywords: ["website", "wiki", "progress"],
  access: "read",
  embed: "at-once",
  expose: ["agent", "mcp"],
  input: s.strict({ uri: Site }),
  output: s.object({
    uri: s.string(),
    title: s.string(),
    sources: s.array(s.string()),
    pages: s.array(PageInfo),
    problems: s.array(s.string(), { description: "What its contents page says wrongly" }),
    topics: s.array(
      s.object({
        at: s.string({ description: "Names it in `edit`" }),
        depth: s.integer(),
        title: s.string(),
        description: s.string({ description: "What should go in it" }),
        page: s.optional(s.string({ description: "Its page's URI; a section without" })),
      }),
    ),
    proposals: s.array(
      s.object({
        id: s.string({ description: "Names it in `decide`" }),
        kind: s.enum(["topic", "link", "claim"]),
        text: s.string({ description: "What would be done" }),
      }),
      { description: "What a check of its health, or new files, had proposed" },
    ),
  }),
  errors: { "no-site": NoSite },
});

const EditSchema = s.strict({
  uri: Site,
  do: s.enum(["title", "describe", "add", "remove", "move", "sources", "when"], {
    description:
      "title and describe: `at` gets `title`, `description`. add: a topic after `at`, or `under` it. remove: `at` with what is under it. sources: the files to read. when: what `change` of files does",
  }),
  at: s.optional(s.string({ description: "A topic, as `status` names it" })),
  title: s.optional(s.string({ description: "The topic's title" })),
  description: s.optional(s.string({ description: "What should go in the topic" })),
  under: s.optional(s.boolean({ description: "Adds it as the last one under `at`" })),
  page: s.optional(s.boolean({ description: "A page of its own (default), or a section" })),
  to: s.optional(
    s.enum(["up", "down", "in", "out"], {
      description: "in: under the topic above it; out: after the one it is under",
    }),
  ),
  sources: s.optional(s.array(s.string(), { description: "Paths and masks, as for `new`" })),
  change: s.optional(
    s.enum(["rewrite", "mark"], { description: "What happens to the pages when files change" }),
  ),
  confirm: s.optional(
    s.boolean({ description: "Ask before a page is removed (default); false: removes it" }),
  ),
});
export type EditInput = Infer<typeof EditSchema>;
/** One change of a site's contents page. What it needs and is not given is asked for in a dialog. */
export const EditContents = command("edit", {
  title: "Edit the Contents of a Site",
  description:
    "Makes one change to the contents of a site: adds, renames, moves or removes a topic, or changes the files it reads.",
  categories: ["Assistant"],
  tags: ["sites.write"],
  keywords: ["website", "wiki", "topic", "outline", "table of contents"],
  expose: ["agent", "mcp"],
  input: EditSchema,
  output: s.object({
    cancelled: s.optional(s.literal(true)),
    at: s.optional(s.string({ description: "The topic's name now" })),
  }),
  errors: {
    "no-site": NoSite,
    "read-only": s.object({ uri: s.string() }, { description: "You may not change {uri}" }),
    changed: s.object({}, { description: "This topic changed meanwhile" }),
    title: s.object({}, { description: "Give the topic a title" }),
    edge: s.object({}, { description: "It can't go further that way" }),
    section: s.object({}, { description: "A section stands under a page" }),
    many: s.object({}, { description: "The site has as many topics as it can" }),
    sources: s.object({}, { description: "Name one file or folder to read at least" }),
    "nobody-to-ask": s.object(
      {},
      { description: "A person must agree before a page is removed: open the application's page" },
    ),
  },
});

const NotCited = (why: string) => s.object({ uri: s.string() }, { description: why });
/** Adds a page a person or an agent has the text of, an answer say, with what it rests on: exact
 * words of files, checked before anything is written. It is a person's page from then on. What is
 * not given is asked for in a dialog: which site, and the title. */
export const AddPage = command("add-page", {
  title: "Add a Page to a Site",
  description:
    "Keeps a text, an answer for example, as a page of a site (a wiki), with numbered citations of the exact words of the files it rests on.",
  categories: ["Assistant"],
  tags: ["sites.write"],
  keywords: ["website", "wiki", "file an answer", "save", "keep", "cite"],
  expose: ["agent", "mcp"],
  input: s.strict({
    uri: s.optional(Site),
    title: s.string({ description: "The page's title; the site's contents list it" }),
    text: s.string({
      description:
        "Paragraphs, lists, headings and bold words in Markdown. [1] after a sentence names the first of `sources` as what it rests on",
    }),
    sources: s.array(
      s.strict({
        uri: s.string({ description: "A file of the site's project" }),
        section: s.optional(
          s.string({ description: "The key of its section, as a search gave it" }),
        ),
        words: s.string({ description: "The words of the file, copied letter by letter" }),
      }),
      { description: "What the text rests on, in the order of its numbers; one at least" },
    ),
    ask: s.optional(
      s.boolean({ description: "Ask for the site and the title (default when `uri` is absent)" }),
    ),
  }),
  output: s.union([
    s.object({ uri: s.string({ description: "The page" }) }),
    s.object({ cancelled: s.literal(true) }),
  ]),
  errors: {
    "no-site": NoSite,
    "no-sites": s.object(
      {},
      {
        description: "There is no site to add it to: make one first, with Write a Site from Files",
      },
    ),
    "read-only": ReadOnly,
    title: s.object({}, { description: "Give the page a title" }),
    many: s.object({}, { description: "The site has as many topics as it can" }),
    "no-sources": s.object({}, { description: "Name one source at least" }),
    "no-source": s.object(
      { number: s.integer() },
      { description: "The text names source {number}, which is not given" },
    ),
    "not-a-source": NotCited("{uri} is no file of the site's project"),
    "not-held": NotCited("{uri} does not hold the words quoted"),
    "not-for-all": NotCited("Not everyone who reads the site may read {uri}"),
  },
});

/** Opens a site's contents to edit: the tree of its topics, and the files it reads. */
export const ShowContents = command("contents", {
  title: "Contents of a Site",
  categories: ["Assistant"],
  tags: ["sites"],
  access: "read",
  input: s.strict({ uri: Site }),
  output: s.object({ surfaceId: s.string() }),
  errors: { "no-site": NoSite },
});
export const CONTENTS_TYPE = key("contents-editor");
/** The client half's component: the tree of topics. */
export const TOPICS = "SiteTopics";
export const contentsView = (user: string, site: string) =>
  `site-contents:${encodeURIComponent(user)}:${encodeURIComponent(site)}`;
/** The component of the masks a site is written from, drawn as they are written: the text component
 * would take their stars for bold. */
export const SOURCES = "SiteSources";
export interface SourceRow {
  source: string;
  /** How many files it takes or leaves out; empty until they were counted. */
  files: string;
}

/** A topic as the tree draws it. */
export interface TopicRow {
  at: string;
  depth: number;
  title: string;
  description: string;
  /** Its page, and where it stands; a section without. */
  uri?: string;
  state?: string;
  problem?: string;
}

/** Opens a site to read as a website: its pages with a menu, on an address of their own. */
export const ReadSite = command("read", {
  title: "Read as a Website",
  categories: ["Assistant"],
  tags: ["sites"],
  access: "read",
  input: s.strict({ uri: Site }),
  output: s.object({ surfaceId: s.string() }),
  errors: { "no-site": NoSite },
});
export const WEBSITE_TYPE = key("website");
export const WEBSITE_PREFIX = "site-web:";
export const websiteView = (user: string, site: string) =>
  `${WEBSITE_PREFIX}${encodeURIComponent(user)}:${encodeURIComponent(site)}`;
/** The component that frames the website. */
export const WEBSITE = "SiteReader";
/** A written page of the website, in the order of the contents. */
export interface WebPage {
  title: string;
  file: string;
  uri: string;
}

/** Where a whole site stands: the most urgent of what can be said of it. */
export const SITE_STATES = [
  /** The assistant writes its pages now. */
  "writing",
  "measuring",
  "checking",
  /** Pages were not written: the model did not answer. */
  "failed",
  /** Its contents page has a line that cannot be followed. */
  "problems",
  /** Pages are planned or out of date. */
  "waiting",
  "current",
] as const;
export type SiteStanding = (typeof SITE_STATES)[number];

const SiteInfoSchema = s.object({
  uri: s.string(),
  title: s.string(),
  state: s.enum(SITE_STATES),
  pages: s.integer(),
  waiting: s.integer({ description: "Pages planned or out of date" }),
  failed: s.integer({ description: "Pages that could not be written" }),
});
export type SiteInfo = Infer<typeof SiteInfoSchema>;

/** The sites the caller may read, by title. */
export const ListSites = command("list", {
  title: "List Sites",
  description: "Lists the sites (wikis written from files).",
  categories: ["Assistant"],
  tags: ["sites.read"],
  keywords: ["website", "wiki"],
  access: "read",
  embed: "at-once",
  expose: ["agent", "mcp"],
  input: {},
  output: s.object({ sites: s.array(SiteInfoSchema) }),
});

/** Opens the caller's Sites view. */
export const ShowSites = command("show", {
  title: "Sites",
  categories: ["Assistant"],
  tags: ["sites", "assistant"],
  access: "read",
  input: {},
  output: s.object({ surfaceId: s.string() }),
});

export const SITES_TYPE = key("sites");
/** A member's own Sites view. */
export const sitesView = (user: string) => `sites:${encodeURIComponent(user)}`;
/** A site was made, moved on, or went. */
export const SitesChanged = change("sites-changed");

/** What a job does with a site: "write" its pages, only "mark" those its files changed,
 * "measure" what it uses of its files, or check its "health". */
export interface WriteParams {
  site: string;
  mode: "write" | "mark" | "measure" | "health";
  /** Only this page's file, written even when it is current. */
  only?: string;
  remark?: string;
  /** Writes only the pages that lack a fact the last measurement found left out, with it. */
  facts?: boolean;
  /** Started by a change of files: it waits until they rest, and stops at the limit of pages. */
  auto?: boolean;
}

/** The site jobs: one at a time for a site. */
export interface SiteJobsApi {
  start(title: string, params: WriteParams): Promise<string>;
  /** The job that writes a site now. */
  active(site: string): Promise<string | null>;
  ended(site: string, job: string): Promise<null>;
  /** The sites written here once: those whose files are followed. */
  known(): Promise<string[]>;
  forget(site: string): Promise<null>;
}
export const SiteJobs = adapter<SiteJobsApi>("jobs");
