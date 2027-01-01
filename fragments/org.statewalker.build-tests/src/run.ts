// One test file run, in the fragment's server part: bundled (./bundling.ts), then given with Vitest
// to a Worker that the host's Worker Loader loads for this run alone. That Worker has no network,
// no binding and no storage: the project's code reaches nothing of the platform or of its
// people's data, and each file starts from nothing. What it answers is a program's own word, so it
// is read as untrusted text.

import type { ShippedFiles, WorkerCode, WorkerLoader } from "@statewalker/core.sdk";
import type { FilesApi } from "@statewalker/webrun-files";
import type { Failure, FileResult, TestResult, TestsConfig } from "./api.js";
import { bundleTest, printedAgain, type TestBundle } from "./bundling.js";
import vitest from "./generated/vitest.js";
import { framesOf, isRebundled, MODULE, type Place, placesOf } from "./places.js";
import { type Platform, platformIn, SQLITE, TESTING_WORKER } from "./platform.js";
import { type RanError, type RanFile, START } from "./report.js";

/** How long a whole file may run, in milliseconds: then its Worker is ended. */
export const FILE_TIMEOUT = 60_000;
/** The longest answer read of a run, and the longest text kept of one failure, in characters. */
const ANSWER = 4_000_000;
const TEXT = 4_000;
/** At most this many tests of a file are kept. */
const TESTS = 5_000;

/** The Worker's main module; `sqlite`: its test application's host keeps its objects in SQLite. */
const mainOf = (sqlite: boolean) => `
${
  sqlite
    ? `import { useSqlite } from "${TESTING_WORKER}";
import module from "./${SQLITE}";
useSqlite(module);`
    : ""
}
import { load as vitest } from "./vitest.js";
import { load } from "./${MODULE}";
export default {
  async fetch(request) {
    const { path, timeout } = await request.json();
    return Response.json(await (await vitest()).run(path, load, timeout));
  },
};
`;

/** A loaded Worker, as far as it is used here. */
interface Loaded {
  getEntrypoint(): { fetch(input: string, init?: RequestInit): Promise<Response> };
  /** Ends it: CellB's, and workerd's. */
  dispose?(): void;
  [Symbol.dispose]?(): void;
}

/** The bundle's module as it is loaded: its name in the stacks, where a host gives a module another
 * address; and the stack of its own first line, by which one that puts lines before it is told. */
export const moduleOf = (code: string) =>
  `globalThis.${START}=new Error().stack;${code.replace(/\n\/\/# sourceMappingURL=.*\s*$/, "\n")}//# sourceURL=${MODULE}\n`;

function load(
  loader: WorkerLoader,
  { code, platform: used }: TestBundle,
  platform: Platform | undefined,
): Loaded {
  const sqlite = used.includes(TESTING_WORKER);
  const worker: WorkerCode = {
    compatibilityDate: "2026-02-24",
    compatibilityFlags: ["nodejs_compat"],
    mainModule: "main.js",
    modules: {
      ...platform?.modulesFor(used),
      ...(platform && sqlite ? { [SQLITE]: { wasm: platform.sqlite as BufferSource } } : {}),
      "main.js": mainOf(sqlite),
      "vitest.js": vitest,
      [MODULE]: moduleOf(code),
    },
    globalOutbound: null,
  };
  // a Worker of this run alone: with `load`, where the host has it, it can be ended too
  const { load } = loader as { load?(code: WorkerCode): Loaded };
  return load
    ? load.call(loader, worker)
    : (loader.get(`tests:${crypto.randomUUID()}`, () => worker) as Loaded);
}

const COLOURS = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g");
const text = (value: unknown) =>
  String(value ?? "")
    .replace(COLOURS, "")
    .slice(0, TEXT);

/** The project's places that a stack names, in its order. */
type Placed = (stack: string) => Place[];

/** Places the stacks of a run of `bundle`, whose module's first line had the stack `start`. */
export async function placedBy({ code, map }: TestBundle, start: string): Promise<Placed> {
  const place = placesOf(map);
  const found = (all: (Place | undefined)[]) => all.filter((p): p is Place => !!p);
  if (!isRebundled(start))
    return (stack) => found(framesOf(stack, start).map((f) => place(f.line, f.column)));
  const again = await printedAgain(moduleOf(code), START).catch(() => undefined);
  if (!again?.first) return () => [];
  const inModule = placesOf(again.map);
  return (stack) =>
    found(framesOf(stack, start, again.first).map((f) => inModule(f.line, f.column))).flatMap(
      (f) => place(f.line, f.column) ?? [],
    );
}

/** A failure as the project's people read it: at the first place of its stack in the
 * sources of the project: what a test expects is in the test file, what the code throws is there. */
function failureOf(error: RanError, placed: Placed): Failure {
  const places = placed(String(error.stack ?? ""));
  const [at] = places;
  return {
    message: text(error.message),
    ...(error.diff ? { diff: text(error.diff) } : {}),
    ...(at ?? {}),
  };
}

const STATES = ["pass", "fail", "skip"] as const;
const whole = (value: unknown) => Math.max(0, Math.round(Number(value) || 0));

async function resultOf(ran: RanFile, path: string, bundle: TestBundle): Promise<FileResult> {
  const placed = await placedBy(bundle, String(ran.start ?? ""));
  const tests = (Array.isArray(ran.tests) ? ran.tests : []).slice(0, TESTS).map((t): TestResult => {
    const failures = (t.errors ?? []).slice(0, 10).map((e) => failureOf(e, placed));
    return {
      name: text(t.name),
      state: STATES.find((s) => s === t.state) ?? "fail",
      ...(t.ms === undefined ? {} : { ms: whole(t.ms) }),
      ...(failures.length ? { failures } : {}),
    };
  });
  return {
    path,
    state: tests.some((t) => t.state === "fail")
      ? "fail"
      : tests.some((t) => t.state === "pass")
        ? "pass"
        : "skip",
    ms: whole(ran.ms),
    at: Date.now(),
    tests,
    logs: (Array.isArray(ran.logs) ? ran.logs : []).slice(0, 200).map(text),
  };
}

/** The file `path` as failed whole, before any test of it ran. */
function failed(path: string, failures: Failure[]): FileResult {
  const tests: TestResult[] = [{ name: "", state: "fail", failures }];
  return { path, state: "fail", ms: 0, at: Date.now(), tests, logs: [] };
}

async function answerOf(worker: Loaded, path: string, timeout: number | undefined) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`It did not end in ${FILE_TIMEOUT / 1000} seconds`)),
      FILE_TIMEOUT,
    );
  });
  const ran = async () => {
    const res = await worker.getEntrypoint().fetch("http://tests/", {
      method: "POST",
      body: JSON.stringify({ path, ...(timeout ? { timeout } : {}) }),
    });
    const body = await res.text();
    if (!res.ok || body.length > ANSWER) throw new Error(text(body) || "It gave no result");
    return JSON.parse(body) as RanFile;
  };
  try {
    return await Promise.race([ran(), late]);
  } finally {
    clearTimeout(timer);
    if (worker.dispose) worker.dispose();
    else worker[Symbol.dispose]?.();
  }
}

/** Runs the test file `path` of `files` in a Worker of its own. */
export async function runTest(
  loader: WorkerLoader | undefined,
  files: FilesApi,
  path: string,
  config: TestsConfig,
  shipped?: ShippedFiles,
): Promise<FileResult> {
  if (!loader)
    return failed(path, [
      { message: "This host runs no tests: it gives no Worker Loader to run them in", path },
    ]);
  const platform = await platformIn(shipped);
  let bundle: TestBundle;
  try {
    bundle = await bundleTest(files, path, config, platform);
  } catch (e) {
    const { errors } = e as {
      errors?: { text: string; location?: { file: string; line: number; column: number } | null }[];
    };
    return failed(
      path,
      errors?.length
        ? errors.slice(0, 10).map(({ text: message, location }) => ({
            message: text(message),
            path: location?.file.replace(/^(webrun:)?~\//, "") || path,
            ...(location ? { line: location.line, column: location.column + 1 } : {}),
          }))
        : [{ message: text((e as Error)?.message ?? e), path }],
    );
  }
  try {
    const timeout = whole(config.timeout) || undefined;
    return await resultOf(
      await answerOf(load(loader, bundle, platform), path, timeout),
      path,
      bundle,
    );
  } catch (e) {
    return failed(path, [{ message: text((e as Error)?.message ?? e), path }]);
  }
}
