// @vitest-environment jsdom
// The client half in jsdom (statewalker/statewalker-root#859): it registers BuildProblems and the
// Problems views' tab; the panel draws the builds and the problems with the labels it is given,
// its buttons run the view's actions, and a stale view is read again.

import { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { activate, BuildProblems } from "../client/client.js";
import { PROBLEMS_PANEL } from "../src/api.js";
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

const ID = "build-problems-alice";
const SITE = "resource://w/site";

function clientWith(model: object) {
  const client = new ClientStub("test");
  vi.spyOn(client, "model").mockImplementation(((s: string) =>
    s === ID ? model : undefined) as never);
  const run = vi.spyOn(client, "run").mockResolvedValue(undefined as never);
  const props = { client, surfaceId: ID, props: {}, node: {} } as unknown as ComponentProps;
  return { props, run };
}

const model = {
  labels: { ...TEXTS, "builds.build": "Construire", "state.failed": "Échec" },
  builds: [
    {
      project: SITE,
      name: "site",
      builder: "org.statewalker.build-bundle",
      title: "Server bundle",
      state: "failed",
      problems: 1,
      errors: 1,
      output: `${SITE}/build`,
    },
  ],
  problems: [
    {
      project: SITE,
      builder: "org.statewalker.build-bundle",
      path: "src/a.ts",
      line: 3,
      column: 7,
      severity: "error",
      message: 'Could not resolve "./missing"',
    },
  ],
  error: "",
};

test("the fragment declares BuildProblems; activate registers it and the tab", () => {
  expect(fragment.client?.components).toEqual([PROBLEMS_PANEL]);
  const component = vi.fn();
  const surface = vi.fn();
  activate({ component, surface } as never);
  expect(component).toHaveBeenCalledWith(PROBLEMS_PANEL, BuildProblems);
  const info = surface.mock.calls[0]?.[0];
  expect(info.match(ID)).toBe(true);
  expect(info.match("notes")).toBe(false);
});

test("the panel draws the builds and the problems in the labels' language, and builds", () => {
  const { props, run } = clientWith(model);
  render(<BuildProblems {...props} />);
  expect(screen.getAllByText("Server bundle")).toHaveLength(2); // the build, and the problem's builder
  expect(screen.getByText(/Échec/)).toBeTruthy();
  expect(screen.getByText('Could not resolve "./missing"')).toBeTruthy();
  expect(screen.getByText("site/src/a.ts:3:7")).toBeTruthy();
  fireEvent.click(screen.getByText("Construire"));
  expect(run).toHaveBeenLastCalledWith(ID, {
    name: "build",
    context: { project: SITE, builder: "org.statewalker.build-bundle" },
  });
  fireEvent.click(screen.getByText("Rebuild all"));
  expect(run).toHaveBeenLastCalledWith(ID, {
    name: "build",
    context: { project: SITE, builder: "org.statewalker.build-bundle", full: true },
  });
  fireEvent.click(screen.getByText("Clean"));
  expect(run).toHaveBeenLastCalledWith(ID, {
    name: "clean",
    context: { project: SITE, builder: "org.statewalker.build-bundle" },
  });
});

test("no problems, no builds: the panel says so", () => {
  const { props } = clientWith({ ...model, builds: [], problems: [] });
  render(<BuildProblems {...props} />);
  expect(screen.getByText("No problems.")).toBeTruthy();
  expect(screen.getByText("No project here has a builder.")).toBeTruthy();
});

test("a stale view (a build moved on) is read again", () => {
  const { props, run } = clientWith({ ...model, stale: 3 });
  render(<BuildProblems {...props} />);
  expect(run).toHaveBeenCalledWith(ID, { name: "refresh", context: {} });
});
