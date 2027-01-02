// The menu of the person's applications: which one is open, switching, a new one, a new name.

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { ListedApplication } from "../../src/connection/index.js";
import { ApplicationsMenu, type ApplicationsOfPage } from "../../src/shell/applications-menu.js";

afterEach(cleanup);

const one = (id: string, name: string, more: Partial<ListedApplication> = {}) =>
  ({
    id,
    name,
    runtime: `ada/${id}`,
    kind: "notes",
    owner: "ada",
    role: "owner",
    mine: true,
    others: 0,
    created: 1,
    used: Date.now() - 3 * 3_600_000,
    ...more,
  }) as ListedApplication;
const HARBOUR = one("harbour", "Quiet Harbour");
const MEADOW = one("meadow", "Bright Meadow", { owner: "bob", role: "editor", mine: false });
const OLD = one("old", "Old Mill", { removed: Date.UTC(2027, 0, 20, 12) });
const all = (applications = [HARBOUR, MEADOW], deleted = [OLD]) => ({
  applications,
  deleted,
  restorableDays: 30,
});
const show = (more: Partial<ApplicationsOfPage> = {}) => {
  const applications = {
    current: HARBOUR,
    list: vi.fn(async () => all()),
    open: vi.fn(async () => undefined),
    create: vi.fn(async () => undefined),
    rename: vi.fn(async (name: string) => ({ id: HARBOUR.id, name })),
    remove: vi.fn(async () => undefined),
    leave: vi.fn(async () => undefined),
    restore: vi.fn(async () => undefined),
    deleteForGood: vi.fn(async () => undefined),
    ...more,
  };
  render(<ApplicationsMenu applications={applications} />);
  fireEvent.keyDown(screen.getByRole("button", { name: /^Application / }), { key: "Enter" });
  return applications;
};

it("lists them with whose they are and when they were open, and opens another", async () => {
  const applications = show();
  const meadow = await screen.findByRole("menuitem", { name: /Bright Meadow/ });
  expect(meadow.textContent).toContain("bob's · Opened 3 hours ago");
  const harbour = screen.getByRole("menuitem", { name: /Quiet Harbour/ });
  expect(harbour.getAttribute("aria-current")).toBe("page");
  fireEvent.click(meadow);
  expect(applications.open).toHaveBeenCalledWith(MEADOW);
});

it("the one that is open stays; a new one is asked for once", async () => {
  const applications = show();
  fireEvent.click(await screen.findByRole("menuitem", { name: /Quiet Harbour/ }));
  expect(applications.open).not.toHaveBeenCalled();
  fireEvent.keyDown(screen.getByRole("button", { name: /^Application / }), { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitem", { name: "New Application" }));
  expect(applications.create).toHaveBeenCalledTimes(1);
});

it("its owner gives it another name, and a refusal is told where it was typed", async () => {
  const rename = vi
    .fn<ApplicationsOfPage["rename"]>()
    .mockRejectedValueOnce(new Error("Not now"))
    .mockResolvedValueOnce({ id: HARBOUR.id, name: "Thesis" });
  show({ rename });
  fireEvent.click(await screen.findByRole("menuitem", { name: "Rename…" }));
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Thesis" } });
  fireEvent.click(screen.getByRole("button", { name: "Rename" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Not now");
  fireEvent.click(screen.getByRole("button", { name: "Rename" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.getByRole("button", { name: /^Application Thesis/ })).toBeTruthy();
});

it("somebody it is shared with can't rename it; a list that fails says why", async () => {
  show({ current: MEADOW });
  await screen.findByRole("menuitem", { name: /Quiet Harbour/ });
  expect(screen.queryByRole("menuitem", { name: "Rename…" })).toBeNull();
  cleanup();
  show({ list: async () => Promise.reject(new Error("The server does not answer")) });
  expect((await screen.findByRole("alert")).textContent).toBe("The server does not answer");
});

const choose = async (name: RegExp) =>
  fireEvent.click(await screen.findByRole("menuitem", { name }));

it("asks its owner how to delete it, and names who loses it too", async () => {
  const shared = { ...HARBOUR, members: ["bob", "cleo"], others: 2 };
  const applications = show({ current: shared, list: async () => all([shared]) });
  await choose(/^Delete…/);
  const dialog = screen.getByRole("dialog", { name: "Delete “Quiet Harbour”?" });
  expect(dialog.textContent).toContain("It is deleted for bob and cleo too.");
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(applications.remove).not.toHaveBeenCalled();
  for (const [button, forGood] of [
    ["Delete", false],
    ["Delete for Good", true],
  ] as const) {
    cleanup();
    const again = show();
    await choose(/^Delete…/);
    fireEvent.click(screen.getByRole("button", { name: button }));
    await waitFor(() => expect(again.remove).toHaveBeenCalledWith(forGood));
  }
});

it("a member leaves instead, after a question", async () => {
  const applications = show({ current: MEADOW });
  await screen.findByRole("menuitem", { name: /Quiet Harbour/ });
  expect(screen.queryByRole("menuitem", { name: /^Delete…/ })).toBeNull();
  await choose(/^Leave…/);
  expect(screen.getByRole("dialog").textContent).toContain("Nothing changes for bob");
  expect(applications.leave).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Leave" }));
  await waitFor(() => expect(applications.leave).toHaveBeenCalledTimes(1));
});

it("those deleted before are restored, or deleted for good after a second click", async () => {
  let left = [OLD];
  const applications = show({ list: async () => all(undefined, left) });
  await choose(/^Deleted Applications \(1\)/);
  expect(screen.getByRole("dialog").textContent).toContain("until Jan 20, 2027");
  fireEvent.click(screen.getByRole("button", { name: "Restore" }));
  await waitFor(() => expect(applications.restore).toHaveBeenCalledWith(OLD));
  fireEvent.click(await screen.findByRole("button", { name: "Delete for Good" }));
  expect(applications.deleteForGood).not.toHaveBeenCalled();
  left = [];
  fireEvent.click(screen.getByRole("button", { name: "Delete “Old Mill” for Good" }));
  await screen.findByText("None any more.");
  expect(applications.deleteForGood).toHaveBeenCalledWith(OLD);
});

it("says once what signing in added", async () => {
  const added = vi.fn((): string | undefined => "silent-lake-1234");
  const theirs = one("lake", "Silent Lake", { runtime: "silent-lake-1234/lake" });
  const applications = { ...show(), added, list: async () => all([HARBOUR, theirs]) };
  cleanup();
  render(<ApplicationsMenu applications={applications} />);
  const dialog = await screen.findByRole("dialog", { name: "You are signed in" });
  expect(dialog.textContent).toContain("Silent Lake");
  expect(dialog.textContent).not.toContain("Quiet Harbour");
  fireEvent.click(within(dialog).getAllByRole("button", { name: "Close" })[0] as HTMLElement);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(added).toHaveBeenLastCalledWith(true);
});

it("shows those that run on the other side, and the way to sign in there", async () => {
  const there = [{ id: "far", name: "Silver Lake", used: Date.now() }];
  const openElsewhere = vi.fn();
  const { open } = show({
    elsewhere: async () => ({ host: "notes.test", applications: there }),
    openElsewhere,
  });
  expect(await screen.findByText("On notes.test")).toBeTruthy();
  fireEvent.click(screen.getByText("Silver Lake"));
  expect(openElsewhere).toHaveBeenCalledWith("far");
  expect(open).not.toHaveBeenCalled();
  cleanup();
  show({ elsewhere: async () => ({ applications: there }) });
  expect(await screen.findByText("In This Browser")).toBeTruthy();
  cleanup();
  show({ elsewhere: async () => ({ host: "notes.test", applications: [], signIn: "#there" }) });
  expect(await screen.findByText("Sign In…")).toBeTruthy();
  cleanup();
  // it is away: this side's list is there all the same
  show({ elsewhere: async () => Promise.reject(new Error("fetch failed")) });
  expect(await screen.findByText("Bright Meadow")).toBeTruthy();
  expect(screen.queryByText(/^On /)).toBeNull();
});
