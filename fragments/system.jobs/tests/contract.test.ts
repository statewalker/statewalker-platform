// The jobs fragment's contract: its id, every command under it, and which ones agents and MCP
// reach (list, get, cancel; not the views).

import { expect, test } from "vitest";
import { CancelJob, GetJob, ID, ListJobs, OpenJob, ShowJobs } from "../src/api.js";
import jobs from "../src/index.js";

test("its commands are under its id; agents reach list, get and cancel, not the views", () => {
  expect(jobs.id).toBe(ID);
  for (const c of [ListJobs, GetJob, CancelJob, ShowJobs, OpenJob])
    expect(c.id.startsWith(`${ID}/`)).toBe(true);
  for (const c of [ListJobs, GetJob, CancelJob]) expect(c.expose).toEqual(["agent", "mcp"]);
  for (const c of [ShowJobs, OpenJob]) expect(c.expose ?? []).toEqual([]);
});
