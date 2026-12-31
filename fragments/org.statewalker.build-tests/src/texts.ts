// Every text the client half shows, by key, in English: the Tests view translates them (`labels` in
// its data).

export const TEXTS = {
  "view.title": "Tests",
  "view.none": "No project here has tests. Name a file like sum.test.ts in its folder tests.",
  "view.summary": "{passed} passed, {failed} failed",
  "tests.run": "Run all tests",
  "tests.whole": "The whole file",
  "tests.console": "Console",
  "state.pass": "Passed",
  "state.fail": "Failed",
  "state.skip": "Skipped",
  "view.waits": "Not run: the build failed. These are the results before it.",
  "state.running": "Running",
} as const;
