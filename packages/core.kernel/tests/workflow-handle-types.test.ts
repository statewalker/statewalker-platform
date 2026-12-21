// Workflows by value (ADR fragment-declaration-api, amendment of 2026-12-21;
// statewalker/statewalker-root#1026): a server method names a Workflow by the value its server part
// declares, `ctx.jobs.start(flow, …)` and `workflowOf(ctx, flow)`, never by its name. The handle
// types the call: its params (a class's by its generic, `workflow(fn)`'s by its argument) and its
// result, as `status().output`. `pnpm run typecheck` checks this file: each `@ts-expect-error`
// must be an error.

import { expectTypeOf, test } from "vitest";
import {
  defineServer,
  type ServerContext,
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowHandle,
  type WorkflowOutput,
  type WorkflowParams,
  type WorkflowRun,
  type WorkflowStep,
  workflow,
  workflowOf,
} from "../src/index.js";

interface GreetParams {
  name: string;
  seconds: number;
}

/** The server methods a Workflow calls back, as its contract has them. */
type Methods = { greet: (ctx: ServerContext, name: string) => number };

const greetLater = workflow(
  async ({ payload, step, server }: WorkflowRun<GreetParams, Methods>) => {
    await step.sleep("wait", payload.seconds * 1000);
    const count = await step.do("greet", () => server.greet(payload.name));
    return { message: `Hello, ${payload.name}!`, count };
  },
);

class ExportFlow extends WorkflowEntrypoint<{ project: string }> {
  async run(event: WorkflowEvent<{ project: string }>, _step: WorkflowStep) {
    return { files: [event.payload.project] };
  }
}

const server = defineServer(
  {
    start: async ({ jobs }, name: string): Promise<string> => {
      if (!jobs) throw new Error("no jobs");
      await jobs.start(ExportFlow, { title: "Export", params: { project: "p" } });
      // @ts-expect-error: the params are the Workflow's
      await jobs.start(ExportFlow, { title: "Export", params: { project: 1 } });
      // @ts-expect-error: a Workflow is named by its value, never by its name
      await jobs.start("greet-later", { title: "Greet", params: { name, seconds: 1 } });
      return jobs.start(greetLater, { title: "Greet", params: { name, seconds: 1 } });
    },
    status: async (ctx, job: string) => {
      const { output } = await (await workflowOf(ctx, greetLater).get(job)).status();
      return output;
    },
  },
  { workflows: { "greet-later": greetLater, export: ExportFlow } },
);

test("workflow(fn) infers its params and its result into its handle", () => {
  expectTypeOf(greetLater).toMatchTypeOf<
    WorkflowHandle<GreetParams, { message: string; count: number }>
  >();
  expectTypeOf<WorkflowParams<typeof greetLater>>().toEqualTypeOf<GreetParams>();
  expectTypeOf<WorkflowOutput<typeof greetLater>>().toEqualTypeOf<{
    message: string;
    count: number;
  }>();
});

test("a WorkflowEntrypoint class is a handle typed by its generic and its run", () => {
  expectTypeOf<WorkflowParams<typeof ExportFlow>>().toEqualTypeOf<{ project: string }>();
  expectTypeOf<WorkflowOutput<typeof ExportFlow>>().toEqualTypeOf<{ files: string[] }>();
});

test("workflowOf types each instance's status output by the handle's result", () => {
  type Status = Awaited<ReturnType<typeof server.status>>;
  expectTypeOf<Status>().toEqualTypeOf<{ message: string; count: number } | undefined>();
  // types only: never called
  const check = (ctx: ServerContext) => {
    const flow = workflowOf(ctx, ExportFlow);
    expectTypeOf(flow.create)
      .parameter(0)
      .toEqualTypeOf<{ id?: string; params?: { project: string } } | undefined>();
    // @ts-expect-error: the string form is gone
    workflowOf(ctx, "export");
    // @ts-expect-error: no Workflows by name on the context
    ctx.workflows?.export;
  };
  expectTypeOf(check).toBeFunction();
});
