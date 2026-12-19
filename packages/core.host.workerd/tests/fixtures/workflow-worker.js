// A Worker with a Workflow (statewalker/statewalker-root#877), run by `workerd serve` from the
// config `workerdConfig` generates (tests/workflows.test.ts). `Flow` is a WorkflowEntrypoint as
// Cloudflare's API has it: a step, a sleep, a second step, an event, each step counted in the
// Durable Object `Counter` per instance, so a test can tell a step that ran again from one whose
// stored result came back. Its fetch drives it: /create, /status, /event, /counts.

import { DurableObject, WorkflowEntrypoint } from "cloudflare:workers";

export class Counter extends DurableObject {
  hit(name) {
    const n = (this.ctx.storage.kv.get(name) ?? 0) + 1;
    this.ctx.storage.kv.put(name, n);
    return n;
  }

  counts() {
    return Object.fromEntries(this.ctx.storage.kv.list());
  }
}

export class Flow extends WorkflowEntrypoint {
  async run(event, step) {
    const counter = this.env.COUNTER.getByName(event.instanceId);
    const one = await step.do("one", async () => {
      await counter.hit("one");
      return "first";
    });
    await step.sleep("nap", event.payload.nap);
    const two = await step.do("two", async () => {
      await counter.hit("two");
      return "second";
    });
    const go = await step.waitForEvent("go", { type: "go", timeout: "1 hour" });
    return { one, two, go: go.payload };
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const id = url.searchParams.get("id");
    switch (url.pathname) {
      case "/create": {
        const instance = await env.FLOW.create({
          id,
          params: { nap: url.searchParams.get("nap") },
        });
        return Response.json(instance.id);
      }
      case "/status":
        return Response.json(await (await env.FLOW.get(id)).status());
      case "/event":
        await (await env.FLOW.get(id)).sendEvent({
          type: "go",
          payload: url.searchParams.get("v"),
        });
        return Response.json(true);
      case "/counts":
        return Response.json(await env.COUNTER.getByName(id).counts());
      default:
        return new Response("ok");
    }
  },
};
