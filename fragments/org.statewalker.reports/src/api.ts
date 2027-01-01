// The public contract of the reports (statewalker/statewalker-root#1197): a report is a Markdown
// page made from the documents of a collection by a recipe (a title, instructions, the shape of its
// result). Every statement in it rests on exact words of a document, which code has compared.

import { declare, type Infer, s } from "@statewalker/core.sdk/schema";
import { NoModel } from "@statewalker/system.agents/api";

export const ID = "org.statewalker.reports";
const { adapter, change, command, key } = declare(ID);

/** A file a report may rest on changed, or a report's job began or ended. */
export const ReportsChanged = change("reports-changed");

/** How the name of a recipe's file ends: a project adds its own. */
export const RECIPE_SUFFIX = ".recipe.md";
/** The folder of a project where reports are kept. */
export const FOLDER = "reports";

/** What a report is made of. `text`: sections of paragraphs; `questions`: with their answers;
 * `timeline`: what happened when; `table`: rows and columns, a CSV file too; `quiz`: questions with
 * choices, the answers at the end; `map`: a mind map. */
export const SHAPES = ["text", "questions", "timeline", "table", "quiz", "map"] as const;
export type Shape = (typeof SHAPES)[number];

const RecipeSchema = s.object({
  id: s.string({ description: "Its name here, or the URI of its file" }),
  title: s.string(),
  shape: s.enum(SHAPES),
  description: s.optional(s.string()),
});
export type Recipe = Infer<typeof RecipeSchema>;

const ReportSchema = s.object({
  uri: s.string({ description: "Its page" }),
  title: s.string(),
  recipe: s.string(),
  collection: s.string(),
  made: s.string({ description: "When, as an ISO date" }),
  state: s.enum(["current", "outdated", "unknown"], {
    description:
      "outdated: its documents have changed since; unknown: its collection can't be read now",
  }),
  table: s.boolean({ description: "Whether it is a table: the one worth a workbook" }),
});
export type Report = Infer<typeof ReportSchema>;

const MakingSchema = s.object({ job: s.string(), title: s.string(), uri: s.string() });

const FailedSchema = s.object({
  job: s.string(),
  title: s.string(),
  error: s.string({ description: "Why it was not made" }),
});
const FailedJob = s.string({ description: "The job, of the `failed` ones in list" });
const NotFailed = s.object({}, { description: "This report is not among those that failed" });

const Collection = s.string({ description: "The collection: its file's URI" });
const NotFound = s.object(
  { collection: s.string() },
  { description: "No collection {collection}, or it can't be read" },
);
const Busy = s.object({ job: s.string() }, { description: "It is being made already" });
const Nothing = s.object({}, { description: "No document of the collection holds text to read" });
const NotForAll = s.object(
  { page: s.string() },
  { description: "Not everyone who can read {page} may read the documents: see the path rules" },
);
/** Why making one does not begin. */
const notStarted = {
  "not-found": NotFound,
  "no-recipe": s.object({ recipe: s.string() }, { description: "No recipe {recipe}" }),
  "no-model": NoModel,
  nothing: Nothing,
  "not-for-all": NotForAll,
  busy: Busy,
};
const Started = s.object({
  job: s.string({ description: "The job that makes it" }),
  uri: s.string({ description: "The page it will be" }),
});

/** What can be made: the recipes shipped, then those of the projects. */
export const ListRecipes = command("recipes", {
  title: "Report Recipes",
  description:
    "Lists what can be made from a collection of documents: a summary, questions and answers, a timeline, a table, a quiz, a mind map, and the recipes of the projects.",
  categories: ["Assistant"],
  tags: ["reports.read"],
  keywords: ["study guide", "faq", "summary", "quiz", "mind map", "timeline"],
  access: "read",
  expose: ["agent", "mcp"],
  input: {},
  output: s.object({ recipes: s.array(RecipeSchema) }),
});

/** Makes a report, as a job of the caller. */
export const MakeReport = command("make", {
  title: "Make a Report",
  description:
    "Makes a page from the documents of a collection by a recipe, as a job: every statement cites exact words of a document, checked by code. It asks the model several times.",
  categories: ["Assistant"],
  tags: ["reports.write"],
  keywords: ["study guide", "faq", "summary", "quiz", "mind map", "timeline", "table"],
  expose: ["agent", "mcp"],
  input: {
    collection: Collection,
    recipe: s.string({ description: "The recipe: its `id` in recipes" }),
    about: s.optional(
      s.string({
        maxLength: 1000,
        description: "What it should be about, or how, in words: all of the documents when absent",
      }),
    ),
  },
  output: Started,
  errors: {
    ...notStarted,
  },
});

/** Makes a report again, from its documents as they are now. A page a person has changed since is
 * left as it is: the new one is written beside it. */
export const RemakeReport = command("again", {
  title: "Make a Report Again",
  description:
    "Makes a report again from its documents as they are now, as a job. A page a person has changed is kept, and the new one written beside it.",
  categories: ["Assistant"],
  tags: ["reports.write"],
  keywords: ["update", "refresh", "outdated"],
  expose: ["agent", "mcp"],
  input: { report: s.string({ description: "The report: its page's URI" }) },
  output: Started,
  errors: {
    "not-a-report": s.object({ report: s.string() }, { description: "{report} is no report" }),
    ...notStarted,
  },
});

/** The Office formats a report is saved as, by the ending of the file's name. */
export const FORMATS = ["docx", "xlsx", "pptx"] as const;
export type Format = (typeof FORMATS)[number];

/** Saves a report as a Word document, an Excel workbook or a presentation beside its page. */
export const SaveReportAs = command("save-as", {
  title: "Save a Report as an Office File",
  description:
    "Saves a report as a Word document (docx), an Excel workbook (xlsx: its tables) or a PowerPoint presentation (pptx: a slide for each heading) beside its page. It overwrites no file.",
  categories: ["Assistant"],
  tags: ["reports.write"],
  keywords: ["export", "word", "excel", "powerpoint", "slides", "docx", "xlsx", "pptx"],
  expose: ["agent", "mcp"],
  input: {
    report: s.string({ description: "The report: its page's URI" }),
    format: s.enum(FORMATS, { description: "The ending of the file made" }),
  },
  output: s.object({
    uri: s.string({ description: "The file made" }),
    left: s.optional(s.array(s.string(), { description: "What the file does not hold" })),
  }),
  errors: {
    "not-a-report": s.object({ report: s.string() }, { description: "{report} is no report" }),
    "no-format": s.object(
      { format: s.string() },
      { description: "Nothing here makes .{format} files" },
    ),
    "not-for-all": NotForAll,
  },
});

const NotReport = s.object({ report: s.string() }, { description: "{report} is no report" });
/** Removes a report: its page. Its notice offers Undo. */
export const RemoveReport = command("remove", {
  title: "Delete Report",
  categories: ["Assistant"],
  tags: ["reports.write"],
  input: {
    report: s.string({ description: "The report: its page's URI" }),
    confirm: s.optional(s.boolean({ description: "false: without asking the person" })),
  },
  output: s.union([
    s.object({ report: s.string() }),
    s.object({ cancelled: s.literal(true, { description: "The person kept it" }) }),
  ]),
  errors: { "not-a-report": NotReport },
});
/** Brings a removed report back as it was (the Undo of its notice). */
export const RestoreReport = command("restore", {
  title: "Bring a Deleted Report Back",
  categories: ["Assistant"],
  tags: ["reports.write"],
  input: {
    report: s.string({ description: "Its page's URI" }),
    text: s.string({ description: "The page's text" }),
  },
  output: s.object({ report: s.string() }),
  errors: {
    "not-a-report": NotReport,
    exists: s.object({ report: s.string() }, { description: "There is a file {report} already" }),
  },
});

/** The reports the caller may read, and those being made. */
export const ListReports = command("list", {
  title: "Reports",
  description:
    "Lists the reports made from collections, and whether the documents of each have changed since.",
  categories: ["Assistant"],
  tags: ["reports.read"],
  keywords: ["outdated", "summary", "quiz", "mind map"],
  access: "read",
  expose: ["agent", "mcp"],
  input: { collection: s.optional(s.string({ description: "Only those of this collection" })) },
  output: s.object({
    reports: s.array(ReportSchema),
    making: s.array(MakingSchema),
    failed: s.array(FailedSchema, {
      description: "The caller's that could not be made, until tried again or removed",
    }),
  }),
});

/** Makes a report that failed again, as it was asked for. */
export const RetryReport = command("retry", {
  title: "Try a Failed Report Again",
  categories: ["Assistant"],
  tags: ["reports.write"],
  input: { job: FailedJob },
  output: Started,
  errors: { "not-failed": NotFailed, ...notStarted },
});
/** Takes a report that failed off the list. */
export const ForgetReport = command("forget", {
  title: "Remove a Failed Report",
  categories: ["Assistant"],
  tags: ["reports.write"],
  input: { job: FailedJob },
  output: s.object({ job: s.string() }),
  errors: { "not-failed": NotFailed },
});

/** Opens the Reports view. */
export const ShowReports = command("show", {
  title: "Reports",
  categories: ["Assistant"],
  tags: ["reports", "assistant"],
  access: "read",
  output: s.object({ surfaceId: s.string() }),
});

/** The view, one per member. */
export const REPORTS_TYPE = key("reports");
export const reportsView = (user: string) =>
  `reports-${user.toLowerCase().replace(/[^a-z0-9-]+/g, "-")}`;
/** The client half's component. */
export const REPORTS_PANEL = "ReportsPanel";

/** What a job makes: kept with it, so it goes on after a restart. */
export interface MakeParams {
  collection: string;
  recipe: string;
  about?: string;
  /** The page it is written to. */
  uri: string;
}

/** The jobs, started by the fragment's server part. */
export interface ReportJobsApi {
  start(title: string, params: MakeParams): Promise<string>;
  /** What each job was asked, by its id: those made since are not kept. */
  asked(): Promise<Record<string, MakeParams>>;
  /** Keeps no more what these jobs were asked. */
  forget(jobs: string[]): Promise<void>;
}
export const ReportJobs = adapter<ReportJobsApi>("jobs");
