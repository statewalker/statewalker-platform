// @vitest-environment jsdom
// The client half in jsdom (statewalker/statewalker-root#880): it registers the Jobs list's and a
// job's panels and their tabs; the list draws the member's jobs with the labels it is given (a
// job's status, its progress bar, an agent's mark) and its buttons open and cancel a job; a job's
// panel draws its progress, log and result; each panel reads its view again when it mounts and
// when its view is marked stale.

import { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { activate, JobsList, JobView } from "../client/client.js";
import { JOB_PANEL, JOBS_PANEL, jobsView, jobView } from "../src/api.js";
import fragment from "../src/index.js";
import { TEXTS } from "../src/texts.js";

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

afterEach(() => {
  document.body.innerHTML = "";
});

function clientWith(id: string, model: object) {
  const client = new ClientStub("test");
  vi.spyOn(client, "model").mockImplementation(((s: string) =>
    s === id ? model : undefined) as never);
  const run = vi.spyOn(client, "run").mockResolvedValue(undefined as never);
  const props = { client, surfaceId: id, props: {}, node: {} } as unknown as ComponentProps;
  return { props, run };
}

const job = {
  id: "j1",
  fragment: "org.statewalker.notes-export",
  workflow: "export",
  title: "Export notes",
  starter: "alice",
  agent: "assistant",
  status: "running",
  progress: { done: 3, total: 4 },
  created: 1,
  updated: 2,
};

const actions = (run: ReturnType<typeof clientWith>["run"]) =>
  run.mock.calls.map(([, action]) => action as { name: string; context: object });

test("the fragment declares its panels; activate registers them and their tabs", () => {
  expect(fragment.client?.components).toEqual([JOBS_PANEL, JOB_PANEL]);
  const component = vi.fn();
  const surface = vi.fn();
  activate({ component, surface } as never);
  expect(component).toHaveBeenCalledWith(JOBS_PANEL, JobsList);
  expect(component).toHaveBeenCalledWith(JOB_PANEL, JobView);
  const [list, one] = surface.mock.calls.map((c) => c[0]);
  expect(list.match(jobsView("alice"))).toBe(true);
  expect(list.match(jobView("alice", "j1"))).toBe(false);
  expect(one.match(jobView("alice", "j1"))).toBe(true);
  expect(one.match(jobsView("alice"))).toBe(false);
});

test("the list draws the jobs in the labels' language, opens and cancels one, reads again", () => {
  const id = jobsView("alice");
  const labels = { ...TEXTS, "status.running": "En cours", "jobs.cancel": "Annuler" };
  const { props, run } = clientWith(id, { labels, jobs: [job], stale: 0 });
  render(<JobsList {...props} />);
  expect(screen.getByText("Export notes")).toBeTruthy();
  expect(screen.getByText("En cours")).toBeTruthy();
  expect(screen.getByText("by assistant")).toBeTruthy();
  expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("75");
  expect(screen.getByText("3 / 4")).toBeTruthy();
  // read again as it mounts
  expect(actions(run)[0]).toMatchObject({ name: "refresh" });
  fireEvent.click(screen.getByRole("button", { name: "Open" }));
  fireEvent.click(screen.getByRole("button", { name: "Annuler" }));
  expect(actions(run).slice(1)).toMatchObject([
    { name: "open", context: { job: "j1" } },
    { name: "cancel", context: { job: "j1" } },
  ]);
});

test("an ended job has no Cancel; an empty list says so", () => {
  const id = jobsView("bob");
  const { props } = clientWith(id, { labels: TEXTS, jobs: [{ ...job, status: "complete" }] });
  render(<JobsList {...props} />);
  expect(screen.getByText("Done")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
  document.body.innerHTML = "";
  const empty = clientWith(id, { labels: TEXTS, jobs: [] });
  render(<JobsList {...empty.props} />);
  expect(screen.getByText("No jobs yet.")).toBeTruthy();
});

test("a job's panel draws its progress, log and result, and cancels it while it runs", () => {
  const id = jobView("alice", "j1");
  const log = [
    { stamp: 1, at: 10, text: "step 1 of 4" },
    { stamp: 2, at: 20, text: "step 2 of 4" },
  ];
  const { props, run } = clientWith(id, { labels: TEXTS, job: { ...job, log, stamp: 2 } });
  render(<JobView {...props} />);
  expect(screen.getByText("Export notes")).toBeTruthy();
  expect(screen.getByText("step 2 of 4")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(actions(run)).toMatchObject([{ name: "refresh" }, { name: "cancel" }]);

  document.body.innerHTML = "";
  const done = clientWith(id, {
    labels: TEXTS,
    job: { ...job, status: "complete", output: { notes: 12 }, log, stamp: 2 },
  });
  render(<JobView {...done.props} />);
  expect(screen.getByText("Result")).toBeTruthy();
  expect(screen.getByText(/"notes": 12/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
});

test("a job waiting on a person says so, in the list and in its panel, in the labels' language", () => {
  const id = jobsView("alice");
  const labels = { ...TEXTS, "waits.approval": "Attend une approbation" };
  const jobs = [
    { ...job, id: "j1", status: "waiting", waitsOn: "ask-user" },
    { ...job, id: "j2", title: "Publish", status: "waiting", waitsOn: "approval" },
    { ...job, id: "j3", title: "Review", status: "running", waitsOn: "request" },
    { ...job, id: "j4", title: "Plain", status: "waiting" },
  ];
  const { props } = clientWith(id, { labels, jobs });
  render(<JobsList {...props} />);
  expect(screen.getAllByText("Needs an answer")).toHaveLength(2);
  expect(screen.getByText("Attend une approbation")).toBeTruthy();
  // a plain wait is no person's
  expect(screen.getAllByText("Waiting")).toHaveLength(3);

  document.body.innerHTML = "";
  const one = clientWith(jobView("alice", "j2"), {
    labels: TEXTS,
    job: { ...jobs[1], log: [], stamp: 0 },
  });
  render(<JobView {...one.props} />);
  expect(screen.getByText("Needs approval")).toBeTruthy();
});
