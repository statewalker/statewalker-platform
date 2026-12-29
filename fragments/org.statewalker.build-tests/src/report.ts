// What a run of one test file says, as it crosses from the Worker it ran in, and the names the two
// sides share. No imports: the runner's bundle holds this module too.

/** Where the loaded Worker's global object holds Vitest, for the test file's module. */
export const API = "__statewalker_vitest__";
/** Where it holds the stack taken on the first line of the test file's module. */
export const START = "__statewalker_tests_start__";

export interface RanError {
  message: string;
  stack?: string;
  diff?: string;
}
export interface RanTest {
  /** Its groups and its name ("a group > adds"); empty for the file itself. */
  name: string;
  state: "pass" | "fail" | "skip";
  ms?: number;
  errors?: RanError[];
}
export interface RanFile {
  tests: RanTest[];
  ms: number;
  /** The stack of the first line of its module. */
  start?: string;
  /** What the file wrote on the console, a line each. */
  logs: string[];
}
