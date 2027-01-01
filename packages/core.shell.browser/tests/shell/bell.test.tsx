// The bell: what the page was told stays in its list once the toast is gone, in this browser.

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ago, Bell } from "../../src/shell/bell.js";
import { Notices } from "../../src/shell/notices.js";
import { pageNotices, Toasts } from "../../src/shell/workbench.js";

beforeEach(() => localStorage.clear());
afterEach(cleanup);

const DAY = 24 * 60 * 60_000;
const NOW = Date.UTC(2026, 11, 22);
const of = (now = NOW) =>
  new Notices(
    () => "notices",
    () => now,
  );
const note = (n: number, more: object = {}) => ({
  id: `note-${n}`,
  level: "info",
  message: `Notice ${n}`,
  at: NOW - n * 1000,
  ...more,
});
const open = (name: RegExp) =>
  fireEvent.keyDown(screen.getByRole("button", { name }), { key: "Enter" });
const messages = (notices: Notices) => notices.getSnapshot().map((n) => n.message);

it("keeps what the runtime no longer holds, across a reload, newest first", () => {
  const notices = of();
  notices.update("workbench", [note(2)], vi.fn());
  notices.update("mine", [note(1)], vi.fn());
  notices.update("workbench", [], vi.fn());
  expect(messages(notices)).toEqual(["Notice 1", "Notice 2"]);
  notices.markRead();
  const reloaded = of();
  expect(messages(reloaded)).toEqual(["Notice 1", "Notice 2"]);
  // those the runtime still holds are not new again
  reloaded.update("workbench", [note(2)], vi.fn());
  expect(reloaded.getSnapshot().every((n) => n.read)).toBe(true);
});

it("what the runtime took back goes from the list, also from one read in another page", () => {
  const notices = of();
  notices.update("mine", [note(1), note(2)], vi.fn());
  notices.update("mine", [note(1)], vi.fn(), [`note-2@${note(2).at}`]);
  expect(messages(notices)).toEqual(["Notice 1"]);
  expect(messages(of())).toEqual(["Notice 1"]);
});

it("lets go after 30 days, and past 100", () => {
  const notices = of();
  notices.update(
    "workbench",
    Array.from({ length: 120 }, (_, i) => note(i)),
    vi.fn(),
  );
  expect(notices.getSnapshot()).toHaveLength(100);
  expect(messages(notices)[0]).toBe("Notice 0");
  expect(of(NOW + 31 * DAY).getSnapshot()).toEqual([]);
});

it("a cleared notice does not come back while the runtime holds it", () => {
  const notices = of();
  notices.update("workbench", [note(1)], vi.fn());
  notices.clear();
  const later = note(2, { at: NOW });
  notices.update("workbench", [note(1), later], vi.fn());
  expect(messages(notices)).toEqual(["Notice 2"]);
  // nor after a reload
  const reloaded = of();
  reloaded.update("workbench", [note(1), later], vi.fn());
  expect(messages(reloaded)).toEqual(["Notice 2"]);
});

it("two pages share the list: cleared or read in one, it is in the other", () => {
  const [a, b] = [of(), of()];
  const drawn = vi.fn();
  const stop = b.subscribe(drawn);
  for (const page of [a, b]) page.update("workbench", [note(3), note(4)], vi.fn());
  a.markRead();
  b.update("workbench", [note(3), note(4), note(2)], vi.fn());
  expect(b.getSnapshot().map((n) => !!n.read)).toEqual([false, true, true]);
  a.clear();
  // told by the browser, and even before that: what is stored next has nothing of the cleared
  b.update("workbench", [note(1)], vi.fn());
  expect(messages(b)).toEqual(["Notice 1"]);
  expect(messages(of())).toEqual(["Notice 1"]);
  drawn.mockClear();
  a.clear();
  dispatchEvent(new StorageEvent("storage", { key: "another" }));
  expect(drawn).not.toHaveBeenCalled();
  dispatchEvent(new StorageEvent("storage", { key: "notices" }));
  expect(drawn).toHaveBeenCalled();
  expect(messages(b)).toEqual([]);
  stop();
});

it("counts the new ones until the list is opened, and says when there is nothing", async () => {
  const notices = of();
  const { rerender } = render(<Bell notices={notices} />);
  open(/^Notifications$/);
  expect(await screen.findByText("Nothing new.")).toBeTruthy();
  fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
  act(() => notices.update("workbench", [note(1), note(2, { level: "error" })], vi.fn()));
  rerender(<Bell notices={notices} />);
  expect(screen.getByTestId("notices-unread").textContent).toBe("2");
  open(/^Notifications, 2 new$/);
  expect(await screen.findByText("Notice 2")).toBeTruthy();
  expect(document.querySelectorAll("[data-notice=error]")).toHaveLength(1);
  expect(screen.queryByTestId("notices-unread")).toBeNull();
  fireEvent.click(screen.getByText("Clear the list"));
  expect(notices.getSnapshot()).toEqual([]);
});

it("offers a notice's buttons only while the runtime holds it", async () => {
  const notices = of();
  const run = vi.fn();
  const undo = { label: "Undo", command: "notes/remove", args: { id: "n1" } };
  notices.update("workbench", [note(1, { actions: [undo] })], run);
  render(<Bell notices={notices} />);
  open(/Notifications/);
  fireEvent.click(await screen.findByText("Undo"));
  expect(run).toHaveBeenCalledWith(expect.objectContaining({ id: "note-1" }), {
    command: "notes/remove",
    args: { id: "n1" },
  });
  act(() => notices.update("workbench", [], run));
  open(/Notifications/);
  expect(await screen.findByText("Notice 1")).toBeTruthy();
  expect(screen.queryByText("Undo")).toBeNull();
});

it("a toast is in the list too, and one from a restarted runtime is shown though its id was used", async () => {
  pageNotices.clear();
  const at = Date.now();
  const first = { id: "note-1", level: "info", message: "Before the restart", at };
  const second = { ...first, message: "After the restart", at: at + 1 };
  const props = { run: vi.fn(), dismiss: vi.fn() };
  const view = render(<Toasts notes={[]} {...props} />);
  await act(async () => view.rerender(<Toasts notes={[first]} {...props} />));
  await act(async () => view.rerender(<Toasts notes={[second]} {...props} />));
  expect(await screen.findByText("After the restart")).toBeTruthy();
  expect(messages(pageNotices)).toEqual(["After the restart", "Before the restart"]);
});

it("says when, in the page's language", () => {
  expect(ago(NOW, NOW, "en")).toBe("now");
  expect(ago(NOW - 5 * 60_000, NOW, "en")).toBe("5 minutes ago");
  expect(ago(NOW - 2 * 60 * 60_000, NOW, "fr")).toBe("il y a 2 heures");
  expect(ago(NOW - DAY, NOW, "de")).toBe("gestern");
});

it("lists a quiet notice without a toast", async () => {
  pageNotices.clear();
  const { rerender } = render(<Toasts notes={[]} run={vi.fn()} dismiss={vi.fn()} />);
  const at = Date.now() + 1000;
  const quiet = note(1, { at, quiet: true });
  const loud = note(2, { at });
  rerender(<Toasts notes={[quiet, loud]} run={vi.fn()} dismiss={vi.fn()} />);
  await screen.findByText("Notice 2");
  expect(screen.queryByText("Notice 1")).toBeNull();
  expect(messages(pageNotices)).toEqual(expect.arrayContaining(["Notice 1", "Notice 2"]));
});

it("says what came again in one line, with how often, where it came last", () => {
  const notices = of();
  const said = (n: number, message: string) => note(n, { message });
  notices.update(
    "workbench",
    [said(1, "Saved a.md"), said(2, "Offline"), said(3, "Saved a.md"), said(4, "Saved a.md")],
    vi.fn(),
  );
  render(<Bell notices={notices} />);
  open(/2 new/);
  const lines = screen.getAllByRole("menuitem").map((line) => line.textContent ?? "");
  expect(lines[0]).toMatch(/Saved a\.md.*3 times/);
  expect(lines[1]).toContain("Offline");
  expect(lines[1]).not.toContain("times");
});
