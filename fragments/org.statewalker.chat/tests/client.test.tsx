// @vitest-environment jsdom
// The chat fragment's client half (statewalker/statewalker-platform#313): ChatSession draws a
// session's events and sends what is typed; ChatSessions lists, opens, renames and deletes the
// sessions. Both draw with the shadcn kit (core.ui.view-shadcn) inside webrun-views-react's tree.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { shownPath, type ViewTypeContribution } from "@statewalker/core.sdk";
import {
  AgentPlugin,
  type AgentPluginApi,
  DecideCalls,
  ShowRunChange,
  ShowWaitingFile,
} from "@statewalker/fragment.assistant/api";
import { slotOf } from "@statewalker/system.files/embeds";
import { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { activate, ChatReviews, ChatSession, ChatSessions, start } from "../client/client.js";
import {
  CHAT_REVIEWS,
  CHAT_SESSION,
  CHAT_SESSIONS,
  KeepAnswer,
  LetGo,
  OpenSession,
  pageChatView,
  REVIEWS_TYPE,
  ReviewChanges,
  SESSION_TYPE,
  SESSIONS_TYPE,
  SetMode,
  sessionsView,
  sessionView,
  UndoTurn,
} from "../src/api.js";

const SESSIONS_VIEW = sessionsView("alice");

/** The page around the views, as the shell tells it: the workbench unless a test says otherwise. */
const page = vi.hoisted(() => ({ frame: "workbench", greeting: "", inColumn: false, front: "" }));
vi.mock(import("@statewalker/core.shell.browser"), async (original) => ({
  ...(await original()),
  pageFrame: () => page.frame as "workbench",
  pageGreeting: () => page.greeting || undefined,
  useInColumn: () => page.inColumn,
  useListedInFront: () => page.front,
}));

import { threadOf } from "../src/commands.js";
import fragment from "../src/index.js";

afterEach(() => {
  document.body.innerHTML = "";
  Object.assign(page, { frame: "workbench", greeting: "", inColumn: false, front: "" });
});

/** A client whose surface `id` holds `model`; `run` records the actions. */
function clientWith(id: string, model: object) {
  const client = new ClientStub("test");
  vi.spyOn(client, "model").mockImplementation(((s: string) =>
    s === id ? model : undefined) as never);
  const run = vi.spyOn(client, "run").mockResolvedValue({ accepted: true, seq: 1 });
  const props = { client, surfaceId: id, props: {}, node: {} } as unknown as ComponentProps;
  return { props, run };
}

const labels = {
  placeholder: "Ask anything",
  send: "Send",
  stop: "Stop",
  empty: "Start the conversation",
  thinking: "Thinking…",
  you: "You",
  agent: "Agent",
  tool: "Tool",
  stopped: "Stopped",
  queued: "Will be sent after this answer",
  unsent: "Not answered",
  retry: "Retry",
  remove: "Remove",
  files: "Files and folders",
  noFiles: "No file of that name",
};

it("is the client half the fragment declares, and in the package", () => {
  const source = fragment.client?.source ?? "";
  expect(source).toBe("../client/client.tsx");
  expect(existsSync(join(import.meta.dirname, "../src", source))).toBe(true);
  expect(fragment.client?.components).toEqual([CHAT_SESSION, CHAT_SESSIONS, CHAT_REVIEWS]);
});

it("registers its components and places the Sessions view aside; a session's tab is its view type's", () => {
  const component = vi.fn();
  const surface = vi.fn();
  activate({ define: vi.fn(), component, surface } as never);
  expect(component).toHaveBeenCalledWith(CHAT_SESSION, ChatSession);
  expect(component).toHaveBeenCalledWith(CHAT_SESSIONS, ChatSessions);
  const infos = surface.mock.calls.map((c) => c[0]);
  expect(infos).toHaveLength(2);
  const [list, listed] = infos;
  // a chat is listed by the Sessions view, one about a page is not
  expect(listed).toMatchObject({ listed: true });
  expect(listed.match(sessionView("alice", "s1"))).toBe(true);
  expect(listed.match(pageChatView("alice", "resource://notes/a.md"))).toBe(false);
  expect(list).toMatchObject({ zone: "aside", icon: "messages-square" });
  expect(list.match(SESSIONS_VIEW)).toBe(true);
  expect(list.match(sessionView("alice", "s1"))).toBe(false);
  const types = (fragment.contributes ?? []).filter(
    (c): c is ViewTypeContribution => c.kind === "viewType",
  );
  expect(types.map((t) => [t.type, t.title, t.icon])).toEqual([
    [SESSIONS_TYPE, "Chats", "messages-square"],
    [REVIEWS_TYPE, "Changes to Review", "shield-check"],
    [SESSION_TYPE, "Chat", "messages-square"],
  ]);
});

it("draws the events: the user's, the agent's, a tool call; and the empty session", () => {
  const empty = clientWith("v", { labels, events: [] });
  render(<ChatSession {...empty.props} />);
  expect(screen.getByText("Start the conversation")).toBeTruthy();
  document.body.innerHTML = "";
  const { props } = clientWith("v", {
    labels,
    title: "Plans",
    events: [
      { role: "user", text: "list my todos", at: 1 },
      { role: "tool", text: 'org.statewalker.todos/list {"x":1}', at: 2 },
      { role: "agent", text: "You have milk.", at: 3 },
    ],
  });
  render(<ChatSession {...props} />);
  expect(screen.getByText("list my todos")).toBeTruthy();
  expect(screen.getByText("You have milk.")).toBeTruthy();
  expect(screen.getByText("org.statewalker.todos/list")).toBeTruthy();
  expect(screen.queryByText("Start the conversation")).toBeNull();
});

it("folds each tool's call; unfolded, the runtime shows what it answered, or its text is shown", async () => {
  const at = 1;
  const use = (id: string, answer: string, ok = true) => [
    {
      role: "tool",
      text: `x_find {"q":"roof ${id}","under":"/plans"}`,
      at,
      tool: { id, name: "x_find", command: "x/find", title: "Find" },
    },
    { role: "tool", text: `${ok ? "answered" : "failed"}: ${answer}`, at, tool: { id, ok } },
  ];
  const { props, run } = clientWith("v", {
    labels: { ...labels, failed: "Failed" },
    events: [...use("a", '{"n":1}'), ...use("b", '{"n":2}'), ...use("c", "refused", false)],
  });
  const slot = (name: string) => ({ surface: { type: "t", in: { view: "v", slot: name } } });
  const models: Record<string, object> = { filled: slot("call:1:a") };
  const model = props.client.model("v");
  vi.spyOn(props.client, "model").mockImplementation(((id: string) =>
    id === "v" ? model : models[id]) as never);
  vi.spyOn(props.client, "surfaceIds").mockReturnValue(["v", "filled"]);
  const command = vi.fn(async (_id: string, { call }: { call: string }) => ({
    shown: call === "call:1:a",
  }));
  start({ run: command } as never);
  render(<ChatSession {...props} />);
  const row = (name: string) => screen.getByRole("button", { name: new RegExp(`Find.*${name}`) });
  expect(screen.queryByText(/answered/)).toBeNull();
  // what is there already (shown before a reload) is unfolded, not asked for again; folded, it goes
  expect(row("roof a").getAttribute("aria-expanded")).toBe("true");
  expect(row("roof b").getAttribute("aria-expanded")).toBe("false");
  expect(command).not.toHaveBeenCalled();
  // what else it was asked, which the line does not say
  expect(screen.getByText("under: /plans")).toBeTruthy();
  fireEvent.click(row("roof a"));
  expect(run).toHaveBeenLastCalledWith("filled", { name: "close", context: {} });
  expect(row("roof a").getAttribute("aria-expanded")).toBe("false");
  // what can't be drawn: its text
  fireEvent.click(row("roof b"));
  expect(command).toHaveBeenLastCalledWith("org.statewalker.chat/show-answer", {
    view: "v",
    call: "call:1:b",
  });
  await waitFor(() => expect(screen.getByText(/answered: \{"n":2\}/)).toBeTruthy());
  // failed: said on the line, and why, with nothing asked
  expect(screen.getByText("Failed")).toBeTruthy();
  fireEvent.click(row("roof c"));
  expect(screen.getByText(/failed: refused/)).toBeTruthy();
  expect(command).toHaveBeenCalledTimes(1);
});

it("says that the person refused a call, not that it failed", () => {
  const call = (id: string, answer: string) => [
    { role: "tool", text: "write {}", at: 1, tool: { id, name: "write", title: "Write a File" } },
    { role: "tool", text: `failed: ${answer}`, at: 1, tool: { id, ok: false } },
  ];
  const { props } = clientWith("v", {
    labels: { ...labels, failed: "Failed", refused: "Refused by you" },
    events: [
      ...call("a", "host run_command: denied by the user"),
      ...call("b", "The person denied system.files/write. Nothing ran."),
      ...call("c", "the disk is full"),
    ],
  });
  render(<ChatSession {...props} />);
  expect(screen.getAllByText("Refused by you")).toHaveLength(2);
  expect(screen.getAllByText("Failed")).toHaveLength(1);
});

it("offers the first questions in an empty session, and sends the one clicked", () => {
  const model = {
    labels: { ...labels, suggest: "To start:" },
    questions: ["What is notes about?"],
  };
  const { props, run } = clientWith("v", { ...model, events: [] });
  render(<ChatSession {...props} />);
  expect(screen.getByText("To start:")).toBeTruthy();
  expect(screen.queryByText("Start the conversation")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "What is notes about?" }));
  expect(run).toHaveBeenCalledWith("v", {
    name: "send",
    context: { text: "What is notes about?", mode: "build" },
  });
  // once it is on its way, another click sends nothing more
  fireEvent.click(screen.getByRole("button", { name: "What is notes about?" }));
  expect(run).toHaveBeenCalledTimes(1);
  document.body.innerHTML = "";
  // a first message that got no answer is what the session shows
  const failed = clientWith("v", { ...model, events: [], unsent: [{ id: "u1", text: "hi" }] });
  render(<ChatSession {...failed.props} />);
  expect(screen.queryByRole("button", { name: "What is notes about?" })).toBeNull();
  document.body.innerHTML = "";
  const begun = clientWith("v", { ...model, events: [{ role: "user", text: "hi", at: 1 }] });
  render(<ChatSession {...begun.props} />);
  expect(screen.queryByRole("button", { name: "What is notes about?" })).toBeNull();
});

it("sends what is typed with its button or Enter (Shift+Enter is a new line), then empties", async () => {
  const { props, run } = clientWith("v", { labels, events: [] });
  render(<ChatSession {...props} />);
  const box = screen.getByPlaceholderText("Ask anything") as HTMLTextAreaElement;
  const send = screen.getByRole("button", { name: "Send" }) as HTMLButtonElement;
  expect(send.disabled).toBe(true);
  fireEvent.change(box, { target: { value: "hello" } });
  fireEvent.click(send);
  expect(run).toHaveBeenLastCalledWith("v", {
    name: "send",
    context: { text: "hello", mode: "build" },
  });
  expect(box.value).toBe("");
  fireEvent.change(box, { target: { value: "again" } });
  fireEvent.keyDown(box, { key: "Enter", shiftKey: true });
  expect(run).toHaveBeenCalledTimes(1);
  fireEvent.keyDown(box, { key: "Enter" });
  // it waits for the first to be on its way
  await waitFor(() =>
    expect(run).toHaveBeenLastCalledWith("v", {
      name: "send",
      context: { text: "again", mode: "build" },
    }),
  );
});

it("shows that the agent is thinking and why a send failed, and sends nothing while busy", () => {
  const { props, run } = clientWith("v", { labels, events: [], busy: true, status: "No model" });
  render(<ChatSession {...props} />);
  expect(screen.getByText("Thinking…")).toBeTruthy();
  expect(screen.getByText("No model")).toBeTruthy();
  const box = screen.getByPlaceholderText("Ask anything");
  fireEvent.change(box, { target: { value: "hello" } });
  fireEvent.keyDown(box, { key: "Enter" });
  expect(run).not.toHaveBeenCalled();
});

it("offers Stop beside Send while a turn runs: the command, as the view's actions wait for send", async () => {
  const command = vi.fn(async () => ({ stopped: true }));
  start({ run: command } as never);
  const idle = clientWith("v", { labels, events: [] });
  render(<ChatSession {...idle.props} />);
  expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
  document.body.innerHTML = "";
  const { props, run } = clientWith("v", { labels, session: "s1", events: [], busy: true });
  render(<ChatSession {...props} />);
  expect(screen.getByRole("button", { name: "Send" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Stop" }));
  expect(command).toHaveBeenLastCalledWith("org.statewalker.chat/stop", { id: "s1" });
  expect(run).not.toHaveBeenCalled();
  command.mockRejectedValueOnce(new Error("offline"));
  fireEvent.click(screen.getByRole("button", { name: "Stop" }));
  expect(await screen.findByText("offline")).toBeTruthy();
});

const listLabels = {
  new: "New chat",
  empty: "No chats yet",
  rename: "Rename",
  delete: "Delete",
  save: "Save",
  cancel: "Cancel",
  find: "Find in chats",
  none: "No chat says that",
  today: "Today",
  yesterday: "Yesterday",
  week: "Previous 7 days",
  earlier: "Earlier",
};

it("groups the sessions by day", () => {
  const now = new Date();
  const day = (days: number) =>
    new Date(now.getFullYear(), now.getMonth(), now.getDate() - days, 0, 0, 1).getTime();
  const { props } = clientWith(SESSIONS_VIEW, {
    labels: listLabels,
    sessions: [0, 1, 2, 7, 8, 400].map((days) => ({
      id: `s${days}`,
      title: `Chat ${days}`,
      created: 1,
      updated: day(days),
    })),
  });
  render(<ChatSessions {...props} />);
  expect(
    screen
      .getAllByRole("listitem")
      .map((li) => li.querySelector("button")?.getAttribute("aria-label") ?? li.textContent),
  ).toEqual([
    "Today",
    "Chat 0",
    "Yesterday",
    "Chat 1",
    "Previous 7 days",
    "Chat 2",
    "Chat 7",
    "Earlier",
    "Chat 8",
    "Chat 400",
  ]);
});

it("starts the assistant's page with a greeting, what to ask under the box", () => {
  Object.assign(page, { frame: "assistant", greeting: "Bonjour" });
  const model = { labels: { ...labels, greeting: "What can I help with?" }, events: [] };
  const start = clientWith("v", model);
  const { container, rerender } = render(<ChatSession {...start.props} />);
  expect(screen.getByRole("heading", { name: "Bonjour" })).toBeTruthy();
  expect(container.querySelector("[data-chat-start]")).toBeTruthy();
  // said something: a chat as any other
  const events = [{ role: "user", text: "list my todos", at: 1 }];
  rerender(<ChatSession {...clientWith("v", { ...model, events }).props} />);
  expect(screen.queryByRole("heading", { name: "Bonjour" })).toBeNull();
  expect(container.querySelector("[data-chat-start]")).toBeNull();
  // the application says nothing of its own: the chat's words
  page.greeting = "";
  rerender(<ChatSession {...start.props} />);
  expect(screen.getByRole("heading", { name: "What can I help with?" })).toBeTruthy();
});

it("in the page's column lists the names alone, marks the chat on show, leaves out the unsaid", () => {
  const updated = Date.now();
  const sessions = [
    { id: "s3", title: "New chat", created: 3, updated, fresh: true },
    { id: "s2", title: "Plans", created: 2, updated },
    { id: "s1", title: "Ideas", created: 1, updated },
  ];
  const draw = (list: object[]) => {
    const { props } = clientWith(SESSIONS_VIEW, { labels: listLabels, sessions: list });
    return <ChatSessions {...props} />;
  };
  Object.assign(page, { inColumn: true, front: sessionView("alice", "s1") });
  const { container, rerender } = render(draw(sessions));
  const names = [...container.querySelectorAll("li > button[aria-label]:first-child")];
  expect(names.map((b) => b.textContent)).toEqual(["Plans", "Ideas"]);
  expect(names.map((b) => b.getAttribute("aria-current"))).toEqual([null, "true"]);
  expect(container.querySelector("time")).toBeNull();
  rerender(draw(sessions.slice(0, 1)));
  expect(container.textContent).toBe("");
});

it("finds in what was said: asks once typing stops, then lists those found with the passage", async () => {
  const sessions = [
    { id: "s2", title: "Plans", created: 2, updated: 3 },
    { id: "s1", title: "Ideas", created: 1, updated: 1 },
  ];
  const first = clientWith(SESSIONS_VIEW, { labels: listLabels, sessions, found: null });
  const { rerender } = render(<ChatSessions {...first.props} />);
  const box = screen.getByRole("searchbox", { name: "Find in chats" });
  fireEvent.change(box, { target: { value: "dup" } });
  fireEvent.change(box, { target: { value: "dupont " } });
  await vi.waitFor(() => expect(first.run).toHaveBeenCalled());
  expect(first.run).toHaveBeenCalledExactlyOnceWith(SESSIONS_VIEW, {
    name: "find",
    context: { query: "dupont" },
  });
  const show = (found: object) =>
    rerender(
      <ChatSessions
        {...clientWith(SESSIONS_VIEW, { labels: listLabels, sessions, found }).props}
      />,
    );
  show({ query: "dupont", sessions: [{ id: "s1", passage: "Dupont is a client" }] });
  expect(screen.getByText("Dupont is a client")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Plans" })).toBeNull();
  // another tab of the member's asked something else: this one keeps its answer
  show({ query: "other", sessions: [] });
  expect(screen.getByRole("button", { name: "Ideas" })).toBeTruthy();
  show({ query: "dupont", sessions: [] });
  expect(screen.getByRole("status").textContent).toBe("No chat says that");
  fireEvent.change(box, { target: { value: "" } });
  expect(screen.getByRole("button", { name: "Plans" })).toBeTruthy();
  expect(screen.getByRole("status").textContent).toBe("");
});

it("lists the sessions: New, open one, rename it", () => {
  const { props, run } = clientWith(SESSIONS_VIEW, {
    title: "Chats",
    labels: listLabels,
    sessions: [
      { id: "s2", title: "Plans", created: 2, updated: 3 },
      { id: "s1", title: "Ideas", created: 1, updated: 1 },
    ],
  });
  render(<ChatSessions {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "New chat" }));
  expect(run).toHaveBeenLastCalledWith(SESSIONS_VIEW, { name: "new", context: {} });
  fireEvent.click(screen.getByRole("button", { name: "Ideas" }));
  expect(run).toHaveBeenLastCalledWith(SESSIONS_VIEW, { name: "open", context: { id: "s1" } });
  fireEvent.click(screen.getByRole("button", { name: "Rename Plans" }));
  const input = screen.getByDisplayValue("Plans");
  fireEvent.change(input, { target: { value: "Trips" } });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(run).toHaveBeenLastCalledWith(SESSIONS_VIEW, {
    name: "rename",
    context: { id: "s2", title: "Trips" },
  });
});

it("deletes a session only once confirmed; shows the empty list", () => {
  const { props, run } = clientWith(SESSIONS_VIEW, {
    labels: listLabels,
    sessions: [{ id: "s1", title: "Ideas", created: 1, updated: 1 }],
  });
  render(<ChatSessions {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "Delete Ideas" }));
  expect(run).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
  expect(run).toHaveBeenLastCalledWith(SESSIONS_VIEW, { name: "delete", context: { id: "s1" } });
  document.body.innerHTML = "";
  const none = clientWith(SESSIONS_VIEW, { labels: listLabels, sessions: [] });
  render(<ChatSessions {...none.props} />);
  expect(screen.getByText("No chats yet")).toBeTruthy();
});

it("keeps the newest message in sight in its own area: the page it is in does not move", () => {
  const scroll = vi.fn();
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    value: scroll,
    configurable: true,
  });
  const tall = vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(900);
  const first = clientWith("v", { labels, events: [{ role: "user", text: "one", at: 1 }] });
  const { container } = render(<ChatSession {...first.props} />);
  const area = container.querySelector("[data-radix-scroll-area-viewport]");
  expect(area?.scrollTop).toBe(900);
  expect(scroll).not.toHaveBeenCalled();
  tall.mockRestore();
  delete (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView;
});

it("in a page, is only where to write until something is said; by itself it fills its tab", () => {
  const surface = { in: { view: "page", slot: "x" } };
  const model = { labels, about: "resource://notes/a.md", events: [] as unknown[], surface };
  const drawn = (more: object) => {
    const { container } = render(<ChatSession {...clientWith("v", { ...model, ...more }).props} />);
    const area = container.querySelector("[data-radix-scroll-area-viewport]")
      ?.parentElement as HTMLElement;
    return {
      hidden: area.classList.contains("hidden"),
      fills: !!container.querySelector(".sw-fill"),
    };
  };
  expect(drawn({})).toEqual({ hidden: true, fills: false });
  const events = [{ role: "user", text: "one", at: 1 }];
  expect(drawn({ events })).toEqual({ hidden: false, fills: false });
  expect(drawn({ surface: {} })).toEqual({ hidden: false, fills: true });
});

it("while an answer comes: Stop, and what is sent waits, can be taken back, and goes out after it", async () => {
  const model: Record<string, unknown> = { labels, session: "s1", events: [], busy: true };
  const { props, run } = clientWith("v", model);
  const { rerender } = render(<ChatSession {...props} />);
  const box = screen.getByPlaceholderText("Ask anything");
  const type = (value: string) => {
    fireEvent.change(box, { target: { value } });
    fireEvent.keyDown(box, { key: "Enter" });
  };
  type("first");
  type("second");
  type("third");
  expect(run).not.toHaveBeenCalled();
  expect(screen.getAllByText("Will be sent after this answer")).toHaveLength(3);
  fireEvent.click(screen.getAllByRole("button", { name: "Remove" })[1] as HTMLElement);
  expect(screen.queryByText("second")).toBeNull();
  run.mockClear();

  // the turn ends: one goes out, the other waits for that one's answer
  let ended = () => {};
  run.mockImplementation(
    () => new Promise((done) => (ended = () => done({ accepted: true, seq: 1 }))),
  );
  model.busy = false;
  model.stopped = true;
  rerender(<ChatSession {...props} />);
  expect(run.mock.calls).toEqual([
    ["v", { name: "send", context: { text: "first", mode: "build" } }],
  ]);
  expect(screen.getByText("third")).toBeTruthy();
  expect(screen.getByText("Stopped")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
  model.busy = true;
  rerender(<ChatSession {...props} />);
  expect(run).toHaveBeenCalledTimes(1);
  model.busy = false;
  rerender(<ChatSession {...props} />);
  // the turn's end shows field by field: only its outcome says that all of it is here
  expect(run).toHaveBeenCalledTimes(1);
  await act(async () => ended());
  expect(run).toHaveBeenLastCalledWith("v", {
    name: "send",
    context: { text: "third", mode: "build" },
  });
  expect(run).toHaveBeenCalledTimes(2);
});

it("a message not answered is kept, with Retry and Remove, and holds the queue back", () => {
  const model: Record<string, unknown> = { labels, events: [], busy: true };
  const { props, run } = clientWith("v", model);
  const { rerender } = render(<ChatSession {...props} />);
  const box = screen.getByPlaceholderText("Ask anything");
  fireEvent.change(box, { target: { value: "later" } });
  fireEvent.keyDown(box, { key: "Enter" });
  Object.assign(model, {
    busy: false,
    unsent: [{ id: "u1", text: "hello" }],
    status: "The model does not answer",
  });
  rerender(<ChatSession {...props} />);
  expect(screen.getByText("Not answered")).toBeTruthy();
  expect(run).not.toHaveBeenCalled();
  fireEvent.click(screen.getAllByRole("button", { name: "Remove" })[0] as HTMLElement);
  expect(run).toHaveBeenLastCalledWith("v", { name: "forget", context: { id: "u1" } });
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(run).toHaveBeenLastCalledWith("v", {
    name: "send",
    context: { text: "hello", mode: "build", retry: "u1" },
  });
  // while it is on its way neither can be pressed: a view's actions run one at a time
  for (const name of ["Retry", "Remove"])
    expect((screen.getAllByRole("button", { name })[0] as HTMLButtonElement).disabled).toBe(true);
});

it("a message the runtime refused is kept, says why, and holds the queue back", async () => {
  const { props, run } = clientWith("v", { labels, events: [] });
  run.mockResolvedValueOnce({ accepted: false, refusal: "unhandled", detail: "Not for you" });
  render(<ChatSession {...props} />);
  const box = screen.getByPlaceholderText("Ask anything");
  for (const value of ["hello", "later"]) {
    fireEvent.change(box, { target: { value } });
    fireEvent.keyDown(box, { key: "Enter" });
  }
  expect(await screen.findByText("Not answered")).toBeTruthy();
  expect(screen.getByText("Not for you")).toBeTruthy();
  expect(run).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(run).toHaveBeenLastCalledWith("v", {
    name: "send",
    context: { text: "hello", mode: "build" },
  });
  await waitFor(() =>
    expect(run).toHaveBeenLastCalledWith("v", {
      name: "send",
      context: { text: "later", mode: "build" },
    }),
  );
  expect(screen.queryByText("Not answered")).toBeNull();
});

it("a message whose connection was lost is kept until the conversation shows it", async () => {
  // the same words, said before, are not this message
  const before = { role: "user", text: "hello", at: 1 };
  const model: Record<string, unknown> = { labels, events: [before] };
  const { props, run } = clientWith("v", model);
  run.mockResolvedValueOnce({ accepted: false, interrupted: true, detail: "connection lost" });
  const { rerender } = render(<ChatSession {...props} />);
  const box = screen.getByPlaceholderText("Ask anything");
  fireEvent.change(box, { target: { value: "hello" } });
  fireEvent.keyDown(box, { key: "Enter" });
  expect(await screen.findByText("Not answered")).toBeTruthy();
  // it was sent after all: its turn runs, then is in the conversation
  model.busy = true;
  rerender(<ChatSession {...props} />);
  expect(screen.queryByText("Not answered")).toBeNull();
  Object.assign(model, { busy: false, events: [before, { ...before, at: 2 }] });
  rerender(<ChatSession {...props} />);
  expect(screen.queryByText("Not answered")).toBeNull();
  expect(screen.getAllByText("hello")).toHaveLength(2);
  expect(run).toHaveBeenCalledTimes(1);
});

it("@ lists files by name: arrows and Enter pick one, its path goes into the text; Escape puts it away", async () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  Element.prototype.scrollIntoView ??= () => {};
  const found = [{ path: "/notes/plan.md" }, { path: "/notes/Clients/old plan.md" }];
  const command = vi.fn(async (_id: string, args: { query: string }) => ({
    files: args.query === "zz" ? [] : found,
  }));
  start({ run: command } as never);
  const { props, run } = clientWith("v", { labels, events: [] });
  render(<ChatSession {...props} />);
  const box = screen.getByPlaceholderText("Ask anything") as HTMLTextAreaElement;
  fireEvent.change(box, { target: { value: "check @pla" } });
  expect(await screen.findByText("old plan.md")).toBeTruthy();
  expect(command).toHaveBeenLastCalledWith("org.statewalker.chat/find-files", { query: "pla" });
  fireEvent.keyDown(box, { key: "ArrowDown" });
  fireEvent.keyDown(box, { key: "Enter" });
  expect(box.value).toBe('check "/notes/Clients/old plan.md" ');
  expect(screen.queryByText("old plan.md")).toBeNull();
  expect(run).not.toHaveBeenCalled();

  // a click picks too; Escape leaves the text, and Enter then sends it
  fireEvent.change(box, { target: { value: "@pl" } });
  fireEvent.click(await screen.findByText("plan.md"));
  expect(box.value).toBe("/notes/plan.md ");
  fireEvent.change(box, { target: { value: "@pl" } });
  await screen.findByText("plan.md");
  fireEvent.keyDown(box, { key: "Escape" });
  expect(screen.queryByText("plan.md")).toBeNull();
  fireEvent.keyDown(box, { key: "Enter" });
  expect(run).toHaveBeenLastCalledWith("v", {
    name: "send",
    context: { text: "@pl", mode: "build" },
  });

  // a quick Enter takes nothing from the list of what was typed before, and does not send
  fireEvent.change(box, { target: { value: "@pl" } });
  await screen.findByText("plan.md");
  run.mockClear();
  fireEvent.change(box, { target: { value: "@zz" } });
  fireEvent.keyDown(box, { key: "Enter" });
  fireEvent.click(screen.getByText("plan.md"));
  expect(box.value).toBe("@zz");
  expect(run).not.toHaveBeenCalled();
  // nothing of that name: said so, and Enter sends
  expect(await screen.findByText("No file of that name")).toBeTruthy();
  fireEvent.keyDown(box, { key: "Enter" });
  expect(run).toHaveBeenLastCalledWith("v", {
    name: "send",
    context: { text: "@zz", mode: "build" },
  });
  // the files cannot be asked: no list, and Enter sends
  run.mockClear();
  command.mockRejectedValueOnce(new Error("offline"));
  fireEvent.change(box, { target: { value: "@pl" } });
  await waitFor(() => {
    fireEvent.keyDown(box, { key: "Enter" });
    expect(run).toHaveBeenLastCalledWith("v", {
      name: "send",
      context: { text: "@pl", mode: "build" },
    });
  });
});

it("offers to save the answer of each turn that ended, and says why it was not", async () => {
  const run = vi.fn().mockRejectedValue(new Error("No project"));
  start({ run } as never);
  const events = [
    { role: "user", text: "Which?", at: 1 },
    { role: "agent", text: "I look.", at: 2 },
    { role: "tool", text: "find {}", at: 3 },
    { role: "agent", text: "The red one.", at: 4 },
    { role: "user", text: "Sure?", at: 5 },
    { role: "agent", text: "Yes.", at: 6 },
    // what was accepted for review after it: the answer stays one to keep
    {
      role: "tool",
      text: "",
      at: 7,
      changes: { by: "g", mark: "1", count: 1, files: ["resource://a/b"] },
    },
  ];
  const current = [
    { role: "user", text: "And now?", at: 7 },
    { role: "agent", text: "Still", at: 8 },
  ];
  const { props } = clientWith("v", {
    session: "s1",
    labels: { ...labels, keep: "Save as a page" },
    events,
    current,
    busy: true,
  });
  render(<ChatSession {...props} />);
  const buttons = screen.getAllByRole("button", { name: "Save as a page" });
  expect(buttons).toHaveLength(2);
  fireEvent.click(buttons[0] as HTMLElement);
  expect(run).toHaveBeenCalledWith(KeepAnswer.id, { id: "s1", event: 3 });
  expect((await screen.findByRole("alert")).textContent).toBe("No project");
});

it("draws the agent's words as Markdown, its `view` blocks as the views they name", async () => {
  const block = "```view\ncommand: x/find\nargs: { q: roof }\n```";
  const { props, run } = clientWith("v", {
    labels,
    events: [
      { role: "user", text: `**as typed** ${block}`, at: 1 },
      {
        role: "agent",
        text: `It is **paid** <b>raw</b> ![x](https://example.org/x.png).\n\n${block}\n`,
        at: 2,
      },
    ],
  });
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(readonly seen: (all: object[]) => void) {}
      observe() {
        this.seen([{ isIntersecting: true }]);
      }
      disconnect() {}
    },
  );
  try {
    const { container, unmount } = render(<ChatSession {...props} />);
    expect(screen.getByText("paid").tagName).toBe("STRONG");
    expect(screen.getByText(/<b>raw<\/b>/)).toBeTruthy();
    expect(container.querySelector(".sw-markdown img")).toBeNull();
    expect(screen.getByText(/\*\*as typed\*\*/)).toBeTruthy();
    const slot = slotOf({ command: "x/find", args: { q: "roof" } });
    expect(container.querySelectorAll("[data-embed]")).toHaveLength(1);
    await waitFor(() =>
      expect(run).toHaveBeenCalledWith("workbench", {
        name: "fill",
        context: { view: "v", slot },
      }),
    );
    // the slot the runtime has for it, and none for what the user wrote
    const type = (fragment.contributes ?? []).find(
      (c): c is ViewTypeContribution => c.kind === "viewType" && c.type === SESSION_TYPE,
    );
    const slots = type?.slots as (view: object) => object;
    expect(slots({ data: props.client.model("v") })).toEqual({
      [slot]: { call: { command: "x/find", args: { q: "roof" } }, part: "message 1" },
    });
    unmount();
  } finally {
    vi.unstubAllGlobals();
  }
});

it("tells the agent of `view` blocks in its own sessions, whose views draw them", () => {
  const known: Record<string, object> = {
    "x/list": { access: "read", embed: "at-once" },
    "x/ask": { access: "read" },
  };
  const registry = {
    commands: () => Object.keys(known).map((id) => ({ id, title: id })),
    command: (id: string) => known[id],
  };
  const plugin = (fragment.contributes ?? []).find(
    (c) => c.kind === "adapter" && c.id === AgentPlugin.id,
  ) as unknown as { create(workspace: object): AgentPluginApi };
  const { instructions } = plugin.create({ registry });
  const told = (thread?: string) =>
    typeof instructions === "function" ? instructions({ thread, user: "" }) : instructions;
  expect(told()).toBeUndefined();
  expect(told("org.example/1")).toBeUndefined();
  expect(told(threadOf("s1"))).toContain("x/list");
  expect(told(threadOf("s1"))).not.toContain("x/ask");
});

it("keeps a whole answer as a note, where there are notes; and says what went wrong", async () => {
  const model = {
    labels: { ...labels, note: "Save as note", noted: "Saved as a note" },
    noting: true,
    events: [
      { role: "user", text: "why?", at: 1 },
      { role: "agent", text: "Because **so**.", at: 2 },
    ],
    current: [{ role: "agent", text: "And yet", at: 3 }],
    busy: true,
  };
  const { props } = clientWith("v", model);
  const command = vi.fn().mockRejectedValueOnce(new Error("No folder")).mockResolvedValue({});
  start({ run: command } as never);
  render(<ChatSession {...props} />);
  // one for the answer that is whole: not for the question, nor for the one still coming
  const button = screen.getByRole("button", { name: "Save as note" });
  fireEvent.click(button);
  await screen.findByText("No folder");
  fireEvent.click(button);
  await screen.findByRole("button", { name: "Saved as a note" });
  expect(command).toHaveBeenLastCalledWith("org.statewalker.notes/new-note", {
    text: "Because **so**.",
  });
  document.body.innerHTML = "";
  render(<ChatSession {...clientWith("v", { ...model, noting: false }).props} />);
  expect(screen.queryByRole("button", { name: "Save as note" })).toBeNull();
});

it("names the files dragged from the explorer where the caret is", async () => {
  const { props } = clientWith("v", { labels, events: [] });
  const command = vi.fn(async () => ({
    files: [{ path: "/notes/a b.md" }, { path: "/notes/sub", folder: true }],
  }));
  start({ run: command } as never);
  render(<ChatSession {...props} />);
  const box = screen.getByPlaceholderText("Ask anything") as HTMLTextAreaElement;
  fireEvent.change(box, { target: { value: "Compare" } });
  const uris = ["resource://notes/a%20b.md", "resource://notes/sub"];
  const dataTransfer = {
    types: ["application/x-statewalker-files"],
    getData: () => uris.join("\n"),
  };
  fireEvent.drop(box, { dataTransfer });
  await waitFor(() => expect(box.value).toBe('Compare "/notes/a b.md" /notes/sub/ '));
  expect(command).toHaveBeenCalledWith("org.statewalker.chat/name-files", { uris });
});

it("says how many files a turn changed, lists them, undoes them, and asks about those changed since", async () => {
  const run = vi.fn(async (id: string, args: object): Promise<object> => {
    if (id !== UndoTurn.id) return {};
    return "over" in args || "leave" in args ? {} : { since: ["resource://p/b.txt"] };
  });
  start({ run } as never);
  const files = ["resource://p/a.txt", "resource://p/b.txt"];
  const changes = { by: "org.example.keeps", mark: "m1", count: 3, files };
  const text = {
    ...labels,
    changed: "Files changed: {count}",
    undone: "Files put back: {count}",
    undo: "Undo",
    redo: "Make the changes again",
    moreFiles: "and {count} more",
    over: "Put back as well",
    leave: "Leave them",
  };
  const shown = (more: object) => ({
    session: "s1",
    labels: text,
    events: [
      { role: "user", text: "go", at: 1 },
      { role: "agent", text: "Done.", at: 2, changes: { ...changes, ...more } },
    ],
  });
  const { rerender } = render(<ChatSession {...clientWith("v", shown({})).props} />);
  fireEvent.click(screen.getByRole("button", { name: "Files changed: 3" }));
  expect(screen.getByText("and 1 more")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "/p/a.txt" }));
  expect(run).toHaveBeenLastCalledWith(ShowRunChange.id, {
    by: changes.by,
    mark: "m1",
    uri: files[0],
  });
  fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  expect(run).toHaveBeenLastCalledWith(UndoTurn.id, { id: "s1", mark: "m1" });
  expect((await screen.findByRole("alert")).textContent).toContain("p/b.txt");
  fireEvent.click(screen.getByRole("button", { name: "Leave them" }));
  expect(run).toHaveBeenLastCalledWith(UndoTurn.id, { id: "s1", mark: "m1", leave: [files[1]] });
  await vi.waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  rerender(<ChatSession {...clientWith("v", shown({ mark: "m2", undone: true })).props} />);
  expect(screen.getByRole("button", { name: "Files put back: 3" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Make the changes again" }));
  expect(run).toHaveBeenLastCalledWith(UndoTurn.id, { id: "s1", mark: "m2" });
  await vi.waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
  // while a turn runs nothing is put back
  rerender(<ChatSession {...clientWith("v", { ...shown({}), busy: true }).props} />);
  expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(true);
});

it("chooses between Build and Plan beside the field; each message goes with what was chosen for it", async () => {
  const command = vi.fn(async () => ({}));
  start({ run: command } as never);
  const text = { ...labels, mode: "For", build: "Build", plan: "Plan", planning: "Only reads" };
  const model = { labels: text, session: "s1", events: [], mode: "build" };
  const { props, run } = clientWith("v", model);
  const { rerender } = render(<ChatSession {...props} />);
  const chosen = () => screen.getAllByRole("radio", { checked: true }).map((r) => r.textContent);
  expect(chosen()).toEqual(["Build"]);
  fireEvent.click(screen.getByRole("radio", { name: "Plan" }));
  expect(command).toHaveBeenCalledWith(SetMode.id, { id: "s1", mode: "plan" });
  expect(chosen()).toEqual(["Plan"]);
  expect(screen.getByText("Only reads")).toBeTruthy();
  const box = screen.getByRole("textbox", { name: "Ask anything" });
  const say = (value: string) => {
    fireEvent.change(box, { target: { value } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
  };
  say("what would you do?");
  expect(run).toHaveBeenLastCalledWith("v", {
    name: "send",
    context: { text: "what would you do?", mode: "plan" },
  });
  // queued for a plan, it stays one though Build is chosen since
  say("and then?");
  const busy = clientWith("v", { ...model, mode: "plan", busy: true });
  rerender(<ChatSession {...busy.props} />);
  fireEvent.click(screen.getByRole("radio", { name: "Build" }));
  const idle = clientWith("v", { ...model, mode: "build" });
  await act(async () => rerender(<ChatSession {...idle.props} />));
  expect(idle.run).toHaveBeenCalledWith("v", {
    name: "send",
    context: { text: "and then?", mode: "plan" },
  });
  expect(chosen()).toEqual(["Build"]);
  // refused, it says why and stands as it was
  command.mockRejectedValueOnce(new Error("No session"));
  fireEvent.click(screen.getByRole("radio", { name: "Plan" }));
  expect((await screen.findByRole("alert")).textContent).toContain("No session");
  expect(chosen()).toEqual(["Build"]);
});

it("has the last plan carried out, as it is or as its reader changed it", async () => {
  const command = vi.fn(async () => ({}));
  start({ run: command } as never);
  const text = {
    ...labels,
    buildThis: "Build this",
    editPlan: "Edit the plan",
    cancelEdit: "Cancel",
    carryOut: "Carry out this plan.",
    carryOutEdited: "As changed:",
  };
  const plan = [
    { role: "user", text: "a page", at: 1 },
    { role: "agent", text: "1. Write a.md", at: 2, plan: true },
  ];
  const shown = (events: object[], more = {}) =>
    clientWith("v", { labels: text, session: "s1", mode: "plan", events, ...more });
  const first = shown(plan);
  const { rerender } = render(<ChatSession {...first.props} />);
  fireEvent.click(screen.getByRole("button", { name: "Edit the plan" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Edit the plan" }), {
    target: { value: "1. Write b.md" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Build this" }));
  expect(command).toHaveBeenCalledWith(SetMode.id, { id: "s1", mode: "build" });
  expect(first.run).toHaveBeenCalledWith("v", {
    name: "send",
    context: { text: "As changed:\n\n1. Write b.md", mode: "build" },
  });
  // as it is: the agent knows it
  const again = shown([...plan, { role: "user", text: "more", at: 3 }, { ...plan[1], at: 4 }]);
  await act(async () => rerender(<ChatSession {...again.props} />));
  expect(screen.getAllByRole("button", { name: "Build this" })).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Build this" }));
  expect(again.run).toHaveBeenCalledWith("v", {
    name: "send",
    context: { text: "Carry out this plan.", mode: "build" },
  });
  // an answer that is no plan, and a plan while a turn runs
  await act(async () =>
    rerender(<ChatSession {...shown([{ ...plan[1], plan: undefined }]).props} />),
  );
  expect(screen.queryByRole("button", { name: "Build this" })).toBeNull();
  await act(async () => rerender(<ChatSession {...shown(plan, { busy: true }).props} />));
  expect(screen.getByRole("button", { name: "Build this" }).hasAttribute("disabled")).toBe(true);
});

it("sends what was chosen in the preview with the words, and shows it as what it is", async () => {
  const command = vi.fn(async () => ({}));
  start({ run: command } as never);
  const text = { ...labels, chosen: "Chosen in the preview", letGo: "Remove {name}", mode: "For" };
  const places = [{ uri: "resource://p/src/app.tsx", line: 4 }];
  const chosen = [
    { key: "k1", tag: "button", name: "Add", places },
    { key: "k2", tag: "p", name: "Nothing yet", places: [] },
  ];
  const model = { labels: text, session: "s1", events: [], chosen };
  const { props, run } = clientWith("v", model);
  const { rerender } = render(<ChatSession {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "Remove p “Nothing yet”" }));
  expect(command).toHaveBeenLastCalledWith(LetGo.id, { view: "v", keys: ["k2"] });
  rerender(<ChatSession {...clientWith("v", { ...model, chosen: chosen.slice(0, 1) }).props} />);
  const one = clientWith("v", { ...model, chosen: chosen.slice(0, 1) });
  rerender(<ChatSession {...one.props} />);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "bigger" } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  expect(command).toHaveBeenLastCalledWith(LetGo.id, { view: "v", keys: ["k1"] });
  const sent = one.run.mock.calls.at(-1)?.[1] as unknown as { context: { text: string } };
  expect(sent.context.text).toMatch(/^bigger\n\n<chosen-in-preview>/);
  expect(sent.context.text).not.toContain("k1");
  expect(run).not.toHaveBeenCalled();
  // the message in the conversation: the words, and the element that opens its file
  const events = [{ role: "user", text: sent.context.text, at: 1 }];
  rerender(<ChatSession {...clientWith("v", { ...model, chosen: [], events }).props} />);
  expect(screen.getByText("bigger")).toBeTruthy();
  expect(screen.queryByText(/chosen-in-preview/)).toBeNull();
  const shown = screen.getByRole("button", { name: "button “Add”" });
  expect(shown.getAttribute("title")).toContain("src/app.tsx:4");
});

it("lists what waits for review above the message field: what it would do, accepted or discarded alone or together", async () => {
  const run = vi.fn(async (_id: string, _args?: object) => ({ decided: [] }));
  start({ run } as never);
  const said = { ...labels, review: "Waiting for your review: {count}", accept: "Accept" };
  const more = { discard: "Discard", acceptAll: "Accept all", discardAll: "Discard all" };
  const shown = (waiting: object[]) =>
    clientWith("v", {
      session: "s1",
      events: [],
      waiting,
      labels: { ...said, ...more, started: "It was started" },
    });
  const one = { id: "c1", command: "x/add", title: "Add Note", about: "text: one", at: 1 };
  const two = {
    id: "c2",
    command: "x/edit",
    title: "Edit",
    about: "uri: resource://notes/a.md",
    changes: "+ b",
    at: 2,
  };
  const { rerender } = render(<ChatSession {...shown([one, two]).props} />);
  const list = screen.getByRole("region", { name: "Waiting for your review: 2" });
  expect(list.textContent).not.toContain("+ b");
  fireEvent.click(screen.getByRole("button", { name: /^Edit/ }));
  expect(list.textContent).toContain("+ b");
  const press = async (name: string) => {
    await act(async () => fireEvent.click(screen.getByRole("button", { name })));
  };
  await press("Accept: Add Note one");
  expect(run).toHaveBeenLastCalledWith(ReviewChanges.id, {
    id: "s1",
    ids: ["c1"],
    uris: [],
    accept: true,
  });
  await press(`Discard: Edit ${shownPath("resource://notes/a.md")}`);
  expect(run).toHaveBeenLastCalledWith(ReviewChanges.id, {
    id: "s1",
    ids: ["c2"],
    uris: [],
    accept: false,
  });
  await press("Accept all");
  expect(run).toHaveBeenLastCalledWith(ReviewChanges.id, {
    id: "s1",
    ids: ["c1", "c2"],
    uris: [],
    accept: true,
  });
  // why one failed; one that was started and never answered says so
  rerender(
    <ChatSession
      {...shown([
        { ...one, failed: "no such file" },
        { ...two, failed: "" },
      ]).props}
    />,
  );
  expect(screen.getAllByRole("alert").map((a) => a.textContent)).toEqual([
    "no such file",
    "It was started",
  ]);
  rerender(<ChatSession {...shown([]).props} />);
  expect(screen.queryByRole("region", { name: /Waiting/ })).toBeNull();
});

it("lists the files of the agent's draft: each opens beside the one there is, and one changed since is asked about", async () => {
  const a = "resource://notes/a.md";
  const b = "resource://notes/b.md";
  const answers: object[] = [{}, { since: [a] }, {}, { since: [a] }, {}];
  const run = vi.fn(async (_id: string, _args?: object) => answers.shift());
  start({ run } as never);
  const file = (uri: string, change: string, more = {}) => ({
    thread: "t",
    uri,
    change,
    at: 1,
    ...more,
  });
  const shown = clientWith("v", {
    session: "s1",
    events: [
      { role: "agent", text: "Done.", at: 1 },
      { role: "tool", text: "", at: 2, changes: { by: "git", mark: "m", count: 2, files: [a, b] } },
    ],
    waitingFiles: [file(a, "changed"), file(b, "new", { failed: "no room" })],
    labels: {
      ...labels,
      changed: "Files changed: {count}",
      undo: "Undo",
      review: "Waiting: {count}",
      accept: "Accept",
      discard: "Discard",
      acceptAll: "Accept all",
      discardAll: "Discard all",
      fileNew: "new",
      fileChanged: "changed",
      reviewSince: "Changed since",
      reviewOver: "These too",
      reviewLeave: "The others",
    },
  });
  render(<ChatSession {...shown.props} />);
  // what was accepted earlier: only its line with Undo
  expect(screen.getByRole("button", { name: "Undo" })).toBeTruthy();
  expect(screen.getByRole("region", { name: "Waiting: 2" }).textContent).toContain("no room");
  const press = async (name: string) => {
    await act(async () => fireEvent.click(screen.getByRole("button", { name })));
  };
  await press(`${shownPath(a)}changed`);
  expect(run).toHaveBeenLastCalledWith(ShowWaitingFile.id, { thread: "t", uri: a });
  const asked = { id: "s1", ids: [], uris: [a, b], accept: true, shown: 1 };
  await press("Accept all");
  expect(run).toHaveBeenLastCalledWith(ReviewChanges.id, asked);
  expect(screen.getByText("Changed since")).toBeTruthy();
  await press("These too");
  expect(run).toHaveBeenLastCalledWith(ReviewChanges.id, { ...asked, over: [a] });
  expect(screen.queryByText("Changed since")).toBeNull();
  await press("Accept all");
  await press("The others");
  expect(run).toHaveBeenLastCalledWith(ReviewChanges.id, { ...asked, uris: [b] });
});

it("lists what waits in all chats, decided chat by chat, and what was decided lately", async () => {
  const uri = "resource://notes/a.md";
  const run = vi.fn(async (_id: string, _args?: object) => ({}));
  start({ run } as never);
  const call = { id: "c1", command: "x/keep", title: "Keep…", about: "text: one", at: 1 };
  const file = { thread: "t2", uri, change: "new", at: 5 };
  const { props } = clientWith("v", {
    groups: [
      { session: "s1", thread: "t1", title: "Dupont", calls: [call], files: [] },
      { session: "", thread: "t2", title: "In no chat", calls: [], files: [file] },
    ],
    lately: [{ session: "s1", chat: "Dupont", about: uri, accepted: true, at: 3 }],
    labels: { ...labels, review: "Waiting: {count}", acceptAll: "Accept all", lately: "Lately" },
  });
  render(<ChatReviews {...props} />);
  const [first, second] = screen.getAllByRole("button", { name: "Accept all" });
  await act(async () => fireEvent.click(first as HTMLElement));
  const base = { ids: ["c1"], accept: true };
  expect(run).toHaveBeenLastCalledWith(ReviewChanges.id, { id: "s1", ...base, uris: [] });
  // a conversation of no chat: the assistant's own command
  await act(async () => fireEvent.click(second as HTMLElement));
  expect(run).toHaveBeenLastCalledWith(DecideCalls.id, {
    ids: [],
    files: { thread: "t2", uris: [uri], shown: 5 },
    accept: true,
  });
  expect(screen.getByRole("region", { name: "Lately" }).textContent).toContain(shownPath(uri));
  await act(async () =>
    fireEvent.click(screen.getAllByRole("button", { name: "Dupont" })[0] as HTMLElement),
  );
  expect(run).toHaveBeenLastCalledWith(OpenSession.id, { id: "s1" });
});
