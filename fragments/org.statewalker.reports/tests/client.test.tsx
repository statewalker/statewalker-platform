// @vitest-environment jsdom
// The client half: a collection chosen, a report asked for, stopped and made again with commands,
// as the page's member.

import { ListCollections } from "@statewalker/fragment.collections/api";
import { CancelJob } from "@statewalker/system.jobs/api";
import { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ReportsPanel, start } from "../client/client.js";
import { ListRecipes, ListReports, MakeReport, RemakeReport, SaveReportAs } from "../src/api.js";

const opened = vi.hoisted(() => vi.fn());
vi.mock("@statewalker/core.shell.browser", async (original) => ({
  ...(await original<typeof import("@statewalker/core.shell.browser")>()),
  openFile: opened,
}));

const labels = Object.fromEntries(
  "collection about make all none noCollections making stop outdated unknown again loading saveAs docx xlsx pptx"
    .split(" ")
    .map((key) => [key, key]),
);
let n = 0;
function page(model: object, answers: Record<string, unknown>) {
  const surfaceId = `view-${++n}`;
  const client = new ClientStub("test");
  vi.spyOn(client, "model").mockImplementation(((s: string) =>
    s === surfaceId ? { labels, ...model } : undefined) as never);
  const run = vi.fn(async (id: string, _args?: object) => {
    const answer = answers[id];
    if (answer instanceof Error) throw answer;
    return answer;
  });
  start({ run } as never);
  return { run, props: { client, surfaceId, props: {}, node: {} } as unknown as ComponentProps };
}
afterEach(cleanup);

const collections = [
  { uri: "c1", title: "One" },
  { uri: "c2", title: "Two" },
];
const report = {
  uri: "r1",
  title: "Quiz: One",
  recipe: "quiz",
  collection: "c1",
  state: "outdated",
};
const answers = {
  [ListCollections.id]: { collections },
  [ListRecipes.id]: { recipes: [{ id: "quiz", title: "Quiz", shape: "quiz" }] },
  [ListReports.id]: { reports: [report], making: [{ job: "j1", title: "Map: One", uri: "m" }] },
};

it("makes a report of the collection chosen; stops one, opens one, makes one again", async () => {
  const { props, run } = page({}, answers);
  render(<ReportsPanel {...props} />);
  fireEvent.change(await screen.findByLabelText("collection"), { target: { value: "c2" } });
  fireEvent.change(screen.getByLabelText("about"), { target: { value: " the roof " } });
  fireEvent.click(await screen.findByLabelText("make: Quiz"));
  await waitFor(() =>
    expect(run).toHaveBeenCalledWith(MakeReport.id, {
      collection: "c2",
      recipe: "quiz",
      about: "the roof",
    }),
  );
  fireEvent.click(await screen.findByText("stop"));
  await waitFor(() => expect(run).toHaveBeenCalledWith(CancelJob.id, { job: "j1" }));
  screen.getByText("outdated");
  fireEvent.click(screen.getByText("Quiz: One"));
  expect(opened).toHaveBeenCalledWith("r1", { newTab: false });
  await waitFor(() =>
    expect((screen.getByLabelText("again: Quiz: One") as HTMLButtonElement).disabled).toBe(false),
  );
  fireEvent.click(screen.getByLabelText("again: Quiz: One"));
  await waitFor(() => expect(run).toHaveBeenCalledWith(RemakeReport.id, { report: "r1" }));
});

it("saves a report as what is made here, a workbook for a table alone, and opens it", async () => {
  const table = { ...report, uri: "r2", title: "Table: One", table: true };
  const { props, run } = page(
    { formats: ["docx", "xlsx", "pptx"] },
    {
      ...answers,
      [ListReports.id]: { reports: [report, table], making: [] },
      [SaveReportAs.id]: { uri: "f" },
    },
  );
  render(<ReportsPanel {...props} />);
  const open = async (title: string) => {
    fireEvent.keyDown(await screen.findByLabelText(`saveAs: ${title}`), { key: "Enter" });
    return (await screen.findAllByRole("menuitem")).map((item) => item.textContent);
  };
  expect(await open("Quiz: One")).toEqual(["docx", "pptx"]);
  fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  expect(await open("Table: One")).toEqual(["docx", "xlsx", "pptx"]);
  fireEvent.click(screen.getByText("xlsx"));
  await waitFor(() =>
    expect(run).toHaveBeenCalledWith(SaveReportAs.id, { report: "r2", format: "xlsx" }),
  );
  await waitFor(() => expect(opened).toHaveBeenCalledWith("f"));
});

it("who only reads sees the reports; a refusal is told; no collection says how to make one", async () => {
  const reader = page({ reader: true, formats: ["docx"] }, answers);
  render(<ReportsPanel {...reader.props} />);
  await screen.findByText("Quiz: One");
  expect(screen.queryByText("make")).toBeNull();
  expect(screen.queryByLabelText("again: Quiz: One")).toBeNull();
  expect(screen.queryByLabelText("saveAs: Quiz: One")).toBeNull();
  cleanup();
  const refused = page({}, { ...answers, [MakeReport.id]: new Error("No model is chosen") });
  render(<ReportsPanel {...refused.props} />);
  fireEvent.click(await screen.findByLabelText("make: Quiz"));
  expect((await screen.findByRole("alert")).textContent).toBe("No model is chosen");
  cleanup();
  const none = page({}, { ...answers, [ListCollections.id]: { collections: [] } });
  render(<ReportsPanel {...none.props} />);
  await screen.findByText("noCollections");
});
