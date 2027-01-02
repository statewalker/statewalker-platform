// @vitest-environment jsdom
// The client half in jsdom (statewalker/statewalker-root#863): it registers the versions panel and
// the versions views' tab; the panel draws the model's versions with the labels it is given, and its
// buttons and menus run the view's actions.

import { declaredContributions } from "@statewalker/core.sdk";
import { unsavedEdits } from "@statewalker/core.shell.browser";
import { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { activate, DocVersionsPanel, start } from "../client/client.js";
import {
  RefreshVersions,
  ShowBeside,
  VERSIONS_PANEL,
  VERSIONS_TYPE,
  versionsView,
} from "../src/api.js";
import fragment from "../src/index.js";
import { TEXTS } from "../src/texts.js";

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

afterEach(() => {
  cleanup();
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
const C = "c".repeat(40);
const model = {
  labels: { ...TEXTS, "versions.save": "Enregistrer une version" },
  uri: "resource://p/report.docx",
  name: "report.docx",
  versions: [
    { id: C, number: 3, message: "Changed", kind: "auto", author: "auto", at: 0 },
    { id: B, number: 2, message: "Saved", kind: "saved", name: "Sent", author: "bob", at: 0 },
    { id: A, number: 1, message: "first draft", kind: "saved", author: "alice", at: 0 },
  ],
  changed: true,
  writable: true,
  comparable: true,
  error: "",
};
const menuOf = (name: string) => {
  const button = screen.getByRole("button", { name: `More: ${name}` });
  fireEvent.keyDown(button, { key: "Enter" });
  return (item: string) => fireEvent.click(screen.getByRole("menuitem", { name: item }));
};
/** The commands the panel runs through the page. */
const commands = () => {
  const run = vi.fn(async (): Promise<unknown> => ({}));
  start({ run } as never);
  return run;
};
const last = (name: string, context: object) => [ID, { name, context }] as const;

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

test("versions by their names, how each came to be, and no id, part or diff", () => {
  const { props, run } = clientWith(model);
  const { container } = render(<DocVersionsPanel {...props} />);
  const rows = screen.getAllByRole("listitem").map((r) => r.textContent ?? "");
  expect(rows[0]).toMatch(/^Version 3.*Saved automatically$/);
  expect(rows[1]).toMatch(/^SentVersion 2 · .* · bob$/);
  expect(rows[2]).toMatch(/^Version 1.* · alice · first draft$/);
  expect(container.textContent).not.toContain(A);
  expect(screen.getByRole("status").textContent).toBe("Changed since the last version.");
  fireEvent.change(screen.getByLabelText("Name (optional)"), { target: { value: "Final" } });
  fireEvent.click(screen.getByText("Enregistrer une version"));
  expect(run).toHaveBeenLastCalledWith(...last("save", { name: "Final" }));
});

test("a click compares a version with the document; the menu with the one before, or any other", () => {
  const { props } = clientWith(model);
  const run = commands();
  render(<DocVersionsPanel {...props} />);
  fireEvent.click(screen.getByText("Sent"));
  expect(run).toHaveBeenLastCalledWith(ShowBeside.id, {
    uri: model.uri,
    from: B,
    page: expect.any(String),
  });
  menuOf("Version 3")("Compare with the version before");
  expect(run).toHaveBeenLastCalledWith(ShowBeside.id, expect.objectContaining({ from: B, to: C }));
  menuOf("Version 1")("Compare with…");
  expect(screen.getByRole("status").textContent).toContain("Version 1");
  fireEvent.click(screen.getByText("Version 3"));
  // the older one is first, whichever was chosen first
  expect(run).toHaveBeenLastCalledWith(ShowBeside.id, expect.objectContaining({ from: A, to: C }));
});

test("a version is named in its place; restoring asks first", () => {
  const { props, run } = clientWith(model);
  render(<DocVersionsPanel {...props} />);
  menuOf("Version 1")("Name…");
  const field = screen.getByLabelText("Name of the version");
  fireEvent.change(field, { target: { value: " Draft " } });
  fireEvent.keyDown(field, { key: "Enter" });
  expect(run).toHaveBeenLastCalledWith(...last("name", { id: A, name: "Draft" }));
  run.mockClear();
  menuOf("Sent")("Restore…");
  expect(run).not.toHaveBeenCalled();
  expect(screen.getByRole("alertdialog").textContent).toContain("Restore Sent?");
  fireEvent.click(screen.getByRole("button", { name: "Restore" }));
  expect(run).toHaveBeenLastCalledWith(...last("restore", { id: B }));
});

test("the document's own edits are saved in its file before a version of it, or a restore", async () => {
  const uri = model.uri;
  const { props, run } = clientWith({ ...model, changed: false });
  let saved = false;
  const save = vi.fn(async () => saved);
  const free = unsavedEdits.hold(uri, save);
  render(<DocVersionsPanel {...props} />);
  expect(screen.getByRole("status").textContent).toContain("not saved in its file yet");
  menuOf("Sent")("Restore…");
  fireEvent.click(screen.getByRole("button", { name: "Restore" }));
  // it asks the person something first: nothing is restored over the edits
  await waitFor(() =>
    expect(screen.getByRole("alert").textContent).toContain("could not be saved"),
  );
  expect(run).not.toHaveBeenCalled();
  saved = true;
  fireEvent.click(screen.getByRole("button", { name: "Enregistrer une version" }));
  await waitFor(() => expect(run).toHaveBeenLastCalledWith(...last("save", { name: "" })));
  expect(save).toHaveBeenCalledTimes(2);
  act(free);
  expect(screen.getByRole("status").textContent).toBe(TEXTS["view.same"]);
});

test("who may only read is offered no change; an unreadable document is not restored over", () => {
  const { props } = clientWith({ ...model, writable: false });
  const view = render(<DocVersionsPanel {...props} />);
  expect(screen.queryByText("Enregistrer une version")).toBeNull();
  menuOf("Sent");
  const items = () => screen.getAllByRole("menuitem").map((i) => i.textContent);
  expect(items()).toEqual([
    "Compare with the document now",
    "Compare with the version before",
    "Compare with…",
    "Download",
  ]);
  view.unmount();
  render(<DocVersionsPanel {...clientWith({ ...model, unreadable: true }).props} />);
  expect(screen.getByRole("status").textContent).toMatch(/isn't a readable document/);
  menuOf("Sent");
  expect(items()).toContain("Save a copy");
  expect(items()).not.toContain("Restore…");
});

test("no versions yet; a stale view is read again, and one that came back without its data", () => {
  const refresh = [RefreshVersions.id, { uri: model.uri }];
  let run = commands();
  const view = render(
    <DocVersionsPanel {...clientWith({ ...model, versions: [], stale: 3 }).props} />,
  );
  expect(screen.getByRole("status").textContent).toMatch(/^No versions yet/);
  expect(run.mock.calls).toEqual([refresh]);
  view.unmount();
  run = commands();
  const { labels, uri } = model;
  const back = render(<DocVersionsPanel {...clientWith({ labels, uri }).props} />);
  expect(run.mock.calls).toEqual([refresh]);
  back.unmount();
  run = commands();
  render(<DocVersionsPanel {...clientWith(model).props} />);
  expect(run).not.toHaveBeenCalled();
});

test("a comparison that is refused says so", async () => {
  const run = commands();
  run.mockRejectedValue(new Error("Not allowed"));
  render(<DocVersionsPanel {...clientWith(model).props} />);
  fireEvent.click(screen.getByText("Sent"));
  expect((await screen.findByRole("alert")).textContent).toBe("Not allowed");
});

test("the document as it is now is saved before it is compared", async () => {
  const { props, run } = clientWith(model);
  const page = { run: vi.fn().mockResolvedValue({}) };
  start(page as never);
  const order: string[] = [];
  page.run.mockImplementation(async (id: string) => void order.push(id));
  const free = unsavedEdits.hold(model.uri, async () => {
    order.push("saved");
    return true;
  });
  render(<DocVersionsPanel {...props} />);
  fireEvent.click(screen.getByText("Sent"));
  await waitFor(() => expect(order).toEqual(["saved", ShowBeside.id]));
  // two versions need nothing of the document
  menuOf("Sent")("Compare with the version before");
  expect(order.slice(2)).toEqual([ShowBeside.id]);
  expect(run).not.toHaveBeenCalled();
  free();
});

test("edits a closed document was left with are told, and it is opened again for them", async () => {
  const { props } = clientWith({ ...model, changed: false });
  const page = { run: vi.fn().mockResolvedValue({}) };
  start(page as never);
  const back = unsavedEdits.leave(model.uri);
  render(<DocVersionsPanel {...props} />);
  expect(screen.getByRole("status").textContent).toContain("it is closed");
  expect(screen.getByRole("button", { name: "Open the Document" })).toBeTruthy();
  fireEvent.click(screen.getByText("Sent"));
  await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("it is closed"));
  expect(page.run).not.toHaveBeenCalled();
  act(back);
  expect(screen.getByRole("status").textContent).toBe("Nothing changed since the last version.");
});
