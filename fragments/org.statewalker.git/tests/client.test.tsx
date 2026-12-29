// @vitest-environment jsdom
// The client half in jsdom (statewalker/statewalker-root#858): it registers GitPanel (the history
// views' tab is the view type's); the panel draws the model's changes, history and checkpoints with the
// labels it is given, and its buttons run the view's actions.

import { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { activate, GitPanel } from "../client/client.js";
import { GIT_PANEL, HISTORY_TYPE } from "../src/api.js";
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

const ID = "git-alice-p";

function clientWith(model: object) {
  const client = new ClientStub("test");
  vi.spyOn(client, "model").mockImplementation(((s: string) =>
    s === ID ? model : undefined) as never);
  const run = vi.spyOn(client, "run").mockResolvedValue(undefined as never);
  const props = { client, surfaceId: ID, props: {}, node: {} } as unknown as ComponentProps;
  return { props, run };
}

const model = {
  labels: { ...TEXTS, "changes.commit": "Valider", "changes.commitAll": "Tout valider" },
  project: "p",
  projects: ["p"],
  repository: true,
  status: {
    branch: "main",
    clean: false,
    entries: [
      { path: "a.txt", state: "modified", unstaged: "M" },
      { path: "new.txt", state: "untracked", unstaged: "?" },
    ],
  },
  commits: [
    { id: "a".repeat(40), message: "first\n", author: "alice", email: "", at: 0, parents: [] },
  ],
  branches: { current: "main", branches: ["main", "topic"] },
  remotes: [],
  checkpoints: [{ id: "b".repeat(40), message: "Before the agent: hi", at: 0 }],
  selected: "a.txt",
  diff: "+two",
  error: "",
};

test("the fragment declares GitPanel; activate registers it, the tab is the view type's", () => {
  expect(fragment.client?.components).toEqual([GIT_PANEL]);
  const component = vi.fn();
  const surface = vi.fn();
  activate({ component, surface } as never);
  expect(component).toHaveBeenCalledWith(GIT_PANEL, GitPanel);
  // the tab's title and icon come with the view type (statewalker/statewalker-root#1007)
  expect(surface).not.toHaveBeenCalled();
  const type = fragment.contributes?.find((c) => c.kind === "viewType" && c.type === HISTORY_TYPE);
  expect(type).toMatchObject({ title: "Git", icon: "git-branch" });
});

const ran = (name: string, context: object) => [
  ID,
  { name, context: { project: "p", ...context } },
];

test("the panel draws the changes and the diff in the labels' language, and commits", () => {
  const { props, run } = clientWith(model);
  render(<GitPanel {...props} />);
  expect(screen.getByLabelText("modified").textContent).toBe("M");
  expect(screen.getByLabelText("new").textContent).toBe("U");
  expect(screen.getByLabelText("Diff").textContent).toBe("+two");
  fireEvent.click(screen.getAllByLabelText("Discard changes")[0] as Element);
  expect(run).toHaveBeenLastCalledWith(...ran("discard", { paths: ["a.txt"] }));
  fireEvent.click(screen.getByText("new.txt"));
  expect(run).toHaveBeenLastCalledWith(...ran("show", { show: { selected: "new.txt" } }));
  const commit = screen.getByText("Tout valider");
  expect((commit as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("Commit message"), { target: { value: "second" } });
  return vi.waitFor(() => {
    fireEvent.click(commit);
    expect(run).toHaveBeenLastCalledWith(...ran("commit", { message: "second" }));
  });
});

test("what is staged is committed alone; a message stays until its commit is made", async () => {
  const staged = { path: "s.txt", state: "changed", staged: "M" };
  const status = { ...model.status, head: "1", entries: [...model.status.entries, staged] };
  const shown = { ...model, status };
  const { props, run } = clientWith(shown);
  render(<GitPanel {...props} />);
  const message = screen.getByLabelText("Commit message") as HTMLTextAreaElement;
  fireEvent.change(message, { target: { value: "staged" } });
  fireEvent.keyDown(message, { key: "Enter", ctrlKey: true });
  expect(run).toHaveBeenLastCalledWith(...ran("commit", { message: "staged", staged: true }));
  expect(message.value).toBe("staged");
});

test("conflicts are apart: nothing is committed while there are some, a merge can be aborted", async () => {
  const conflict = { path: "c.txt", state: "conflicting", staged: "U", unstaged: "U" };
  const { props, run } = clientWith({
    ...model,
    status: { ...model.status, merging: "side", entries: [conflict] },
  });
  render(<GitPanel {...props} />);
  expect(screen.getByText("Merging side")).toBeTruthy();
  expect((screen.getByText("Valider") as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByText("c.txt"));
  expect(run).toHaveBeenLastCalledWith(...ran("edit", { path: "c.txt" }));
  fireEvent.click(screen.getByText("Abort"));
  expect(run).toHaveBeenLastCalledWith(...ran("abort", {}));
});

test("the branch and its remote: counts, publishing, switching", async () => {
  const remotes = [{ name: "origin", url: "https://x/y.git" }];
  const upstream = { name: "origin/main", ahead: 2, behind: 1, gone: false };
  const ahead = clientWith({
    ...model,
    remotes,
    status: { ...model.status, head: "1", upstream },
  });
  const { unmount } = render(<GitPanel {...ahead.props} />);
  fireEvent.click(screen.getByText("Synchronize ↑2 ↓1"));
  expect(ahead.run).toHaveBeenLastCalledWith(...ran("sync", { remote: "origin" }));
  fireEvent.click(screen.getByText("main"));
  fireEvent.click(await screen.findByLabelText("Switch to topic"));
  expect(ahead.run).toHaveBeenLastCalledWith(...ran("switch", { name: "topic" }));
  unmount();
  const local = clientWith({ ...model, remotes, status: { ...model.status, head: "1" } });
  render(<GitPanel {...local.props} />);
  expect(screen.getByText("Publish branch")).toBeTruthy();
});

test("a project with no repository: the panel offers to make one", () => {
  const { props, run } = clientWith({ ...model, repository: false, status: null });
  render(<GitPanel {...props} />);
  fireEvent.click(screen.getByText("Make it a repository"));
  expect(run).toHaveBeenLastCalledWith(ID, { name: "init", context: { project: "p" } });
});

test("a stale view (its project's files changed) is read again", () => {
  const { props, run } = clientWith({ ...model, stale: 7 });
  render(<GitPanel {...props} />);
  expect(run).toHaveBeenCalledWith(ID, { name: "refresh", context: {} });
});

test("a view opened for no project reads the one worked in, unless it stays on one", () => {
  const follow = { name: "follow", context: {} };
  const view = { ...model, follows: true, projects: ["p", "q"], current: "resource://q" };
  const following = clientWith(view);
  const { unmount } = render(<GitPanel {...following.props} />);
  expect(following.run).toHaveBeenCalledWith(ID, follow);
  fireEvent.click(screen.getByLabelText("Stay on this project"));
  expect(following.run).toHaveBeenLastCalledWith(ID, {
    name: "pin",
    context: { project: "p", on: true },
  });
  unmount();
  const staying = clientWith({ ...view, pinned: "p" });
  render(<GitPanel {...staying.props} />);
  expect(staying.run).not.toHaveBeenCalled();
});
