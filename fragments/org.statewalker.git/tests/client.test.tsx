// @vitest-environment jsdom
// The client half in jsdom (statewalker/statewalker-root#858): it registers GitPanel (the history
// views' tab is the view type's); the panel draws the model's changes, history and checkpoints with the
// labels it is given, and its buttons run the view's actions.

import type { EditorTool } from "@statewalker/core.sdk/client";
import { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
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

/** What the panel gives the page for its toolbox and its menus. */
let given: readonly EditorTool[] = [];
vi.mock("@statewalker/core.shell.browser", async (original) => ({
  ...(await original<object>()),
  usePanelTools: (_: string, tools: readonly EditorTool[]) => {
    given = tools;
  },
}));
const tool = (id: string) => given.find((x) => x.id === `git.${id}`);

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

test("a merge is finished with what is staged alone, whatever else changed", () => {
  const { props, run } = clientWith({ ...model, status: { ...model.status, merging: "side" } });
  render(<GitPanel {...props} />);
  const message = screen.getByLabelText("Commit message");
  fireEvent.change(message, { target: { value: "merged" } });
  fireEvent.keyDown(message, { key: "Enter", ctrlKey: true });
  expect(run).toHaveBeenLastCalledWith(...ran("commit", { message: "merged", staged: true }));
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
  fireEvent.click(screen.getByText("Sync ↑2 ↓1"));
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
  expect(run).toHaveBeenCalledWith(ID, { name: "refresh", context: { auto: true } });
});

test("a new folder unfolds to the files a commit would take, each opening", () => {
  const entry = { path: "src/", state: "untracked", unstaged: "?" };
  const status = { ...model.status, clean: false, entries: [entry] };
  const closed = clientWith({ ...model, status });
  render(<GitPanel {...closed.props} />);
  const folder = screen.getByRole("button", { name: /^src/ });
  expect(folder.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(folder);
  const shown = (selected: string) => ({
    name: "show",
    context: { project: "p", show: { selected } },
  });
  expect(closed.run).toHaveBeenLastCalledWith(ID, shown("src/"));
  cleanup();
  const inside = { files: ["src/greet.ts"], more: false };
  const open = clientWith({ ...model, status, selected: "src/", inside });
  render(<GitPanel {...open.props} />);
  fireEvent.click(screen.getByRole("button", { name: /^greet\.ts/ }));
  expect(open.run).toHaveBeenLastCalledWith(ID, {
    name: "edit",
    context: { project: "p", path: "src/greet.ts" },
  });
  fireEvent.click(screen.getByRole("button", { name: /^src/, expanded: true }));
  expect(open.run).toHaveBeenLastCalledWith(ID, shown(""));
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

test("the panel gives the page the repository's commands for its toolbox and its menus", async () => {
  const remotes = [{ name: "origin", url: "https://x/y.git" }];
  const status = { ...model.status, head: "1" };
  const { props, run } = clientWith({ ...model, remotes, status });
  render(<GitPanel {...props} />);
  expect(new Set(given.map((x) => x.menu))).toEqual(new Set(["git"]));
  expect(tool("sync")?.label).toBe("Publish branch");
  expect(tool("unstage")?.enabled).toBe(false);
  expect(tool("abort")).toBeUndefined();
  // with no message yet, Commit asks for one
  fireEvent.change(screen.getByLabelText("Commit message"), { target: { value: "" } });
  act(() => tool("commit")?.run?.());
  expect(document.activeElement).toBe(screen.getByLabelText("Commit message"));
  await act(async () => tool("stage")?.run?.());
  expect(run).toHaveBeenLastCalledWith(...ran("stage", { paths: ["a.txt", "new.txt"] }));
  await act(async () => tool("push")?.run?.());
  expect(run).toHaveBeenLastCalledWith(...ran("push", { remote: "origin" }));
  await act(async () => tool("exportBundle")?.run?.());
  expect(run).toHaveBeenLastCalledWith(...ran("exportBundle", {}));
  act(() => tool("branches")?.run?.());
  await screen.findByLabelText("Switch to topic");
});

test("a new branch's name: words get dashes, a wrong one is told as it is typed", async () => {
  const { props, run } = clientWith(model);
  render(<GitPanel {...props} />);
  act(() => tool("branches")?.run?.());
  const field = await screen.findByLabelText("New branch");
  const create = () => screen.getByRole("button", { name: "Create" }) as HTMLButtonElement;
  fireEvent.change(field, { target: { value: "what?" } });
  expect(screen.getByText(/can't have/)).toBeTruthy();
  expect(create().disabled).toBe(true);
  fireEvent.change(field, { target: { value: "topic" } });
  expect(screen.getByText("topic exists already: choose it below.")).toBeTruthy();
  fireEvent.change(field, { target: { value: "warm greeting" } });
  expect(screen.getByText("It will be named warm-greeting.")).toBeTruthy();
  await act(async () => fireEvent.click(create()));
  expect(run).toHaveBeenLastCalledWith(...ran("branch", { name: "warm-greeting" }));
});

test("no repository: its commands make one or bring one", async () => {
  const { props, run } = clientWith({ ...model, repository: false, status: null });
  render(<GitPanel {...props} />);
  expect(tool("commit")).toBeUndefined();
  act(() => tool("clone")?.run?.());
  const type = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  type("Repository address (https://…)", "https://x/team/site.git");
  expect((screen.getByLabelText("Folder") as HTMLInputElement).value).toBe("/p/site");
  type("Folder", "/p/web");
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Clone" })));
  expect(run).toHaveBeenLastCalledWith(
    ...ran("clone", { url: "https://x/team/site.git", into: "/p/web" }),
  );
  await act(async () => tool("init")?.run?.());
  expect(run).toHaveBeenLastCalledWith(...ran("init", {}));
  await act(async () => tool("importBundle")?.run?.());
  expect(run).toHaveBeenLastCalledWith(...ran("importBundle", {}));
});

test("the state in a line; the branches at their commits; what the remote has more", async () => {
  const commit = (id: string, message: string) => ({ ...model.commits[0], id, message });
  const upstream = { name: "origin/main", ahead: 1, behind: 1, gone: false };
  const shown = clientWith({
    ...model,
    status: { ...model.status, head: "1", upstream },
    remotes: [{ name: "origin", url: "https://x/y.git" }],
    commits: [commit("1", "mine"), commit("0", "base")],
    incoming: [commit("2", "theirs")],
    branches: {
      ...model.branches,
      tips: [
        { name: "main", id: "1" },
        { name: "origin/main", id: "2" },
        { name: "topic", id: "0" },
      ],
    },
  });
  const { unmount } = render(<GitPanel {...shown.props} />);
  expect(screen.getByText("2 changed · 1 to push, 1 to pull")).toBeTruthy();
  const row = (message: string) => screen.getByText(message).closest("button")?.textContent;
  expect(row("theirs")).toMatch(/origin\/main.*↓$/);
  expect(row("mine")).toMatch(/main.*↑$/);
  expect(row("base")).toMatch(/topic/);
  unmount();
  // without a remote, one can be added from there
  const local = clientWith({ ...model, status: { ...model.status, head: "1", entries: [] } });
  render(<GitPanel {...local.props} />);
  expect(screen.getByText("Nothing to commit · no remote repository")).toBeTruthy();
  fireEvent.click(screen.getByText("Add a remote…"));
  await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Address")));
});

test("an opened commit is offered as a folder; open, it is shown and closed; older ones listed", async () => {
  const id = "a".repeat(40);
  const closed = clientWith({ ...model, commit: id, files: [], versions: [], max: 30, more: true });
  const { unmount } = render(<GitPanel {...closed.props} />);
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Open as a folder" }));
  });
  expect(closed.run).toHaveBeenCalledWith(ID, {
    name: "openVersion",
    context: { project: "p", version: id },
  });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
  });
  expect(closed.run).toHaveBeenLastCalledWith(ID, {
    name: "show",
    context: { project: "p", show: { max: 120 } },
  });
  unmount();
  const uri = "resource://p-aaaaaaa";
  const versions = [{ uri, name: "p-aaaaaaa", id }];
  const open = clientWith({ ...model, commit: id, files: [], versions });
  render(<GitPanel {...open.props} />);
  expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
  expect(screen.getByRole("button", { name: "p-aaaaaaa" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Close p-aaaaaaa" }));
  expect(open.run).toHaveBeenLastCalledWith(ID, {
    name: "closeVersion",
    context: { project: "p", uri },
  });
});
