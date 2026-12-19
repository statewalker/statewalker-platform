// A fragment's Workflows (statewalker/statewalker-root#879): declared in its `bindings`, reached
// as `ctx.workflows.<name>` with Cloudflare's instance API, every instance id scoped to the app
// runtime that created it. Here over an in-memory stand-in for a host's Workflow binding; the hosts'
// own tests run them on workerd's engine.

import { expect, test } from "vitest";
import {
  bindingsOf,
  defineFragment,
  MAX_WORKFLOW_ID,
  newCatalog,
  openWorkflowEvent,
  type Workflow,
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowInstance,
  type WorkflowStep,
  workflowBindingOf,
  workflowNameOf,
  workflowScopeOf,
  workflowsOf,
} from "../src/index.js";

class Flow extends WorkflowEntrypoint<{ n: number }> {
  async run(event: WorkflowEvent<{ n: number }>, step: WorkflowStep) {
    return step.do("double", async () => event.payload.n * 2);
  }
}

const flows = defineFragment({
  id: "org.example.flows",
  version: "1.0.0",
  bindings: { workflows: [{ name: "flow", class: Flow }] },
});
const plain = defineFragment({ id: "org.example.plain", version: "1.0.0" });

/** A host's Workflow binding in memory: instances by id, ids checked as workerd checks them. */
function memoryWorkflow() {
  const instances = new Map<string, { params: unknown; status: string }>();
  const instance = (id: string): WorkflowInstance => ({
    id,
    status: async () => ({ status: instances.get(id)?.status ?? "unknown" }) as never,
    pause: async () => {},
    resume: async () => {},
    terminate: async () => {
      const i = instances.get(id);
      if (i) i.status = "terminated";
    },
    restart: async () => {},
    sendEvent: async () => {},
  });
  const binding: Workflow = {
    async create(options = {}) {
      const id = options.id ?? crypto.randomUUID();
      if (!/^[a-zA-Z0-9_][a-zA-Z0-9-_]*$/.test(id) || id.length > 100)
        throw new Error("instance.invalid_id");
      if (instances.has(id)) throw new Error("instance.already_exists");
      instances.set(id, { params: options.params, status: "queued" });
      return instance(id);
    },
    async createBatch(batch) {
      return Promise.all(batch.map((o) => binding.create(o)));
    },
    async get(id) {
      if (!instances.has(id)) throw new Error("instance.not_found");
      return instance(id);
    },
  };
  return { binding, instances };
}

test("a fragment declares its Workflows; the catalog lists them with their host names and bindings", () => {
  const catalog = newCatalog([], [flows, plain]);
  expect(workflowsOf(catalog)).toEqual([
    {
      fragment: flows.id,
      name: "flow",
      workflow: workflowNameOf(flows.id, "flow"),
      binding: workflowBindingOf(flows.id, "flow"),
      className: "FragmentWorkflow__org_example_flows__flow",
    },
  ]);
  // names workerd and Cloudflare take: letters, digits, "-" and "_", at most 64
  expect(workflowNameOf(flows.id, "flow")).toMatch(/^[a-zA-Z0-9_][a-zA-Z0-9_-]{0,63}$/);
  const long = workflowNameOf(`org.example.${"x".repeat(80)}`, "flow");
  expect(long).toMatch(/^[a-zA-Z0-9_][a-zA-Z0-9_-]{0,63}$/);
  expect(long).not.toBe(workflowNameOf(`org.example.${"x".repeat(81)}`, "flow"));
  expect(workflowBindingOf(flows.id, "flow")).toMatch(/^[A-Z0-9_]+$/);
});

test("ctx.workflows has the fragment's own Workflows only, its instances scoped to its app runtime", async () => {
  const { binding, instances } = memoryWorkflow();
  const host = { workflows: { [workflowBindingOf(flows.id, "flow")]: binding } };
  expect(bindingsOf(plain, host, "alice/rt").workflows).toBeUndefined();

  const alice = bindingsOf(flows, host, "alice/rt").workflows?.flow;
  if (!alice) throw new Error("no ctx.workflows.flow");
  const created = await alice.create({ id: "job-1", params: { n: 21 } });
  expect(created.id).toBe("job-1");
  expect((await alice.get("job-1")).id).toBe("job-1");
  expect((await (await alice.get("job-1")).status()).status).toBe("queued");

  // the host's instance carries the runtime's scope and, around the params, who runs it
  const [stored] = [...instances];
  expect(stored?.[0]).not.toBe("job-1");
  expect(stored?.[0].endsWith("job-1")).toBe(true);
  const event = await openWorkflowEvent({
    payload: stored?.[1].params,
    timestamp: new Date(),
    instanceId: stored?.[0] ?? "",
  } as WorkflowEvent<unknown>);
  expect(event).toMatchObject({
    fragment: flows.id,
    workflow: "flow",
    appRuntime: "alice/rt",
    event: { payload: { n: 21 }, instanceId: "job-1" },
  });

  // another app runtime reaches none of them, by its id or by the host's
  const bob = bindingsOf(flows, host, "bob/rt").workflows?.flow;
  if (!bob) throw new Error("no ctx.workflows.flow");
  await expect(bob.get("job-1")).rejects.toThrow(/not_found/);
  await expect(bob.get(stored?.[0] ?? "")).rejects.toThrow();
  // its own instance of the same id is its own
  expect((await bob.create({ id: "job-1" })).id).toBe("job-1");
  expect(instances.size).toBe(2);
  await (await bob.get("job-1")).terminate();
  expect((await (await alice.get("job-1")).status()).status).toBe("queued");

  // an id is checked as the host checks it; a fresh one when none is given
  await expect(alice.create({ id: "no spaces" })).rejects.toThrow(/invalid/);
  await expect(alice.create({ id: "x".repeat(MAX_WORKFLOW_ID + 1) })).rejects.toThrow(/at most/);
  expect((await alice.create({ id: "y".repeat(MAX_WORKFLOW_ID) })).id).toBe(
    "y".repeat(MAX_WORKFLOW_ID),
  );
  expect((await alice.create()).id).toMatch(/^[0-9a-f-]{36}$/);
  const batch = await alice.createBatch([{ id: "b-1" }, { id: "b-2" }]);
  expect(batch.map((i) => i.id)).toEqual(["b-1", "b-2"]);
});

test("any app runtime's name, however long, leaves the host's ids within its 100 characters", async () => {
  const { binding, instances } = memoryWorkflow();
  const host = { workflows: { [workflowBindingOf(flows.id, "flow")]: binding } };
  const names = ["alice/Мой проект заметок", `bob/${"long".repeat(40)}`, "a/b", "a_b"];
  const scopes = await Promise.all(names.map(workflowScopeOf));
  expect(new Set(scopes.map((s) => s.length))).toEqual(new Set([34]));
  expect(new Set(scopes).size).toBe(names.length);
  for (const name of names) {
    const flow = bindingsOf(flows, host, name).workflows?.flow;
    if (!flow) throw new Error("no ctx.workflows.flow");
    const made = await flow.create({ params: { n: 1 } }); // a fresh UUID
    expect((await flow.get(made.id)).id).toBe(made.id);
  }
  for (const id of instances.keys()) expect(id.length).toBeLessThanOrEqual(100);
  // an envelope naming another runtime than the id's scope opens as no one's
  const [id, stored] = [...instances][0] ?? [];
  const params = stored?.params as Record<string, Record<string, unknown>>;
  const forged = {
    ...params,
    "statewalker.workflow": { ...params["statewalker.workflow"], appRuntime: "a/b" },
  };
  expect(
    await openWorkflowEvent({ payload: forged, timestamp: new Date(), instanceId: id ?? "" }),
  ).toBeUndefined();
});

test("a host without the binding gives no ctx.workflows", () => {
  expect(bindingsOf(flows, {}, "alice/rt").workflows).toBeUndefined();
});
