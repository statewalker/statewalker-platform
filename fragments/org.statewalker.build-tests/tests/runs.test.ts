// A project's tests run on the platform (statewalker/statewalker-root#1104), through the commands:
// what each kind of test gives, which files run again after an edit, the order after the other
// builders, and what a test's code cannot reach. In workerd; on Node, where the test host gives no
// Worker Loader, only what is said then.

import { Subscriber } from "@statewalker/core.host/testing";
import { testHost } from "@statewalker/core.host.node/testing";
import { defineFragment, provide } from "@statewalker/core.sdk";
import {
  Builder,
  ListProblems,
  type ProjectProblem,
  SOURCES,
} from "@statewalker/fragment.build/api";
import { readText, reportProblems } from "@statewalker/fragment.build/builder";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { describe, expect, test } from "vitest";
import { ListTests, RunTests, ShowTests, type TestReport } from "../src/api.js";
import { project, SITE } from "./app.js";

const SUM = "export const sum = (a: number, b: number): number => a + b;\n";
const SUM_TEST = `import { describe, expect, test, vi } from "vitest";
import { sum } from "../src/sum.js";

describe("sum", () => {
  test("adds", () => {
    expect(sum(1, 2)).toBe(3);
  });
  test.each([[1, 1, 2], [2, 2, 4]])("%i + %i", (a, b, c) => expect(sum(a, b)).toBe(c));
  test("calls", async () => {
    const heard = vi.fn();
    vi.useFakeTimers();
    setTimeout(heard, 60_000);
    vi.advanceTimersByTime(60_000);
    vi.useRealTimers();
    expect(heard).toHaveBeenCalledTimes(1);
  });
  test.skip("later", () => {});
});
`;
const WORD_TEST = `import { expect, test } from "vitest";
import { word } from "../src/word.js";
console.log("words", { n: 1 });
test("a word", () => expect(word).toBe("word"));
`;
const WORD = 'export const word = "word";\n';
const both = {
  "src/sum.ts": SUM,
  "src/word.ts": WORD,
  "tests/sum.test.ts": SUM_TEST,
  "tests/word.test.ts": WORD_TEST,
};

test.runIf(testHost === "node")("without a Worker Loader each file says why", async () => {
  const { app } = await project({ "tests/word.test.ts": WORD_TEST, "src/word.ts": WORD });
  const report = (await app.run(RunTests, { project: "sums" })) as TestReport;
  expect(report.files[0]?.tests[0]?.failures?.[0]?.message).toMatch(/no Worker Loader/);
});

test("the Tests view goes stale when a build moves on, not when its panel reads it", async () => {
  const { app, until } = await project({ "tests/word.test.ts": WORD_TEST, "src/word.ts": WORD });
  const page = new Subscriber("page", await app.connect());
  const { surfaceId } = (await app.run(ShowTests)) as { surfaceId: string };
  await page.until(() => page.model(surfaceId));
  await app.run(RunTests, { project: "sums" });
  await page.until(() => (page.model(surfaceId) as { stale?: number }).stale);
  const stale = () => (page.model(surfaceId) as { stale?: number }).stale;
  // the builds are still
  let last = stale();
  await until(async () => {
    await new Promise((r) => setTimeout(r, 300));
    const same = last === stale();
    last = stale();
    return same;
  });
  for (let n = 0; n < 3; n++) await page.act(surfaceId, "refresh", {});
  expect(stale()).toBe(last);
});

test("a project it does not know is refused", async () => {
  const { app } = await project({});
  await expect(app.run(ListTests, { project: "none" })).rejects.toMatchObject({
    code: "not-found",
  });
  await expect(app.run(RunTests, { project: "none" })).rejects.toMatchObject({ code: "not-found" });
});

describe.skipIf(testHost === "node")("with a Worker Loader", () => {
  test("Vitest's own tests run: groups, tables, spies, fake timers, skipped ones, the console", async () => {
    const { app } = await project(both);
    const report = (await app.run(RunTests)) as TestReport;
    expect(report).toMatchObject({ passed: 5, failed: 0, skipped: 1 });
    const [sum, word] = report.files;
    expect(sum).toMatchObject({ path: "tests/sum.test.ts", project: SITE, state: "pass" });
    expect(sum?.tests.map((t) => `${t.name}: ${t.state}`)).toEqual([
      "sum > adds: pass",
      "sum > 1 + 1: pass",
      "sum > 2 + 2: pass",
      "sum > calls: pass",
      "sum > later: skip",
    ]);
    expect(word?.logs).toEqual(['words {"n":1}']);
  });

  test("an edit runs again only the files it reaches; a failure is a problem at its line", async () => {
    const { app, write, results, until } = await project(both);
    await app.run(RunTests);
    const before = await results();
    await write("src/sum.ts", SUM.replace("a + b", "a - b"));
    const sum = await until(async () => {
      const now = (await results())["tests/sum.test.ts"];
      return now?.state === "fail" && now;
    });
    expect(sum.tests[0]).toMatchObject({
      name: "sum > adds",
      state: "fail",
      failures: [
        {
          path: "tests/sum.test.ts",
          line: 6,
          message: "expected -1 to be 3 // Object.is equality",
        },
      ],
    });
    const problems = async () =>
      ((await app.run(ListProblems)) as { problems: ProjectProblem[] }).problems;
    // once the run ends
    await until(async () => (await problems()).length);
    expect((await problems())[0]).toMatchObject({
      uri: `${SITE}/tests/sum.test.ts`,
      line: 6,
      severity: "error",
      message: expect.stringMatching(/^sum > adds: expected -1 to be 3/),
    });
    expect((await results())["tests/word.test.ts"]?.at).toBe(before["tests/word.test.ts"]?.at);
    // fixed, its problems go
    await write("src/sum.ts", SUM);
    await until(async () => (await results())["tests/sum.test.ts"]?.state === "pass");
    await until(async () => (await problems()).length === 0);
  });

  test("a file that throws, does not compile or takes too long says so; one removed is forgotten", async () => {
    const { app, write, remove, results, until } = await project({
      "tests/throws.test.ts": 'throw new Error("not today");\n',
      "tests/broken.test.ts": 'import { x } from "../src/none.js";\nx();\n',
      "tests/slow.test.ts": `import { test } from "vitest";
test("slow", () => new Promise(() => {}), 50);
`,
      "tests/empty.test.ts": "export {};\n",
    });
    await app.run(RunTests);
    const files = await results();
    const said = (path: string) => files[path]?.tests[0]?.failures?.[0];
    expect(said("tests/throws.test.ts")).toMatchObject({ message: "not today", line: 1 });
    expect(said("tests/broken.test.ts")).toMatchObject({
      message: expect.stringContaining("none.js"),
      path: "tests/broken.test.ts",
      line: 1,
    });
    expect(said("tests/slow.test.ts")?.message).toMatch(/timed out in 50ms/);
    expect(said("tests/empty.test.ts")?.message).toMatch(/No test suite found/);
    // the module it looked for comes: it runs again by itself
    await write("src/none.ts", "export const x = () => {};\n");
    await until(
      async () =>
        said("tests/broken.test.ts") !== undefined &&
        /No test suite/.test(
          (await results())["tests/broken.test.ts"]?.tests[0]?.failures?.[0]?.message ?? "",
        ),
    );
    await remove("tests/throws.test.ts");
    expect(Object.keys(await results())).not.toContain("tests/throws.test.ts");
  });

  test("a test reaches no network and no binding, and leaves nothing for the next", async () => {
    const reach = `import { env } from "cloudflare:workers";
import { expect, test } from "vitest";
test("alone", async () => {
  expect(Object.keys(env)).toEqual([]);
  await expect(fetch("http://localhost/")).rejects.toThrow();
  expect(globalThis.left).toBeUndefined();
  globalThis.left = 1;
});
`;
    const { app } = await project({ "a.test.js": reach, "b.test.js": reach });
    expect(await app.run(RunTests)).toMatchObject({ passed: 2, failed: 0 });
  });

  test("one that passes on a retry is no problem", async () => {
    const { app } = await project({
      "a.test.ts": `import { expect, test } from "vitest";
let n = 0;
test("flaky", { retry: 2 }, () => expect(++n).toBe(2));
`,
    });
    const report = (await app.run(RunTests)) as TestReport;
    expect(report).toMatchObject({ passed: 1, failed: 0 });
    expect(report.files[0]?.tests[0]?.failures).toBeUndefined();
    expect(((await app.run(ListProblems)) as { problems: object[] }).problems).toEqual([]);
  });

  test("a run ends when the project changes: the files left run once, over the newer sources", async () => {
    const slow = (n: number) => `import { expect, test } from "vitest";
import { word } from "../src/word.js";
test("${n}", async () => {
  await new Promise((r) => setTimeout(r, 300));
  expect(word).toBe("later");
});
`;
    const files = Object.fromEntries(
      Array.from({ length: 6 }, (_, n) => [`tests/${n}.test.ts`, slow(n)]),
    );
    const { app, write, results, until } = await project({ ...files, "src/word.ts": WORD });
    const running = app.run(RunTests);
    await until(async () => Object.keys(await results()).length);
    await write("src/word.ts", 'export const word = "later";\n');
    // it answers what all of them say of the newer sources, not what they said before
    expect(await running).toMatchObject({ passed: 6, failed: 0, running: false });
    const now = await until(async () => {
      const all = Object.values(await results());
      return all.length === 6 && all.every((f) => f.state === "pass") && all;
    });
    expect(now).toHaveLength(6);
  });

  test("the tests wait for the other builders, and do not run when one failed", async () => {
    const ran: string[] = [];
    // fails while src/sum.ts holds "broken"
    const other = defineFragment({
      id: "org.example.other",
      contributes: [
        provide(Builder, {
          level: "workspace",
          create: () => ({
            id: "org.example.other",
            storage: storage,
            pipeline: (target) => [
              {
                id: "other",
                inputs: [SOURCES],
                outputs: ["problems"],
                async run(ctx) {
                  if (ctx.key !== "src/sum.ts") return;
                  await new Promise((r) => setTimeout(r, 100));
                  const broken = (await readText(target.files, ctx.key))?.includes("broken");
                  ran.push(broken ? "broken" : "built");
                  reportProblems(
                    ctx,
                    "other",
                    broken
                      ? [{ builder: "other", path: ctx.key, severity: "error", message: "broken" }]
                      : [],
                  );
                },
              },
            ],
          }),
        }),
      ],
    });
    const storage = new MemFilesApi();
    const { app, write, results, until } = await project(
      {
        ...both,
        "src/word.ts": WORD.replace('"word"', '"other"'), // one test fails
        ".project/manifest.json": JSON.stringify({ name: "sums", builders: ["org.example.other"] }),
      },
      [other],
    );
    await app.run("org.statewalker.build/build", { project: "sums" });
    const first = (await results())["tests/sum.test.ts"];
    expect(first?.state).toBe("pass");
    await write("src/sum.ts", `${SUM}// broken\n`);
    await until(async () => ran.at(-1) === "broken");
    await new Promise((r) => setTimeout(r, 1_000));
    expect((await results())["tests/sum.test.ts"]?.at).toBe(first?.at);
    // what they said is of before: told so, and no problem of now
    expect(await app.run(ListTests, { project: "sums" })).toMatchObject({ waits: true, failed: 1 });
    const { problems } = (await app.run(ListProblems, { project: "sums" })) as {
      problems: ProjectProblem[];
    };
    expect(problems.map((p) => p.message)).toEqual(["broken"]);
    await write("src/sum.ts", `${SUM}// mended\n`);
    await until(async () => (await results())["tests/sum.test.ts"]?.at !== first?.at);
    expect(ran.at(-1)).toBe("built");
    await until(async () => !((await app.run(ListTests, { project: "sums" })) as TestReport).waits);
    // the build's problems are there when it ends, and it says before that the tests run again
    await until(async () => {
      const now = (await app.run(ListProblems, { project: "sums" })) as { problems: unknown[] };
      return now.problems.length > 0;
    });
    expect(await app.run(ListProblems, { project: "sums" })).toMatchObject({
      problems: [{ path: "tests/word.test.ts" }],
    });
  });
});
