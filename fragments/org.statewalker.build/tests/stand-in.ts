// A stand-in builder fragment for the build fragment's tests (statewalker/statewalker-root#859):
// `org.statewalker.build.upper` writes each `.txt` source to the output in upper case, and
// reports a line holding "ERROR" as an error there (and builds nothing for that file). Its state
// is in its own instance, as a real builder's. A manifest's `delay` (ms) makes each task wait that
// long first: a build long enough to restart the host or clean in the middle of. Its `after` (ms)
// makes it wait once its output is written: a host stopped then has not recorded the output.

import { adapter, adapterToken, defineFragment, provide } from "@statewalker/core.sdk";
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
import type { FilesApi } from "@statewalker/webrun-files";

export const UPPER = "org.statewalker.build.upper";

/** How many times the stand-in's task ran, per source: what "incremental" is measured by. */
export const runs = new Map<string, number>();

/** How long the next read of the state waits (ms), once: two that open the state at the same time
 * would overlap. And how many times its state was opened (its pipeline made). */
export const nextRead = { waits: 0 };
export const opened = { times: 0 };

const slowed = (files: FilesApi): FilesApi =>
  new Proxy(files, {
    get(target, prop) {
      const value = Reflect.get(target, prop, target);
      if (typeof value !== "function") return value;
      if (prop !== "read") return value.bind(target);
      return async function* (...args: Parameters<FilesApi["read"]>) {
        const { waits } = nextRead;
        nextRead.waits = 0;
        if (waits) await new Promise((r) => setTimeout(r, waits));
        yield* target.read(...args);
      };
    },
  });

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
      const after = Number(config?.after ?? 0);
      if (after > 0) await new Promise((r) => setTimeout(r, after));
      ctx.emit("out", ctx.key, text.length);
    },
    async dispose(key) {
      await output.remove(`/${key}`);
    },
  },
];

const Storage = adapterToken<{ storage: FilesApi }>(`${UPPER}/storage`);

export default defineFragment({
  id: UPPER,
  title: "Upper",
  server: stateServer,
  contributes: [
    // its instance's storage, as the runtime: a build is the runtime's own work
    adapter<{ storage: FilesApi }, typeof stateServer>(Storage, (f) => ({
      storage: instanceStorage(f.asRuntime()),
    })),
    provide(Builder, {
      level: "workspace",
      create: (workspace) => ({
        id: UPPER,
        title: "Upper case",
        storage: slowed(workspace.requireFor(Storage, undefined).storage),
        pipeline: (target) => {
          opened.times++;
          return upperPipeline(target);
        },
      }),
    }),
  ],
});
