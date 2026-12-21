// The jobs fragment's contract: its id, every command under it, and which ones agents and MCP
// reach (list, get, cancel; not the views).

import { contractProblems } from "@statewalker/core.kernel";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import {
  CancelJob,
  GetJob,
  ID,
  isJobView,
  JOB_VIEW_PREFIX,
  JOBS_VIEW_PREFIX,
  jobsView,
  jobView,
  ListJobs,
  OpenJob,
  ShowJobs,
} from "../src/api.js";
import jobs from "../src/index.js";

test("its commands are under its id; agents reach list, get and cancel, not the views", () => {
  expect(jobs.id).toBe(ID);
  for (const c of [ListJobs, GetJob, CancelJob, ShowJobs, OpenJob])
    expect(c.id.startsWith(`${ID}/`)).toBe(true);
  for (const c of [ListJobs, GetJob, CancelJob]) expect(c.expose).toEqual(["agent", "mcp"]);
  for (const c of [ShowJobs, OpenJob]) expect(c.expose ?? []).toEqual([]);
});

test("each member's views have ids of their own: no two users share one", () => {
  const users = ["Alice", "alice", "ann.lee@x.com", "ann-lee@x.com", "a/b", "a-b"];
  expect(new Set(users.map(jobsView)).size).toBe(users.length);
  expect(new Set(users.map((u) => jobView(u, "j1"))).size).toBe(users.length);
  // a member's list and a job's view are told apart by their prefixes
  for (const u of users) {
    expect(jobsView(u).startsWith(JOBS_VIEW_PREFIX)).toBe(true);
    expect(jobsView(u).startsWith(JOB_VIEW_PREFIX)).toBe(false);
    expect(jobView(u, "j1").startsWith(JOB_VIEW_PREFIX)).toBe(true);
  }
});

test("a job's views are told by their job, whoever's they are", () => {
  expect(isJobView(jobView("alice", "j1"), "j1")).toBe(true);
  expect(isJobView(jobView("a:b", "j1"), "j1")).toBe(true);
  expect(isJobView(jobView("alice", "j1"), "j2")).toBe(false);
  expect(isJobView(jobView("alice", "xj1"), "j1")).toBe(false);
  expect(isJobView(jobsView("alice"), "j1")).toBe(false);
});

test("every command declares its title, its output and descriptions (statewalker/statewalker-root#1004)", () => {
  expect(contractProblems(api)).toEqual([]);
});

test("no client half names its tabs: the view types carry their title and icon", () => {
  const types = (jobs.contributes?.({} as never) ?? []).filter((c) => c.kind === "viewType");
  expect(types.map((t) => [(t as { type: string }).type, (t as { title?: string }).title])).toEqual(
    [
      [api.JOBS_TYPE, "Jobs"],
      [api.JOB_TYPE, "Job"],
    ],
  );
});
