// The jobs fragment's contract: its id, every command under it, and which ones agents and MCP
// reach (list, get, cancel; not the views).

import { expect, test } from "vitest";
import {
  CancelJob,
  GetJob,
  ID,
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
