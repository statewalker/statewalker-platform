// @vitest-environment jsdom
// The Scripts view's panel in jsdom: it draws the scripts, the runs and a run with its error; its
// buttons run the view's actions; a stale view is read again.

import { openFile } from "@statewalker/core.shell.browser";
import { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { activate, ScriptsPanel } from "../client/client.js";
import { SCRIPTS_PANEL } from "../src/api.js";
import { TEXTS } from "../src/texts.js";

vi.mock("@statewalker/core.shell.browser", async (original) => ({
  ...(await original<typeof import("@statewalker/core.shell.browser")>()),
  openFile: vi.fn(),
}));
afterEach(() => {
  document.body.innerHTML = "";
});

const ID = "scripts-alice";
const SITE = "resource://w/tools";
const failed = {
  id: "r1",
  file: "a.ts",
  version: "v1",
  state: "failed",
  started: 1000,
  ended: 1500,
  by: "alice",
  error: { message: "TypeError: too many", path: "lib/b.ts", line: 3, column: 5 },
};
const model = {
  labels: { ...TEXTS, "script.run": "Exécuter" },
  projects: [{ uri: SITE, name: "tools" }],
  project: SITE,
  host: "on",
  scripts: [
    { file: "a.ts", uri: `${SITE}/a.ts`, last: failed },
    { file: "c.ts", uri: `${SITE}/c.ts` },
  ],
  file: "a.ts",
  runs: [failed],
  run: { ...failed, log: [{ at: 1200, level: "warn", text: "careful" }], dropped: 2 },
  error: "",
};

function draw(data: object) {
  const client = new ClientStub("test");
  vi.spyOn(client, "model").mockImplementation(((s: string) =>
    s === ID ? data : undefined) as never);
  const run = vi.spyOn(client, "run").mockResolvedValue(undefined as never);
  const props = { client, surfaceId: ID, props: {}, node: {} } as unknown as ComponentProps;
  render(<ScriptsPanel {...props} />);
  return run;
}

test("activate registers the panel and its tab", () => {
  const component = vi.fn();
  const surface = vi.fn();
  activate({ component, surface } as never);
  expect(component).toHaveBeenCalledWith(SCRIPTS_PANEL, ScriptsPanel);
  expect(surface.mock.calls[0]?.[0].match(ID)).toBe(true);
});

test("a failed run shows its error, a way to its place, and its log", () => {
  const run = draw(model);
  expect(screen.getByText("TypeError: too many")).toBeTruthy();
  expect(screen.getByText("careful")).toBeTruthy();
  expect(screen.getByText("Lines not kept: 2")).toBeTruthy();
  fireEvent.click(screen.getByText("lib/b.ts:3"));
  expect(openFile).toHaveBeenCalledWith(`${SITE}/lib/b.ts`, { place: { startLine: 3 } });
  fireEvent.click(screen.getByLabelText("Exécuter: c.ts"));
  expect(JSON.stringify(run.mock.calls.at(-1))).toContain('"file":"c.ts"');
});

test("a view opened before its data came draws no script", () => {
  const none = Object.fromEntries(Object.keys(model).map((key) => [key, null]));
  draw(none);
  expect(screen.getByText(/^No project with scripts/)).toBeTruthy();
});

test("where scripts are off, Run is disabled and the reason is told; a stale view is read again", () => {
  const run = draw({ ...model, host: "off", run: null, runs: null, stale: 4 });
  expect(screen.getByRole("note").textContent).toContain("STATEWALKER_SCRIPTS=on");
  expect((screen.getByLabelText("Exécuter: a.ts") as HTMLButtonElement).disabled).toBe(true);
  expect(JSON.stringify(run.mock.calls)).toContain('"show"');
});
