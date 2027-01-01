// @vitest-environment jsdom
// The client half in jsdom: the panel draws the projects with their test files in the labels it is
// given, a failure opens its file at its line, its button runs the project's tests, and a stale view
// is read again.

import { openFile } from "@statewalker/core.shell.browser";
import { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { activate, TestsPanel } from "../client/client.js";
import { TESTS_PANEL } from "../src/api.js";
import fragment from "../src/index.js";
import { TEXTS } from "../src/texts.js";

vi.mock("@statewalker/core.shell.browser", async (original) => ({
  ...(await original<typeof import("@statewalker/core.shell.browser")>()),
  openFile: vi.fn(),
}));

afterEach(() => {
  document.body.innerHTML = "";
});

const ID = "tests-alice";
const SITE = "resource://w/sums";
const model = {
  labels: { ...TEXTS, "tests.run": "Lancer", "view.summary": "{passed} réussis, {failed} échoués" },
  projects: [{ project: SITE, name: "sums", state: "failed" }],
  files: [
    {
      project: SITE,
      uri: `${SITE}/tests/sum.test.ts`,
      path: "tests/sum.test.ts",
      state: "fail",
      ms: 12,
      at: 1,
      logs: ["said"],
      tests: [
        { name: "sum > adds", state: "pass", ms: 1 },
        {
          name: "sum > takes",
          state: "fail",
          failures: [
            { message: "expected 1 to be 2", diff: "- 2\n+ 1", path: "tests/sum.test.ts", line: 9 },
          ],
        },
      ],
    },
  ],
  error: "",
};

function draw(data: object) {
  const client = new ClientStub("test");
  vi.spyOn(client, "model").mockImplementation(((s: string) =>
    s === ID ? data : undefined) as never);
  const run = vi.spyOn(client, "run").mockResolvedValue(undefined as never);
  render(
    <TestsPanel
      {...({ client, surfaceId: ID, props: {}, node: {} } as unknown as ComponentProps)}
    />,
  );
  return run;
}

test("activate registers the panel and its tab", () => {
  expect(fragment.client?.components).toEqual([TESTS_PANEL]);
  const component = vi.fn();
  const surface = vi.fn();
  activate({ component, surface } as never);
  expect(component).toHaveBeenCalledWith(TESTS_PANEL, TestsPanel);
  const info = surface.mock.calls[0]?.[0];
  expect(info.match(ID)).toBe(true);
  expect(info.match("notes")).toBe(false);
});

test("the panel draws the files and tests, opens a failure at its line, runs the tests", () => {
  const run = draw(model);
  expect(screen.getByText("1 réussis, 1 échoués")).toBeTruthy();
  expect(screen.getByText("sum > adds")).toBeTruthy();
  expect(screen.getByText("said")).toBeTruthy();
  fireEvent.click(screen.getByText("expected 1 to be 2"));
  expect(openFile).toHaveBeenCalledWith(`${SITE}/tests/sum.test.ts`, {
    ownTab: true,
    place: { startLine: 9 },
  });
  fireEvent.click(screen.getByLabelText("Lancer"));
  expect(run).toHaveBeenCalledWith(
    ID,
    expect.objectContaining({ name: "run", context: expect.objectContaining({ project: SITE }) }),
  );
});

test("while the tests run the button waits; a stale view is read again; nothing to show says so", () => {
  const run = draw({ ...model, projects: [{ ...model.projects[0], state: "running" }], stale: 2 });
  expect(screen.getByText("Running")).toBeTruthy();
  expect((screen.getByLabelText("Lancer") as HTMLButtonElement).disabled).toBe(true);
  expect(run).toHaveBeenCalledWith(ID, expect.objectContaining({ name: "refresh" }));
  document.body.innerHTML = "";
  draw({});
  expect(screen.getByText(/No project here has tests/)).toBeTruthy();
});
