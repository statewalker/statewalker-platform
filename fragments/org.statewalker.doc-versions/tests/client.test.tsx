// @vitest-environment jsdom
// The client half in jsdom (statewalker/statewalker-root#863): it registers the versions panel and
// the versions views' tab; the panel draws the model's versions, comparison and diff with the
// labels it is given, and its buttons run the view's actions.

import { declaredContributions } from "@statewalker/core.kernel";
import { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { activate, DocVersionsPanel } from "../client/client.js";
import { VERSIONS_PANEL, VERSIONS_TYPE, versionsView } from "../src/api.js";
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

const ID = versionsView("alice", "resource://p/report.docx");

function clientWith(model: object) {
  const client = new ClientStub("test");
  vi.spyOn(client, "model").mockImplementation(((s: string) =>
    s === ID ? model : undefined) as never);
  const run = vi.spyOn(client, "run").mockResolvedValue(undefined as never);
  const props = { client, surfaceId: ID, props: {}, node: {} } as unknown as ComponentProps;
  return { props, run };
}

const A = "a".repeat(40);
const B = "b".repeat(40);
const model = {
  labels: { ...TEXTS, "versions.save": "Enregistrer une version" },
  uri: "resource://p/report.docx",
  name: "report.docx",
  versions: [
    { id: B, number: 2, message: "second", author: "bob", at: 0 },
    { id: A, number: 1, message: "first", author: "alice", at: 0 },
  ],
  changed: true,
  from: A,
  to: B,
  changes: [
    { path: "word/document.xml", change: "modified", before: 10, after: 12 },
    { path: "word/media/image1.png", change: "added", after: 11 },
  ],
  path: "word/document.xml",
  diff: "-<w:t>World</w:t>\n+<w:t>There</w:t>",
  error: "",
};

test("the fragment declares its panel; activate registers it, the tab is the view type's", () => {
  expect(fragment.client?.components).toEqual([VERSIONS_PANEL]);
  const component = vi.fn();
  const surface = vi.fn();
  activate({ component, surface } as never);
  expect(component).toHaveBeenCalledWith(VERSIONS_PANEL, DocVersionsPanel);
  // the tab's title and icon come with the view type (statewalker/statewalker-root#1007)
  expect(surface).not.toHaveBeenCalled();
  const type = (declaredContributions(fragment) ?? []).find(
    (c) => c.kind === "viewType" && c.type === VERSIONS_TYPE,
  );
  expect(type).toMatchObject({ title: "Versions", icon: "history" });
});

test("the panel draws the versions, the comparison and the diff in the labels' language", () => {
  const { props, run } = clientWith(model);
  render(<DocVersionsPanel {...props} />);
  expect(screen.getByText("report.docx")).toBeTruthy();
  expect(screen.getByText("second")).toBeTruthy();
  expect(screen.getByText("first")).toBeTruthy();
  expect(screen.getByText("The document changed since its last version.")).toBeTruthy();
  expect(screen.getByText("modified")).toBeTruthy();
  expect(screen.getByText("added")).toBeTruthy();
  expect(screen.getByLabelText("Diff").textContent).toContain("+<w:t>There</w:t>");
  fireEvent.click(screen.getByText("word/media/image1.png"));
  expect(run).toHaveBeenLastCalledWith(ID, {
    name: "part",
    context: { path: "word/media/image1.png" },
  });
  fireEvent.change(screen.getByLabelText("What changed"), { target: { value: "third" } });
  fireEvent.click(screen.getByText("Enregistrer une version"));
  expect(run).toHaveBeenLastCalledWith(ID, { name: "save", context: { message: "third" } });
  fireEvent.click(screen.getAllByText("Reconstruct")[1] as HTMLElement);
  expect(run).toHaveBeenLastCalledWith(ID, { name: "reconstruct", context: { id: A } });
});

test("restoring asks first", () => {
  const { props, run } = clientWith(model);
  render(<DocVersionsPanel {...props} />);
  fireEvent.click(screen.getAllByText("Restore")[1] as HTMLElement);
  expect(run).not.toHaveBeenCalledWith(ID, expect.objectContaining({ name: "restore" }));
  const confirm = screen.getAllByText("Restore").at(-1) as HTMLElement;
  fireEvent.click(confirm);
  expect(run).toHaveBeenLastCalledWith(ID, { name: "restore", context: { id: A } });
});

test("no versions yet; a stale view is read again", () => {
  const { props, run } = clientWith({ ...model, versions: [], from: "", stale: 3 });
  render(<DocVersionsPanel {...props} />);
  expect(screen.getByText("No versions yet.")).toBeTruthy();
  expect(run).toHaveBeenCalledWith(ID, { name: "refresh", context: {} });
});
