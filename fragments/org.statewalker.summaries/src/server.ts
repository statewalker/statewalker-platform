// The summaries' server half: the projects they are on for, each summary by the fingerprint of what
// it was made from, and the job that makes them (the Workflow "make").

import { defineServer, type ServerOf } from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import type { Choice, Kept, MakeParams, StoreApi } from "./api.js";
import { MakeFlow } from "./workflow.js";

const state = {
  /** `null`: it was on, and is off now. */
  project: s.map(s.json<Choice | null>({ type: ["object", "null"] })),
  kept: s.map(s.json<Kept>({ type: "object", required: ["text", "topics"] })),
  rev: s.integer({ default: 0 }),
  active: s.string({ default: "" }),
  stopped: s.object({ why: s.string(), at: s.number() }, { default: { why: "", at: 0 } }),
};

const methods = {
  projects: ({ state }): [string, Choice | null][] => state.map("project").list(),
  choose: ({ state }, project: string, choice: Choice | null): null => {
    state.map("project").put(project, choice);
    return null;
  },
  get: ({ state }, keys: string[]): (Kept | null)[] =>
    keys.map((key) => state.map("kept").get(key) ?? null),
  put: ({ state }, kept: [string, Kept][]): null => {
    for (const [key, value] of kept) state.map("kept").put(key, value);
    return null;
  },
  keep: ({ state }, keys: string[]): null => {
    const used = new Set(keys);
    for (const [key] of state.map("kept").list()) if (!used.has(key)) state.map("kept").delete(key);
    return null;
  },
  forgetFailed: ({ state }): null => {
    for (const [key, { failed }] of state.map("kept").list())
      if (failed) state.map("kept").delete(key);
    return null;
  },
  rev: ({ state }): number => state.get("rev"),
  bump: ({ state }): null => {
    state.put("rev", state.get("rev") + 1);
    return null;
  },
  active: ({ state }): string | null => state.get("active") || null,
  start: async ({ jobs, state }, title: string, params: MakeParams): Promise<string> => {
    if (!jobs) throw new Error("This host runs no jobs");
    const id = await jobs.start(MakeFlow, { title, params });
    state.put("active", id);
    state.put("stopped", { why: "", at: 0 });
    return id;
  },
  ended: ({ state }, job: string, why: string | null): null => {
    if (state.get("active") !== job) return null;
    state.put("active", "");
    if (why) state.put("stopped", { why, at: Date.now() });
    return null;
  },
  stopped: ({ state }) => {
    const { why, at } = state.get("stopped");
    return why ? { why, at } : null;
  },
  /** Which of `uris` the caller may read. */
  visible: async ({ access }, uris: string[]): Promise<string[]> => {
    const allowed = await access.check(uris);
    return uris.filter((u) => allowed[u] !== "hidden");
  },
} satisfies ServerOf<StoreApi, typeof state> &
  ServerOf<{ visible(uris: string[]): Promise<string[]> }, typeof state>;

/** Its Workflow's name is its identity on the hosts and in the jobs that store it. */
export const server = defineServer(methods, { state, workflows: { make: MakeFlow } });
