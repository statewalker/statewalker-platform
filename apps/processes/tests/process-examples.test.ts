// fsm.process's example processes in the processes application (statewalker-root#792): the
// examples application runs the fragment's `examples` library set. Each example is started with its
// parameters and its requests are answered one by one on the run's view from its scripted answers
// (its `examples/answers.json`, played by the engine's own answer-script player), until the run
// ends: from the library, as statewalker-fsm's apps/fsm-process-explorer/test/examples.test.ts
// does, and from the debugger, as apps/fsm-process-debugger/test/examples.test.ts does. Its agent
// states play their scripted stand-ins.

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { Subscriber } from "@statewalker/core.host/testing";
import { localHost } from "@statewalker/core.host.node";
import {
  ListRuns,
  OpenDebugger,
  OpenRun,
  ShowProcesses,
  ShowRuns,
} from "@statewalker/fragment.fsm-process/api";
import { answerScriptPlayer, decodeAnswerScript } from "@statewalker/fsm.process";
import { describe, expect, test } from "vitest";
import { processExamplesApp } from "../application.ts";
import { catalog } from "../catalog.ts";

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
type Json = any;

/** The examples, as fsm.process's examples/catalog.ts lists them: what each starts with and how it
 * ends with its scripted answers. */
const EXAMPLES: Array<{
  name: string;
  kind: "deterministic" | "sub-processes" | "agents";
  parameters?: Record<string, unknown>;
  ends: string;
}> = [
  { name: "Expense", kind: "deterministic", ends: "completed" },
  {
    name: "LeaveRequest",
    kind: "deterministic",
    parameters: { employee: "Ada" },
    ends: "completed",
  },
  { name: "TeamPoll", kind: "sub-processes", ends: "completed" },
  { name: "Trip", kind: "sub-processes", parameters: { destination: "Lisbon" }, ends: "completed" },
  { name: "Summarize", kind: "agents", ends: "completed" },
  { name: "Triage", kind: "agents", ends: "completed" },
  {
    name: "DocSite",
    kind: "agents",
    parameters: { source: "/tmp/webrun-vcs", project: "webrun-vcs" },
    ends: "completed",
  },
];

const EXAMPLES_DIR = join(
  import.meta.dirname,
  "../../../fragments/org.statewalker.fsm-process/examples",
);

/** `alice/examples` of the examples application, a tab of hers and her commands. */
async function examples(RT = "alice/examples") {
  const h = localHost(catalog, { debug: true });
  const alice = await h.login("alice");
  const call = async (method: string, ...args: unknown[]) => {
    const res = await h.fetch(
      new Request(`http://local/api/runtime/${method}`, {
        method: "POST",
        headers: { authorization: `Bearer ${alice}` },
        body: JSON.stringify({ name: RT, args }),
      }),
    );
    const json = (await res.json()) as Json;
    if (res.status !== 200) throw new Error(`${res.status} ${JSON.stringify(json)}`);
    return json.value;
  };
  await call("create", { id: RT, owner: "alice", application: processExamplesApp.id });
  // the voters of the TeamPoll example: a ballot goes to a member
  for (const voter of ["Ada", "Bob", "Cy"]) await call("share", voter, "write");
  const run = (command: { id: string }, args: object = {}) => call("run", command.id, args);
  const t = new Subscriber("tab", await h.connectWith(alice, RT));
  return { run, t };
}

/** Answers the run's requests as they open on its view, from the example's scripted answers,
 * until none is left. */
async function answerAll(t: Subscriber, view: string, example: string) {
  const script = decodeAnswerScript(
    await readFile(join(EXAMPLES_DIR, example, "examples/answers.json"), "utf8"),
  );
  const player = answerScriptPlayer(script);
  const until = Date.now() + 50_000;
  while (player.remaining().length > 0) {
    if (Date.now() > until) throw new Error(`${example}: ${player.remaining().length} left`);
    const open = (t.model(view)?.requests ?? []) as Json[];
    const next = player.next(open);
    if (!next) {
      // nothing scripted is open yet (an agent at work, a child starting): look again
      await new Promise((resolve) => setTimeout(resolve, 100));
      continue;
    }
    const { instance, key, visit } = next.request as Json;
    if (next.write.action === "decline")
      await t.act(view, "decline", { key, instance, reason: next.write.reason });
    else await t.act(view, "answer", { key, instance, value: next.write.value });
    // answered: that visit's request is no longer open (a later visit may ask it again)
    await t.until(
      () =>
        !t
          .model(view)
          .requests.some(
            (q: Json) => q.instance === instance && q.key === key && q.visit === visit,
          ),
    );
  }
}

test("the examples application runs the fragment's examples set", async () => {
  expect(processExamplesApp.settings).toEqual({
    "org.statewalker.fsm-process/library": "examples",
  });
  const { run, t } = await examples();
  await run(ShowProcesses);
  await t.until(() => t.model("fsm-processes-alice")?.processes);
  expect(t.model("fsm-processes-alice").processes.map((p: Json) => p.name)).toEqual([
    "Ballot",
    "DocSection",
    "DocSite",
    "Expense",
    "LeaveRequest",
    "Stay",
    "Summarize",
    "TeamPoll",
    "Travel",
    "Triage",
    "Trip",
  ]);
  expect(
    t.model("fsm-processes-alice").processes.find((p: Json) => p.name === "Expense").description,
  ).toBe("An expense.");
});

describe("the examples in the explorer", () => {
  for (const spec of EXAMPLES)
    test(`${spec.name} (${spec.kind}) runs to its end, answered in the Requests panel`, async () => {
      const { run, t } = await examples();
      await run(ShowProcesses);
      await run(ShowRuns);
      const library = "fsm-processes-alice";
      await t.until(() => t.model(library)?.processes);
      await t.act(library, "choose", { process: spec.name });
      const start = `fsm-start-alice-${spec.name.toLowerCase()}`;
      await t.until(() => t.model(start)?.process);
      for (const [name, value] of Object.entries(spec.parameters ?? {}))
        await t.write(start, `/draft/${name}`, value);
      const before = new Set(t.stub.surfaceIds());
      await t.act(start, "start");
      const opened = () =>
        t.stub
          .surfaceIds()
          .find((id: string) => id.startsWith("fsm-run-alice-") && !before.has(id));
      await t.until(() => opened() || t.model(start).status);
      expect(t.model(start).status).toBe("");
      const view = opened() as string;
      await t.until(() => t.model(view)?.run);
      await answerAll(t, view, spec.name);
      await t.until(() => t.model(view).run.status !== "running", 30_000);
      expect(t.model(view).run.status).toBe(spec.ends);
    }, 90_000);
});

describe("the examples in the debugger", () => {
  for (const spec of EXAMPLES)
    test(`${spec.name} (${spec.kind}) runs to its end, answered in the Requests panel`, async () => {
      const { run, t } = await examples();
      await run(OpenDebugger, { process: spec.name });
      const def = `fsm-debug-alice-def-${spec.name.toLowerCase()}-toolbar`;
      await t.until(() => t.model(def)?.context?.mode === "definition");
      const before = new Set(t.stub.surfaceIds());
      await t.act(def, "start", spec.parameters ? { parameters: spec.parameters } : {});
      const toolbar = () =>
        t.stub
          .surfaceIds()
          .find(
            (id: string) =>
              id.startsWith("fsm-debug-alice-run-") && id.endsWith("-toolbar") && !before.has(id),
          );
      await t.until(() => toolbar() || t.model(def).status);
      expect(t.model(def).status).toBe("");
      const runId = t.model(toolbar() as string).context.run as string;
      // its requests are answered on its run's view
      await run(OpenRun, { run: runId });
      const view = `fsm-run-alice-${runId}`;
      await t.until(() => t.model(view)?.run);
      await answerAll(t, view, spec.name);
      await t.until(() => t.model(toolbar() as string)?.context?.live === false, 30_000);
      const listed = ((await run(ListRuns)) as Json[]).find((r) => r.run === runId);
      expect(listed.status).toBe(spec.ends);
    }, 90_000);
});
