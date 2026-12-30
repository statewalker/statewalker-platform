// The test runner's pipeline: one task per test file. A task depends on the files its bundle read,
// or looked for, so an edit runs again only the test files it reaches.

import { type BuildTarget, PROBLEMS, type Problem, SOURCES } from "@statewalker/fragment.build/api";
import { hearing, reportProblems } from "@statewalker/fragment.build/builder";
import type { BuilderDef } from "@statewalker/webrun-builder";
import { type FileResult, ID, isTestFile, type TestsConfig, type TestsState } from "./api.js";
import { forget, keep } from "./results.js";

const TESTS = "tests";

/** The failures of a file as problems, each at its place. */
export const problemsOf = ({ path, tests }: FileResult): Problem[] =>
  tests.flatMap(({ name, failures = [] }) =>
    failures.map((f) => ({
      builder: ID,
      path: f.path ?? path,
      ...(f.line ? { line: f.line, column: f.column ?? 1 } : {}),
      severity: "error" as const,
      message: name ? `${name}: ${f.message}` : f.message,
    })),
  );

export function pipeline(target: BuildTarget, { storage, run }: TestsState): BuilderDef[] {
  const project = target.project.uri;
  return [
    {
      id: TESTS,
      inputs: [SOURCES],
      outputs: [TESTS, PROBLEMS],
      async run(ctx) {
        if (!isTestFile(ctx.key)) return;
        const heard = new Set<string>();
        try {
          const result = await run(
            hearing(target.files, heard),
            ctx.key,
            target.config as TestsConfig,
          );
          await keep(storage, project, result);
          reportProblems(ctx, TESTS, problemsOf(result));
          ctx.emit(TESTS, ctx.key, result.state);
        } finally {
          for (const p of heard) if (p && !p.startsWith("node_modules/")) await ctx.get(SOURCES, p);
        }
      },
      async dispose(key) {
        if (isTestFile(key)) await forget(storage, project, key);
      },
    },
  ];
}
