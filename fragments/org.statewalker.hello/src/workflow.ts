// The hello fragment's Workflow (statewalker/statewalker-root#879): a greeting later, as a job. It
// is Cloudflare's Workflow API (`run(event, step)`): it sleeps, then greets once in a step, through
// the fragment's own server method on its app runtime's instance (`this.env.server`). A host that
// restarts while it sleeps runs it again from its last completed step: the greeting is never
// counted twice. The fragment declares it in its `bindings.workflows` (index.ts) and starts it
// through `ctx.workflows["greet-later"]` (server.ts).

import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from "@statewalker/core.kernel";

export interface GreetLaterParams {
  name: string;
  seconds: number;
  greeting: string;
}

export class GreetLaterFlow extends WorkflowEntrypoint<GreetLaterParams> {
  async run(event: WorkflowEvent<GreetLaterParams>, step: WorkflowStep) {
    const { name, seconds, greeting } = event.payload;
    await step.sleep("wait", seconds * 1000);
    const count = (await step.do("greet", () => this.env.server("greet", name))) as number;
    return { message: `${greeting}, ${name}!`, count };
  }
}
