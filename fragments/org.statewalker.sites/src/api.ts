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
const NoModel = s.object(
  {},
  { description: "No model answers: its owner chooses one, and its key, in Settings" },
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
  },
});

/** Writes what is not current: every page, or one. */
export const WriteSite = command("write", {
  title: "Write the Site",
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
  input: s.strict({ uri: Site }),
  output: s.union([s.object({ job: s.string() }), s.object({ cancelled: s.literal(true) })]),
  errors: { "no-site": NoSite, "read-only": ReadOnly, "no-model": NoModel, busy: Busy },
});

/** Asks whether to, then reads every file of the site for its facts, and tells in the site's
 * `coverage-report.md` which of them it uses, and which of its statements they support. */
export const MeasureSite = command("measure", {
  title: "Measure What It Uses of Its Files…",
  input: s.strict({ uri: Site }),
  output: s.union([s.object({ job: s.string() }), s.object({ cancelled: s.literal(true) })]),
  errors: { "no-site": NoSite, "read-only": ReadOnly, "no-model": NoModel, busy: Busy },
});

/** Writes the pages again with the facts the last measurement found left out, but those ticked in
 * its report. */
export const AddFacts = command("add-facts", {
  title: "Add the Facts Left Out",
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

/** A site's pages, and where each stands. */
export const SiteStatus = command("status", {
  title: "Site Status",
  access: "read",
  expose: ["agent", "mcp"],
  input: s.strict({ uri: Site }),
  output: s.object({
    uri: s.string(),
    title: s.string(),
    sources: s.array(s.string()),
    pages: s.array(PageInfo),
    problems: s.array(s.string(), { description: "What its contents page says wrongly" }),
  }),
  errors: { "no-site": NoSite },
});

/** Where a whole site stands: the most urgent of what can be said of it. */
export const SITE_STATES = [
  /** The assistant writes its pages now. */
  "writing",
  "measuring",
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
  access: "read",
  expose: ["agent", "mcp"],
  input: {},
  output: s.object({ sites: s.array(SiteInfoSchema) }),
});

/** Opens the caller's Sites view. */
export const ShowSites = command("show", {
  title: "Sites",
  access: "read",
  input: {},
  output: s.object({ surfaceId: s.string() }),
});

export const SITES_TYPE = key("sites");
/** A member's own Sites view. */
export const sitesView = (user: string) => `sites:${encodeURIComponent(user)}`;
/** A site was made, moved on, or went. */
export const SitesChanged = change("sites-changed");

/** What a job does with a site: "write" its pages, only "mark" those its files changed, or
 * "measure" what it uses of its files. */
export interface WriteParams {
  site: string;
  mode: "write" | "mark" | "measure";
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
