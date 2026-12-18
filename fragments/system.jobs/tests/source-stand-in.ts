// A stand-in for a fragment whose jobs are its own, not its Workflows (statewalker/statewalker-root
// #885; core.kernel's `JobSource`), as the FSM process fragment's runs are: its runtime half's
// `start` provides its tasks to the runtime's `Jobs`, each started by its caller (their user, and
// their agent's mark) through `add`, ended through `finish`, cancelled through the Jobs commands.
// Its tasks live in the runtime cell's memory, per workspace: enough for a stand-in.

import {
  command,
  commandToken,
  defineFragment,
  type JobInfo,
  type JobSource,
  Jobs,
  type Workspace,
} from "@statewalker/core.kernel";

export const SOURCE = "test.jobs-source";

type Task = Omit<JobInfo, "fragment"> & { log: string[] };

/** The tasks of each workspace, and who hears their changes. */
const state = new WeakMap<
  Workspace,
  { tasks: Map<string, Task>; tell?: (job: Task, ended?: boolean) => void; seq: number }
>();
const of = (workspace: Workspace) => {
  let s = state.get(workspace);
  if (!s) {
    s = { tasks: new Map(), seq: 0 };
    state.set(workspace, s);
  }
  return s;
};

const info = ({ log: _, ...task }: Task) => task;

export const AddTask = commandToken<{ title: string }, { job: string }>(`${SOURCE}/add`, {
  access: "read",
  expose: ["agent"],
});
export const FinishTask = commandToken<{ task: string }, { ok: true }>(`${SOURCE}/finish`, {
  access: "read",
});

export const sourceStandIn = defineFragment({
  id: SOURCE,
  version: "1.0.0",
  title: "Tasks (tests)",
  requires: [Jobs],
  contributes: () => [
    command(
      AddTask,
      async (scope, { title }) => {
        const s = of(scope.workspace);
        const who = scope.runtime.principal();
        const id = `t${++s.seq}`;
        const now = Date.now();
        const task: Task = {
          id,
          workflow: "task",
          title: String(title),
          starter: who.user,
          ...(who.agent ? { agent: who.agent } : {}),
          status: "running",
          created: now,
          updated: now,
          log: [`started by ${who.user}`],
        };
        s.tasks.set(id, task);
        s.tell?.(task);
        return { job: `${SOURCE}:${id}` };
      },
      "Add task",
    ),
    command(
      FinishTask,
      async (scope, { task }) => {
        const s = of(scope.workspace);
        const found = s.tasks.get(String(task));
        if (!found) throw new RangeError(`No task ${task}`);
        found.status = "complete";
        found.ended = found.updated = Date.now();
        found.log.push("done");
        s.tell?.(found, true);
        return { ok: true as const };
      },
      "Finish task",
    ),
  ],
  start: ({ workspace }) => {
    const s = of(workspace);
    const listeners = new Set<(e: { job: Omit<JobInfo, "fragment">; ended?: boolean }) => void>();
    s.tell = (job, ended) => {
      for (const l of listeners) l({ job: info(job), ...(ended ? { ended: true } : {}) });
    };
    const source: JobSource = {
      fragment: SOURCE,
      list: async () => [...s.tasks.values()].map(info).reverse(),
      get: async (id, o) => {
        const task = s.tasks.get(id);
        if (!task) return undefined;
        const since = Number(o?.since ?? 0);
        return {
          ...info(task),
          log: task.log
            .map((text, i) => ({ stamp: i + 1, at: task.created, text }))
            .filter((l) => l.stamp > since),
          stamp: task.log.length,
        };
      },
      cancel: async (id) => {
        const task = s.tasks.get(id) as Task;
        task.status = "cancelled";
        task.ended = task.updated = Date.now();
        task.log.push("cancelled");
        s.tell?.(task, true);
        return info(task);
      },
      onChange: (listener) => {
        listeners.add(listener);
        return () => void listeners.delete(listener);
      },
    };
    return workspace.require(Jobs).provide(source);
  },
});
