// The test runner's public contract (statewalker/statewalker-root#1104): a builder of
// org.statewalker.build whose tasks are a project's test files. What each file said last is kept in
// its own instance and read by these commands, as their caller: only of the files they see.

import { SENDS_OUT } from "@statewalker/core.sdk";
import { declare, type Infer, s } from "@statewalker/core.sdk/schema";
import type { FilesApi } from "@statewalker/webrun-files";

export const ID = "org.statewalker.build-tests";
const { command, adapter, key } = declare(ID);

/** The Tests view's component (the client half's). */
export const TESTS_PANEL = "TestsPanel";
export const TESTS_TYPE = key("tests");
export const TESTS_VIEW_PREFIX = "tests-";
/** A member's Tests view: one per member, the tests of the projects they see. */
export const testsView = (user: string) =>
  `${TESTS_VIEW_PREFIX}${user ? encodeURIComponent(user) : "-"}`;

/** Whether the project's file `path` holds tests: `*.test.ts`, `*.spec.ts`, and as JavaScript or
 * JSX, wherever it is, as Vitest takes them. */
export const isTestFile = (path: string) => /(^|\/)[^/]+\.(test|spec)\.[cm]?[jt]sx?$/.test(path);

const Failure = s.object({
  message: s.string(),
  /** What was expected and what came, line by line. */
  diff: s.optional(s.string()),
  /** Where, in the project's sources. */
  path: s.optional(s.string()),
  line: s.optional(s.integer()),
  column: s.optional(s.integer()),
});
export type Failure = Infer<typeof Failure>;

const Outcome = s.enum(["pass", "fail", "skip"]);
const TestSchema = s.object({
  name: s.string({ description: "Its groups and its name; empty for the file as a whole" }),
  state: Outcome,
  ms: s.optional(s.integer()),
  failures: s.optional(s.array(Failure)),
});
export type TestResult = Infer<typeof TestSchema>;

const fileFields = {
  path: s.string({ description: "The test file, in its project" }),
  state: Outcome,
  ms: s.integer({ description: "How long it ran, in milliseconds" }),
  at: s.number({ description: "When it ended" }),
  tests: s.array(TestSchema),
  logs: s.array(s.string(), { description: "What it wrote on the console" }),
};
const FileSchema = s.object(fileFields);
/** What a test file said the last time it ran. */
export type FileResult = Infer<typeof FileSchema>;

const ProjectFileSchema = s.object({
  project: s.string({ description: "The project's folder URI" }),
  uri: s.string({ description: "The test file's URI" }),
  ...fileFields,
});
export type ProjectFileResult = Infer<typeof ProjectFileSchema>;

const project = s.string({
  minLength: 1,
  maxLength: 2048,
  description: "A project's name or its folder's URI (resource://…)",
});
const Report = s.object({
  files: s.array(ProjectFileSchema),
  passed: s.integer({ description: "The tests that passed" }),
  failed: s.integer({ description: "The tests that failed" }),
  skipped: s.integer(),
  running: s.boolean({
    description: "Tests still run or wait for a build: some results are from before the last edit",
  }),
  waits: s.optional(
    s.boolean({
      description: "The build failed since, so the tests did not run: these results are older",
    }),
  ),
});
export type TestReport = Infer<typeof Report>;
const notFound = s.object({ project: s.string() }, { description: 'No project "{project}"' });
const tools = { expose: ["agent", "mcp"] as const };

/** Runs every test file of a project now (the one its caller works in, unless it names one), and
 * answers what they said. After an edit the files it reaches run by themselves. */
export const RunTests = command("run", {
  title: "Run All Tests",
  description:
    "Runs all tests of a project now and answers which passed and which failed, and why.",
  categories: ["Development"],
  tags: ["tests.run", SENDS_OUT],
  keywords: ["test", "vitest", "check", "spec"],
  ...tools,
  input: { project: s.optional(project) },
  output: Report,
  errors: { "not-found": notFound },
});

/** What the test files said the last time each ran: of one project, else of all the caller sees. */
export const ListTests = command("list", {
  title: "Tests: Results",
  description:
    "Lists what a project's test files said the last time each ran: after an edit they run by themselves.",
  categories: ["Development"],
  tags: ["tests.read"],
  keywords: ["test", "failures", "results", "vitest"],
  access: "read",
  ...tools,
  input: {
    project: s.optional(project),
    failed: s.optional(s.boolean({ description: "Only the files with a failure" })),
  },
  output: Report,
  errors: { "not-found": notFound },
});

/** Opens the caller's Tests view. */
export const ShowTests = command("show", {
  title: "Tests",
  categories: ["Development"],
  tags: ["tests", "development"],
  access: "read",
  input: {},
  output: s.object({ surfaceId: s.string({ description: "The view's id" }) }),
});

/** What a project's manifest may say of its tests (`builders: [{ "id": …, … }]`). */
export interface TestsConfig {
  /** Packages that the project's `node_modules` lacks come from the npm registry (default true). */
  npm?: boolean;
  /** How long one test may take, in milliseconds (default 5,000, as Vitest). */
  timeout?: number;
}

/** Runs one test file over `files`: what it said, or why it could not run. */
export type RunFile = (files: FilesApi, path: string, config: TestsConfig) => Promise<FileResult>;

/** The fragment's gateway to its server part: its engines' state and its results, as files, and
 * the runner. */
export interface TestsState {
  storage: FilesApi;
  run: RunFile;
}
export const State = adapter<TestsState>("state");

/** What the server part answers (`./server`). */
export interface TestsServerApi {
  run(files: string, path: string, config: TestsConfig): Promise<FileResult>;
}
