// A stand-in builder fragment for the build fragment's tests (statewalker/statewalker-root#859):
// `org.statewalker.build.upper` writes each `.txt` source to the output in upper case, and
// reports a line holding "ERROR" as an error there (and builds nothing for that file). Its state
// is in its own instance, as a real builder's.

import { defineFragment, provide } from "@statewalker/core.kernel";
import type { BuilderDef } from "@statewalker/webrun-builder";
import { Builder, PROBLEMS, type Problem, SOURCES } from "../src/api.js";
import {
  instanceStorage,
  readText,
  reportProblems,
  stateServer,
  writeBytes,
} from "../src/builder.js";

export const UPPER = "org.statewalker.build.upper";

/** How many times the stand-in's task ran, per source: what "incremental" is measured by. */
export const runs = new Map<string, number>();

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
        pipeline: ({ files, output }): BuilderDef[] => [
          {
            id: "upper",
            inputs: [SOURCES],
            outputs: ["out", PROBLEMS],
            async run(ctx) {
              if (!ctx.key.endsWith(".txt")) return;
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
        ],
      }),
    }),
  ],
});
