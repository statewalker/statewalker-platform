// A stand-in builder fragment for the build fragment's tests (statewalker/statewalker-root#859):
// `org.statewalker.build.upper` writes each `.txt` source to the output in upper case, and
// reports a line holding "ERROR" as an error there (and builds nothing for that file). Its state
// is in its own instance, as a real builder's. A manifest's `delay` (ms) makes each task wait that
// long first: a build long enough to restart the host or clean in the middle of.

import { defineFragment, provide } from "@statewalker/core.kernel";
// the package's own name (its sources under vitest, its dist/ on the hosts' runs, tests/on-hosts)
import {
  Builder,
  type BuildTarget,
  PROBLEMS,
  type Problem,
  SOURCES,
} from "@statewalker/fragment.build/api";
import {
  instanceStorage,
  readText,
  reportProblems,
  stateServer,
  writeBytes,
} from "@statewalker/fragment.build/builder";
import type { BuilderDef } from "@statewalker/webrun-builder";

export const UPPER = "org.statewalker.build.upper";

/** How many times the stand-in's task ran, per source: what "incremental" is measured by. */
export const runs = new Map<string, number>();

/** The stand-in's pipeline: what the fragment contributes, and what the browser test runs. */
export const upperPipeline = ({
  files,
  output,
  config,
}: Pick<BuildTarget, "files" | "output"> & Partial<Pick<BuildTarget, "config">>): BuilderDef[] => [
  {
    id: "upper",
    inputs: [SOURCES],
    outputs: ["out", PROBLEMS],
    async run(ctx) {
      if (!ctx.key.endsWith(".txt")) return;
      const delay = Number(config?.delay ?? 0);
      if (delay > 0) await new Promise((r) => setTimeout(r, delay));
      runs.set(ctx.key, (runs.get(ctx.key) ?? 0) + 1);
      await ctx.get(SOURCES, ctx.key);
      const text = (await readText(files, ctx.key)) ?? "";
      const problems: Problem[] = text.split("\n").flatMap((line, i) =>
        line.includes("ERROR")
          ? [
              {
                builder: UPPER,
                path: ctx.key,
                line: i + 1,
                column: line.indexOf("ERROR") + 1,
                severity: "error" as const,
                message: "an ERROR",
              },
            ]
          : [],
      );
      reportProblems(ctx, "upper", problems);
      if (problems.length) return;
      await writeBytes(output, ctx.key, text.toUpperCase());
      ctx.emit("out", ctx.key, text.length);
    },
    async dispose(key) {
      await output.remove(`/${key}`);
    },
  },
];

export default defineFragment({
  id: UPPER,
  version: "1.0.0",
  title: "Upper",
  server: stateServer,
  contributes: (f) => [
    provide(Builder, {
      level: "workspace",
      create: () => ({
        id: UPPER,
        title: "Upper case",
        storage: instanceStorage(f),
        pipeline: upperPipeline,
      }),
    }),
  ],
});
